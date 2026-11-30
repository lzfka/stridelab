"""
Module 8: Today's Agenda & Web Push Reminder Notifications
==========================================================
Assembles each runner's personalized Today's Agenda (scheduled run, strength
training, and pending daily habits) in Malaysia Standard Time (UTC+8) and
delivers Web Push notifications on schedule or on demand.

VAPID keys are read from `.env` if provided, or auto-generated once on first
use and persisted in the `app_settings` table so Web Push works out of the box.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from datetime import datetime
from typing import Any

from execution.config import (
    MALAYSIA_TZ,
    VAPID_PRIVATE_KEY,
    VAPID_PUBLIC_KEY,
    VAPID_SUBJECT,
)
from execution.db import get_db
from execution.habits import get_habits_overview
from execution.training_plan import ALL_WEEKDAYS, get_latest_training_plan

logger = logging.getLogger(__name__)

TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from pywebpush import WebPushException, webpush

    WEBPUSH_AVAILABLE = True
except Exception:  # pragma: no cover - optional runtime dependency fallback
    WEBPUSH_AVAILABLE = False
    WebPushException = Exception  # type: ignore[misc,assignment]
    webpush = None  # type: ignore[assignment]


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def get_or_create_vapid_keys() -> tuple[str | None, str | None]:
    """Return (public_key_b64url, private_key_pem_or_b64url), generating once if needed."""
    if VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY:
        return VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY

    if not WEBPUSH_AVAILABLE:
        return None, None

    with get_db() as db:
        pub_row = db.fetchone("SELECT value FROM app_settings WHERE key = 'vapid_public_key'")
        priv_row = db.fetchone("SELECT value FROM app_settings WHERE key = 'vapid_private_key'")
        if pub_row and priv_row and pub_row.get("value") and priv_row.get("value"):
            return str(pub_row["value"]), str(priv_row["value"])

        # Generate a P-256 keypair for Web Push VAPID
        private_key = ec.generate_private_key(ec.SECP256R1())
        public_bytes = private_key.public_key().public_bytes(
            encoding=serialization.Encoding.X962,
            format=serialization.PublicFormat.UncompressedPoint,
        )
        private_num = private_key.private_numbers().private_value.to_bytes(32, "big")
        pub_b64 = _b64url(public_bytes)
        priv_b64 = _b64url(private_num)

        db.execute(
            "DELETE FROM app_settings WHERE key IN ('vapid_public_key', 'vapid_private_key')"
        )
        db.execute(
            "INSERT INTO app_settings (key, value) VALUES ('vapid_public_key', ?)",
            (pub_b64,),
        )
        db.execute(
            "INSERT INTO app_settings (key, value) VALUES ('vapid_private_key', ?)",
            (priv_b64,),
        )
        return pub_b64, priv_b64


def get_notification_prefs(user_id: int) -> dict[str, Any]:
    with get_db() as db:
        row = db.fetchone(
            """
            SELECT enabled, reminder_time, include_workout, include_strength,
                   include_habits, last_sent_date, updated_at
            FROM notification_prefs
            WHERE user_id = ?
            """,
            (user_id,),
        )
    if not row:
        return {
            "enabled": False,
            "reminder_time": "07:00",
            "include_workout": True,
            "include_strength": True,
            "include_habits": True,
            "last_sent_date": None,
        }
    return {
        "enabled": bool(row["enabled"]),
        "reminder_time": str(row["reminder_time"] or "07:00"),
        "include_workout": bool(row["include_workout"]),
        "include_strength": bool(row["include_strength"]),
        "include_habits": bool(row["include_habits"]),
        "last_sent_date": row.get("last_sent_date"),
    }


def update_notification_prefs(
    user_id: int,
    enabled: bool | None = None,
    reminder_time: str | None = None,
    include_workout: bool | None = None,
    include_strength: bool | None = None,
    include_habits: bool | None = None,
) -> dict[str, Any]:
    cur = get_notification_prefs(user_id)
    new_enabled = cur["enabled"] if enabled is None else bool(enabled)
    new_time = cur["reminder_time"] if reminder_time is None else reminder_time.strip()
    if not TIME_RE.match(new_time):
        raise ValueError("Reminder time must be in HH:MM 24-hour format (e.g., 07:00).")
    new_workout = cur["include_workout"] if include_workout is None else bool(include_workout)
    new_strength = cur["include_strength"] if include_strength is None else bool(include_strength)
    new_habits = cur["include_habits"] if include_habits is None else bool(include_habits)
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()

    # If the user changed the reminder time to a future slot today, allow today's reminder to fire
    last_sent = cur["last_sent_date"]
    if reminder_time is not None and new_time != cur["reminder_time"]:
        now_hhmm = datetime.now(MALAYSIA_TZ).strftime("%H:%M")
        if new_time > now_hhmm:
            last_sent = None

    with get_db() as db:
        existing = db.fetchone(
            "SELECT user_id FROM notification_prefs WHERE user_id = ?", (user_id,)
        )
        if existing:
            db.execute(
                """
                UPDATE notification_prefs
                SET enabled = ?, reminder_time = ?, include_workout = ?,
                    include_strength = ?, include_habits = ?, last_sent_date = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (
                    1 if new_enabled else 0,
                    new_time,
                    1 if new_workout else 0,
                    1 if new_strength else 0,
                    1 if new_habits else 0,
                    last_sent,
                    now_iso,
                    user_id,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO notification_prefs (
                    user_id, enabled, reminder_time, include_workout,
                    include_strength, include_habits, last_sent_date, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    1 if new_enabled else 0,
                    new_time,
                    1 if new_workout else 0,
                    1 if new_strength else 0,
                    1 if new_habits else 0,
                    last_sent,
                    now_iso,
                ),
            )
    return get_notification_prefs(user_id)


def save_push_subscription(
    user_id: int,
    endpoint: str,
    p256dh: str,
    auth: str,
    user_agent: str = "",
) -> int:
    clean_ep = endpoint.strip()
    if not clean_ep.startswith(("https://", "http://")):
        raise ValueError("Invalid push subscription endpoint.")
    if not p256dh.strip() or not auth.strip():
        raise ValueError("Push subscription keys (p256dh, auth) are required.")

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        existing = db.fetchone(
            "SELECT id FROM push_subscriptions WHERE endpoint = ?", (clean_ep,)
        )
        if existing:
            db.execute(
                """
                UPDATE push_subscriptions
                SET user_id = ?, p256dh = ?, auth = ?, user_agent = ?, created_at = ?
                WHERE endpoint = ?
                """,
                (user_id, p256dh.strip(), auth.strip(), user_agent[:240], now_iso, clean_ep),
            )
        else:
            db.execute(
                """
                INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (user_id, clean_ep, p256dh.strip(), auth.strip(), user_agent[:240], now_iso),
            )
        row = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?", (user_id,)
        )
    return int(row["cnt"]) if row else 0


def delete_push_subscription(user_id: int, endpoint: str | None = None) -> int:
    with get_db() as db:
        if endpoint:
            db.execute(
                "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
                (user_id, endpoint.strip()),
            )
        else:
            db.execute("DELETE FROM push_subscriptions WHERE user_id = ?", (user_id,))
        row = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?", (user_id,)
        )
    return int(row["cnt"]) if row else 0


def get_subscriptions_count(user_id: int) -> int:
    with get_db() as db:
        row = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?", (user_id,)
        )
    return int(row["cnt"]) if row else 0


def build_today_agenda(
    user_id: int,
    prefs: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble today's running workout, strength session, pending habits, and notification copy."""
    now_my = datetime.now(MALAYSIA_TZ)
    today = now_my.date()
    today_iso = today.isoformat()
    day_abbr = ALL_WEEKDAYS[today.weekday()]
    day_label = today.strftime("%A, %d %b")

    if prefs is None:
        prefs = get_notification_prefs(user_id)

    plan = get_latest_training_plan(user_id)
    weeks = plan.get("weeks") or []

    matched_week: dict[str, Any] | None = None
    for wk in weeks:
        if wk.get("start_date") <= today_iso <= wk.get("end_date"):
            matched_week = wk
            break
    if matched_week is None and weeks:
        # Plan starts next Monday (or finished): preview matching weekday from Week 1
        matched_week = weeks[0]

    run_session = None
    strength_session = None
    week_number = None
    week_phase = None

    if matched_week:
        week_number = matched_week.get("week_number")
        week_phase = matched_week.get("phase")
        for s in matched_week.get("sessions") or []:
            if s.get("day") == day_abbr:
                run_session = {
                    "title": s["title"],
                    "run_type": s["run_type"],
                    "distance_km": s["distance_km"],
                    "target_pace": s["target_pace"],
                    "description": s["description"],
                }
                break
        for st in matched_week.get("strength_sessions") or []:
            if st.get("day") == day_abbr:
                strength_session = {
                    "title": st["title"],
                    "focus": st["focus"],
                    "optional": bool(st.get("optional", True)),
                }
                break

    habits_overview = get_habits_overview(user_id)
    habits_list = habits_overview.get("habits") or []
    habits_done = sum(1 for h in habits_list if h.get("today_done"))
    habits_pending = [str(h["title"]) for h in habits_list if not h.get("today_done")]

    # Build crisp push notification title & body based on user preferences
    use_run = run_session if prefs.get("include_workout", True) else None
    use_strength = strength_session if prefs.get("include_strength", True) else None
    use_habits = bool(prefs.get("include_habits", True))

    if use_run:
        title = f"Today's Run: {use_run['distance_km']} km {use_run['title']}"
        url = "/?tab=plan"
    elif use_strength:
        title = f"Today's Strength: {use_strength['title']}"
        url = "/?tab=plan"
    else:
        title = "Today's Agenda: Rest & Recovery"
        url = "/?tab=habits" if (use_habits and habits_pending) else "/?tab=plan"

    body_parts: list[str] = []
    if use_run:
        body_parts.append(f"Target pace {use_run['target_pace']}")
    if use_strength:
        body_parts.append(
            f"+ Strength: {use_strength['title']}" if use_run else f"Focus: {use_strength['focus']}"
        )
    if not use_run and not use_strength:
        body_parts.append("Light mobility, hydration & recovery")

    if use_habits and habits_list:
        if habits_pending:
            preview = ", ".join(habits_pending[:2])
            extra = f" +{len(habits_pending) - 2} more" if len(habits_pending) > 2 else ""
            body_parts.append(f"{len(habits_pending)} habits left ({preview}{extra})")
        else:
            body_parts.append("All daily habits complete")

    body = " · ".join(body_parts) if body_parts else "Open StrideLab to check your training agenda."

    return {
        "date": today_iso,
        "day_abbr": day_abbr,
        "day_label": day_label,
        "week_number": week_number,
        "week_phase": week_phase,
        "run": run_session,
        "strength": strength_session,
        "is_rest_day": run_session is None and strength_session is None,
        "habits_total": len(habits_list),
        "habits_done": habits_done,
        "habits_pending": habits_pending,
        "notification": {
            "title": title,
            "body": body,
            "url": url,
            "tag": f"stridelab-agenda-{today_iso}",
        },
    }


def get_notification_settings_payload(user_id: int) -> dict[str, Any]:
    prefs = get_notification_prefs(user_id)
    pub_key, _ = get_or_create_vapid_keys()
    return {
        "prefs": prefs,
        "web_push_ready": bool(WEBPUSH_AVAILABLE and pub_key),
        "vapid_public_key": pub_key,
        "subscriptions_count": get_subscriptions_count(user_id),
        "agenda": build_today_agenda(user_id, prefs=prefs),
    }


def send_agenda_push_to_user(
    user_id: int,
    mark_sent_today: bool = False,
) -> dict[str, Any]:
    """Deliver Today's Agenda via Web Push to all subscribed devices for this user."""
    prefs = get_notification_prefs(user_id)
    agenda = build_today_agenda(user_id, prefs=prefs)
    pub_key, priv_key = get_or_create_vapid_keys()

    with get_db() as db:
        subs = db.fetchall(
            "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
            (user_id,),
        )

    sent = 0
    failed = 0
    expired_ids: list[int] = []
    errors: list[str] = []

    if WEBPUSH_AVAILABLE and pub_key and priv_key and subs and webpush is not None:
        payload_str = json.dumps(agenda["notification"])
        for sub in subs:
            try:
                webpush(
                    subscription_info={
                        "endpoint": sub["endpoint"],
                        "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                    },
                    data=payload_str,
                    vapid_private_key=priv_key,
                    vapid_claims={"sub": VAPID_SUBJECT},
                    ttl=60 * 60 * 6,
                )
                sent += 1
            except WebPushException as exc:
                failed += 1
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status in (404, 410):
                    expired_ids.append(int(sub["id"]))
                else:
                    errors.append(str(exc)[:180])
            except Exception as exc:
                failed += 1
                errors.append(str(exc)[:180])

    if expired_ids:
        with get_db() as db:
            for sid in expired_ids:
                db.execute("DELETE FROM push_subscriptions WHERE id = ?", (sid,))

    if mark_sent_today and sent > 0:
        today_iso = datetime.now(MALAYSIA_TZ).date().isoformat()
        with get_db() as db:
            db.execute(
                "UPDATE notification_prefs SET last_sent_date = ? WHERE user_id = ?",
                (today_iso, user_id),
            )

    return {
        "ok": True,
        "sent": sent,
        "failed": failed,
        "subscriptions_count": max(0, len(subs) - len(expired_ids)),
        "web_push_ready": bool(WEBPUSH_AVAILABLE and pub_key),
        "errors": errors,
        "agenda": agenda,
    }


def dispatch_due_daily_reminders() -> dict[str, Any]:
    """Check all users with daily reminders enabled and send pushes when reminder_time is reached."""
    if not WEBPUSH_AVAILABLE:
        return {"checked": 0, "sent_users": 0, "sent_devices": 0}

    now_my = datetime.now(MALAYSIA_TZ)
    today_iso = now_my.date().isoformat()
    current_hhmm = now_my.strftime("%H:%M")

    with get_db() as db:
        due_rows = db.fetchall(
            """
            SELECT user_id, reminder_time, last_sent_date
            FROM notification_prefs
            WHERE enabled = 1
              AND reminder_time <= ?
              AND (last_sent_date IS NULL OR last_sent_date != ?)
            """,
            (current_hhmm, today_iso),
        )

    sent_users = 0
    sent_devices = 0
    for row in due_rows:
        uid = int(row["user_id"])
        try:
            res = send_agenda_push_to_user(uid, mark_sent_today=True)
            if res["sent"] > 0:
                sent_users += 1
                sent_devices += int(res["sent"])
        except Exception as exc:
            logger.warning("Failed to dispatch daily reminder for user %s: %s", uid, exc)

    return {
        "checked": len(due_rows),
        "sent_users": sent_users,
        "sent_devices": sent_devices,
    }
