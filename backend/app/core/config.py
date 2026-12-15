from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Customer360 AI"
    ENVIRONMENT: str = "development"
    SECRET_KEY: str = "customer360-dev-secret-key-change-in-production-64bytes"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    DATABASE_URL: str = "sqlite:///./customer360.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    CORS_ORIGIN_REGEX: str = ""
    ARTIFACTS_DIR: str = "./artifacts"
    SAMPLE_DATA_DIR: str = "../sample_data"
    STATIC_DIR: str = "../frontend/dist"
    MAX_UPLOAD_MB: int = 25

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def artifacts_path(self) -> Path:
        path = Path(self.ARTIFACTS_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def sample_data_path(self) -> Path:
        return Path(self.SAMPLE_DATA_DIR)


@lru_cache
def get_settings() -> Settings:
    return Settings()
