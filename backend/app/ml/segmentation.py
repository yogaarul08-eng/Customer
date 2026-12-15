from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.impute import SimpleImputer
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

from app.ml.preprocessing import coerce_numeric_columns, normalize_target_series


def _assign_segment_name(
    cluster_stats: dict[str, float],
    global_means: dict[str, float],
    cluster_idx: int,
) -> str:
    # Heuristic business naming based on tenure, monthly charge / MRR, and churn rate
    tenure_key = next((k for k in cluster_stats if "tenure" in k.lower()), None)
    charge_key = next((k for k in cluster_stats if "charge" in k.lower() or "mrr" in k.lower() or "arr" in k.lower()), None)
    churn_rate = cluster_stats.get("churn_rate", 0.0)

    high_value = bool(charge_key and cluster_stats[charge_key] >= global_means.get(charge_key, 0.0))
    long_tenure = bool(tenure_key and cluster_stats[tenure_key] >= global_means.get(tenure_key, 0.0))

    if churn_rate >= 0.42 and high_value:
        return "High-Value At-Risk"
    if churn_rate >= 0.42:
        return "Vulnerable Newcomers"
    if long_tenure and high_value:
        return "Loyal Champions"
    if long_tenure:
        return "Steady Core"
    if high_value:
        return "Growing Premium"
    return f"Growth Segment {cluster_idx + 1}"


def run_customer_segmentation(
    records: list[dict[str, Any]],
    target_column: str,
    id_column: str | None,
    n_clusters: int | None = None,
) -> dict[str, Any]:
    df = pd.DataFrame(records)
    df, _ = coerce_numeric_columns(df, exclude_cols={c for c in [target_column, id_column] if c})

    exclude = {target_column}
    if id_column:
        exclude.add(id_column)

    numeric_cols = [c for c in df.columns if c not in exclude and pd.api.types.is_numeric_dtype(df[c])]
    if len(numeric_cols) < 2:
        raise ValueError("Customer segmentation requires at least 2 numeric features.")

    X_num = df[numeric_cols].copy()
    imputer = SimpleImputer(strategy="median")
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(imputer.fit_transform(X_num))

    if len(df) < 12:
        k = 2
        best_score = 0.0
    elif n_clusters is not None:
        k = max(2, min(n_clusters, len(df) - 1))
        km = KMeans(n_clusters=k, n_init=10, random_state=42)
        labels = km.fit_predict(X_scaled)
        best_score = float(silhouette_score(X_scaled, labels))
    else:
        best_k = 3
        best_score = -1.0
        for candidate_k in range(3, min(6, len(df))):
            km = KMeans(n_clusters=candidate_k, n_init=10, random_state=42)
            lbls = km.fit_predict(X_scaled)
            if len(set(lbls)) < 2:
                continue
            score = float(silhouette_score(X_scaled, lbls))
            if score > best_score:
                best_score = score
                best_k = candidate_k
        k = best_k

    kmeans = KMeans(n_clusters=k, n_init=10, random_state=42)
    cluster_ids = kmeans.fit_predict(X_scaled)

    n_comp = min(2, X_scaled.shape[1])
    pca = PCA(n_components=n_comp, random_state=42)
    coords = pca.fit_transform(X_scaled)
    pca_x = coords[:, 0]
    pca_y = coords[:, 1] if n_comp > 1 else np.zeros(len(df))

    y_norm = normalize_target_series(df[target_column]) if target_column in df.columns else pd.Series([None] * len(df))

    df_summary = X_num.copy()
    df_summary["_cluster"] = cluster_ids
    df_summary["_churn"] = y_norm.astype(float)

    global_means = {col: float(df_summary[col].mean()) for col in numeric_cols}

    # Build profiles and assign unique readable names
    used_names: dict[str, int] = {}
    cluster_labels_map: dict[int, str] = {}
    profiles: list[dict[str, Any]] = []

    for cid in sorted(df_summary["_cluster"].unique()):
        sub = df_summary[df_summary["_cluster"] == cid]
        stats = {col: round(float(sub[col].mean()), 2) for col in numeric_cols}
        churn_rate = round(float(sub["_churn"].mean()), 4) if sub["_churn"].notna().any() else 0.0
        stats["churn_rate"] = churn_rate

        base_name = _assign_segment_name(stats, global_means, int(cid))
        count = used_names.get(base_name, 0)
        used_names[base_name] = count + 1
        final_name = base_name if count == 0 else f"{base_name} #{count + 1}"
        cluster_labels_map[int(cid)] = final_name

        profiles.append(
            {
                "segment_id": int(cid),
                "segment_label": final_name,
                "customer_count": int(len(sub)),
                "share_pct": round((len(sub) / max(len(df), 1)) * 100, 1),
                "churn_rate": churn_rate,
                "feature_means": {col: stats[col] for col in numeric_cols},
            }
        )

    assignments = [
        {
            "index": i,
            "segment_id": int(cluster_ids[i]),
            "segment_label": cluster_labels_map[int(cluster_ids[i])],
            "pca_x": round(float(pca_x[i]), 4),
            "pca_y": round(float(pca_y[i]), 4),
        }
        for i in range(len(df))
    ]

    return {
        "n_clusters": int(k),
        "silhouette_score": round(float(best_score), 4),
        "explained_variance_2d": round(float(np.sum(pca.explained_variance_ratio_)), 4),
        "features_used": numeric_cols,
        "profiles": profiles,
        "assignments": assignments,
    }
