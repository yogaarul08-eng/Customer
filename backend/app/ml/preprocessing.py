from __future__ import annotations

import io
from typing import Any

import numpy as np
import pandas as pd

COMMON_TARGET_NAMES = {"churn", "exited", "is_churn", "churned", "target", "label", "attrition"}
COMMON_ID_NAMES = {
    "customer_id",
    "customerid",
    "account_id",
    "accountid",
    "user_id",
    "userid",
    "cust_id",
    "id",
}


def load_dataframe_from_bytes(filename: str, content: bytes) -> pd.DataFrame:
    if not content:
        raise ValueError("Uploaded file is empty.")

    lower = filename.lower()
    buffer = io.BytesIO(content)

    try:
        if lower.endswith(".csv"):
            try:
                df = pd.read_csv(buffer, na_values=["", " ", "NA", "N/A", "null", "NULL", "None"])
            except UnicodeDecodeError:
                buffer.seek(0)
                df = pd.read_csv(
                    buffer,
                    encoding="latin-1",
                    na_values=["", " ", "NA", "N/A", "null", "NULL", "None"],
                )
        elif lower.endswith((".xlsx", ".xls")):
            df = pd.read_excel(buffer, na_values=["", " ", "NA", "N/A", "null", "NULL", "None"])
        else:
            raise ValueError("Unsupported file format. Please upload a .csv or .xlsx file.")
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Failed to parse file '{filename}': {exc}") from exc

    if df.empty or len(df.columns) < 2:
        raise ValueError("Dataset must contain at least 2 columns and 1 row of data.")

    # Normalize column headers cleanly
    df.columns = [str(c).strip() for c in df.columns]
    return df


def coerce_numeric_columns(df: pd.DataFrame, exclude_cols: set[str] | None = None) -> tuple[pd.DataFrame, list[str]]:
    df = df.copy()
    exclude = exclude_cols or set()
    coerced_cols: list[str] = []

    for col in df.columns:
        if col in exclude:
            continue
        if df[col].dtype == object or str(df[col].dtype) == "string":
            cleaned = df[col].astype(str).str.strip().replace({"": np.nan, "nan": np.nan, "None": np.nan})
            converted = pd.to_numeric(cleaned, errors="coerce")
            non_null_orig = cleaned.notna().sum()
            non_null_conv = converted.notna().sum()
            # Coerce if >= 85% of non-null values parse cleanly as numbers
            if non_null_orig > 0 and (non_null_conv / non_null_orig) >= 0.85:
                df[col] = converted
                coerced_cols.append(col)
    return df, coerced_cols


def normalize_target_series(series: pd.Series) -> pd.Series:
    if pd.api.types.is_numeric_dtype(series):
        valid = series.dropna()
        unique_vals = set(valid.unique().tolist())
        if unique_vals.issubset({0, 1, 0.0, 1.0}):
            return series.astype("Int64")

    mapping = {
        "1": 1,
        "yes": 1,
        "y": 1,
        "true": 1,
        "churn": 1,
        "churned": 1,
        "exited": 1,
        "attrited": 1,
        "0": 0,
        "no": 0,
        "n": 0,
        "false": 0,
        "retained": 0,
        "active": 0,
        "stayed": 0,
    }
    mapped = (
        series.astype(str)
        .str.strip()
        .str.lower()
        .map(mapping)
    )
    # Preserve original NaNs
    mapped[series.isna()] = np.nan
    return mapped.astype("Int64")


def detect_schema(
    df: pd.DataFrame,
    requested_target: str | None = None,
    requested_id: str | None = None,
) -> dict[str, Any]:
    cols = list(df.columns)
    lower_map = {c.lower(): c for c in cols}

    target_col = None
    if requested_target and requested_target in cols:
        target_col = requested_target
    else:
        for candidate in COMMON_TARGET_NAMES:
            if candidate in lower_map:
                target_col = lower_map[candidate]
                break

    if not target_col:
        # Fallback: look for any binary column
        for col in reversed(cols):
            nunique = df[col].dropna().nunique()
            if nunique == 2:
                target_col = col
                break

    if not target_col:
        raise ValueError(
            "Could not detect a binary target churn column. "
            "Please include a column named 'churn' (0/1 or Yes/No) or specify target_column."
        )

    id_col = None
    if requested_id and requested_id in cols and requested_id != target_col:
        id_col = requested_id
    else:
        for candidate in COMMON_ID_NAMES:
            if candidate in lower_map and lower_map[candidate] != target_col:
                id_col = lower_map[candidate]
                break
        if not id_col:
            for col in cols:
                if col != target_col and df[col].dtype == object and df[col].nunique(dropna=True) >= 0.9 * len(df):
                    id_col = col
                    break

    df_coerced, _ = coerce_numeric_columns(df, exclude_cols={c for c in [target_col, id_col] if c})

    numeric_features = [
        c for c in cols
        if c not in {target_col, id_col} and pd.api.types.is_numeric_dtype(df_coerced[c])
    ]
    categorical_features = [
        c for c in cols
        if c not in {target_col, id_col} and c not in numeric_features
    ]

    return {
        "target_column": target_col,
        "id_column": id_col,
        "numeric_features": numeric_features,
        "categorical_features": categorical_features,
        "all_columns": cols,
    }


def profile_dataframe(
    df: pd.DataFrame,
    target_col: str,
    id_col: str | None = None,
) -> dict[str, Any]:
    df_coerced, _ = coerce_numeric_columns(df, exclude_cols={c for c in [target_col, id_col] if c})
    norm_target = normalize_target_series(df_coerced[target_col])

    duplicate_rows = int(df_coerced.duplicated().sum())
    duplicate_ids = int(df_coerced[id_col].duplicated().sum()) if id_col and id_col in df_coerced.columns else 0
    total_missing = int(df_coerced.isna().sum().sum())
    total_cells = int(df_coerced.shape[0] * df_coerced.shape[1])

    column_profiles: list[dict[str, Any]] = []
    for col in df_coerced.columns:
        series = df_coerced[col]
        missing_count = int(series.isna().sum())
        missing_pct = round((missing_count / max(len(df_coerced), 1)) * 100, 2)
        is_numeric = bool(pd.api.types.is_numeric_dtype(series)) and col not in {id_col, target_col}

        col_info: dict[str, Any] = {
            "name": col,
            "dtype": "numeric" if is_numeric else ("target" if col == target_col else ("identifier" if col == id_col else "categorical")),
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": int(series.nunique(dropna=True)),
        }
        if is_numeric:
            clean_num = series.dropna()
            if len(clean_num) > 0:
                q1, q3 = float(clean_num.quantile(0.25)), float(clean_num.quantile(0.75))
                iqr = q3 - q1
                outliers = int(((clean_num < q1 - 1.5 * iqr) | (clean_num > q3 + 1.5 * iqr)).sum()) if iqr > 0 else 0
                col_info.update({
                    "mean": round(float(clean_num.mean()), 3),
                    "median": round(float(clean_num.median()), 3),
                    "std": round(float(clean_num.std(ddof=0)), 3),
                    "min": round(float(clean_num.min()), 3),
                    "max": round(float(clean_num.max()), 3),
                    "outliers_iqr": outliers,
                })
        else:
            top_vals = series.dropna().astype(str).value_counts().head(5).to_dict()
            col_info["top_values"] = {str(k): int(v) for k, v in top_vals.items()}
        column_profiles.append(col_info)

    valid_target = norm_target.dropna()
    churned_count = int((valid_target == 1).sum())
    retained_count = int((valid_target == 0).sum())
    churn_rate = round(churned_count / max(len(valid_target), 1), 4)

    return {
        "row_count": int(len(df_coerced)),
        "column_count": int(len(df_coerced.columns)),
        "duplicate_rows": duplicate_rows,
        "duplicate_ids": duplicate_ids,
        "total_missing_cells": total_missing,
        "completeness_pct": round((1.0 - total_missing / max(total_cells, 1)) * 100, 2),
        "churned_count": churned_count,
        "retained_count": retained_count,
        "churn_rate": churn_rate,
        "columns": column_profiles,
    }


def clean_dataframe(
    df: pd.DataFrame,
    target_col: str,
    id_col: str | None = None,
    numeric_impute: str = "median",
    categorical_impute: str = "mode",
    drop_duplicates: bool = True,
    cap_outliers: bool = True,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Cleans structural & data quality issues for inspection, segmentation, and reporting.
    Note: During ML training, train/test splitting happens BEFORE fitting imputer/scaler
    in sklearn Pipeline to strictly prevent train->test data leakage.
    """
    initial_rows = len(df)
    cleaned, coerced_cols = coerce_numeric_columns(df, exclude_cols={c for c in [target_col, id_col] if c})

    # Normalize target
    cleaned[target_col] = normalize_target_series(cleaned[target_col])
    missing_target_rows = int(cleaned[target_col].isna().sum())
    cleaned = cleaned.dropna(subset=[target_col]).copy()
    cleaned[target_col] = cleaned[target_col].astype(int)

    # Trim whitespace in string columns
    for col in cleaned.columns:
        if cleaned[col].dtype == object:
            cleaned[col] = cleaned[col].apply(lambda v: v.strip() if isinstance(v, str) else v)

    duplicates_removed = 0
    if drop_duplicates:
        before_dup = len(cleaned)
        if id_col and id_col in cleaned.columns:
            cleaned = cleaned.drop_duplicates(subset=[id_col], keep="first")
        else:
            cleaned = cleaned.drop_duplicates(keep="first")
        duplicates_removed = before_dup - len(cleaned)

    # Ensure deterministic IDs exist
    if not id_col or id_col not in cleaned.columns:
        id_col = "customer_id"
        cleaned[id_col] = [f"CUST-{10001 + i}" for i in range(len(cleaned))]
    else:
        missing_ids = cleaned[id_col].isna()
        if missing_ids.any():
            cleaned.loc[missing_ids, id_col] = [
                f"CUST-AUTO-{i}" for i in range(int(missing_ids.sum()))
            ]
        cleaned[id_col] = cleaned[id_col].astype(str)

    imputed_counts: dict[str, int] = {}
    outliers_capped: dict[str, int] = {}

    for col in cleaned.columns:
        if col in {target_col, id_col}:
            continue
        null_count = int(cleaned[col].isna().sum())
        if pd.api.types.is_numeric_dtype(cleaned[col]):
            if null_count > 0:
                if numeric_impute == "drop":
                    cleaned = cleaned.dropna(subset=[col])
                elif numeric_impute == "mean":
                    cleaned[col] = cleaned[col].fillna(float(cleaned[col].mean()))
                else:
                    cleaned[col] = cleaned[col].fillna(float(cleaned[col].median()))
                imputed_counts[col] = null_count

            if cap_outliers and len(cleaned[col].dropna()) > 10:
                q1 = float(cleaned[col].quantile(0.25))
                q3 = float(cleaned[col].quantile(0.75))
                iqr = q3 - q1
                if iqr > 0:
                    lower, upper = q1 - 1.5 * iqr, q3 + 1.5 * iqr
                    n_out = int(((cleaned[col] < lower) | (cleaned[col] > upper)).sum())
                    if n_out > 0:
                        cleaned[col] = cleaned[col].clip(lower=lower, upper=upper)
                        outliers_capped[col] = n_out
        else:
            if null_count > 0:
                if categorical_impute == "drop":
                    cleaned = cleaned.dropna(subset=[col])
                elif categorical_impute == "unknown":
                    cleaned[col] = cleaned[col].fillna("Unknown")
                else:
                    mode_series = cleaned[col].mode(dropna=True)
                    fill_val = str(mode_series.iloc[0]) if len(mode_series) > 0 else "Unknown"
                    cleaned[col] = cleaned[col].fillna(fill_val)
                imputed_counts[col] = null_count
            cleaned[col] = cleaned[col].astype(str)

    cleaned = cleaned.reset_index(drop=True)

    report = {
        "initial_rows": int(initial_rows),
        "final_rows": int(len(cleaned)),
        "missing_target_rows_dropped": missing_target_rows,
        "duplicates_removed": int(duplicates_removed),
        "coerced_numeric_columns": coerced_cols,
        "imputed_missing_counts": imputed_counts,
        "total_missing_imputed": int(sum(imputed_counts.values())),
        "outliers_capped_counts": outliers_capped,
        "total_outliers_capped": int(sum(outliers_capped.values())),
        "strategy": {
            "numeric_impute": numeric_impute,
            "categorical_impute": categorical_impute,
            "drop_duplicates": drop_duplicates,
            "cap_outliers": cap_outliers,
        },
        "leakage_guard": "Statistical imputation & scaling during ML training are fit strictly inside train-fold ColumnTransformer pipelines.",
    }
    return cleaned, report
