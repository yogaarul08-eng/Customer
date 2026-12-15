from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
import shap


def _map_transformed_to_original(
    transformed_names: list[str],
    original_features: list[str],
) -> list[str]:
    """Maps ColumnTransformer output feature names (num__x, cat__col_val) back to original columns."""
    sorted_originals = sorted(original_features, key=len, reverse=True)
    mapped: list[str] = []
    for t_name in transformed_names:
        clean_name = t_name
        if "__" in clean_name:
            clean_name = clean_name.split("__", 1)[1]

        matched = clean_name
        for orig in sorted_originals:
            if clean_name == orig or clean_name.startswith(f"{orig}_"):
                matched = orig
                break
        mapped.append(matched)
    return mapped


def _extract_positive_class_shap(shap_values: Any) -> np.ndarray:
    if isinstance(shap_values, list):
        arr = np.asarray(shap_values[-1])
    else:
        arr = np.asarray(shap_values)
        if arr.ndim == 3:
            # shape (n_samples, n_features, n_classes)
            arr = arr[:, :, -1]
    return arr


def _extract_base_value(expected_value: Any) -> float:
    if isinstance(expected_value, (list, np.ndarray)):
        arr = np.asarray(expected_value).ravel()
        return float(arr[-1])
    return float(expected_value)


def _compute_shap_matrix(
    base_pipeline: Any,
    model_name: str,
    X_bg: pd.DataFrame,
    X_target: pd.DataFrame,
) -> tuple[np.ndarray, float, list[str]]:
    preprocessor = base_pipeline.named_steps["preprocessor"]
    classifier = base_pipeline.named_steps["classifier"]

    X_bg_t = np.asarray(preprocessor.transform(X_bg), dtype=float)
    X_target_t = np.asarray(preprocessor.transform(X_target), dtype=float)
    transformed_names = list(preprocessor.get_feature_names_out())

    if model_name == "logistic_regression":
        explainer = shap.LinearExplainer(classifier, X_bg_t)
        raw_shap = explainer.shap_values(X_target_t)
        base_val = _extract_base_value(explainer.expected_value)
    else:
        explainer = shap.TreeExplainer(classifier)
        raw_shap = explainer.shap_values(X_target_t)
        base_val = _extract_base_value(explainer.expected_value)

    shap_matrix = _extract_positive_class_shap(raw_shap)
    return shap_matrix, base_val, transformed_names


def compute_global_shap(
    base_pipeline: Any,
    model_name: str,
    X_sample: pd.DataFrame,
    original_features: list[str],
) -> list[dict[str, Any]]:
    shap_matrix, _, transformed_names = _compute_shap_matrix(
        base_pipeline=base_pipeline,
        model_name=model_name,
        X_bg=X_sample,
        X_target=X_sample,
    )
    mapped_cols = _map_transformed_to_original(transformed_names, original_features)

    # Aggregate transformed columns per original feature per row before taking mean(|SHAP|)
    per_feature_row_sum: dict[str, np.ndarray] = {
        feat: np.zeros(shap_matrix.shape[0], dtype=float) for feat in original_features
    }
    for j, orig_feat in enumerate(mapped_cols):
        if orig_feat in per_feature_row_sum:
            per_feature_row_sum[orig_feat] += shap_matrix[:, j]

    importances = []
    for feat, vals in per_feature_row_sum.items():
        mean_abs = float(np.mean(np.abs(vals)))
        mean_signed = float(np.mean(vals))
        importances.append(
            {
                "feature": feat,
                "mean_abs_shap": round(mean_abs, 5),
                "mean_signed_shap": round(mean_signed, 5),
            }
        )

    importances.sort(key=lambda d: d["mean_abs_shap"], reverse=True)
    return importances


def explain_rows(
    base_pipeline: Any,
    model_name: str,
    X_rows: pd.DataFrame,
    original_features: list[str],
    top_k: int = 6,
) -> list[dict[str, Any]]:
    shap_matrix, base_val, transformed_names = _compute_shap_matrix(
        base_pipeline=base_pipeline,
        model_name=model_name,
        X_bg=X_rows.iloc[: min(50, len(X_rows))],
        X_target=X_rows,
    )
    mapped_cols = _map_transformed_to_original(transformed_names, original_features)

    explanations: list[dict[str, Any]] = []
    for i in range(len(X_rows)):
        agg: dict[str, float] = {feat: 0.0 for feat in original_features}
        for j, orig_feat in enumerate(mapped_cols):
            if orig_feat in agg:
                agg[orig_feat] += float(shap_matrix[i, j])

        row_dict = X_rows.iloc[i].to_dict()
        drivers = []
        for feat, contrib in agg.items():
            raw_val = row_dict.get(feat)
            if pd.isna(raw_val):
                val_str = "Missing"
            elif isinstance(raw_val, (float, np.floating)):
                val_str = round(float(raw_val), 2)
            elif isinstance(raw_val, (int, np.integer)):
                val_str = int(raw_val)
            else:
                val_str = str(raw_val)

            drivers.append(
                {
                    "feature": feat,
                    "value": val_str,
                    "shap_value": round(contrib, 5),
                    "abs_shap": round(abs(contrib), 5),
                    "direction": "increases_churn" if contrib >= 0 else "decreases_churn",
                }
            )

        drivers.sort(key=lambda d: d["abs_shap"], reverse=True)
        top_drivers = drivers[:top_k]

        pos_drivers = [d for d in top_drivers if d["shap_value"] > 0][:2]
        neg_drivers = [d for d in top_drivers if d["shap_value"] < 0][:2]
        summary_parts = []
        if pos_drivers:
            pos_txt = ", ".join(f"{d['feature']} ({d['value']})" for d in pos_drivers)
            summary_parts.append(f"Churn risk pushed up by {pos_txt}")
        if neg_drivers:
            neg_txt = ", ".join(f"{d['feature']} ({d['value']})" for d in neg_drivers)
            summary_parts.append(f"offset by {neg_txt}")

        explanations.append(
            {
                "base_value": round(base_val, 5),
                "top_drivers": top_drivers,
                "summary": "; ".join(summary_parts) + "." if summary_parts else "Balanced feature profile.",
            }
        )

    return explanations
