from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    company_name: Mapped[str] = mapped_column(String(150), default="Enterprise Workspace", nullable=False)
    role: Mapped[str] = mapped_column(String(50), default="analyst", nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    datasets: Mapped[list["Dataset"]] = relationship(
        "Dataset", back_populates="owner", cascade="all, delete-orphan"
    )


class Dataset(Base):
    __tablename__ = "datasets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_type: Mapped[str] = mapped_column(String(30), default="uploaded", nullable=False)  # sample | uploaded
    row_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    column_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    target_column: Mapped[str] = mapped_column(String(120), default="churn", nullable=False)
    id_column: Mapped[str | None] = mapped_column(String(120), nullable=True)
    schema_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    profile_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    cleaning_report_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    is_cleaned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    owner: Mapped["User"] = relationship("User", back_populates="datasets")
    records: Mapped[list["CustomerRecord"]] = relationship(
        "CustomerRecord", back_populates="dataset", cascade="all, delete-orphan"
    )
    model_runs: Mapped[list["MLModelRun"]] = relationship(
        "MLModelRun", back_populates="dataset", cascade="all, delete-orphan"
    )
    predictions: Mapped[list["Prediction"]] = relationship(
        "Prediction", back_populates="dataset", cascade="all, delete-orphan"
    )


class CustomerRecord(Base):
    __tablename__ = "customer_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    external_customer_id: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    raw_features_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    cleaned_features_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    actual_churn: Mapped[int | None] = mapped_column(Integer, nullable=True)
    segment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    segment_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    pca_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    pca_y: Mapped[float | None] = mapped_column(Float, nullable=True)

    dataset: Mapped["Dataset"] = relationship("Dataset", back_populates="records")


class MLModelRun(Base):
    __tablename__ = "ml_model_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    model_name: Mapped[str] = mapped_column(String(80), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_best: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_calibrated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    calibration_method: Mapped[str] = mapped_column(String(40), default="sigmoid", nullable=False)
    artifact_path: Mapped[str] = mapped_column(String(500), nullable=False)
    feature_names_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    hyperparameters_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    metrics_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    global_shap_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    reference_stats_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset: Mapped["Dataset"] = relationship("Dataset", back_populates="model_runs")
    predictions: Mapped[list["Prediction"]] = relationship(
        "Prediction", back_populates="model_run", cascade="all, delete-orphan"
    )


class Prediction(Base):
    __tablename__ = "predictions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    model_run_id: Mapped[int] = mapped_column(Integer, ForeignKey("ml_model_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_record_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("customer_records.id", ondelete="SET NULL"), nullable=True)
    external_customer_id: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    input_features_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    churn_probability: Mapped[float] = mapped_column(Float, nullable=False)
    predicted_churn: Mapped[int] = mapped_column(Integer, nullable=False)
    risk_tier: Mapped[str] = mapped_column(String(30), index=True, nullable=False)
    estimated_clv: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    revenue_at_risk: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    shap_explanation_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    is_sample_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    prediction_mode: Mapped[str] = mapped_column(String(30), default="batch", nullable=False)  # batch | single
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset: Mapped["Dataset"] = relationship("Dataset", back_populates="predictions")
    model_run: Mapped["MLModelRun"] = relationship("MLModelRun", back_populates="predictions")
    retention_actions: Mapped[list["RetentionAction"]] = relationship(
        "RetentionAction", back_populates="prediction", cascade="all, delete-orphan"
    )


class RetentionAction(Base):
    __tablename__ = "retention_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    prediction_id: Mapped[int] = mapped_column(Integer, ForeignKey("predictions.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id: Mapped[int] = mapped_column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    external_customer_id: Mapped[str] = mapped_column(String(120), nullable=False)
    action_title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    expected_impact_pct: Mapped[float] = mapped_column(Float, default=15.0, nullable=False)
    estimated_saved_revenue: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    priority: Mapped[str] = mapped_column(String(30), default="High", nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="Recommended", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    prediction: Mapped["Prediction"] = relationship("Prediction", back_populates="retention_actions")
