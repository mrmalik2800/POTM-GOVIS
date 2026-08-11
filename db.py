# ==========================================================
# db.py  -  Optional Postgres storage layer.
#
# If a DATABASE_URL environment variable is present (Render sets
# this automatically once you attach a Postgres database to this
# service), all voter/app-user data is stored there instead of the
# JSON files - so edits survive restarts, redeploys, and crashes.
#
# If DATABASE_URL is NOT set, USE_DB is False and server.py keeps
# using the JSON files exactly like before. This means the app
# keeps working immediately, before you've set up Postgres.
#
# The very first time Postgres is connected, db_seed_if_empty()
# copies whatever is currently in the JSON file into the database,
# so the existing dataset isn't lost during the switch-over.
# ==========================================================

import os
import json

DATABASE_URL = os.environ.get("DATABASE_URL", "")

# Render (and most Postgres hosts) hand out URLs starting with
# "postgres://", but modern SQLAlchemy requires "postgresql://".
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

USE_DB = bool(DATABASE_URL)

engine = None
SessionLocal = None
Record = None

if USE_DB:
    from sqlalchemy import create_engine, Column, Integer, String, JSON
    from sqlalchemy.orm import sessionmaker, declarative_base

    Base = declarative_base()

    class Record(Base):  # noqa: F811
        __tablename__ = "records"
        id = Column(Integer, primary_key=True)
        collection = Column(String(64), index=True, nullable=False)
        key = Column(String(255), index=True)
        data = Column(JSON, nullable=False)

    engine = create_engine(DATABASE_URL, pool_pre_ping=True)
    SessionLocal = sessionmaker(bind=engine)
    Base.metadata.create_all(engine)
    print("[STARTUP] Connected to Postgres - data will persist across restarts/redeploys.")
else:
    print("[STARTUP] No DATABASE_URL set - using local JSON files "
          "(fine for local dev, but edits will be lost on Render redeploys "
          "until Postgres is attached).")


def db_load_collection(collection):
    with SessionLocal() as session:
        rows = session.query(Record).filter_by(collection=collection).all()
        return [r.data for r in rows]


def db_save_collection(collection, records, key_field=None):
    """Replace the ENTIRE collection with the given list of records."""
    with SessionLocal() as session:
        session.query(Record).filter_by(collection=collection).delete()
        for rec in records:
            key_val = str(rec.get(key_field, "")).strip() if key_field else None
            session.add(Record(collection=collection, key=key_val, data=rec))
        session.commit()


def db_seed_if_empty(collection, json_path, key_field=None):
    if not USE_DB:
        return
    with SessionLocal() as session:
        existing = session.query(Record).filter_by(collection=collection).count()
        if existing > 0:
            print(f"[STARTUP] '{collection}' already has {existing} records in Postgres.")
            return
    if os.path.exists(json_path):
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if data:
            db_save_collection(collection, data, key_field=key_field)
            print(f"[STARTUP] Seeded '{collection}' into Postgres from "
                  f"{json_path} ({len(data)} records).")
