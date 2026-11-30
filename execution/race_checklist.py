"""
Race-Day Countdown & Taper Checklist (Multi-User)
=================================================
Reads the athlete's active target race from their latest training plan and
tracks interactive taper / race-day readiness checklist items.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.dashboard_metrics import format_duration
from execution.db import get_db
from execution.training_plan import get_latest_training_plan

DEFAULT_TAPER_ITEMS = [
    (
        "taper_volume",
        "Dial back volume & prioritize 8h sleep",
        "Keep legs fresh with short easy runs + strides in race week",
    ),
    (
        "pacing_plan",
        "Lock in race pacing splits & strategy",
        "Review even/negative split targets in the Race Predictor tab",
    ),
    (
        "kit_shoes",
        "Test race-day shoes, socks & apparel",
        "Nothing brand-new on race day — avoid blisters & chafing",
    ),
    (
        "fuel_hydrate",
        "Carb-load & hydrate with electrolytes",
        "Increase carbs 24–48h prior and plan humid-weather fluids",
    ),
    (
        "pack_gear",
        "Lay out bib, pins, watch & nutrition",
        "Charge GPS watch to 100% and pack gels/salts the night before",
    ),
    (
        "warmup_plan",
        "Plan arrival & 10–15 min warm-up",
        "Arrive early, light jog + dynamic mobility before the gun",
    ),
]


def get_race_countdown(user_id: int) -> dict[str, Any]:
    plan = get_latest_training_plan(user_id)
    if plan.get("mode") != "race":
        return {"has_race": False}

    today = datetime.now(MALAYSIA_TZ).date()
    target_date_str = plan.get("target_date")
    if not target_date_str and plan.get("weeks"):
        target_date_str = plan["weeks"][-1].get("end_date")

    days_remaining: int | None = None
    if target_date_str:
        try:
            race_dt = date.fromisoformat(str(target_date_str))
            days_remaining = (race_dt - today).days
        except ValueError:
            days_remaining = None

    dist_km = float(plan.get("target_distance_km") or 10.0)
    race_key = f"{target_date_str or 'race'}_{dist_km:.1f}"

    with get_db() as db:
        rows = db.fetchall(
            "SELECT item_key, completed FROM race_checklist WHERE user_id = ? AND race_key = ?",
            (user_id, race_key),
        )
    done_map = {str(r["item_key"]): bool(r["completed"]) for r in rows}

    checklist = [
        {
            "key": key,
            "title": title,
            "detail": detail,
            "completed": done_map.get(key, False),
        }
        for key, title, detail in DEFAULT_TAPER_ITEMS
    ]
    completed_count = sum(1 for item in checklist if item["completed"])

    # Determine current week phase
    current_phase = "Race Prep"
    today_iso = today.isoformat()
    for wk in plan.get("weeks") or []:
        if wk.get("start_date") <= today_iso <= wk.get("end_date"):
            current_phase = str(wk.get("phase") or "Race Prep")
            break
    if days_remaining is not None:
        if days_remaining < 0:
            current_phase = "Race Completed"
        elif days_remaining == 0:
            current_phase = "Race Day!"
        elif days_remaining <= 10:
            current_phase = "Race Taper"

    target_time_s = plan.get("target_time_s")
    route_name = (plan.get("route_analysis") or {}).get("route_name")

    return {
        "has_race": True,
        "race_key": race_key,
        "target_distance_km": dist_km,
        "target_date": target_date_str,
        "days_remaining": days_remaining,
        "target_time_s": target_time_s,
        "target_time_fmt": format_duration(target_time_s) if target_time_s else None,
        "event_description": plan.get("event_description"),
        "route_name": route_name,
        "phase": current_phase,
        "is_taper_window": days_remaining is not None and 0 <= days_remaining <= 14,
        "completed_count": completed_count,
        "total_count": len(checklist),
        "checklist": checklist,
    }


def toggle_checklist_item(user_id: int, race_key: str, item_key: str) -> dict[str, Any]:
    valid_keys = {k for k, _, _ in DEFAULT_TAPER_ITEMS}
    if item_key not in valid_keys:
        raise ValueError("Invalid checklist item.")

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        existing = db.fetchone(
            "SELECT id, completed FROM race_checklist WHERE user_id = ? AND race_key = ? AND item_key = ?",
            (user_id, race_key, item_key),
        )
        if existing:
            new_val = 0 if bool(existing["completed"]) else 1
            db.execute(
                "UPDATE race_checklist SET completed = ?, updated_at = ? WHERE id = ?",
                (new_val, now_iso, existing["id"]),
            )
        else:
            db.execute(
                """
                INSERT INTO race_checklist (user_id, race_key, item_key, completed, updated_at)
                VALUES (?, ?, ?, 1, ?)
                """,
                (user_id, race_key, item_key, now_iso),
            )
    return get_race_countdown(user_id)
