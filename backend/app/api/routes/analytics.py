from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.database import get_db
from app.models.entities import CustomerRecord, MLModelRun, Prediction, RetentionAction, User

router = APIRouter(prefix="/api/analytics", tags=["Business Analytics"])


@router.get("/datasets/{dataset_id}/dashboard")
def get_dashboard_analytics(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records = db.scalars(
        select(CustomerRecord).where(CustomerRecord.dataset_id == dataset.id)
    ).all()
    models = db.scalars(
        select(MLModelRun).where(MLModelRun.dataset_id == dataset.id)
    ).all()
    predictions = db.scalars(
        select(Prediction).where(Prediction.dataset_id == dataset.id)
    ).all()
    actions = db.scalars(
        select(RetentionAction).where(RetentionAction.dataset_id == dataset.id)
    ).all()

    best_model = next((m for m in models if m.is_best), models[0] if models else None)

    churn_vals = [r.actual_churn for r in records if r.actual_churn is not None]
    historical_churn_rate = round(sum(churn_vals) / max(len(churn_vals), 1), 4) if churn_vals else None

    # Prediction aggregates (distinct from historical ground truth)
    risk_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    risk_revenue = {"Critical": 0.0, "High": 0.0, "Medium": 0.0, "Low": 0.0}
    for p in predictions:
        risk_counts[p.risk_tier] = risk_counts.get(p.risk_tier, 0) + 1
        risk_revenue[p.risk_tier] = round(risk_revenue.get(p.risk_tier, 0.0) + p.revenue_at_risk, 2)

    total_scored = len(predictions)
    predicted_churn_count = sum(p.predicted_churn for p in predictions)
    avg_prob = round(sum(p.churn_probability for p in predictions) / max(total_scored, 1), 4) if total_scored else None
    total_clv = round(sum(p.estimated_clv for p in predictions), 2) if total_scored else 0.0
    total_rar = round(sum(p.revenue_at_risk for p in predictions), 2) if total_scored else 0.0
    potential_saved = round(sum(a.estimated_saved_revenue for a in actions), 2) if actions else 0.0

    # Categorical cohort breakdowns using actual dataset values
    cat_cols = dataset.schema_json.get("categorical_features", [])[:3]
    categorical_breakdowns = {}
    pred_by_rec_id = {p.customer_record_id: p for p in predictions if p.customer_record_id is not None}

    for col in cat_cols:
        groups: dict[str, dict] = defaultdict(
            lambda: {"count": 0, "actual_churns": 0, "pred_probs": [], "revenue_at_risk": 0.0}
        )
        for r in records:
            feats = r.cleaned_features_json or r.raw_features_json
            val = str(feats.get(col) if feats.get(col) is not None else "Missing")
            g = groups[val]
            g["count"] += 1
            if r.actual_churn == 1:
                g["actual_churns"] += 1
            p = pred_by_rec_id.get(r.id)
            if p:
                g["pred_probs"].append(p.churn_probability)
                g["revenue_at_risk"] += p.revenue_at_risk

        categorical_breakdowns[col] = [
            {
                "category": k,
                "customer_count": v["count"],
                "historical_churn_rate": round(v["actual_churns"] / max(v["count"], 1), 4),
                "avg_predicted_prob": round(sum(v["pred_probs"]) / len(v["pred_probs"]), 4)
                if v["pred_probs"]
                else None,
                "revenue_at_risk": round(v["revenue_at_risk"], 2),
            }
            for k, v in sorted(groups.items(), key=lambda kv: -kv[1]["count"])[:8]
        ]

    # Tenure cohort breakdown if tenure column exists
    num_cols = dataset.schema_json.get("numeric_features", [])
    tenure_col = next((c for c in num_cols if "tenure" in c.lower()), None)
    tenure_cohorts = []
    if tenure_col:
        buckets = [
            ("0–6 mo", 0, 6),
            ("7–12 mo", 7, 12),
            ("13–24 mo", 13, 24),
            ("25–48 mo", 25, 48),
            ("49+ mo", 49, 10000),
        ]
        bucket_map = {
            label: {"count": 0, "actual_churns": 0, "pred_probs": []}
            for label, _, _ in buckets
        }
        for r in records:
            feats = r.cleaned_features_json or r.raw_features_json
            t_raw = feats.get(tenure_col)
            try:
                t_val = float(t_raw)
            except (TypeError, ValueError):
                continue
            for label, lo, hi in buckets:
                if lo <= t_val <= hi:
                    bucket_map[label]["count"] += 1
                    if r.actual_churn == 1:
                        bucket_map[label]["actual_churns"] += 1
                    p = pred_by_rec_id.get(r.id)
                    if p:
                        bucket_map[label]["pred_probs"].append(p.churn_probability)
                    break

        for label, _, _ in buckets:
            b = bucket_map[label]
            tenure_cohorts.append(
                {
                    "cohort": label,
                    "customer_count": b["count"],
                    "historical_churn_rate": round(b["actual_churns"] / max(b["count"], 1), 4)
                    if b["count"]
                    else 0.0,
                    "avg_predicted_prob": round(sum(b["pred_probs"]) / len(b["pred_probs"]), 4)
                    if b["pred_probs"]
                    else None,
                }
            )

    # Probability histogram bins (only when predictions exist)
    prob_histogram = []
    if predictions:
        bins = [(i / 10, (i + 1) / 10) for i in range(10)]
        for lo, hi in bins:
            cnt = sum(
                1
                for p in predictions
                if (lo <= p.churn_probability < hi) or (hi == 1.0 and p.churn_probability == 1.0)
            )
            prob_histogram.append({"range": f"{int(lo*100)}-{int(hi*100)}%", "count": cnt})

    return {
        "dataset_id": dataset.id,
        "dataset_name": dataset.name,
        "source_type": dataset.source_type,
        "is_sample_data": dataset.source_type == "sample",
        "dataset_overview": {
            "row_count": dataset.row_count,
            "column_count": dataset.column_count,
            "is_cleaned": dataset.is_cleaned,
            "completeness_pct": dataset.profile_json.get("completeness_pct", 100.0),
            "historical_churn_rate": historical_churn_rate,
            "historical_churned_count": sum(1 for v in churn_vals if v == 1),
        },
        "model_status": {
            "has_trained_models": len(models) > 0,
            "models_count": len(models),
            "best_model_name": best_model.display_name if best_model else None,
            "best_roc_auc": best_model.metrics_json.get("roc_auc") if best_model else None,
            "best_f1": best_model.metrics_json.get("f1_score") if best_model else None,
            "is_calibrated": best_model.is_calibrated if best_model else False,
            "global_shap": best_model.global_shap_json[:10] if best_model else [],
        },
        "prediction_summary": {
            "has_predictions": total_scored > 0,
            "total_scored": total_scored,
            "predicted_churn_count": predicted_churn_count,
            "predicted_churn_rate": round(predicted_churn_count / max(total_scored, 1), 4)
            if total_scored
            else None,
            "avg_churn_probability": avg_prob,
            "total_estimated_clv": total_clv,
            "total_revenue_at_risk": total_rar,
            "retention_potential_saved_revenue": potential_saved,
            "risk_distribution": risk_counts,
            "risk_revenue_at_risk": risk_revenue,
            "probability_histogram": prob_histogram,
        },
        "categorical_breakdowns": categorical_breakdowns,
        "tenure_cohorts": tenure_cohorts,
    }
