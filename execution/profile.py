"""
Single-User Owner Profile
=========================
StrideLab runs as a personal single-user application with no login or accounts.
Automatically loads or initializes the sole owner profile and starter habits.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from execution.config import MALAYSIA_TZ, OWNER_NAME
from execution.db import get_db

DEFAULT_HABITS = [
    ("Complete Scheduled Run", "running", 4, 1),
    ("Post-Run Stretch & Mobility", "recovery", 4, 0),
    ("Strength / Core Session", "strength", 2, 0),
    ("Hydration (2.5L+)", "nutrition", 7, 0),
    ("7+ Hours Sleep", "sleep", 6, 0),
]


def _seed_default_habits(db: Any, user_id: int, now_iso: str) -> None:
    existing = db.fetchone("SELECT COUNT(*) AS cnt FROM habits WHERE user_id = ?", (user_id,))
    if existing and int(existing["cnt"]) > 0:
        return
    for title, category, target, auto_sync in DEFAULT_HABITS:
        db.execute(
            """
            INSERT INTO habits (user_id, title, category, target_per_week, auto_sync_strava, archived, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (user_id, title, category, target, auto_sync, now_iso),
        )


def _serialize_profile(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "name": row["name"],
        "bio": row.get("bio") or "",
        "avatar_url": row.get("avatar_url") or "",
        "avatar_color": row.get("avatar_color") or "#223661",
        "weekly_goal_km": float(row.get("weekly_goal_km") or 30.0),
        "created_at": row.get("created_at"),
    }


def get_or_create_owner() -> dict[str, Any]:
    """Return the sole owner profile, initializing it automatically if needed."""
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        row = db.fetchone(
            """
            SELECT id, name, bio, avatar_url, avatar_color, weekly_goal_km, created_at
            FROM users
            WHERE is_demo = 0
            ORDER BY id ASC
            LIMIT 1
            """
        )
        if not row:
            db.execute(
                """
                INSERT INTO users (email, name, password_hash, is_demo, created_at)
                VALUES (?, ?, '', 0, ?)
                """,
                ("owner@stridelab.local", OWNER_NAME, now_iso),
            )
            row = db.fetchone(
                """
                SELECT id, name, bio, avatar_url, avatar_color, weekly_goal_km, created_at
                FROM users
                WHERE is_demo = 0
                ORDER BY id ASC
                LIMIT 1
                """
            )
        assert row is not None
        uid = int(row["id"])
        _seed_default_habits(db, uid, now_iso)

        # Claim any legacy v1 Strava connection migrated under user_id = 0
        orphan_token = db.fetchone("SELECT user_id FROM strava_tokens WHERE user_id = 0")
        if orphan_token:
            owner_token = db.fetchone(
                "SELECT user_id FROM strava_tokens WHERE user_id = ?", (uid,)
            )
            if not owner_token:
                db.execute("UPDATE strava_tokens SET user_id = ? WHERE user_id = 0", (uid,))
            db.execute("UPDATE activities SET user_id = ? WHERE user_id = 0", (uid,))

    return _serialize_profile(row)


def update_owner_profile(
    name: str | None = None,
    bio: str | None = None,
    avatar_url: str | None = None,
    avatar_color: str | None = None,
    weekly_goal_km: float | None = None,
) -> dict[str, Any]:
    current = get_or_create_owner()
    user_id = current["id"]

    new_name = name.strip() if name is not None else current["name"]
    if len(new_name) < 2:
        raise ValueError("Display name must be at least 2 characters.")

    new_bio = bio.strip()[:140] if bio is not None else current["bio"]
    new_avatar_url = avatar_url if avatar_url is not None else current["avatar_url"]
    if len(new_avatar_url) > 350_000:
        raise ValueError("Profile photo is too large. Please choose a smaller image.")
    new_color = (avatar_color or current["avatar_color"]).strip()[:20]
    new_goal = (
        max(5.0, min(250.0, float(weekly_goal_km)))
        if weekly_goal_km is not None
        else current["weekly_goal_km"]
    )

    with get_db() as db:
        db.execute(
            """
            UPDATE users
            SET name = ?, bio = ?, avatar_url = ?, avatar_color = ?, weekly_goal_km = ?
            WHERE id = ?
            """,
            (new_name, new_bio, new_avatar_url, new_color, new_goal, user_id),
        )
    return get_or_create_owner()
