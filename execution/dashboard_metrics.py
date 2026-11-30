"""
Module 1: Personal Running Dashboard Analytics (Multi-User)
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone as dt_tz
import json
import time
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.db import get_db


def format_pace(sec_per_km: float | None) -> str:
    if not sec_per_km or sec_per_km <= 0:
        return "--:--"
    total = int(round(sec_per_km))
    mins, secs = divmod(total, 60)
    return f"{mins}:{secs:02d}"


def format_duration(seconds: int | float | None) -> str:
    if not seconds or seconds <= 0:
        return "--:--"
    total = int(round(seconds))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins}:{secs:02d}"


def _fetch_filtered_activities(
    user_id: int,
    range_key: str = "all",
    run_type: str = "all",
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = ["user_id = ?"]
    params: list[Any] = [user_id]

    today = datetime.now(MALAYSIA_TZ).date()
    if start_date:
        clauses.append("run_date >= ?")
        params.append(start_date)
    elif range_key in {"30d", "90d", "180d", "365d"}:
        days = int(range_key[:-1])
        cutoff = (today - timedelta(days=days)).isoformat()
        clauses.append("run_date >= ?")
        params.append(cutoff)

    if end_date:
        clauses.append("run_date <= ?")
        params.append(end_date)

    if run_type and run_type != "all":
        clauses.append("run_type = ?")
        params.append(run_type)

    where_sql = f"WHERE {' AND '.join(clauses)}"
    sql = f"""
        SELECT strava_id, name, start_date_local, run_date, run_type,
               distance_m, moving_time_s, elapsed_time_s, elevation_gain_m,
               average_speed_mps, average_hr, max_hr, average_cadence, shoe_id, is_sample
        FROM activities
        {where_sql}
        ORDER BY start_date_local ASC
    """
    with get_db() as db:
        return db.fetchall(sql, params)


def _compute_personal_bests(all_runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    benchmarks = [
        ("5K", 5.0, 4.85, 6.5),
        ("10K", 10.0, 9.7, 12.5),
        ("15K", 15.0, 14.5, 18.0),
        ("Half Marathon", 21.1, 20.5, 24.0),
    ]
    results = []
    for label, target_km, min_km, max_km in benchmarks:
        best_time = None
        best_run = None
        for r in all_runs:
            dist_km = float(r["distance_m"]) / 1000.0
            if min_km <= dist_km <= max_km and r["moving_time_s"] > 0:
                est_time = (r["moving_time_s"] / dist_km) * target_km
                if best_time is None or est_time < best_time:
                    best_time = est_time
                    best_run = r
        if best_time is None:
            for r in all_runs:
                dist_km = float(r["distance_m"]) / 1000.0
                if dist_km >= min_km and r["moving_time_s"] > 0:
                    est_time = (r["moving_time_s"] / dist_km) * target_km
                    if best_time is None or est_time < best_time:
                        best_time = est_time
                        best_run = r
        if best_time is not None and best_run is not None:
            results.append(
                {
                    "label": label,
                    "distance_km": target_km,
                    "time_s": int(round(best_time)),
                    "time_fmt": format_duration(best_time),
                    "pace_fmt": format_pace(best_time / target_km),
                    "run_date": best_run["run_date"],
                    "run_name": best_run["name"],
                }
            )
    return results


def _compute_weekly_streak(all_runs: list[dict[str, Any]]) -> int:
    if not all_runs:
        return 0
    active_weeks = set()
    for r in all_runs:
        d = date.fromisoformat(r["run_date"])
        iso = d.isocalendar()
        active_weeks.add((iso.year, iso.week))

    cur = datetime.now(MALAYSIA_TZ).date()
    iso_now = cur.isocalendar()
    if (iso_now.year, iso_now.week) not in active_weeks:
        cur = cur - timedelta(days=7)

    streak = 0
    while True:
        iso = cur.isocalendar()
        if (iso.year, iso.week) in active_weeks:
            streak += 1
            cur = cur - timedelta(days=7)
        else:
            break
    return streak


def get_dashboard_data(
    user_id: int,
    range_key: str = "30d",
    run_type: str = "all",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    runs = _fetch_filtered_activities(user_id, range_key, run_type, start_date, end_date)
    all_runs = _fetch_filtered_activities(user_id, "all", "all")

    if not runs:
        return {
            "summary": {
                "total_runs": 0,
                "all_time_runs": len(all_runs),
                "total_distance_km": 0.0,
                "total_elevation_m": 0.0,
                "total_time_hours": 0.0,
                "avg_pace_sec_km": None,
                "avg_pace_fmt": "--:--",
                "avg_hr": None,
                "longest_run_km": 0.0,
                "longest_run_date": None,
                "runs_per_week": 0.0,
                "weekly_streak": _compute_weekly_streak(all_runs),
                "using_sample_data": bool(all_runs) and all(int(r["is_sample"]) == 1 for r in all_runs),
            },
            "weekly_mileage": [],
            "monthly_mileage": [],
            "pace_trend": [],
            "hr_vs_pace": [],
            "run_type_breakdown": [],
            "personal_bests": _compute_personal_bests(all_runs),
            "recent_runs": [],
        }

    total_dist_km = sum(r["distance_m"] / 1000.0 for r in runs)
    total_time_s = sum(r["moving_time_s"] for r in runs)
    total_elev_m = sum(r["elevation_gain_m"] for r in runs)
    avg_pace_sec_km = (total_time_s / total_dist_km) if total_dist_km > 0 else None

    hr_vals = [float(r["average_hr"]) for r in runs if r["average_hr"] is not None]
    avg_hr = round(sum(hr_vals) / len(hr_vals), 1) if hr_vals else None
    longest = max(runs, key=lambda r: r["distance_m"])

    first_d = date.fromisoformat(runs[0]["run_date"])
    last_d = date.fromisoformat(runs[-1]["run_date"])
    span_weeks = max(1.0, ((last_d - first_d).days + 1) / 7.0)
    runs_per_week = round(len(runs) / span_weeks, 2)

    weekly_map: dict[str, dict[str, Any]] = {}
    monthly_map: dict[str, dict[str, Any]] = {}
    type_counts: dict[str, dict[str, Any]] = defaultdict(lambda: {"count": 0, "distance_km": 0.0})

    pace_trend = []
    hr_vs_pace = []

    for r in runs:
        d = date.fromisoformat(r["run_date"])
        monday = d - timedelta(days=d.weekday())
        wk_key = monday.isoformat()
        mo_key = d.strftime("%Y-%m")
        dist_km = r["distance_m"] / 1000.0
        pace_s = r["moving_time_s"] / max(dist_km, 0.01)

        if wk_key not in weekly_map:
            weekly_map[wk_key] = {
                "week_start": wk_key,
                "label": monday.strftime("%d %b"),
                "distance_km": 0.0,
                "runs": 0,
                "elevation_m": 0.0,
                "moving_time_s": 0,
            }
        weekly_map[wk_key]["distance_km"] += dist_km
        weekly_map[wk_key]["runs"] += 1
        weekly_map[wk_key]["elevation_m"] += float(r["elevation_gain_m"])
        weekly_map[wk_key]["moving_time_s"] += int(r["moving_time_s"])

        if mo_key not in monthly_map:
            monthly_map[mo_key] = {
                "month": mo_key,
                "label": d.strftime("%b %Y"),
                "distance_km": 0.0,
                "runs": 0,
                "elevation_m": 0.0,
            }
        monthly_map[mo_key]["distance_km"] += dist_km
        monthly_map[mo_key]["runs"] += 1
        monthly_map[mo_key]["elevation_m"] += float(r["elevation_gain_m"])

        rt = r["run_type"]
        type_counts[rt]["count"] += 1
        type_counts[rt]["distance_km"] += dist_km

        pace_trend.append(
            {
                "date": r["run_date"],
                "label": d.strftime("%d %b"),
                "name": r["name"],
                "run_type": rt,
                "distance_km": round(dist_km, 2),
                "pace_min_km": round(pace_s / 60.0, 2),
                "pace_fmt": format_pace(pace_s),
                "avg_hr": round(float(r["average_hr"]), 1) if r["average_hr"] else None,
            }
        )

        if r["average_hr"] is not None:
            hr_vs_pace.append(
                {
                    "date": r["run_date"],
                    "name": r["name"],
                    "run_type": rt,
                    "distance_km": round(dist_km, 2),
                    "avg_hr": round(float(r["average_hr"]), 1),
                    "pace_min_km": round(pace_s / 60.0, 2),
                    "pace_fmt": format_pace(pace_s),
                    "elevation_m": round(float(r["elevation_gain_m"]), 1),
                }
            )

    weekly_mileage = []
    for wk in sorted(weekly_map.keys()):
        item = weekly_map[wk]
        item["distance_km"] = round(item["distance_km"], 2)
        item["elevation_m"] = round(item["elevation_m"], 1)
        item["avg_pace_min_km"] = (
            round((item["moving_time_s"] / item["distance_km"]) / 60.0, 2)
            if item["distance_km"] > 0
            else None
        )
        weekly_mileage.append(item)

    monthly_mileage = []
    for mo in sorted(monthly_map.keys()):
        item = monthly_map[mo]
        item["distance_km"] = round(item["distance_km"], 2)
        item["elevation_m"] = round(item["elevation_m"], 1)
        monthly_mileage.append(item)

    breakdown = [
        {"run_type": k, "count": v["count"], "distance_km": round(v["distance_km"], 2)}
        for k, v in sorted(type_counts.items(), key=lambda x: -x[1]["distance_km"])
    ]

    recent_runs = []
    for r in reversed(runs):
        dist_km = r["distance_m"] / 1000.0
        pace_s = r["moving_time_s"] / max(dist_km, 0.01)
        recent_runs.append(
            {
                "strava_id": r["strava_id"],
                "name": r["name"],
                "run_date": r["run_date"],
                "start_date_local": r["start_date_local"],
                "run_type": r["run_type"],
                "distance_km": round(dist_km, 2),
                "moving_time_s": r["moving_time_s"],
                "duration_fmt": format_duration(r["moving_time_s"]),
                "pace_fmt": format_pace(pace_s),
                "pace_min_km": round(pace_s / 60.0, 2),
                "elevation_m": round(float(r["elevation_gain_m"]), 1),
                "avg_hr": round(float(r["average_hr"]), 1) if r["average_hr"] else None,
                "max_hr": round(float(r["max_hr"]), 1) if r["max_hr"] else None,
                "shoe_id": int(r["shoe_id"]) if r.get("shoe_id") is not None else None,
            }
        )

    return {
        "summary": {
            "total_runs": len(runs),
            "all_time_runs": len(all_runs),
            "total_distance_km": round(total_dist_km, 1),
            "total_elevation_m": round(total_elev_m, 0),
            "total_time_hours": round(total_time_s / 3600.0, 1),
            "avg_pace_sec_km": round(avg_pace_sec_km, 1) if avg_pace_sec_km else None,
            "avg_pace_fmt": format_pace(avg_pace_sec_km),
            "avg_hr": avg_hr,
            "longest_run_km": round(longest["distance_m"] / 1000.0, 2),
            "longest_run_date": longest["run_date"],
            "runs_per_week": runs_per_week,
            "weekly_streak": _compute_weekly_streak(all_runs),
            "using_sample_data": all(int(r["is_sample"]) == 1 for r in runs),
        },
        "weekly_mileage": weekly_mileage,
        "monthly_mileage": monthly_mileage,
        "pace_trend": pace_trend,
        "hr_vs_pace": hr_vs_pace,
        "run_type_breakdown": breakdown,
        "personal_bests": _compute_personal_bests(all_runs),
        "recent_runs": recent_runs,
    }


def delete_activity(user_id: int, strava_id: int) -> bool:
    """Delete a single activity by strava_id for the owner and unlink any journal refs."""
    with get_db() as db:
        existing = db.fetchone(
            "SELECT id FROM activities WHERE user_id = ? AND strava_id = ?",
            (user_id, strava_id),
        )
        if not existing:
            return False
        db.execute(
            "DELETE FROM activities WHERE user_id = ? AND strava_id = ?",
            (user_id, strava_id),
        )
        db.execute(
            "UPDATE journal_entries SET activity_strava_id = NULL WHERE user_id = ? AND activity_strava_id = ?",
            (user_id, strava_id),
        )
    return True


def delete_all_activities(user_id: int) -> int:
    """Delete all activities for the owner and unlink any journal refs."""
    with get_db() as db:
        row = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM activities WHERE user_id = ?",
            (user_id,),
        )
        count = int(row["cnt"]) if row else 0
        db.execute("DELETE FROM activities WHERE user_id = ?", (user_id,))
        db.execute(
            "UPDATE journal_entries SET activity_strava_id = NULL WHERE user_id = ?",
            (user_id,),
        )
    return count


def get_activity_detail(user_id: int, strava_id: int) -> dict[str, Any] | None:
    """Return full detail for a single run including km splits, assigned shoe, and linked journal."""
    with get_db() as db:
        row = db.fetchone(
            """
            SELECT strava_id, name, start_date_local, run_date, run_type, sport_type,
                   distance_m, moving_time_s, elapsed_time_s, elevation_gain_m,
                   average_speed_mps, max_speed_mps, average_hr, max_hr,
                   average_cadence, suffer_score, splits_json, shoe_id, is_sample
            FROM activities
            WHERE user_id = ? AND strava_id = ?
            """,
            (user_id, strava_id),
        )
        if not row:
            return None

        shoe = None
        if row.get("shoe_id") is not None:
            s_row = db.fetchone(
                "SELECT id, name, brand FROM shoes WHERE id = ? AND user_id = ?",
                (int(row["shoe_id"]), user_id),
            )
            if s_row:
                shoe = {
                    "id": int(s_row["id"]),
                    "name": s_row["name"],
                    "brand": s_row.get("brand") or "",
                }

        journal = db.fetchone(
            """
            SELECT id, run_date, rpe, feeling, sleep_hours, sleep_quality, time_of_day, route_name, notes
            FROM journal_entries
            WHERE user_id = ? AND (activity_strava_id = ? OR run_date = ?)
            ORDER BY CASE WHEN activity_strava_id = ? THEN 0 ELSE 1 END, id DESC
            LIMIT 1
            """,
            (user_id, strava_id, row["run_date"], strava_id),
        )

    dist_km = float(row["distance_m"]) / 1000.0
    moving_s = int(row["moving_time_s"])
    pace_s = moving_s / max(dist_km, 0.01)

    parsed_splits = []
    raw_splits = []
    if row.get("splits_json"):
        try:
            raw_splits = json.loads(row["splits_json"]) or []
        except Exception:
            raw_splits = []

    for idx, sp in enumerate(raw_splits, start=1):
        if not isinstance(sp, dict):
            continue
        sp_dist_m = float(sp.get("distance") or 1000.0)
        sp_time_s = float(sp.get("moving_time") or sp.get("elapsed_time") or 0.0)
        if sp_dist_m <= 10 or sp_time_s <= 0:
            continue
        sp_pace_s = sp_time_s / (sp_dist_m / 1000.0)
        parsed_splits.append(
            {
                "km": int(sp.get("split") or idx),
                "distance_km": round(sp_dist_m / 1000.0, 2),
                "moving_time_s": int(round(sp_time_s)),
                "pace_sec_km": round(sp_pace_s, 1),
                "pace_min_km": round(sp_pace_s / 60.0, 2),
                "pace_fmt": format_pace(sp_pace_s),
                "elevation_diff_m": round(float(sp.get("elevation_difference") or 0.0), 1),
                "avg_hr": round(float(sp["average_heartrate"]), 1)
                if sp.get("average_heartrate")
                else None,
            }
        )

    return {
        "strava_id": int(row["strava_id"]),
        "name": row["name"],
        "run_date": row["run_date"],
        "start_date_local": row["start_date_local"],
        "run_type": row["run_type"],
        "sport_type": row.get("sport_type") or "Run",
        "distance_km": round(dist_km, 2),
        "moving_time_s": moving_s,
        "elapsed_time_s": int(row.get("elapsed_time_s") or moving_s),
        "duration_fmt": format_duration(moving_s),
        "pace_fmt": format_pace(pace_s),
        "pace_min_km": round(pace_s / 60.0, 2),
        "elevation_m": round(float(row.get("elevation_gain_m") or 0.0), 1),
        "avg_hr": round(float(row["average_hr"]), 1) if row.get("average_hr") else None,
        "max_hr": round(float(row["max_hr"]), 1) if row.get("max_hr") else None,
        "avg_cadence": round(float(row["average_cadence"]), 1)
        if row.get("average_cadence")
        else None,
        "shoe_id": int(row["shoe_id"]) if row.get("shoe_id") is not None else None,
        "shoe": shoe,
        "splits": parsed_splits,
        "journal": journal,
    }


def create_manual_activity(
    user_id: int,
    name: str,
    run_date: str,
    distance_km: float,
    moving_time_s: int,
    run_type: str = "easy",
    elevation_m: float = 0.0,
    avg_hr: float | None = None,
    max_hr: float | None = None,
    shoe_id: int | None = None,
    use_default_shoe: bool = True,
) -> dict[str, Any]:
    """Create a manually logged run (e.g., treadmill or watch-less run)."""
    from execution.shoes import get_default_shoe_id

    clean_name = name.strip()[:120] or "Manual Run"
    try:
        d = date.fromisoformat(run_date.strip())
    except ValueError:
        raise ValueError("Please provide a valid run date (YYYY-MM-DD).")

    dist_km = float(distance_km)
    if dist_km <= 0.1 or dist_km > 250.0:
        raise ValueError("Distance must be between 0.1 and 250 km.")
    mov_s = int(moving_time_s)
    if mov_s < 30 or mov_s > 86400:
        raise ValueError("Duration must be between 30 seconds and 24 hours.")

    valid_types = {"easy", "long_run", "tempo", "intervals", "race"}
    clean_type = run_type if run_type in valid_types else "easy"

    resolved_shoe_id = shoe_id
    if resolved_shoe_id is None and use_default_shoe:
        resolved_shoe_id = get_default_shoe_id(user_id)

    now_my = datetime.now(MALAYSIA_TZ)
    dt_local = datetime(d.year, d.month, d.day, now_my.hour, now_my.minute, tzinfo=MALAYSIA_TZ)
    utc_iso = dt_local.astimezone(dt_tz.utc).isoformat().replace("+00:00", "Z")
    local_iso = dt_local.isoformat()
    now_iso = now_my.isoformat()

    dist_m = round(dist_km * 1000.0, 1)
    avg_speed = round(dist_m / max(mov_s, 1), 3)
    manual_id = 800_000_000_000 + int(time.time() * 1000) % 99_999_999

    with get_db() as db:
        if resolved_shoe_id is not None:
            shoe_ok = db.fetchone(
                "SELECT id FROM shoes WHERE id = ? AND user_id = ?",
                (resolved_shoe_id, user_id),
            )
            if not shoe_ok:
                resolved_shoe_id = None

        db.execute(
            """
            INSERT INTO activities (
                user_id, strava_id, name, start_date_utc, start_date_local, run_date,
                run_type, sport_type, distance_m, moving_time_s, elapsed_time_s,
                elevation_gain_m, average_speed_mps, max_speed_mps, average_hr,
                max_hr, average_cadence, suffer_score, workout_type_raw,
                map_summary_polyline, splits_json, shoe_id, is_sample, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Run', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, NULL, '[]', ?, 0, ?)
            """,
            (
                user_id,
                manual_id,
                clean_name,
                utc_iso,
                local_iso,
                d.isoformat(),
                clean_type,
                dist_m,
                mov_s,
                mov_s,
                max(0.0, float(elevation_m or 0.0)),
                avg_speed,
                round(avg_speed * 1.15, 3),
                float(avg_hr) if avg_hr is not None else None,
                float(max_hr) if max_hr is not None else None,
                resolved_shoe_id,
                now_iso,
            ),
        )

    detail = get_activity_detail(user_id, manual_id)
    assert detail is not None
    return detail
