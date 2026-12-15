# Customer360 AI — Enterprise Customer Churn Prediction Platform

**Customer360 AI** is a full-stack machine learning and business intelligence platform that predicts customer churn, classifies customer risk tiers, segments cohorts, explains individual predictions using SHAP, estimates 36-month Customer Lifetime Value (CLV), recommends prioritized retention playbooks, and monitors feature drift.

---

## Technology Stack

- **Frontend**: React 18, Vite, Tailwind CSS (Light & Dark themes), Plotly (`plotly.js-dist-min`), Lucide Icons
- **Backend**: Python 3.13, FastAPI, SQLAlchemy 2.0, Pydantic v2, JWT + bcrypt Authentication
- **Database**: PostgreSQL 16 (via Docker Compose or managed Postgres `DATABASE_URL`; SQLite local fallback supported for development/testing)
- **Machine Learning & Explainability**: Pandas, NumPy, Scikit-learn, XGBoost, SHAP, Joblib

---

## Modules Implemented

1. **Authentication & Workspace Security** (`POST /api/auth/register`, `/api/auth/login`, `/api/auth/me`)
2. **Business Analytics Dashboard** (`GET /api/analytics/datasets/{id}/dashboard`)
3. **CSV & Excel Data Ingestion** (`POST /api/datasets/upload`, `/api/datasets/load-sample`)
4. **Automated Profiling & Data Cleaning** (`POST /api/datasets/{id}/clean`, `GET /api/datasets/{id}/preview`)
5. **Multi-Model Churn Training & Calibration** (`POST /api/ml/datasets/{id}/train` — Logistic Regression, Random Forest, Gradient Boosting, XGBoost with Platt/Isotonic probability calibration)
6. **Batch & Single-Customer Churn Prediction + Risk Tiering** (`POST /api/predictions/datasets/{id}/batch`, `/api/predictions/single`)
7. **Customer Segmentation** (`POST /api/ml/datasets/{id}/segment` — K-Means + PCA 2D projection)
8. **Explainable AI (SHAP)** (TreeExplainer & LinearExplainer aggregated to original input features)
9. **Customer Lifetime Value (CLV) & Revenue at Risk** (36-month discounted survival model)
10. **Retention Recommendation Engine** (`GET /api/predictions/datasets/{id}/retention-actions`, `PATCH /api/predictions/retention-actions/{id}`)
11. **Executive Reports & CSV/JSON Exports** (`GET /api/reports/datasets/{id}/summary`, `/export-csv`)
12. **Model Evaluation & PSI Drift Monitoring** (`GET /api/ml/datasets/{id}/drift`)

---

## Folder Structure

```text
customer360-ai/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI route handlers & JWT dependencies
│   │   ├── core/           # Settings, database engine, bcrypt/JWT security
│   │   ├── ml/             # Preprocessing, trainer, SHAP, segmentation, CLV/retention, PSI drift
│   │   ├── models/         # SQLAlchemy ORM models
│   │   ├── schemas/        # Pydantic v2 request/response schemas
│   │   └── main.py         # FastAPI app & CORS setup
│   ├── tests/              # Automated pytest suite
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/     # Layout, PlotlyChart wrapper, common UI badges
│   │   ├── context/        # AuthContext, ThemeContext (light/dark)
│   │   ├── pages/          # 8 workspace views + AuthPage
│   │   ├── services/       # Centralized REST API client
│   │   └── App.jsx
│   ├── package.json
│   └── vite.config.js
├── sample_data/
│   ├── generate_samples.py
│   ├── telco_churn_sample.csv
│   └── saas_b2b_churn_sample.xlsx
├── docs/
│   └── ARCHITECTURE.md
└── docker-compose.yml
```

---

## Setup & Run Instructions

### 1. Database (PostgreSQL via Docker Compose)

```bash
docker compose up -d
```

Then copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`:

```env
DATABASE_URL=postgresql+psycopg2://customer360:customer360_secret@localhost:5432/customer360_db
```

*(If PostgreSQL is not running locally, the default `sqlite:///./customer360.db` in `.env.example` works out of the box for local development.)*

### 2. Backend (FastAPI)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

API interactive docs are available at `http://127.0.0.1:8000/docs`.

### 3. Frontend (React + Tailwind CSS + Plotly)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## Running Automated Tests

### Backend ML, Leakage, API & Reporting Tests

```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend Production Build Verification

```bash
cd frontend
npm run build
```

---

## Anti-Leakage & Integrity Guarantees

- **Strict Train/Test Split First**: `train_test_split(..., stratify=y)` executes before any imputation, scaling, encoding, or class-weight computation.
- **Pipeline Encapsulation**: `ColumnTransformer` (`SimpleImputer`, `StandardScaler`, `OneHotEncoder`) is encapsulated inside `sklearn.pipeline.Pipeline` and evaluated via `StratifiedKFold` cross-validation strictly on `X_train`.
- **Calibrated Probabilities**: Models are calibrated using `CalibratedClassifierCV` (`sigmoid` / `isotonic`) on training folds and evaluated on held-out `X_test`.
- **Sample vs. Live Data Separation**: Every dataset, dashboard view, prediction, and CSV export explicitly tags `source_type` (`sample` vs `uploaded`) and never displays fabricated metrics before models are trained or scored.
