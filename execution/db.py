"""
Multi-User Database Layer (SQLite locally, PostgreSQL in production)
====================================================================
Every user has fully isolated:
- Strava OAuth tokens & synced runs (`strava_tokens`, `activities`)
- Running habits & daily check-ins (`habits`, `habit_logs`)
- Reflection journal entries (`journal_entries`)
- Adaptive training plans & AI Coach chat history (`training_plans`, `coach_messages`)

Automatically migrates v1 single-user SQLite tables cleanly without losing
any already-connected Strava token!
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from typing import Any, Iterator

from execution.config import DATABASE_URL, SQLITE_PATH

IS_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))


def _adapt_sql(sql: str) -> str:
    return sql.replace("?", "%s") if IS_POSTGRES else sql


class DBWrapper:
    def __init__(self, conn: Any, is_postgres: bool) -> None:
        self._conn = conn
        self._is_postgres = is_postgres

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        adapted = _adapt_sql(sql)
        if self._is_postgres:
            cur = self._conn.cursor()
            cur.execute(adapted, params)
            return cur
        return self._conn.execute(adapted, params)

    def fetchall(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        cur = self.execute(sql, params)
        cols = [d[0] for d in cur.description] if cur.description else []
        rows = cur.fetchall()
        return [dict(zip(cols, r)) for r in rows]

    def fetchone(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        cur = self.execute(sql, params)
        cols = [d[0] for d in cur.description] if cur.description else []
        row = cur.fetchone()
        return dict(zip(cols, row)) if row is not None else None


@contextmanager
def get_db() -> Iterator[DBWrapper]:
    if IS_POSTGRES:
        import psycopg2

        conn = psycopg2.connect(DATABASE_URL)
        try:
            wrapper = DBWrapper(conn, is_postgres=True)
            yield wrapper
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(SQLITE_PATH))
        conn.row_factory = sqlite3.Row
        try:
            wrapper = DBWrapper(conn, is_postgres=False)
            yield wrapper
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def _sqlite_columns(db: DBWrapper, table: str) -> set[str]:
    rows = db.fetchall(f"PRAGMA table_info({table})")
    return {r["name"] for r in rows}


def _migrate_v1_sqlite_if_needed(db: DBWrapper) -> None:
    """
    Upgrade v1 single-user SQLite tables to v2 multi-user tables while
    preserving any existing Strava OAuth token (assigned temporarily to user_id=0
    until the first real account claims it).
    """
    if IS_POSTGRES:
        return

    tables = {
        r["name"]
        for r in db.fetchall("SELECT name FROM sqlite_master WHERE type='table'")
    }

    if "strava_tokens" in tables and "user_id" not in _sqlite_columns(db, "strava_tokens"):
        old_tokens = db.fetchall("SELECT * FROM strava_tokens")
        db.execute("DROP TABLE strava_tokens")
        db.execute(
            """
            CREATE TABLE strava_tokens (
                user_id INTEGER PRIMARY KEY,
                athlete_id BIGINT,
                athlete_name TEXT,
                access_token TEXT NOT NULL,
                refresh_token TEXT NOT NULL,
                expires_at BIGINT NOT NULL,
                last_synced_at TEXT
            )
            """
        )
        for t in old_tokens:
            db.execute(
                """
                INSERT INTO strava_tokens (user_id, athlete_id, athlete_name, access_token, refresh_token, expires_at, last_synced_at)
                VALUES (0, ?, ?, ?, ?, ?, ?)
                """,
                (
                    t.get("athlete_id"),
                    t.get("athlete_name"),
                    t["access_token"],
                    t["refresh_token"],
                    t["expires_at"],
                    t.get("last_synced_at"),
                ),
            )

    if "activities" in tables and "user_id" not in _sqlite_columns(db, "activities"):
        old_real = db.fetchall("SELECT * FROM activities WHERE is_sample = 0")
        db.execute("DROP TABLE activities")
        db.execute(
            """
            CREATE TABLE activities (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                strava_id BIGINT NOT NULL,
                name TEXT NOT NULL,
                start_date_utc TEXT NOT NULL,
                start_date_local TEXT NOT NULL,
                run_date TEXT NOT NULL,
                run_type TEXT NOT NULL DEFAULT 'easy',
                sport_type TEXT NOT NULL DEFAULT 'Run',
                distance_m REAL NOT NULL,
                moving_time_s INTEGER NOT NULL,
                elapsed_time_s INTEGER NOT NULL,
                elevation_gain_m REAL NOT NULL DEFAULT 0,
                average_speed_mps REAL NOT NULL DEFAULT 0,
                max_speed_mps REAL DEFAULT 0,
                average_hr REAL,
                max_hr REAL,
                average_cadence REAL,
                suffer_score REAL,
                workout_type_raw INTEGER,
                map_summary_polyline TEXT,
                splits_json TEXT,
                shoe_id INTEGER,
                is_sample INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, strava_id)
            )
            """
        )

        # Safe column migration for shoe_id on existing activities tables
        for a in old_real:
            db.execute(
                """
                INSERT INTO activities (
                    user_id, strava_id, name, start_date_utc, start_date_local, run_date,
                    run_type, sport_type, distance_m, moving_time_s, elapsed_time_s,
                    elevation_gain_m, average_speed_mps, max_speed_mps, average_hr,
                    max_hr, average_cadence, suffer_score, workout_type_raw,
                    map_summary_polyline, splits_json, is_sample, updated_at
                ) VALUES (0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (
                    a["strava_id"], a["name"], a["start_date_utc"], a["start_date_local"],
                    a["run_date"], a["run_type"], a["sport_type"], a["distance_m"],
                    a["moving_time_s"], a["elapsed_time_s"], a["elevation_gain_m"],
                    a["average_speed_mps"], a["max_speed_mps"], a["average_hr"],
                    a["max_hr"], a["average_cadence"], a["suffer_score"],
                    a["workout_type_raw"], a["map_summary_polyline"], a["splits_json"],
                    a["updated_at"],
                ),
            )

    if "journal_entries" in tables and "user_id" not in _sqlite_columns(db, "journal_entries"):
        db.execute("DROP TABLE journal_entries")

    if "training_plans" in tables and "user_id" not in _sqlite_columns(db, "training_plans"):
        db.execute("DROP TABLE training_plans")


def init_db() -> None:
    """Create all multi-user tables if they do not exist yet."""
    id_col = "SERIAL PRIMARY KEY" if IS_POSTGRES else "INTEGER PRIMARY KEY AUTOINCREMENT"

    with get_db() as db:
        _migrate_v1_sqlite_if_needed(db)

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS users (
                id {id_col},
                email TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                bio TEXT DEFAULT '',
                avatar_url TEXT DEFAULT '',
                avatar_color TEXT DEFAULT '#223661',
                weekly_goal_km REAL NOT NULL DEFAULT 30.0,
                is_demo INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )

        # Safe column migration for existing databases
        if not IS_POSTGRES:
            user_cols = _sqlite_columns(db, "users")
            if "bio" not in user_cols:
                db.execute("ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''")
            if "avatar_url" not in user_cols:
                db.execute("ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''")
            if "avatar_color" not in user_cols:
                db.execute("ALTER TABLE users ADD COLUMN avatar_color TEXT DEFAULT '#223661'")
            if "weekly_goal_km" not in user_cols:
                db.execute("ALTER TABLE users ADD COLUMN weekly_goal_km REAL NOT NULL DEFAULT 30.0")
        else:
            db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT ''")
            db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT ''")
            db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_color TEXT DEFAULT '#223661'")
            db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_goal_km REAL NOT NULL DEFAULT 30.0")

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS strava_app_creds (
                user_id INTEGER PRIMARY KEY,
                client_id TEXT NOT NULL,
                client_secret TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS activities (
                id {id_col},
                user_id INTEGER NOT NULL,
                strava_id BIGINT NOT NULL,
                name TEXT NOT NULL,
                start_date_utc TEXT NOT NULL,
                start_date_local TEXT NOT NULL,
                run_date TEXT NOT NULL,
                run_type TEXT NOT NULL DEFAULT 'easy',
                sport_type TEXT NOT NULL DEFAULT 'Run',
                distance_m REAL NOT NULL,
                moving_time_s INTEGER NOT NULL,
                elapsed_time_s INTEGER NOT NULL,
                elevation_gain_m REAL NOT NULL DEFAULT 0,
                average_speed_mps REAL NOT NULL DEFAULT 0,
                max_speed_mps REAL DEFAULT 0,
                average_hr REAL,
                max_hr REAL,
                average_cadence REAL,
                suffer_score REAL,
                workout_type_raw INTEGER,
                map_summary_polyline TEXT,
                splits_json TEXT,
                shoe_id INTEGER,
                is_sample INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, strava_id)
            )
            """
        )

        # Safe column migration for shoe_id on existing activities tables
        if not IS_POSTGRES:
            act_cols = _sqlite_columns(db, "activities")
            if "shoe_id" not in act_cols:
                db.execute("ALTER TABLE activities ADD COLUMN shoe_id INTEGER")
        else:
            db.execute("ALTER TABLE activities ADD COLUMN IF NOT EXISTS shoe_id INTEGER")

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS strava_tokens (
                user_id INTEGER PRIMARY KEY,
                athlete_id BIGINT,
                athlete_name TEXT,
                access_token TEXT NOT NULL,
                refresh_token TEXT NOT NULL,
                expires_at BIGINT NOT NULL,
                last_synced_at TEXT
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS journal_entries (
                id {id_col},
                user_id INTEGER NOT NULL,
                run_date TEXT NOT NULL,
                activity_strava_id BIGINT,
                rpe INTEGER NOT NULL,
                feeling TEXT NOT NULL,
                sleep_hours REAL,
                sleep_quality INTEGER,
                time_of_day TEXT,
                route_name TEXT,
                notes TEXT DEFAULT '',
                is_sample INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS training_plans (
                id {id_col},
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                mode TEXT NOT NULL,
                target_distance_km REAL,
                target_date TEXT,
                target_time_s INTEGER,
                days_per_week INTEGER NOT NULL,
                preferred_days_json TEXT NOT NULL,
                baseline_weekly_km REAL NOT NULL,
                plan_json TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS habits (
                id {id_col},
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'running',
                target_per_week INTEGER NOT NULL DEFAULT 4,
                auto_sync_strava INTEGER NOT NULL DEFAULT 0,
                archived INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS habit_logs (
                id {id_col},
                user_id INTEGER NOT NULL,
                habit_id INTEGER NOT NULL,
                log_date TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                UNIQUE(habit_id, log_date)
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS coach_messages (
                id {id_col},
                user_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                plan_applied INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS notification_prefs (
                user_id INTEGER PRIMARY KEY,
                enabled INTEGER NOT NULL DEFAULT 0,
                reminder_time TEXT NOT NULL DEFAULT '07:00',
                include_workout INTEGER NOT NULL DEFAULT 1,
                include_strength INTEGER NOT NULL DEFAULT 1,
                include_habits INTEGER NOT NULL DEFAULT 1,
                last_sent_date TEXT,
                updated_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS push_subscriptions (
                id {id_col},
                user_id INTEGER NOT NULL,
                endpoint TEXT UNIQUE NOT NULL,
                p256dh TEXT NOT NULL,
                auth TEXT NOT NULL,
                user_agent TEXT DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS shoes (
                id {id_col},
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                brand TEXT DEFAULT '',
                max_km REAL NOT NULL DEFAULT 700.0,
                initial_km REAL NOT NULL DEFAULT 0.0,
                is_default INTEGER NOT NULL DEFAULT 0,
                retired INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )

        db.execute(
            f"""
            CREATE TABLE IF NOT EXISTS race_checklist (
                id {id_col},
                user_id INTEGER NOT NULL,
                race_key TEXT NOT NULL,
                item_key TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, race_key, item_key)
            )
            """
        )
