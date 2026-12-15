# Stage 1: Build React + Tailwind + Plotly frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Python FastAPI + ML + SHAP runtime serving API & SPA
FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# libgomp1 is required by XGBoost on Debian slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY backend/ ./
COPY sample_data/ /app/sample_data/
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

ENV SAMPLE_DATA_DIR=/app/sample_data \
    STATIC_DIR=/app/frontend/dist \
    ARTIFACTS_DIR=/app/backend/artifacts

RUN mkdir -p /app/backend/artifacts

EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
