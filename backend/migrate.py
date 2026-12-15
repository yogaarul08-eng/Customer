"""Idempotent database schema initialization & migration runner."""
from sqlalchemy import inspect
from app.core.database import engine, init_db


def main() -> None:
    init_db()
    inspector = inspect(engine)
    tables = sorted(inspector.get_table_names())
    print(f"[migrate] dialect={engine.dialect.name} tables={tables}")


if __name__ == "__main__":
    main()
