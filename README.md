# Customer360 AI — Enterprise Customer Churn Prediction Platform

**Customer360 AI** is a full-stack machine learning and business intelligence platform that predicts customer churn, classifies customer risk tiers, segments cohorts, explains individual predictions using SHAP, estimates 36-month Customer Lifetime Value (CLV), recommends prioritized retention playbooks, exports CSV/Excel/PDF reports, and monitors model drift.

---

## Technology Stack

- **Frontend**: React 18, React Router (`react-router-dom`), Axios, Tailwind CSS (Light & Dark themes), Plotly (`plotly.js-dist-min`), Lucide Icons
- **Backend**: Python 3.13, FastAPI, SQLAlchemy 2.0, Pydantic v2, JWT + bcrypt Authentication
- **Database**: PostgreSQL 16 (via Railway / Docker Compose `DATABASE_URL`; SQLite local fallback supported for development/testing)
- **Machine Learning & Explainability**: Pandas, NumPy, Scikit-learn, XGBoost, SHAP, Joblib
- **Reports & Exports**: OpenPyXL (`.xlsx`), FPDF2 (`.pdf`), Streaming CSV & JSON

---

## Modules Implemented

1. **Authentication & Protected Routes** (`POST /api/auth/register`, `/api/auth/login`, `/api/auth/me`)
2. **Business Analytics Dashboard** (`GET /api/analytics/datasets/{id}/dashboard`)
3. **CSV & Excel Data Ingestion** (`POST /api/datasets/upload`, `/api/datasets/load-sample`, `PATCH /api/datasets/{id}/schema`)
4. **Automated Profiling & Data Cleaning** (`POST /api/datasets/{id}/clean`, `GET /api/datasets/{id}/preview`)
5. **Multi-Model Churn Training, Hyperparameters & Versioning** (`POST /api/ml/datasets/{id}/train` — Logistic Regression, Random Forest, Gradient Boosting, XGBoost with Platt/Isotonic probability calibration)
6. **Batch & Single-Customer Churn Prediction + Configurable Risk Thresholds** (`POST /api/predictions/datasets/{id}/batch`, `/api/predictions/single`)
7. **Customer Segmentation** (`POST /api/ml/datasets/{id}/segment` — K-Means + PCA 2D projection)
8. **Explainable AI (SHAP)** (`TreeExplainer` & `LinearExplainer` aggregated to original input features)
9. **Customer Lifetime Value (CLV) & Revenue at Risk** (36-month discounted survival model)
10. **Retention Recommendation Engine** (`GET /api/predictions/datasets/{id}/retention-actions`, `PATCH /api/predictions/retention-actions/{id}`)
11. **Executive Reports & Multi-Format Exports** (`GET /api/reports/datasets/{id}/summary`, `/export-csv`, `/export-excel`, `/export-pdf`, `/customers/{prediction_id}/pdf`)
12. **Model Evaluation, Versioning & PSI Drift Monitoring** (`GET /api/ml/datasets/{id}/drift`, `/monitoring`)

---

## Environment Variables

### Backend (`backend/.env.example`)
| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL or SQLite connection string | `sqlite:///./customer360.db` |
| `SECRET_KEY` | JWT signing secret (change in production) | Dev key |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | JWT expiration minutes | `1440` |
| `CORS_ORIGINS` | Comma-separated allowed origins | `http://localhost:5173,http://127.0.0.1:5173` |
| `CORS_ORIGIN_REGEX` | Optional regex for preview domains (e.g. `https://.*\.vercel\.app`) | `""` |
| `STATIC_DIR` | Built React `dist` directory when serving SPA from FastAPI | `../frontend/dist` |
| `MAX_UPLOAD_MB` | Maximum CSV/Excel upload size in MB | `25` |

### Frontend (`frontend/.env.example`)
| Variable | Description | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Deployed backend API URL (leave empty for same-origin/Vite proxy) | `""` |

---

## Local Setup & Run Instructions

### 1. Database (PostgreSQL via Docker Compose)

```bash
docker compose up -d
```

Copy `backend/.env.example` to `backend/.env` and set:

```env
DATABASE_URL=postgresql+psycopg2://customer360:customer360_secret@localhost:5432/customer360_db
```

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

Swagger API documentation is available at `http://127.0.0.1:8000/docs`.

### 3. Frontend (React + Vite + Tailwind + Plotly)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## Cloud Deployment

### Option A: Two-Service Railway Deployment + Managed PostgreSQL (Recommended)
Deploy directly from GitHub (`RSrivarshan-140/customer360-ai`) using two separate Railway services and a Railway PostgreSQL database:
1. **PostgreSQL Service**: Provision PostgreSQL in the Railway project (`DATABASE_URL` exposed as `${{Postgres.DATABASE_URL}}`).
2. **Backend Service** (Root Directory: `backend`, builds [backend/Dockerfile](backend/Dockerfile) + [backend/railway.toml](backend/railway.toml)):
   - Runs `python migrate.py && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}` with healthcheck `/api/health`.
   - Attach a Railway Volume mounted at `/app/artifacts` for persistent ML model artifacts.
   - Set env vars: `ENVIRONMENT=production`, `SECRET_KEY=<64-char-random-hex>`, `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `CORS_ORIGINS=https://<frontend-domain>.up.railway.app`, `ARTIFACTS_DIR=/app/artifacts`, `SAMPLE_DATA_DIR=/app/sample_data`.
3. **Frontend Service** (Root Directory: `frontend`, builds [frontend/Dockerfile](frontend/Dockerfile) + [frontend/railway.toml](frontend/railway.toml)):
   - Serves React SPA via Nginx with `/healthz` healthcheck.
   - Set env var: `VITE_API_BASE_URL=https://<backend-domain>.up.railway.app`.

### Option B: Split Deployment (Vercel Frontend + Render/Railway Backend)
- **Frontend (Vercel)**: Set root directory to `frontend`, build command `npm run build`, output `dist`, and environment variable `VITE_API_BASE_URL=https://<your-backend-domain>`. [frontend/vercel.json](frontend/vercel.json) handles React Router SPA rewrites.
- **Backend (Render / Railway)**: Deploy using [render.yaml](render.yaml) or [Dockerfile](Dockerfile) with managed PostgreSQL and `CORS_ORIGINS` / `CORS_ORIGIN_REGEX` configured for your Vercel domain.

---

## Running Automated Tests

```bash
# Backend pytest suite (auth, upload/cleaning, schema config, anti-leakage, SHAP, CLV, Excel/PDF reports)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend production build check
cd ../frontend
npm run build
```
