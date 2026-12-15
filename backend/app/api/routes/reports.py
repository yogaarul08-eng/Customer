import csv
import io
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.database import get_db
from app.ml.monitoring import compute_psi_drift
from app.models.entities import CustomerRecord, MLModelRun, Prediction, RetentionAction, User

router = APIRouter(prefix="/api/reports", tags=["Reports & Exports"])


@router.get("/datasets/{dataset_id}/summary")
def get_executive_report(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    models = db.scalars(
        select(MLModelRun).where(MLModelRun.dataset_id == dataset.id)
    ).all()
    predictions = db.scalars(
        select(Prediction)
        .where(Prediction.dataset_id == dataset.id)
        .order_by(Prediction.revenue_at_risk.desc())
    ).all()
    actions = db.scalars(
        select(RetentionAction).where(RetentionAction.dataset_id == dataset.id)
    ).all()
    records = db.scalars(
        select(CustomerRecord).where(CustomerRecord.dataset_id == dataset.id)
    ).all()

    best_model = next((m for m in models if m.is_best), models[0] if models else None)
    drift = (
        compute_psi_drift(
            best_model.reference_stats_json,
            [(r.cleaned_features_json or r.raw_features_json) for r in records],
        )
        if best_model
        else {"overall_status": "No Model Trained", "mean_psi": 0.0, "features": []}
    )

    top_at_risk = [
        {
            "external_customer_id": p.external_customer_id,
            "churn_probability": p.churn_probability,
            "risk_tier": p.risk_tier,
            "estimated_clv": p.estimated_clv,
            "revenue_at_risk": p.revenue_at_risk,
            "top_driver": (
                p.shap_explanation_json.get("top_drivers", [{}])[0].get("feature")
                if p.shap_explanation_json
                else None
            ),
        }
        for p in predictions[:15]
    ]

    action_status_counts: dict[str, int] = {}
    for a in actions:
        action_status_counts[a.status] = action_status_counts.get(a.status, 0) + 1

    return {
        "report_title": f"Customer360 AI Executive Churn Report — {dataset.name}",
        "dataset_id": dataset.id,
        "source_type": dataset.source_type,
        "is_sample_data": dataset.source_type == "sample",
        "data_quality": {
            "row_count": dataset.row_count,
            "column_count": dataset.column_count,
            "is_cleaned": dataset.is_cleaned,
            "completeness_pct": dataset.profile_json.get("completeness_pct"),
            "cleaning_report": dataset.cleaning_report_json,
        },
        "model_leaderboard": [
            {
                "model_name": m.display_name,
                "is_best": m.is_best,
                "is_calibrated": m.is_calibrated,
                "roc_auc": m.metrics_json.get("roc_auc"),
                "precision": m.metrics_json.get("precision"),
                "recall": m.metrics_json.get("recall"),
                "f1_score": m.metrics_json.get("f1_score"),
                "brier_score": m.metrics_json.get("brier_score"),
            }
            for m in sorted(models, key=lambda x: -x.metrics_json.get("roc_auc", 0.0))
        ],
        "prediction_kpis": {
            "total_scored": len(predictions),
            "predicted_churners": sum(p.predicted_churn for p in predictions),
            "total_estimated_clv": round(sum(p.estimated_clv for p in predictions), 2),
            "total_revenue_at_risk": round(sum(p.revenue_at_risk for p in predictions), 2),
            "potential_saved_revenue": round(sum(a.estimated_saved_revenue for a in actions), 2),
            "action_status_counts": action_status_counts,
        },
        "top_at_risk_customers": top_at_risk,
        "drift_monitoring": drift,
    }


@router.get("/datasets/{dataset_id}/export-csv")
def export_predictions_csv(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    predictions = db.scalars(
        select(Prediction)
        .where(Prediction.dataset_id == dataset.id)
        .order_by(Prediction.churn_probability.desc())
    ).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "external_customer_id",
            "churn_probability",
            "predicted_churn",
            "risk_tier",
            "estimated_clv",
            "revenue_at_risk",
            "top_churn_driver",
            "recommended_action",
            "data_origin",
        ]
    )

    origin_label = "SAMPLE_DATA" if dataset.source_type == "sample" else "LIVE_UPLOADED"
    for p in predictions:
        top_drivers = p.shap_explanation_json.get("top_drivers", []) if p.shap_explanation_json else []
        top_driver = f"{top_drivers[0]['feature']}={top_drivers[0]['value']}" if top_drivers else ""
        first_action = p.retention_actions[0].action_title if p.retention_actions else ""
        writer.writerow(
            [
                p.external_customer_id,
                p.churn_probability,
                p.predicted_churn,
                p.risk_tier,
                p.estimated_clv,
                p.revenue_at_risk,
                top_driver,
                first_action,
                origin_label,
            ]
        )

    output.seek(0)
    filename = f"customer360_predictions_dataset_{dataset.id}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
