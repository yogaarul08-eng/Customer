import math
from pathlib import Path
import pandas as pd
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_dataset
from app.core.config import get_settings
from app.core.database import get_db
from app.ml.preprocessing import (
    clean_dataframe,
    coerce_numeric_columns,
    detect_schema,
    load_dataframe_from_bytes,
    normalize_target_series,
    profile_dataframe,
)
from app.models.entities import CustomerRecord, Dataset, User
from app.schemas.dataset import (
    CleanDatasetRequest,
    DatasetSummaryResponse,
    LoadSampleRequest,
    UpdateDatasetSchemaRequest,
)

router = APIRouter(prefix="/api/datasets", tags=["Datasets & Preprocessing"])


def _sanitize_json_value(v):
    if hasattr(v, "item"):
        v = v.item()
    if v is None:
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if pd.isna(v):
        return None
    return v


def _df_records_to_json_safe(df: pd.DataFrame) -> list[dict]:
    records = df.to_dict(orient="records")
    return [
        {k: _sanitize_json_value(v) for k, v in row.items()}
        for row in records
    ]


def _persist_dataset(
    db: Session,
    owner: User,
    name: str,
    filename: str,
    source_type: str,
    df: pd.DataFrame,
    target_column: str | None = None,
    id_column: str | None = None,
) -> Dataset:
    schema = detect_schema(df, requested_target=target_column, requested_id=id_column)
    t_col = schema["target_column"]
    i_col = schema["id_column"]

    df_coerced, _ = coerce_numeric_columns(df, exclude_cols={c for c in [t_col, i_col] if c})
    profile = profile_dataframe(df_coerced, target_col=t_col, id_col=i_col)

    if profile["churned_count"] == 0 or profile["retained_count"] == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target churn column must contain both positive (1/Yes) and negative (0/No) classes.",
        )

    dataset = Dataset(
        owner_id=owner.id,
        name=name,
        filename=filename,
        source_type=source_type,
        row_count=len(df_coerced),
        column_count=len(df_coerced.columns),
        target_column=t_col,
        id_column=i_col,
        schema_json=schema,
        profile_json=profile,
        cleaning_report_json={},
        is_cleaned=False,
    )
    db.add(dataset)
    db.flush()

    norm_target = normalize_target_series(df_coerced[t_col])
    raw_rows = _df_records_to_json_safe(df_coerced)
    customer_objs: list[CustomerRecord] = []
    for idx, row in enumerate(raw_rows):
        ext_id = str(row.get(i_col)) if i_col and row.get(i_col) is not None else f"ROW-{idx + 1}"
        t_val = norm_target.iloc[idx]
        actual_churn = int(t_val) if pd.notna(t_val) else None
        customer_objs.append(
            CustomerRecord(
                dataset_id=dataset.id,
                external_customer_id=ext_id,
                raw_features_json=row,
                cleaned_features_json={},
                actual_churn=actual_churn,
            )
        )

    db.bulk_save_objects(customer_objs)
    db.commit()
    db.refresh(dataset)
    return dataset


@router.get("", response_model=list[DatasetSummaryResponse])
def list_datasets(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = db.scalars(
        select(Dataset)
        .where(Dataset.owner_id == current_user.id)
        .order_by(Dataset.created_at.desc())
    ).all()
    return [DatasetSummaryResponse.model_validate(r) for r in rows]


@router.post("/upload", response_model=DatasetSummaryResponse, status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
    target_column: str | None = Form(default=None),
    id_column: str | None = Form(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    settings = get_settings()
    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Uploaded file exceeds maximum allowed size of {settings.MAX_UPLOAD_MB} MB.",
        )
    try:
        df = load_dataframe_from_bytes(file.filename or "upload.csv", content)
        dataset_name = (name or Path(file.filename or "Uploaded Dataset").stem).strip()
        return DatasetSummaryResponse.model_validate(
            _persist_dataset(
                db=db,
                owner=current_user,
                name=dataset_name,
                filename=file.filename or "upload.csv",
                source_type="uploaded",
                df=df,
                target_column=target_column,
                id_column=id_column,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/load-sample", response_model=DatasetSummaryResponse, status_code=status.HTTP_201_CREATED)
def load_sample_dataset(
    payload: LoadSampleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    settings = get_settings()
    sample_dir = settings.sample_data_path
    if not sample_dir.exists():
        # Check backend/sample_data (isolated service deploy) then repo-root sample_data
        backend_sample = Path(__file__).resolve().parents[3] / "sample_data"
        repo_sample = Path(__file__).resolve().parents[4] / "sample_data"
        sample_dir = backend_sample if backend_sample.exists() else repo_sample

    if payload.sample_key == "telco":
        file_path = sample_dir / "telco_churn_sample.csv"
        display_name = "Sample Telco Subscription Churn (800 Customers)"
    else:
        file_path = sample_dir / "saas_b2b_churn_sample.xlsx"
        display_name = "Sample B2B SaaS Accounts (500 Accounts)"

    if not file_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Sample dataset file not found at {file_path}",
        )

    df = load_dataframe_from_bytes(file_path.name, file_path.read_bytes())
    dataset = _persist_dataset(
        db=db,
        owner=current_user,
        name=display_name,
        filename=file_path.name,
        source_type="sample",
        df=df,
    )
    return DatasetSummaryResponse.model_validate(dataset)


@router.get("/{dataset_id}", response_model=DatasetSummaryResponse)
def get_dataset(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    return DatasetSummaryResponse.model_validate(dataset)


@router.get("/{dataset_id}/preview")
def preview_dataset(
    dataset_id: int,
    limit: int = Query(default=25, ge=1, le=200),
    cleaned: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset.id)
        .order_by(CustomerRecord.id.asc())
        .limit(limit)
    ).all()

    rows = []
    for rec in records:
        raw_dict = rec.cleaned_features_json if (cleaned and rec.cleaned_features_json) else rec.raw_features_json
        data = {k: _sanitize_json_value(v) for k, v in raw_dict.items()}
        rows.append(
            {
                "record_id": rec.id,
                "external_customer_id": rec.external_customer_id,
                "actual_churn": rec.actual_churn,
                "segment_label": rec.segment_label,
                **data,
            }
        )
    return {
        "dataset_id": dataset.id,
        "source_type": dataset.source_type,
        "is_sample_data": dataset.source_type == "sample",
        "showing_cleaned": cleaned and dataset.is_cleaned,
        "total_rows": dataset.row_count,
        "rows": rows,
    }


@router.post("/{dataset_id}/clean", response_model=DatasetSummaryResponse)
def clean_dataset_endpoint(
    dataset_id: int,
    payload: CleanDatasetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset.id)
        .order_by(CustomerRecord.id.asc())
    ).all()

    raw_df = pd.DataFrame([r.raw_features_json for r in records])
    cleaned_df, report = clean_dataframe(
        raw_df,
        target_col=dataset.target_column,
        id_col=dataset.id_column,
        numeric_impute=payload.numeric_impute,
        categorical_impute=payload.categorical_impute,
        drop_duplicates=payload.drop_duplicates,
        cap_outliers=payload.cap_outliers,
    )

    schema = detect_schema(
        cleaned_df,
        requested_target=dataset.target_column,
        requested_id=dataset.id_column or "customer_id",
    )
    new_profile = profile_dataframe(
        cleaned_df,
        target_col=schema["target_column"],
        id_col=schema["id_column"],
    )

    # Replace customer records with cleaned rows cleanly
    db.query(CustomerRecord).filter(CustomerRecord.dataset_id == dataset.id).delete()
    safe_rows = _df_records_to_json_safe(cleaned_df)
    i_col = schema["id_column"]
    t_col = schema["target_column"]
    new_records = [
        CustomerRecord(
            dataset_id=dataset.id,
            external_customer_id=str(row.get(i_col, f"CUST-{idx + 1}")),
            raw_features_json=row,
            cleaned_features_json=row,
            actual_churn=int(row[t_col]),
        )
        for idx, row in enumerate(safe_rows)
    ]
    db.bulk_save_objects(new_records)

    dataset.row_count = len(cleaned_df)
    dataset.column_count = len(cleaned_df.columns)
    dataset.id_column = i_col
    dataset.schema_json = schema
    dataset.profile_json = new_profile
    dataset.cleaning_report_json = report
    dataset.is_cleaned = True

    db.commit()
    db.refresh(dataset)
    return DatasetSummaryResponse.model_validate(dataset)


@router.patch("/{dataset_id}/schema", response_model=DatasetSummaryResponse)
def update_dataset_schema(
    dataset_id: int,
    payload: UpdateDatasetSchemaRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    records = db.scalars(
        select(CustomerRecord)
        .where(CustomerRecord.dataset_id == dataset.id)
        .order_by(CustomerRecord.id.asc())
    ).all()
    if not records:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dataset has no records.")

    raw_df = pd.DataFrame([r.cleaned_features_json or r.raw_features_json for r in records])
    if payload.target_column not in raw_df.columns:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Target column '{payload.target_column}' does not exist in dataset.",
        )
    if payload.id_column and payload.id_column not in raw_df.columns:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Identifier column '{payload.id_column}' does not exist in dataset.",
        )

    try:
        schema = detect_schema(
            raw_df,
            requested_target=payload.target_column,
            requested_id=payload.id_column,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    excluded = [
        c for c in payload.excluded_features
        if c in raw_df.columns and c not in {schema["target_column"], schema["id_column"]}
    ]
    schema["excluded_features"] = excluded
    profile = profile_dataframe(
        raw_df,
        target_col=schema["target_column"],
        id_col=schema["id_column"],
    )
    if profile["churned_count"] == 0 or profile["retained_count"] == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected target column must contain both positive (1/Yes) and negative (0/No) classes.",
        )

    norm_target = normalize_target_series(raw_df[schema["target_column"]])
    i_col = schema["id_column"]
    for idx, rec in enumerate(records):
        feats = rec.cleaned_features_json or rec.raw_features_json
        if i_col and feats.get(i_col) is not None:
            rec.external_customer_id = str(feats.get(i_col))
        t_val = norm_target.iloc[idx]
        rec.actual_churn = int(t_val) if pd.notna(t_val) else None

    dataset.target_column = schema["target_column"]
    dataset.id_column = i_col
    dataset.schema_json = schema
    dataset.profile_json = profile
    db.commit()
    db.refresh(dataset)
    return DatasetSummaryResponse.model_validate(dataset)


@router.delete("/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dataset(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dataset = get_owned_dataset(dataset_id, db, current_user)
    db.delete(dataset)
    db.commit()
