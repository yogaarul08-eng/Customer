from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field


class CleanDatasetRequest(BaseModel):
    numeric_impute: str = Field(default="median", pattern="^(median|mean|drop)$")
    categorical_impute: str = Field(default="mode", pattern="^(mode|unknown|drop)$")
    drop_duplicates: bool = True
    cap_outliers: bool = True


class DatasetSummaryResponse(BaseModel):
    id: int
    name: str
    filename: str
    source_type: str
    row_count: int
    column_count: int
    target_column: str
    id_column: str | None
    is_cleaned: bool
    schema_json: dict[str, Any]
    profile_json: dict[str, Any]
    cleaning_report_json: dict[str, Any]
    created_at: datetime

    model_config = {"from_attributes": True}


class LoadSampleRequest(BaseModel):
    sample_key: str = Field(default="telco", pattern="^(telco|saas)$")


class UpdateDatasetSchemaRequest(BaseModel):
    target_column: str = Field(..., min_length=1, max_length=120)
    id_column: str | None = Field(default=None, max_length=120)
    excluded_features: list[str] = Field(default_factory=list)
