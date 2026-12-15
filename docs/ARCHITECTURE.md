# Customer360 AI — System Architecture & Development Plan

## 1. Executive Overview
**Customer360 AI** is an enterprise SaaS customer intelligence and churn prediction platform built with:
- **Frontend**: React 18 + Vite + Tailwind CSS + Plotly (`plotly.js-dist-min`)
- **Backend**: Python 3.13 + FastAPI + SQLAlchemy 2.0 + Pydantic v2
- **Database**: PostgreSQL (primary production schema via `DATABASE_URL` & Docker Compose, with portable SQLAlchemy types allowing local SQLite testing when Postgres isn't provisioned)
- **ML & Explainability**: Pandas, NumPy, Scikit-learn, XGBoost, SHAP

---

## 2. High-Level System Architecture

```
+-------------------------------------------------------------------------+
|                        React + Tailwind CSS + Plotly                    |
|  Auth | Dashboard | Upload & Clean | Model Lab | Predict | Risk & Segs  |
|  SHAP & CLV | Retention Playbooks | Interactive Reports & Drift Monitor |
+------------------------------------+------------------------------------+
                                     | REST / JSON + JWT Bearer Token
                                     v
+-------------------------------------------------------------------------+
|                           FastAPI Application                           |
|  /api/auth   /api/datasets   /api/ml   /api/predictions   /api/reports  |
|                                                                         |
|  +-----------------------+  +-------------------+  +-----------------+  |
|  | Data Cleaning Engine  |  | ML Training &     |  | SHAP + CLV +    |  |
|  | - Profiling & Schema  |  | Calibration Lab   |  | Retention       |  |
|  | - Imputation/Outliers |  | - LogReg, RF,     |  | - Tree/Linear   |  |
|  | - Leakage-free splits |  |   GBM, XGBoost    |  |   SHAP values   |  |
|  +-----------------------+  +-------------------+  +-----------------+  |
+------------------------------------+------------------------------------+
                                     | SQLAlchemy ORM + Joblib Artifacts
                                     v
+-------------------------------------------------------------------------+
|                    PostgreSQL Database & Model Store                    |
|  users | datasets | customer_records | ml_model_runs | predictions      |
|  retention_actions                                                      |
+-------------------------------------------------------------------------+
```

---

## 3. Database Schema (PostgreSQL)

1. **`users`**
   - `id` (PK), `email` (unique, indexed), `full_name`, `company_name`, `role`, `hashed_password`, `is_active`, `created_at`
2. **`datasets`**
   - `id` (PK), `owner_id` (FK -> `users.id`), `name`, `filename`, `source_type` (`sample` | `uploaded`), `row_count`, `column_count`, `target_column`, `id_column`, `schema_json` (JSON), `cleaning_report_json` (JSON), `profile_json` (JSON), `is_cleaned` (bool), `created_at`
3. **`customer_records`**
   - `id` (PK), `dataset_id` (FK -> `datasets.id` cascade), `external_customer_id`, `raw_features_json` (JSON), `cleaned_features_json` (JSON), `actual_churn` (nullable int 0/1), `segment_id` (nullable int), `segment_label` (nullable str), `pca_x` (nullable float), `pca_y` (nullable float)
4. **`ml_model_runs`**
   - `id` (PK), `dataset_id` (FK -> `datasets.id` cascade), `model_name` (`logistic_regression`, `random_forest`, `gradient_boosting`, `xgboost`), `is_best` (bool), `is_calibrated` (bool), `calibration_method` (str), `artifact_path` (str), `feature_names_json` (JSON), `metrics_json` (JSON: precision, recall, f1, roc_auc, pr_auc, brier_score, confusion_matrix, roc_curve, pr_curve, calibration_curve, cv_scores), `global_shap_json` (JSON), `reference_stats_json` (JSON for drift PSI), `created_at`
5. **`predictions`**
   - `id` (PK), `dataset_id` (FK -> `datasets.id`), `model_run_id` (FK -> `ml_model_runs.id`), `customer_record_id` (nullable FK -> `customer_records.id`), `external_customer_id`, `input_features_json` (JSON), `churn_probability` (float 0..1), `predicted_churn` (int 0/1), `risk_tier` (`Critical` | `High` | `Medium` | `Low`), `estimated_clv` (float), `revenue_at_risk` (float), `shap_explanation_json` (JSON), `is_sample_data` (bool), `created_at`
6. **`retention_actions`**
   - `id` (PK), `prediction_id` (FK -> `predictions.id` cascade), `dataset_id` (FK -> `datasets.id`), `external_customer_id`, `action_title`, `category`, `rationale`, `expected_impact_pct`, `estimated_saved_revenue`, `priority`, `status` (`Recommended` | `In Progress` | `Completed` | `Dismissed`), `created_at`

---

## 4. Machine Learning & Anti-Leakage Architecture

### Data Leakage Prevention
1. **Strict Train/Test Split First**: Before any imputation statistics (mean/median/mode), outlier bounds, scaling (`StandardScaler`), or encoding (`OneHotEncoder`) are learned, raw cleaned data is split using `train_test_split(..., stratify=y, test_size=0.2, random_state=42)`.
2. **Column Exclusion**: Identifier columns (`customer_id`, `CustomerID`, `id`, emails, names) and target leakage columns are explicitly excluded from the feature matrix `X`.
3. **Encapsulated `Pipeline`**: Every model wraps a fresh `ColumnTransformer` (numeric median imputer + `StandardScaler`; categorical most-frequent imputer + `OneHotEncoder(handle_unknown="ignore")`) inside a `sklearn.pipeline.Pipeline`.
4. **Cross-Validation inside Pipeline**: Stratified 5-fold CV runs `cross_validate` on the full `Pipeline`, ensuring fold-internal preprocessing fits only on `k-1` training folds.
5. **Calibrated Probabilities**: Models are calibrated using `CalibratedClassifierCV` (`sigmoid` / Platt scaling or `isotonic` when sufficient samples exist) evaluated on held-out test Brier score and reliability curves.
6. **Sample vs Real Distinction**: Datasets carry `source_type` (`sample` vs `uploaded`), and every prediction/dashboard response includes `is_sample_data` and `data_origin` badges so sample test data is never misrepresented as live production metrics.

### Explainability, Segmentation, CLV & Monitoring
- **SHAP**: Uses `shap.TreeExplainer` on tree-based base estimators (`XGBoost`, `RandomForest`, `GradientBoosting`) and `shap.LinearExplainer` on `LogisticRegression`, aggregating one-hot encoded SHAP contributions back to original input feature names so business users see readable drivers (e.g. `contract_type = Month-to-month (+0.42)`).
- **Segmentation**: Unsupervised K-Means (`k` selected via best silhouette score in `k=3..5`) over standardized numeric behavioral/financial features + PCA 2D coordinates for Plotly scatter visualization.
- **CLV**: Probabilistic discounted retention model:
  $$\text{CLV} = \sum_{t=1}^{H} \frac{m \cdot (1 - p)^t}{(1 + r)^t}$$
  where $m$ is monthly margin/revenue, $p$ is calibrated monthly churn hazard derived from predicted churn probability, $r$ is monthly discount rate, and $H=36$ months. $\text{Revenue at Risk} = \text{CLV} \times p_{\text{churn}}$.
- **Drift Monitoring**: Population Stability Index (PSI) across numeric features comparing reference training distribution quantiles against newly scored/uploaded datasets.

---

## 5. Module-by-Module Implementation & Verification Plan

| Phase | Modules Covered | Verification / Tests |
|---|---|---|
| **M1** | Project skeleton, Config, PostgreSQL/SQLAlchemy models, Auth (Register/Login/JWT/Me) | `pytest tests/test_auth.py` |
| **M2** | Sample Dataset Generator + CSV/Excel Upload + Data Profiling + Cleaning Pipeline | `pytest tests/test_datasets_cleaning.py` |
| **M3** | Multi-Model ML Trainer (LogReg, RF, GBM, XGBoost), Calibration, Anti-leakage checks | `pytest tests/test_ml_pipeline_no_leakage.py` |
| **M4** | Churn Prediction (Single & Batch), Risk Classification, Segmentation (K-Means + PCA), SHAP Explainability, CLV & Retention Engine | `pytest tests/test_predictions_shap_clv.py` |
| **M5** | Business Analytics, Interactive Reports (CSV/JSON export), Drift Monitoring (PSI) | `pytest tests/test_analytics_reports.py` |
| **M6** | React + Tailwind + Plotly Frontend (all 9 views, Light/Dark themes, Sidebar, real API integration) | `npm run build` + live full-stack E2E smoke test against running FastAPI server |
| **M7** | README.md, Docker Compose for PostgreSQL, final full test suite verification | Full pytest + build + live HTTP verification |
