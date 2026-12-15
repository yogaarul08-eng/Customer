from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field


class TrainModelsRequest(BaseModel):
    model_names: list[str] | None = None
    calibration_method: str = Field(default="sigmoid", pattern="^(sigmoid|isotonic)$")
    test_size: float = Field(default=0.2, ge=0.1, le=0.4)


class MLModelRunResponse(BaseModel):
    id: int
    dataset_id: int
    model_name: str
    display_name: str
    is_best: bool
    is_calibrated: bool
    calibration_method: str
    feature_names_json: list[str]
    metrics_json: dict[str, Any]
    global_shap_json: list[dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}


class SegmentationRequest(BaseModel):
    n_clusters: int | None = Field(default=None, ge=2, le=8)


class BatchPredictionRequest(BaseModel):
    model_run_id: int | None = None


class SinglePredictionRequest(BaseModel):
    dataset_id: int
    model_run_id: int | None = None
    external_customer_id: str = Field(default="SIM-1001", min_length=1, max_length=120)
    features: dict[str, Any]
    save_record: bool = True


class UpdateRetentionStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(Recommended|In Progress|Completed|Dismissed)$")
