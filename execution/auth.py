"""
Multi-User Authentication & Account Onboarding
==============================================
Handles user registration, login, starter habit creation, claiming any v1
Strava token for the first real account, and creating a reusable Demo account
for portfolio visitors.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from execution.config import (
    MALAYSIA_TZ,
    create_user_token,
    hash_password,
    verify_password,
)
from execution.db import get_db

DEMO_EMAIL = "demo@stridelab.app"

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


def register_user(name: str, email: str, password: str) -> dict[str, Any]:
    clean_name = name.strip()
    clean_email = email.strip().lower()
    if len(clean_name) < 2:
        raise ValueError("Please enter your name (at least 2 characters).")
    if "@" not in clean_email or "." not in clean_email:
        raise ValueError("Please enter a valid email address.")
    if len(password) < 6:
        raise ValueError("Password must be at least 6 characters long.")

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    pw_hash = hash_password(password)

    with get_db() as db:
        exists = db.fetchone("SELECT id FROM users WHERE email = ?", (clean_email,))
        if exists:
            raise ValueError("An account with this email already exists. Please sign in instead.")

        db.execute(
            """
            INSERT INTO users (email, name, password_hash, is_demo, created_at)
            VALUES (?, ?, ?, 0, ?)
            """,
            (clean_email, clean_name, pw_hash, now_iso),
        )
        user = db.fetchone("SELECT id, email, name, is_demo FROM users WHERE email = ?", (clean_email,))
        assert user is not None
        uid = int(user["id"])

        _seed_default_habits(db, uid, now_iso)

        # If a v1 Strava connection existed (migrated with user_id = 0), attach it automatically
        # to the very first real user who creates an account!
        real_users = db.fetchone("SELECT COUNT(*) AS cnt FROM users WHERE is_demo = 0")
        if real_users and int(real_users["cnt"]) == 1:
            orphan_token = db.fetchone("SELECT user_id FROM strava_tokens WHERE user_id = 0")
            if orphan_token:
                db.execute("UPDATE strava_tokens SET user_id = ? WHERE user_id = 0", (uid,))
                db.execute("UPDATE activities SET user_id = ? WHERE user_id = 0", (uid,))

    token = create_user_token(uid, clean_email, clean_name, is_demo=False)
    full_user = get_user_by_id(uid)
    assert full_user is not None
    return {"token": token, "user": full_user}


def login_user(email: str, password: str) -> dict[str, Any]:
    clean_email = email.strip().lower()
    with get_db() as db:
        user = db.fetchone(
            "SELECT id, email, name, password_hash, is_demo FROM users WHERE email = ?",
            (clean_email,),
        )
    if not user or not verify_password(password, user["password_hash"]):
        raise ValueError("Invalid email or password.")

    uid = int(user["id"])
    token = create_user_token(uid, user["email"], user["name"], is_demo=bool(user["is_demo"]))
    full_user = get_user_by_id(uid)
    assert full_user is not None
    return {"token": token, "user": full_user}


def get_or_create_demo_session() -> dict[str, Any]:
    """Return a live session for the sandboxed Demo account (preloaded with 16w sample data)."""
    from execution.sample_data import seed_sample_data_for_user

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        user = db.fetchone("SELECT id, email, name, is_demo FROM users WHERE email = ?", (DEMO_EMAIL,))
        if not user:
            db.execute(
                """
                INSERT INTO users (email, name, password_hash, is_demo, created_at)
                VALUES (?, 'Demo Runner', ?, 1, ?)
                """,
                (DEMO_EMAIL, hash_password("demo-session-only"), now_iso),
            )
            user = db.fetchone("SELECT id, email, name, is_demo FROM users WHERE email = ?", (DEMO_EMAIL,))
        assert user is not None
        uid = int(user["id"])
        _seed_default_habits(db, uid, now_iso)

    seed_sample_data_for_user(uid)
    token = create_user_token(uid, user["email"], user["name"], is_demo=True)
    full_user = get_user_by_id(uid)
    assert full_user is not None
    return {"token": token, "user": full_user}


def _serialize_user(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "email": row["email"],
        "name": row["name"],
        "bio": row.get("bio") or "",
        "avatar_url": row.get("avatar_url") or "",
        "avatar_color": row.get("avatar_color") or "#223661",
        "weekly_goal_km": float(row.get("weekly_goal_km") or 30.0),
        "is_demo": bool(row["is_demo"]),
        "created_at": row.get("created_at"),
    }


def get_user_by_id(user_id: int) -> dict[str, Any] | None:
    with get_db() as db:
        row = db.fetchone(
            "SELECT id, email, name, bio, avatar_url, avatar_color, weekly_goal_km, is_demo, created_at FROM users WHERE id = ?",
            (user_id,),
        )
    if not row:
        return None
    return _serialize_user(row)


def update_user_profile(
    user_id: int,
    name: str | None = None,
    bio: str | None = None,
    avatar_url: str | None = None,
    avatar_color: str | None = None,
    weekly_goal_km: float | None = None,
) -> dict[str, Any]:
    current = get_user_by_id(user_id)
    if not current:
        raise ValueError("User not found.")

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
    updated = get_user_by_id(user_id)
    assert updated is not None
    return updated
