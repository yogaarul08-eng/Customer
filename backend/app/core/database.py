from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def _normalize_database_url(database_url: str) -> str:
    if database_url.startswith("postgres://"):
        return database_url.replace("postgres://", "postgresql+psycopg2://", 1)
    if database_url.startswith("postgresql://"):
        return database_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return database_url


def _build_engine(database_url: str):
    database_url = _normalize_database_url(database_url)
    if database_url.startswith("sqlite"):
        engine = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
            future=True,
        )

        @event.listens_for(engine, "connect")
        def _enable_sqlite_fk(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return engine

    return create_engine(
        database_url,
        pool_pre_ping=True,
        pool_size=10,
        max_overflow=20,
        future=True,
    )


settings = get_settings()
engine = _build_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    # Ensure all ORM models are registered on Base.metadata before create_all
    from sqlalchemy import inspect, text
    from app.models import entities  # noqa: F401

    Base.metadata.create_all(bind=engine)

    # Lightweight additive column check for existing DBs upgrading from v1.0
    inspector = inspect(engine)
    if "ml_model_runs" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("ml_model_runs")}
        stmts = []
        if "version" not in existing_cols:
            stmts.append("ALTER TABLE ml_model_runs ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
        if "is_active" not in existing_cols:
            stmts.append(
                "ALTER TABLE ml_model_runs ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE"
                if engine.dialect.name == "postgresql"
                else "ALTER TABLE ml_model_runs ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1"
            )
        if "hyperparameters_json" not in existing_cols:
            stmts.append(
                "ALTER TABLE ml_model_runs ADD COLUMN hyperparameters_json JSON NOT NULL DEFAULT '{}'"
                if engine.dialect.name == "postgresql"
                else "ALTER TABLE ml_model_runs ADD COLUMN hyperparameters_json TEXT NOT NULL DEFAULT '{}'"
            )
        if stmts:
            with engine.begin() as conn:
                for stmt in stmts:
                    conn.execute(text(stmt))
