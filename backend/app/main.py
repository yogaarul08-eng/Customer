from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import analytics, auth, datasets, ml, predictions, reports
from app.core.config import get_settings
from app.core.database import engine, init_db

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Customer360 AI API",
    description="Enterprise Customer Churn Prediction, Explainable AI, CLV & Retention Platform",
    version="1.1.0",
    lifespan=lifespan,
)

cors_kwargs = {
    "allow_origins": settings.cors_origins_list,
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if settings.CORS_ORIGIN_REGEX:
    cors_kwargs["allow_origin_regex"] = settings.CORS_ORIGIN_REGEX

app.add_middleware(CORSMiddleware, **cors_kwargs)

app.include_router(auth.router)
app.include_router(datasets.router)
app.include_router(ml.router)
app.include_router(predictions.router)
app.include_router(analytics.router)
app.include_router(reports.router)


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "app": settings.APP_NAME,
        "database_dialect": engine.dialect.name,
        "version": "1.1.0",
    }


# Serve built React SPA when STATIC_DIR exists (single-container production deployments)
_static_candidates = [
    Path(settings.STATIC_DIR),
    Path(__file__).resolve().parents[3] / "frontend" / "dist",
]
_static_dir = next((p for p in _static_candidates if p.exists() and (p / "index.html").exists()), None)

if _static_dir is not None:
    _assets_dir = _static_dir / "assets"
    if _assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="frontend_assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = _static_dir / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_static_dir / "index.html")
