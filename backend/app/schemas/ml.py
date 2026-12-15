from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field, model_validator


class TrainModelsRequest(BaseModel):
    model_names: list[str] | None = None
    calibration_method: str = Field(default="sigmoid", pattern="^(sigmoid|isotonic)$")
    test_size: float = Field(default=0.2, ge=0.1, le=0.4)
    hyperparameters: dict[str, dict[str, Any]] = Field(default_factory=dict)


class MLModelRunResponse(BaseModel):
    id: int
    dataset_id: int
    model_name: str
    display_name: str
    version: int = 1
    is_active: bool = True
    is_best: bool
    is_calibrated: bool
    calibration_method: str
    feature_names_json: list[str]
    hyperparameters_json: dict[str, Any] = Field(default_factory=dict)
    metrics_json: dict[str, Any]
    global_shap_json: list[dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}


class SegmentationRequest(BaseModel):
    n_clusters: int | None = Field(default=None, ge=2, le=8)


class RiskThresholds(BaseModel):
    critical_min: float = Field(default=0.75, ge=0.4, le=0.98)
    high_min: float = Field(default=0.55, ge=0.2, le=0.90)
    medium_min: float = Field(default=0.35, ge=0.05, le=0.75)

    @model_validator(mode="after")
    def validate_order(self):
        if not (self.medium_min < self.high_min < self.critical_min):
            raise ValueError("Risk thresholds must satisfy: medium_min < high_min < critical_min")
        return self


class BatchPredictionRequest(BaseModel):
    model_run_id: int | None = None
    risk_thresholds: RiskThresholds | None = None


class SinglePredictionRequest(BaseModel):
    dataset_id: int
    model_run_id: int | None = None
    external_customer_id: str = Field(default="SIM-1001", min_length=1, max_length=120)
    features: dict[str, Any]
    save_record: bool = True
    risk_thresholds: RiskThresholds | None = None


class UpdateRetentionStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(Recommended|In Progress|Completed|Dismissed)$")
