from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.config import get_settings
from app.core.database import get_db
from app.ml.monitoring import compute_psi_drift
from app.ml.segmentation import run_customer_segmentation
from app.ml.trainer import train_and_evaluate_models
from app.models.entities import CustomerRecord, MLModelRun, Prediction, User
from app.schemas.ml import MLModelRunResponse, SegmentationRequest, TrainModelsRequest

router = APIRouter(prefix="/api/ml", tags=["Machine Learning & Segmentation"])


def _get_dataset_records_dicts(db: Session, dataset_id: int, prefer_cleaned: bool = True) -> tuple[list[CustomerRecord], list[dict]]:
    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset_id)
        .order_by(CustomerRecord.id.asc())
    ).all()
    if not records:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dataset has no customer records.")
    dicts = [
        (r.cleaned_features_json if (prefer_cleaned and r.cleaned_features_json) else r.raw_features_json)
        for r in records
    ]
    return list(records), dicts


@router.post("/datasets/{dataset_id}/train", response_model=list[MLModelRunResponse])
def train_models_endpoint(
    dataset_id: int,
    payload: TrainModelsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    _, raw_dicts = _get_dataset_records_dicts(db, dataset.id, prefer_cleaned=False)

    settings = get_settings()
    current_max_ver = db.scalar(
        select(func.max(MLModelRun.version)).where(MLModelRun.dataset_id == dataset.id)
    ) or 0
    next_version = int(current_max_ver) + 1
    excluded_features = dataset.schema_json.get("excluded_features", [])

    try:
        results = train_and_evaluate_models(
            records=raw_dicts,
            target_column=dataset.target_column,
            id_column=dataset.id_column,
            artifacts_dir=settings.artifacts_path,
            dataset_id=dataset.id,
            model_names=payload.model_names,
            calibration_method=payload.calibration_method,
            test_size=payload.test_size,
            excluded_features=excluded_features,
            hyperparameters=payload.hyperparameters,
            version=next_version,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    # Archive previous versions instead of deleting history so monitoring tracks model lineage
    db.query(MLModelRun).filter(MLModelRun.dataset_id == dataset.id).update(
        {"is_active": False, "is_best": False}
    )
    db.flush()

    runs: list[MLModelRun] = []
    for res in results:
        run = MLModelRun(
            dataset_id=dataset.id,
            model_name=res["model_name"],
            display_name=res["display_name"],
            version=next_version,
            is_active=True,
            is_best=res["is_best"],
            is_calibrated=res["is_calibrated"],
            calibration_method=res["calibration_method"],
            artifact_path=res["artifact_path"],
            feature_names_json=res["feature_names"],
            hyperparameters_json=res["hyperparameters"],
            metrics_json=res["metrics"],
            global_shap_json=res["global_shap"],
            reference_stats_json=res["reference_stats"],
        )
        db.add(run)
        runs.append(run)

    db.commit()
    for r in runs:
        db.refresh(r)

    runs.sort(key=lambda r: (not r.is_best, -r.metrics_json.get("roc_auc", 0.0)))
    return [MLModelRunResponse.model_validate(r) for r in runs]


@router.get("/datasets/{dataset_id}/models", response_model=list[MLModelRunResponse])
def list_dataset_models(
    dataset_id: int,
    include_history: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    query = select(MLModelRun).where(MLModelRun.dataset_id == dataset.id)
    if not include_history:
        query = query.where(MLModelRun.is_active.is_(True))
    runs = db.scalars(
        query.order_by(MLModelRun.version.desc(), MLModelRun.is_best.desc(), MLModelRun.id.asc())
    ).all()
    return [MLModelRunResponse.model_validate(r) for r in runs]


@router.post("/datasets/{dataset_id}/segment")
def segment_customers_endpoint(
    dataset_id: int,
    payload: SegmentationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records, data_dicts = _get_dataset_records_dicts(db, dataset.id, prefer_cleaned=True)

    try:
        seg_result = run_customer_segmentation(
            records=data_dicts,
            target_column=dataset.target_column,
            id_column=dataset.id_column,
            n_clusters=payload.n_clusters,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    scatter_points = []
    for rec, assign in zip(records, seg_result["assignments"]):
        rec.segment_id = assign["segment_id"]
        rec.segment_label = assign["segment_label"]
        rec.pca_x = assign["pca_x"]
        rec.pca_y = assign["pca_y"]
        scatter_points.append(
            {
                "external_customer_id": rec.external_customer_id,
                "segment_id": assign["segment_id"],
                "segment_label": assign["segment_label"],
                "pca_x": assign["pca_x"],
                "pca_y": assign["pca_y"],
                "actual_churn": rec.actual_churn,
            }
        )

    db.commit()
    return {
        "dataset_id": dataset.id,
        "is_sample_data": dataset.source_type == "sample",
        "n_clusters": seg_result["n_clusters"],
        "silhouette_score": seg_result["silhouette_score"],
        "explained_variance_2d": seg_result["explained_variance_2d"],
        "features_used": seg_result["features_used"],
        "profiles": seg_result["profiles"],
        "scatter_points": scatter_points[:600],
    }


@router.get("/datasets/{dataset_id}/segments")
def get_dataset_segments(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset.id)
        .order_by(CustomerRecord.id.asc())
    ).all()

    segmented = [r for r in records if r.segment_id is not None]
    if not segmented:
        return {
            "dataset_id": dataset.id,
            "has_segments": False,
            "is_sample_data": dataset.source_type == "sample",
            "profiles": [],
            "scatter_points": [],
        }

    grouped: dict[int, list[CustomerRecord]] = {}
    for r in segmented:
        grouped.setdefault(int(r.segment_id), []).append(r)

    num_cols = dataset.schema_json.get("numeric_features", [])
    profiles = []
    for sid, items in sorted(grouped.items()):
        churn_vals = [x.actual_churn for x in items if x.actual_churn is not None]
        churn_rate = round(sum(churn_vals) / max(len(churn_vals), 1), 4) if churn_vals else 0.0
        means = {}
        for col in num_cols:
            vals = []
            for x in items:
                raw = (x.cleaned_features_json or x.raw_features_json).get(col)
                if raw is not None:
                    try:
                        vals.append(float(raw))
                    except (TypeError, ValueError):
                        pass
            if vals:
                means[col] = round(sum(vals) / len(vals), 2)

        profiles.append(
            {
                "segment_id": sid,
                "segment_label": items[0].segment_label or f"Segment {sid}",
                "customer_count": len(items),
                "share_pct": round((len(items) / max(len(segmented), 1)) * 100, 1),
                "churn_rate": churn_rate,
                "feature_means": means,
            }
        )

    scatter_points = [
        {
            "external_customer_id": r.external_customer_id,
            "segment_id": r.segment_id,
            "segment_label": r.segment_label,
            "pca_x": r.pca_x,
            "pca_y": r.pca_y,
            "actual_churn": r.actual_churn,
        }
        for r in segmented[:600]
    ]
    return {
        "dataset_id": dataset.id,
        "has_segments": True,
        "is_sample_data": dataset.source_type == "sample",
        "n_clusters": len(profiles),
        "profiles": profiles,
        "scatter_points": scatter_points,
    }


@router.get("/datasets/{dataset_id}/drift")
def get_drift_monitoring(
    dataset_id: int,
    compare_dataset_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    base_dataset = get_owned_dataset(dataset_id, db, current_user)
    best_model = db.scalar(
        select(MLModelRun)
        .where(
            MLModelRun.dataset_id == base_dataset.id,
            MLModelRun.is_active.is_(True),
            MLModelRun.is_best.is_(True),
        )
    )
    if not best_model:
        best_model = db.scalar(
            select(MLModelRun)
            .where(MLModelRun.dataset_id == base_dataset.id)
            .order_by(MLModelRun.version.desc(), MLModelRun.is_best.desc())
        )
    if not best_model:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No trained model found for this dataset. Train models first.",
        )

    target_ds = get_owned_dataset(compare_dataset_id, db, current_user) if compare_dataset_id else base_dataset
    _, target_dicts = _get_dataset_records_dicts(db, target_ds.id, prefer_cleaned=True)

    drift = compute_psi_drift(best_model.reference_stats_json, target_dicts)
    return {
        "reference_dataset_id": base_dataset.id,
        "compared_dataset_id": target_ds.id,
        "compared_dataset_name": target_ds.name,
        "model_name": best_model.display_name,
        **drift,
    }


@router.get("/datasets/{dataset_id}/monitoring")
def get_model_monitoring_summary(
    dataset_id: int,
    compare_dataset_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    all_runs = db.scalars(
        select(MLModelRun)
        .where(MLModelRun.dataset_id == dataset.id)
        .order_by(MLModelRun.version.desc(), MLModelRun.is_best.desc(), MLModelRun.id.asc())
    ).all()
    preds = db.scalars(
        select(Prediction).where(Prediction.dataset_id == dataset.id)
    ).all()

    active_best = next((r for r in all_runs if r.is_active and r.is_best), all_runs[0] if all_runs else None)
    target_ds = get_owned_dataset(compare_dataset_id, db, current_user) if compare_dataset_id else dataset
    _, target_dicts = _get_dataset_records_dicts(db, target_ds.id, prefer_cleaned=True)

    drift = (
        compute_psi_drift(active_best.reference_stats_json, target_dicts)
        if active_best
        else {"overall_status": "No Model Trained", "mean_psi": 0.0, "features": []}
    )

    retraining_status = "Up to Date"
    if not all_runs:
        retraining_status = "Initial Training Required"
    elif drift.get("overall_status") == "Significant Drift":
        retraining_status = "Retraining Recommended (Feature Drift >= 0.25)"
    elif drift.get("overall_status") == "Moderate Shift":
        retraining_status = "Monitor Closely (Moderate Feature Shift)"

    preds_by_run: dict[int, int] = {}
    for p in preds:
        preds_by_run[p.model_run_id] = preds_by_run.get(p.model_run_id, 0) + 1

    return {
        "dataset_id": dataset.id,
        "retraining_status": retraining_status,
        "total_predictions_logged": len(preds),
        "live_outcome_metrics_status": {
            "available": False,
            "reason": "Post-deployment actual churn outcomes have not been ingested yet; live production precision/recall/calibration drift cannot be measured until confirmed outcomes are recorded.",
        },
        "drift": {
            "compared_dataset_id": target_ds.id,
            "compared_dataset_name": target_ds.name,
            **drift,
        },
        "model_versions": [
            {
                "id": r.id,
                "version": r.version,
                "model_name": r.model_name,
                "display_name": r.display_name,
                "is_active": r.is_active,
                "is_best": r.is_best,
                "calibration_method": r.calibration_method,
                "roc_auc": r.metrics_json.get("roc_auc"),
                "f1_score": r.metrics_json.get("f1_score"),
                "precision": r.metrics_json.get("precision"),
                "recall": r.metrics_json.get("recall"),
                "brier_score": r.metrics_json.get("brier_score"),
                "predictions_served": preds_by_run.get(r.id, 0),
                "hyperparameters": r.hyperparameters_json,
                "trained_at": r.created_at,
            }
            for r in all_runs
        ],
    }
