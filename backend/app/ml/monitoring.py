from __future__ import annotations

from typing import Any
import numpy as np
import pandas as pd


def compute_psi_drift(
    reference_stats: dict[str, Any],
    current_records: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Computes Population Stability Index (PSI) for numeric features comparing
    reference training distribution against current dataset/batch records.
    PSI < 0.10: Stable | 0.10-0.25: Moderate Shift | >= 0.25: Significant Drift
    """
    if not reference_stats or not current_records:
        return {"overall_status": "No Baseline", "mean_psi": 0.0, "features": []}

    df_curr = pd.DataFrame(current_records)
    feature_reports: list[dict[str, Any]] = []

    for col, ref in reference_stats.items():
        if col not in df_curr.columns:
            continue
        series = pd.to_numeric(df_curr[col], errors="coerce").dropna()
        if len(series) < 5:
            continue

        raw_edges = ref["bin_edges"]
        edges = [
            -np.inf if (e is None and idx == 0) else (np.inf if e is None else float(e))
            for idx, e in enumerate(raw_edges)
        ]
        ref_props = np.asarray(ref["proportions"], dtype=float)
        curr_counts, _ = np.histogram(series, bins=edges)
        curr_props = curr_counts / max(curr_counts.sum(), 1)

        eps = 1e-4
        ref_safe = np.clip(ref_props, eps, None)
        curr_safe = np.clip(curr_props, eps, None)
        psi = float(np.sum((curr_safe - ref_safe) * np.log(curr_safe / ref_safe)))

        status = "Stable" if psi < 0.10 else ("Moderate Shift" if psi < 0.25 else "Significant Drift")
        feature_reports.append(
            {
                "feature": col,
                "psi": round(psi, 4),
                "status": status,
                "train_mean": ref["mean"],
                "current_mean": round(float(series.mean()), 4),
                "mean_delta_pct": round(
                    ((float(series.mean()) - ref["mean"]) / max(abs(ref["mean"]), 1e-6)) * 100, 2
                ),
            }
        )

    feature_reports.sort(key=lambda d: d["psi"], reverse=True)
    mean_psi = round(float(np.mean([f["psi"] for f in feature_reports])), 4) if feature_reports else 0.0
    overall = (
        "Significant Drift"
        if any(f["psi"] >= 0.25 for f in feature_reports)
        else ("Moderate Shift" if any(f["psi"] >= 0.10 for f in feature_reports) else "Healthy / Stable")
    )

    return {
        "overall_status": overall,
        "mean_psi": mean_psi,
        "features": feature_reports,
    }
