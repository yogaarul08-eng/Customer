from __future__ import annotations

from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from xgboost import XGBClassifier

from app.ml.explainability import compute_global_shap
from app.ml.preprocessing import coerce_numeric_columns, normalize_target_series

MODEL_DISPLAY_NAMES = {
    "logistic_regression": "Logistic Regression",
    "random_forest": "Random Forest",
    "gradient_boosting": "Gradient Boosting",
    "xgboost": "XGBoost Classifier",
}


def _downsample_curve(x: np.ndarray, y: np.ndarray, max_points: int = 60) -> tuple[list[float], list[float]]:
    if len(x) <= max_points:
        return [round(float(v), 4) for v in x], [round(float(v), 4) for v in y]
    idx = np.linspace(0, len(x) - 1, max_points, dtype=int)
    return [round(float(x[i]), 4) for i in idx], [round(float(y[i]), 4) for i in idx]


def _build_preprocessor(numeric_features: list[str], categorical_features: list[str]) -> ColumnTransformer:
    transformers = []
    if numeric_features:
        num_pipe = Pipeline(
            steps=[
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
            ]
        )
        transformers.append(("num", num_pipe, numeric_features))
    if categorical_features:
        cat_pipe = Pipeline(
            steps=[
                ("imputer", SimpleImputer(strategy="most_frequent")),
                ("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
            ]
        )
        transformers.append(("cat", cat_pipe, categorical_features))

    return ColumnTransformer(transformers=transformers, remainder="drop")


def _resolve_hyperparams(model_name: str, custom_hp: dict[str, Any] | None) -> dict[str, Any]:
    hp = custom_hp or {}
    if model_name == "logistic_regression":
        c_val = min(max(float(hp.get("C", 1.0)), 0.01), 100.0)
        return {"C": c_val, "max_iter": 1000, "class_weight": "balanced"}
    if model_name == "random_forest":
        n_est = min(max(int(hp.get("n_estimators", 160)), 30), 500)
        depth = min(max(int(hp.get("max_depth", 10)), 2), 30)
        return {"n_estimators": n_est, "max_depth": depth, "min_samples_leaf": 3}
    if model_name == "gradient_boosting":
        n_est = min(max(int(hp.get("n_estimators", 140)), 30), 400)
        lr = min(max(float(hp.get("learning_rate", 0.06)), 0.01), 0.5)
        depth = min(max(int(hp.get("max_depth", 4)), 2), 10)
        return {"n_estimators": n_est, "learning_rate": lr, "max_depth": depth}
    if model_name == "xgboost":
        n_est = min(max(int(hp.get("n_estimators", 160)), 30), 500)
        lr = min(max(float(hp.get("learning_rate", 0.06)), 0.01), 0.5)
        depth = min(max(int(hp.get("max_depth", 4)), 2), 12)
        return {"n_estimators": n_est, "learning_rate": lr, "max_depth": depth}
    raise ValueError(f"Unknown model name: {model_name}")


def _build_estimator(model_name: str, pos_weight: float, custom_hp: dict[str, Any] | None = None) -> tuple[Any, dict[str, Any]]:
    resolved = _resolve_hyperparams(model_name, custom_hp)
    if model_name == "logistic_regression":
        return LogisticRegression(
            C=resolved["C"],
            max_iter=resolved["max_iter"],
            class_weight="balanced",
            random_state=42,
        ), resolved
    if model_name == "random_forest":
        return RandomForestClassifier(
            n_estimators=resolved["n_estimators"],
            max_depth=resolved["max_depth"],
            min_samples_leaf=resolved["min_samples_leaf"],
            class_weight="balanced_subsample",
            random_state=42,
            n_jobs=-1,
        ), resolved
    if model_name == "gradient_boosting":
        return GradientBoostingClassifier(
            n_estimators=resolved["n_estimators"],
            learning_rate=resolved["learning_rate"],
            max_depth=resolved["max_depth"],
            random_state=42,
        ), resolved
    if model_name == "xgboost":
        return XGBClassifier(
            n_estimators=resolved["n_estimators"],
            learning_rate=resolved["learning_rate"],
            max_depth=resolved["max_depth"],
            subsample=0.85,
            colsample_bytree=0.85,
            scale_pos_weight=pos_weight,
            eval_metric="logloss",
            random_state=42,
            n_jobs=1,
        ), resolved
    raise ValueError(f"Unknown model name: {model_name}")


def _compute_reference_stats(X_train: pd.DataFrame, numeric_features: list[str]) -> dict[str, Any]:
    stats: dict[str, Any] = {}
    for col in numeric_features:
        series = pd.to_numeric(X_train[col], errors="coerce").dropna()
        if len(series) < 10:
            continue
        quantiles = np.linspace(0, 1, 11)
        edges = np.unique(np.quantile(series, quantiles))
        if len(edges) < 3:
            continue
        edges[0] = -np.inf
        edges[-1] = np.inf
        counts, _ = np.histogram(series, bins=edges)
        proportions = (counts / max(counts.sum(), 1)).tolist()
        stats[col] = {
            "bin_edges": [None if np.isinf(e) else round(float(e), 4) for e in edges],
            "proportions": [round(float(p), 6) for p in proportions],
            "mean": round(float(series.mean()), 4),
            "std": round(float(series.std(ddof=0)), 4),
        }
    return stats


def prepare_training_frame(
    records: list[dict[str, Any]],
    target_column: str,
    id_column: str | None,
    excluded_features: list[str] | None = None,
) -> tuple[pd.DataFrame, pd.Series, list[str], list[str]]:
    df = pd.DataFrame(records)
    if target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' missing from dataset records.")

    df, _ = coerce_numeric_columns(df, exclude_cols={c for c in [target_column, id_column] if c})
    y = normalize_target_series(df[target_column])
    valid_mask = y.notna()
    df = df.loc[valid_mask].copy()
    y = y.loc[valid_mask].astype(int)

    if y.nunique() < 2:
        raise ValueError("Training requires at least two target classes (0 and 1).")

    drop_cols = {target_column}
    if id_column and id_column in df.columns:
        drop_cols.add(id_column)
    if excluded_features:
        drop_cols.update(excluded_features)

    feature_cols = [c for c in df.columns if c not in drop_cols]
    if not feature_cols:
        raise ValueError("No feature columns available for training.")

    X = df[feature_cols].copy()
    numeric_features = [c for c in feature_cols if pd.api.types.is_numeric_dtype(X[c])]
    categorical_features = [c for c in feature_cols if c not in numeric_features]

    # Ensure categoricals are uniform strings or NaN
    for col in categorical_features:
        X[col] = X[col].where(X[col].notna(), np.nan)
        non_null = X[col].notna()
        X.loc[non_null, col] = X.loc[non_null, col].astype(str)

    return X, y, numeric_features, categorical_features


def train_and_evaluate_models(
    records: list[dict[str, Any]],
    target_column: str,
    id_column: str | None,
    artifacts_dir: Path,
    dataset_id: int,
    model_names: list[str] | None = None,
    calibration_method: str = "sigmoid",
    test_size: float = 0.2,
    excluded_features: list[str] | None = None,
    hyperparameters: dict[str, dict[str, Any]] | None = None,
    version: int = 1,
) -> list[dict[str, Any]]:
    X, y, numeric_features, categorical_features = prepare_training_frame(
        records, target_column, id_column, excluded_features=excluded_features
    )

    if len(X) < 30:
        raise ValueError("At least 30 valid rows are required to train and evaluate ML models reliably.")

    # STRICT ANTI-LEAKAGE: Split raw data FIRST before any imputation, scaling, or encoding
    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=test_size,
        stratify=y,
        random_state=42,
    )

    # Compute class weight strictly on training split
    n_pos = max(int((y_train == 1).sum()), 1)
    n_neg = max(int((y_train == 0).sum()), 1)
    pos_weight = float(n_neg / n_pos)

    min_train_class = min(n_pos, n_neg)
    cv_folds = max(2, min(5, min_train_class))
    cal_folds = max(2, min(3, min_train_class))

    if calibration_method == "isotonic" and len(X_train) < 200:
        effective_cal_method = "sigmoid"
    else:
        effective_cal_method = calibration_method

    selected_models = model_names or [
        "logistic_regression",
        "random_forest",
        "gradient_boosting",
        "xgboost",
    ]

    reference_stats = _compute_reference_stats(X_train, numeric_features)
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    results: list[dict[str, Any]] = []
    for model_name in selected_models:
        est_base, resolved_hp = _build_estimator(
            model_name, pos_weight, (hyperparameters or {}).get(model_name)
        )
        base_pipeline = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor(numeric_features, categorical_features)),
                ("classifier", est_base),
            ]
        )

        # Stratified CV strictly inside X_train
        cv = StratifiedKFold(n_splits=cv_folds, shuffle=True, random_state=42)
        cv_out = cross_validate(
            base_pipeline,
            X_train,
            y_train,
            cv=cv,
            scoring={"roc_auc": "roc_auc", "f1": "f1"},
            n_jobs=1,
        )

        # Fit base pipeline on X_train for SHAP explainability
        base_pipeline.fit(X_train, y_train)

        # Fit calibrated wrapper strictly on X_train
        est_cal, _ = _build_estimator(
            model_name, pos_weight, (hyperparameters or {}).get(model_name)
        )
        cal_template = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor(numeric_features, categorical_features)),
                ("classifier", est_cal),
            ]
        )
        calibrated_clf = CalibratedClassifierCV(
            estimator=cal_template,
            method=effective_cal_method,
            cv=cal_folds,
        )
        calibrated_clf.fit(X_train, y_train)

        # Evaluate calibrated probabilities on strictly held-out X_test
        y_prob = calibrated_clf.predict_proba(X_test)[:, 1]
        y_pred = (y_prob >= 0.5).astype(int)

        precision = float(precision_score(y_test, y_pred, zero_division=0))
        recall = float(recall_score(y_test, y_pred, zero_division=0))
        f1 = float(f1_score(y_test, y_pred, zero_division=0))
        accuracy = float(accuracy_score(y_test, y_pred))
        roc_auc = float(roc_auc_score(y_test, y_prob))
        pr_auc = float(average_precision_score(y_test, y_prob))
        brier = float(brier_score_loss(y_test, y_prob))
        cm = confusion_matrix(y_test, y_pred, labels=[0, 1]).tolist()

        fpr, tpr, _ = roc_curve(y_test, y_prob)
        roc_fpr, roc_tpr = _downsample_curve(fpr, tpr)

        pr_prec, pr_rec, _ = precision_recall_curve(y_test, y_prob)
        pr_rec_ds, pr_prec_ds = _downsample_curve(pr_rec[::-1], pr_prec[::-1])

        n_bins = min(8, max(3, len(y_test) // 15))
        prob_true, prob_pred = calibration_curve(y_test, y_prob, n_bins=n_bins, strategy="quantile")

        global_shap = compute_global_shap(
            base_pipeline=base_pipeline,
            model_name=model_name,
            X_sample=X_train.iloc[: min(150, len(X_train))],
            original_features=list(X.columns),
        )

        artifact_path = artifacts_dir / f"dataset_{dataset_id}_v{version}_{model_name}.joblib"
        joblib.dump(
            {
                "calibrated_model": calibrated_clf,
                "base_pipeline": base_pipeline,
                "model_name": model_name,
                "feature_names": list(X.columns),
                "numeric_features": numeric_features,
                "categorical_features": categorical_features,
                "target_column": target_column,
                "id_column": id_column,
            },
            artifact_path,
        )

        metrics = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1_score": round(f1, 4),
            "accuracy": round(accuracy, 4),
            "roc_auc": round(roc_auc, 4),
            "pr_auc": round(pr_auc, 4),
            "brier_score": round(brier, 4),
            "cv_roc_auc_mean": round(float(np.mean(cv_out["test_roc_auc"])), 4),
            "cv_roc_auc_std": round(float(np.std(cv_out["test_roc_auc"])), 4),
            "cv_f1_mean": round(float(np.mean(cv_out["test_f1"])), 4),
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "confusion_matrix": cm,
            "roc_curve": {"fpr": roc_fpr, "tpr": roc_tpr},
            "pr_curve": {"recall": pr_rec_ds, "precision": pr_prec_ds},
            "calibration_curve": {
                "prob_pred": [round(float(v), 4) for v in prob_pred],
                "prob_true": [round(float(v), 4) for v in prob_true],
            },
            "leakage_checks": {
                "split_before_preprocessing": True,
                "id_column_excluded": bool(id_column),
                "cv_inside_pipeline": True,
                "calibrated_on_train_only": True,
            },
        }

        results.append(
            {
                "model_name": model_name,
                "display_name": MODEL_DISPLAY_NAMES.get(model_name, model_name),
                "version": version,
                "hyperparameters": resolved_hp,
                "is_calibrated": True,
                "calibration_method": effective_cal_method,
                "artifact_path": str(artifact_path),
                "feature_names": list(X.columns),
                "metrics": metrics,
                "global_shap": global_shap,
                "reference_stats": reference_stats,
            }
        )

    # Mark best model by ROC-AUC (tie-breaker: F1-score)
    best_idx = max(
        range(len(results)),
        key=lambda i: (results[i]["metrics"]["roc_auc"], results[i]["metrics"]["f1_score"]),
    )
    for idx, r in enumerate(results):
        r["is_best"] = idx == best_idx

    return results
