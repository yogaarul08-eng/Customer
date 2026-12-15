import csv
import io
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from fpdf import FPDF
import openpyxl
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.database import get_db
from app.ml.monitoring import compute_psi_drift
from app.models.entities import CustomerRecord, MLModelRun, Prediction, RetentionAction, User

router = APIRouter(prefix="/api/reports", tags=["Reports & Exports"])


def _ascii_safe(text: object) -> str:
    """Normalizes Unicode punctuation for built-in PDF Helvetica font."""
    s = str(text if text is not None else "")
    return (
        s.replace("\u2014", "-")
        .replace("\u2013", "-")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .encode("latin-1", "replace")
        .decode("latin-1")
    )


def _gather_report_context(dataset_id: int, db: Session, current_user: User):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    models = db.scalars(
        select(MLModelRun).where(MLModelRun.dataset_id == dataset.id, MLModelRun.is_active.is_(True))
    ).all()
    if not models:
        models = db.scalars(select(MLModelRun).where(MLModelRun.dataset_id == dataset.id)).all()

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
    return dataset, models, predictions, actions, drift


@router.get("/datasets/{dataset_id}/summary")
def get_executive_report(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset, models, predictions, actions, drift = _gather_report_context(dataset_id, db, current_user)

    top_at_risk = [
        {
            "prediction_id": p.id,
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
                "version": m.version,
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


@router.get("/datasets/{dataset_id}/export-excel")
def export_report_excel(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset, models, predictions, actions, drift = _gather_report_context(dataset_id, db, current_user)

    wb = openpyxl.Workbook()
    header_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    def _style_header(ws, cols: list[str]):
        ws.append(cols)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font

    # Sheet 1: Scored Customers
    ws_preds = wb.active
    ws_preds.title = "Scored Customers"
    _style_header(
        ws_preds,
        [
            "Customer ID",
            "Churn Probability",
            "Predicted Churn",
            "Risk Tier",
            "Estimated CLV ($)",
            "Revenue at Risk ($)",
            "Top SHAP Driver",
            "Data Origin",
        ],
    )
    origin_label = "SAMPLE_DATA" if dataset.source_type == "sample" else "LIVE_UPLOADED"
    for p in sorted(predictions, key=lambda x: -x.churn_probability):
        drivers = p.shap_explanation_json.get("top_drivers", []) if p.shap_explanation_json else []
        top_driver = f"{drivers[0]['feature']}={drivers[0]['value']}" if drivers else ""
        ws_preds.append(
            [
                p.external_customer_id,
                p.churn_probability,
                p.predicted_churn,
                p.risk_tier,
                p.estimated_clv,
                p.revenue_at_risk,
                top_driver,
                origin_label,
            ]
        )

    # Sheet 2: Model Comparison
    ws_models = wb.create_sheet("Model Comparison")
    _style_header(
        ws_models,
        ["Model", "Version", "Best", "Calibrated", "ROC-AUC", "PR-AUC", "F1-Score", "Precision", "Recall", "Brier Score"],
    )
    for m in sorted(models, key=lambda x: -x.metrics_json.get("roc_auc", 0.0)):
        mt = m.metrics_json
        ws_models.append(
            [
                m.display_name,
                m.version,
                "Yes" if m.is_best else "No",
                m.calibration_method,
                mt.get("roc_auc"),
                mt.get("pr_auc"),
                mt.get("f1_score"),
                mt.get("precision"),
                mt.get("recall"),
                mt.get("brier_score"),
            ]
        )

    # Sheet 3: Dataset Analysis & Drift
    ws_ds = wb.create_sheet("Dataset & Drift")
    _style_header(ws_ds, ["Metric / Feature", "Value / PSI", "Details / Status"])
    ws_ds.append(["Dataset Name", dataset.name, origin_label])
    ws_ds.append(["Rows x Columns", f"{dataset.row_count} x {dataset.column_count}", f"Cleaned: {dataset.is_cleaned}"])
    ws_ds.append(["Completeness %", dataset.profile_json.get("completeness_pct"), f"Target: {dataset.target_column}"])
    ws_ds.append(["Drift Overall Status", drift.get("overall_status"), f"Mean PSI: {drift.get('mean_psi')}"])
    for f in drift.get("features", []):
        ws_ds.append([f"PSI: {f['feature']}", f["psi"], f"{f['status']} (train={f['train_mean']}, curr={f['current_mean']})"])

    # Sheet 4: Retention Actions
    ws_act = wb.create_sheet("Retention Playbooks")
    _style_header(
        ws_act,
        ["Customer ID", "Action Title", "Category", "Priority", "Status", "Expected Impact %", "Est. Saved Revenue ($)"],
    )
    for a in actions:
        ws_act.append(
            [
                a.external_customer_id,
                a.action_title,
                a.category,
                a.priority,
                a.status,
                a.expected_impact_pct,
                a.estimated_saved_revenue,
            ]
        )

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"customer360_report_dataset_{dataset.id}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/datasets/{dataset_id}/export-pdf")
def export_executive_pdf(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset, models, predictions, actions, drift = _gather_report_context(dataset_id, db, current_user)

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, _ascii_safe(f"Customer360 AI Executive Report - {dataset.name}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    origin_txt = "SAMPLE TEST DATASET" if dataset.source_type == "sample" else "LIVE UPLOADED DATASET"
    pdf.cell(
        0,
        6,
        _ascii_safe(f"Origin: {origin_txt} | Rows: {dataset.row_count} | Columns: {dataset.column_count} | Cleaned: {dataset.is_cleaned}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(4)

    # Prediction KPIs
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "1. Churn & Revenue Exposure Summary", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    total_clv = round(sum(p.estimated_clv for p in predictions), 2)
    total_rar = round(sum(p.revenue_at_risk for p in predictions), 2)
    total_saved = round(sum(a.estimated_saved_revenue for a in actions), 2)
    churners = sum(p.predicted_churn for p in predictions)
    pdf.cell(0, 6, f"Scored Customers: {len(predictions)} | Predicted Churners: {churners}", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(0, 6, f"Projected 36-Mo CLV: ${total_clv:,.2f} | Revenue at Risk: ${total_rar:,.2f}", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(0, 6, f"Estimated Retention Recovery Potential: ${total_saved:,.2f}", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Model Leaderboard
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "2. Model Evaluation Leaderboard (Held-Out Test)", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    if models:
        for m in sorted(models, key=lambda x: -x.metrics_json.get("roc_auc", 0.0)):
            mt = m.metrics_json
            best_tag = " [BEST]" if m.is_best else ""
            line = (
                f"- {m.display_name} (v{m.version}){best_tag}: "
                f"ROC-AUC={mt.get('roc_auc', 0):.4f}, F1={mt.get('f1_score', 0):.4f}, "
                f"Precision={mt.get('precision', 0):.4f}, Recall={mt.get('recall', 0):.4f}, "
                f"Brier={mt.get('brier_score', 0):.4f}"
            )
            pdf.cell(0, 5.5, _ascii_safe(line), new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.cell(0, 6, "No trained models available for this dataset.", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Top At-Risk Customers
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "3. Top 12 At-Risk Accounts (By Revenue at Risk)", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    if predictions:
        for p in predictions[:12]:
            drivers = p.shap_explanation_json.get("top_drivers", []) if p.shap_explanation_json else []
            drv = f"{drivers[0]['feature']}={drivers[0]['value']}" if drivers else "N/A"
            line = (
                f"- {p.external_customer_id} | {p.risk_tier} | Prob: {p.churn_probability * 100:.1f}% | "
                f"CLV: ${p.estimated_clv:,.0f} | Risk: ${p.revenue_at_risk:,.0f} | Driver: {drv}"
            )
            pdf.cell(0, 5.5, _ascii_safe(line), new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.cell(0, 6, "No scored customers available.", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Drift Monitoring
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "4. Drift Monitoring (Population Stability Index)", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    pdf.cell(
        0,
        6,
        _ascii_safe(f"Overall Status: {drift.get('overall_status')} | Mean PSI: {drift.get('mean_psi', 0)}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    for f in drift.get("features", [])[:8]:
        pdf.cell(
            0,
            5.5,
            _ascii_safe(f"- {f['feature']}: PSI={f['psi']} ({f['status']}) | train_mean={f['train_mean']} vs current={f['current_mean']}"),
            new_x="LMARGIN",
            new_y="NEXT",
        )

    pdf_bytes = bytes(pdf.output())
    filename = f"customer360_executive_report_{dataset.id}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/datasets/{dataset_id}/customers/{prediction_id}/pdf")
def export_customer_pdf(
    dataset_id: int,
    prediction_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    pred = db.get(Prediction, prediction_id)
    if not pred or pred.dataset_id != dataset.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prediction record not found.")

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 15)
    pdf.cell(0, 10, _ascii_safe(f"Customer360 AI - Customer Risk Brief: {pred.external_customer_id}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(
        0,
        6,
        _ascii_safe(f"Dataset: {dataset.name} ({'SAMPLE DATA' if dataset.source_type == 'sample' else 'LIVE DATA'})"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(3)

    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Prediction & Financial Summary", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Calibrated Churn Probability: {pred.churn_probability * 100:.2f}% | Risk Tier: {pred.risk_tier}", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(0, 6, f"Estimated 36-Month CLV: ${pred.estimated_clv:,.2f} | Revenue at Risk: ${pred.revenue_at_risk:,.2f}", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "SHAP Explainability Breakdown", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9.5)
    summary = (pred.shap_explanation_json or {}).get("summary", "No SHAP explanation available.")
    pdf.multi_cell(0, 5.5, _ascii_safe(summary))
    pdf.ln(2)
    for d in (pred.shap_explanation_json or {}).get("top_drivers", []):
        sign = "+" if d["shap_value"] >= 0 else ""
        pdf.cell(
            0,
            5.5,
            _ascii_safe(f"- {d['feature']} = {d['value']}: SHAP {sign}{d['shap_value']:.4f} ({d['direction']})"),
            new_x="LMARGIN",
            new_y="NEXT",
        )
    pdf.ln(3)

    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Recommended Retention Actions", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9.5)
    if pred.retention_actions:
        for a in pred.retention_actions:
            pdf.set_font("Helvetica", "B", 9.5)
            pdf.cell(
                0,
                5.5,
                _ascii_safe(f"- [{a.priority}] {a.action_title} (Est. Saved: ${a.estimated_saved_revenue:,.2f})"),
                new_x="LMARGIN",
                new_y="NEXT",
            )
            pdf.set_font("Helvetica", "", 9)
            pdf.multi_cell(0, 5, _ascii_safe(f"  {a.rationale}"))
    else:
        pdf.cell(0, 6, "No retention actions logged.", new_x="LMARGIN", new_y="NEXT")

    pdf_bytes = bytes(pdf.output())
    filename = f"customer360_customer_{pred.external_customer_id}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
