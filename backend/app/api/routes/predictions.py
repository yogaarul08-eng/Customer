from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.database import get_db
from app.ml.clv_retention import (
    classify_risk_tier,
    estimate_clv_and_risk,
    generate_retention_recommendations,
)
from app.ml.explainability import explain_rows
from app.models.entities import CustomerRecord, MLModelRun, Prediction, RetentionAction, User
from app.schemas.ml import (
    BatchPredictionRequest,
    SinglePredictionRequest,
    UpdateRetentionStatusRequest,
)

router = APIRouter(prefix="/api/predictions", tags=["Predictions, SHAP & Retention"])


def _resolve_model_run(db: Session, dataset_id: int, model_run_id: int | None) -> MLModelRun:
    if model_run_id is not None:
        run = db.get(MLModelRun, model_run_id)
        if not run or run.dataset_id != dataset_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model run not found for dataset.")
        return run

    run = db.scalar(
        select(MLModelRun).where(
            MLModelRun.dataset_id == dataset_id,
            MLModelRun.is_active.is_(True),
            MLModelRun.is_best.is_(True),
        )
    )
    if not run:
        run = db.scalar(
            select(MLModelRun)
            .where(MLModelRun.dataset_id == dataset_id)
            .order_by(MLModelRun.version.desc(), MLModelRun.is_best.desc())
        )
    if not run:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No trained ML models available for this dataset. Please train models first.",
        )
    return run


def _load_bundle(run: MLModelRun) -> dict[str, Any]:
    path = Path(run.artifact_path)
    if not path.exists():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Model artifact file is missing. Please retrain models.",
        )
    return joblib.load(path)


def _prepare_inference_df(rows: list[dict[str, Any]], bundle: dict[str, Any]) -> pd.DataFrame:
    feature_names: list[str] = bundle["feature_names"]
    num_cols: set[str] = set(bundle.get("numeric_features", []))
    cat_cols: set[str] = set(bundle.get("categorical_features", []))

    prepared = []
    for row in rows:
        item: dict[str, Any] = {}
        for col in feature_names:
            val = row.get(col)
            if col in num_cols:
                try:
                    item[col] = float(val) if val is not None and str(val).strip() != "" else np.nan
                except (TypeError, ValueError):
                    item[col] = np.nan
            elif col in cat_cols:
                item[col] = str(val).strip() if val is not None and str(val).strip() != "" else np.nan
            else:
                item[col] = val
        prepared.append(item)
    return pd.DataFrame(prepared, columns=feature_names)


def _serialize_prediction(pred: Prediction, actions: list[RetentionAction] | None = None) -> dict[str, Any]:
    return {
        "id": pred.id,
        "dataset_id": pred.dataset_id,
        "model_run_id": pred.model_run_id,
        "customer_record_id": pred.customer_record_id,
        "external_customer_id": pred.external_customer_id,
        "input_features": pred.input_features_json,
        "churn_probability": pred.churn_probability,
        "predicted_churn": pred.predicted_churn,
        "risk_tier": pred.risk_tier,
        "estimated_clv": pred.estimated_clv,
        "revenue_at_risk": pred.revenue_at_risk,
        "shap_explanation": pred.shap_explanation_json,
        "is_sample_data": pred.is_sample_data,
        "prediction_mode": pred.prediction_mode,
        "created_at": pred.created_at,
        "retention_actions": [
            {
                "id": a.id,
                "prediction_id": a.prediction_id,
                "external_customer_id": a.external_customer_id,
                "action_title": a.action_title,
                "category": a.category,
                "rationale": a.rationale,
                "expected_impact_pct": a.expected_impact_pct,
                "estimated_saved_revenue": a.estimated_saved_revenue,
                "priority": a.priority,
                "status": a.status,
            }
            for a in (actions if actions is not None else pred.retention_actions)
        ],
    }


@router.post("/datasets/{dataset_id}/batch")
def run_batch_predictions(
    dataset_id: int,
    payload: BatchPredictionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    model_run = _resolve_model_run(db, dataset.id, payload.model_run_id)
    bundle = _load_bundle(model_run)

    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset.id)
        .order_by(CustomerRecord.id.asc())
    ).all()
    if not records:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dataset has no records to score.")

    raw_dicts = [
        (r.cleaned_features_json if r.cleaned_features_json else r.raw_features_json)
        for r in records
    ]
    X_inf = _prepare_inference_df(raw_dicts, bundle)

    probs = bundle["calibrated_model"].predict_proba(X_inf)[:, 1]
    shap_explanations = explain_rows(
        base_pipeline=bundle["base_pipeline"],
        model_name=bundle["model_name"],
        X_rows=X_inf,
        original_features=bundle["feature_names"],
        top_k=6,
    )

    # Clear prior batch predictions for this dataset to maintain clean state
    db.query(RetentionAction).filter(RetentionAction.dataset_id == dataset.id).delete()
    db.query(Prediction).filter(
        Prediction.dataset_id == dataset.id,
        Prediction.prediction_mode == "batch",
    ).delete()
    db.flush()

    thresholds = payload.risk_thresholds.model_dump() if payload.risk_thresholds else None
    is_sample = dataset.source_type == "sample"
    pred_objs: list[Prediction] = []
    pending_actions: list[tuple[Prediction, list[dict[str, Any]]]] = []

    for rec, feat_dict, prob, shap_exp in zip(records, raw_dicts, probs, shap_explanations):
        prob_val = round(float(prob), 4)
        pred_label = int(prob_val >= 0.5)
        risk_tier = classify_risk_tier(prob_val, thresholds)
        clv_info = estimate_clv_and_risk(feat_dict, prob_val)

        pred = Prediction(
            dataset_id=dataset.id,
            model_run_id=model_run.id,
            customer_record_id=rec.id,
            external_customer_id=rec.external_customer_id,
            input_features_json=feat_dict,
            churn_probability=prob_val,
            predicted_churn=pred_label,
            risk_tier=risk_tier,
            estimated_clv=clv_info["estimated_clv"],
            revenue_at_risk=clv_info["revenue_at_risk"],
            shap_explanation_json=shap_exp,
            is_sample_data=is_sample,
            prediction_mode="batch",
        )
        db.add(pred)
        pred_objs.append(pred)

        recs = generate_retention_recommendations(
            external_customer_id=rec.external_customer_id,
            features=feat_dict,
            churn_probability=prob_val,
            risk_tier=risk_tier,
            estimated_clv=clv_info["estimated_clv"],
            shap_explanation=shap_exp,
        )
        pending_actions.append((pred, recs))

    db.flush()

    action_objs: list[RetentionAction] = []
    for pred, recs in pending_actions:
        for item in recs:
            action_objs.append(
                RetentionAction(
                    prediction_id=pred.id,
                    dataset_id=dataset.id,
                    external_customer_id=item["external_customer_id"],
                    action_title=item["action_title"],
                    category=item["category"],
                    rationale=item["rationale"],
                    expected_impact_pct=item["expected_impact_pct"],
                    estimated_saved_revenue=item["estimated_saved_revenue"],
                    priority=item["priority"],
                    status="Recommended",
                )
            )
    db.bulk_save_objects(action_objs)
    db.commit()

    tier_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for p in pred_objs:
        tier_counts[p.risk_tier] = tier_counts.get(p.risk_tier, 0) + 1

    return {
        "dataset_id": dataset.id,
        "model_run_id": model_run.id,
        "model_name": model_run.display_name,
        "is_sample_data": is_sample,
        "scored_count": len(pred_objs),
        "predicted_churn_count": sum(p.predicted_churn for p in pred_objs),
        "total_estimated_clv": round(sum(p.estimated_clv for p in pred_objs), 2),
        "total_revenue_at_risk": round(sum(p.revenue_at_risk for p in pred_objs), 2),
        "risk_distribution": tier_counts,
        "retention_actions_generated": len(action_objs),
    }


@router.post("/single")
def run_single_prediction(
    payload: SinglePredictionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(payload.dataset_id, db, current_user)
    model_run = _resolve_model_run(db, dataset.id, payload.model_run_id)
    bundle = _load_bundle(model_run)

    X_inf = _prepare_inference_df([payload.features], bundle)
    prob = float(bundle["calibrated_model"].predict_proba(X_inf)[:, 1][0])
    prob_val = round(prob, 4)
    pred_label = int(prob_val >= 0.5)
    thresholds = payload.risk_thresholds.model_dump() if payload.risk_thresholds else None
    risk_tier = classify_risk_tier(prob_val, thresholds)
    clv_info = estimate_clv_and_risk(payload.features, prob_val)

    # Provide background rows from dataset so SHAP LinearExplainer has realistic baseline
    sample_records = db.scalars(
        select(CustomerRecord).where(CustomerRecord.dataset_id == dataset.id).limit(40)
    ).all()
    if sample_records:
        bg_rows = [
            (r.cleaned_features_json if r.cleaned_features_json else r.raw_features_json)
            for r in sample_records
        ]
        X_bg_plus_target = _prepare_inference_df([payload.features] + bg_rows, bundle)
        shap_exp = explain_rows(
            base_pipeline=bundle["base_pipeline"],
            model_name=bundle["model_name"],
            X_rows=X_bg_plus_target,
            original_features=bundle["feature_names"],
            top_k=6,
        )[0]
    else:
        shap_exp = explain_rows(
            base_pipeline=bundle["base_pipeline"],
            model_name=bundle["model_name"],
            X_rows=X_inf,
            original_features=bundle["feature_names"],
            top_k=6,
        )[0]

    recs = generate_retention_recommendations(
        external_customer_id=payload.external_customer_id,
        features=payload.features,
        churn_probability=prob_val,
        risk_tier=risk_tier,
        estimated_clv=clv_info["estimated_clv"],
        shap_explanation=shap_exp,
    )

    if payload.save_record:
        pred = Prediction(
            dataset_id=dataset.id,
            model_run_id=model_run.id,
            customer_record_id=None,
            external_customer_id=payload.external_customer_id,
            input_features_json=payload.features,
            churn_probability=prob_val,
            predicted_churn=pred_label,
            risk_tier=risk_tier,
            estimated_clv=clv_info["estimated_clv"],
            revenue_at_risk=clv_info["revenue_at_risk"],
            shap_explanation_json=shap_exp,
            is_sample_data=dataset.source_type == "sample",
            prediction_mode="single",
        )
        db.add(pred)
        db.flush()

        created_actions = []
        for item in recs:
            act = RetentionAction(
                prediction_id=pred.id,
                dataset_id=dataset.id,
                external_customer_id=item["external_customer_id"],
                action_title=item["action_title"],
                category=item["category"],
                rationale=item["rationale"],
                expected_impact_pct=item["expected_impact_pct"],
                estimated_saved_revenue=item["estimated_saved_revenue"],
                priority=item["priority"],
                status="Recommended",
            )
            db.add(act)
            created_actions.append(act)
        db.commit()
        db.refresh(pred)
        for act in created_actions:
            db.refresh(act)
        return _serialize_prediction(pred, created_actions)

    return {
        "id": None,
        "dataset_id": dataset.id,
        "model_run_id": model_run.id,
        "external_customer_id": payload.external_customer_id,
        "input_features": payload.features,
        "churn_probability": prob_val,
        "predicted_churn": pred_label,
        "risk_tier": risk_tier,
        "estimated_clv": clv_info["estimated_clv"],
        "revenue_at_risk": clv_info["revenue_at_risk"],
        "shap_explanation": shap_exp,
        "is_sample_data": dataset.source_type == "sample",
        "prediction_mode": "single",
        "retention_actions": recs,
    }


@router.get("/datasets/{dataset_id}")
def list_dataset_predictions(
    dataset_id: int,
    risk_tier: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    query = select(Prediction).where(Prediction.dataset_id == dataset.id)
    if risk_tier and risk_tier != "All":
        query = query.where(Prediction.risk_tier == risk_tier)
    if search:
        query = query.where(Prediction.external_customer_id.ilike(f"%{search.strip()}%"))

    all_matching = db.scalars(query.order_by(Prediction.churn_probability.desc())).all()
    total = len(all_matching)
    page = all_matching[offset : offset + limit]

    return {
        "dataset_id": dataset.id,
        "is_sample_data": dataset.source_type == "sample",
        "total": total,
        "items": [_serialize_prediction(p) for p in page],
    }


@router.get("/datasets/{dataset_id}/retention-actions")
def list_retention_actions(
    dataset_id: int,
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    query = select(RetentionAction).where(RetentionAction.dataset_id == dataset.id)
    if status_filter and status_filter != "All":
        query = query.where(RetentionAction.status == status_filter)
    if priority and priority != "All":
        query = query.where(RetentionAction.priority == priority)

    actions = db.scalars(
        query.order_by(RetentionAction.estimated_saved_revenue.desc()).limit(limit)
    ).all()
    return {
        "dataset_id": dataset.id,
        "is_sample_data": dataset.source_type == "sample",
        "total_estimated_saved_revenue": round(sum(a.estimated_saved_revenue for a in actions), 2),
        "items": [
            {
                "id": a.id,
                "prediction_id": a.prediction_id,
                "external_customer_id": a.external_customer_id,
                "action_title": a.action_title,
                "category": a.category,
                "rationale": a.rationale,
                "expected_impact_pct": a.expected_impact_pct,
                "estimated_saved_revenue": a.estimated_saved_revenue,
                "priority": a.priority,
                "status": a.status,
                "created_at": a.created_at,
            }
            for a in actions
        ],
    }


@router.patch("/retention-actions/{action_id}")
def update_retention_action_status(
    action_id: int,
    payload: UpdateRetentionStatusRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    action = db.get(RetentionAction, action_id)
    if not action:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Retention action not found.")
    get_owned_dataset(action.dataset_id, db, current_user)

    action.status = payload.status
    db.commit()
    db.refresh(action)
    return {
        "id": action.id,
        "status": action.status,
        "action_title": action.action_title,
        "external_customer_id": action.external_customer_id,
    }


@router.get("/{prediction_id}")
def get_prediction_detail(
    prediction_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pred = db.get(Prediction, prediction_id)
    if not pred:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prediction not found.")
    get_owned_dataset(pred.dataset_id, db, current_user)
    return _serialize_prediction(pred)
