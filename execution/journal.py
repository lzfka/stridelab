"""
Module 5: Private Run Log & Reflection Journal (Multi-User)
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.dashboard_metrics import format_pace
from execution.db import get_db

FEELING_SCORE = {
    "great": 5,
    "good": 4,
    "okay": 3,
    "tired": 2,
    "sore": 1,
}


def list_journal_entries(user_id: int) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT j.id, j.run_date, j.activity_strava_id, j.rpe, j.feeling,
                   j.sleep_hours, j.sleep_quality, j.time_of_day, j.route_name,
                   j.notes, j.created_at, j.updated_at,
                   a.name AS activity_name, a.distance_m, a.moving_time_s,
                   a.average_hr, a.run_type, a.elevation_gain_m
            FROM journal_entries j
            LEFT JOIN activities a
              ON j.activity_strava_id = a.strava_id AND a.user_id = j.user_id
            WHERE j.user_id = ?
            ORDER BY j.run_date DESC, j.id DESC
            """,
            (user_id,),
        )

    results = []
    for r in rows:
        dist_km = round(float(r["distance_m"]) / 1000.0, 2) if r["distance_m"] else None
        pace_s = (
            float(r["moving_time_s"]) / (float(r["distance_m"]) / 1000.0)
            if r["distance_m"] and r["moving_time_s"]
            else None
        )
        results.append(
            {
                "id": r["id"],
                "run_date": r["run_date"],
                "activity_strava_id": r["activity_strava_id"],
                "rpe": int(r["rpe"]),
                "feeling": r["feeling"],
                "sleep_hours": float(r["sleep_hours"]) if r["sleep_hours"] is not None else None,
                "sleep_quality": int(r["sleep_quality"]) if r["sleep_quality"] is not None else None,
                "time_of_day": r["time_of_day"],
                "route_name": r["route_name"],
                "notes": r["notes"] or "",
                "linked_run": {
                    "name": r["activity_name"],
                    "distance_km": dist_km,
                    "pace_fmt": format_pace(pace_s),
                    "pace_sec_km": round(pace_s, 1) if pace_s else None,
                    "avg_hr": round(float(r["average_hr"]), 1) if r["average_hr"] else None,
                    "run_type": r["run_type"],
                    "elevation_m": round(float(r["elevation_gain_m"]), 1) if r["elevation_gain_m"] is not None else None,
                }
                if r["activity_name"]
                else None,
            }
        )
    return results


def create_journal_entry(user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
    run_date = str(payload["run_date"]).strip()
    rpe = max(1, min(10, int(payload["rpe"])))
    feeling = str(payload.get("feeling", "good")).lower()
    if feeling not in FEELING_SCORE:
        feeling = "good"

    sleep_hours = float(payload["sleep_hours"]) if payload.get("sleep_hours") not in (None, "") else None
    sleep_quality = int(payload["sleep_quality"]) if payload.get("sleep_quality") not in (None, "") else None
    time_of_day = (payload.get("time_of_day") or "").strip().lower() or None
    route_name = (payload.get("route_name") or "").strip() or None
    notes = (payload.get("notes") or "").strip()
    activity_strava_id = payload.get("activity_strava_id")

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()

    with get_db() as db:
        if not activity_strava_id:
            match = db.fetchone(
                """
                SELECT strava_id FROM activities
                WHERE user_id = ? AND run_date = ?
                ORDER BY distance_m DESC
                LIMIT 1
                """,
                (user_id, run_date),
            )
            if match:
                activity_strava_id = match["strava_id"]

        db.execute(
            """
            INSERT INTO journal_entries (
                user_id, run_date, activity_strava_id, rpe, feeling, sleep_hours,
                sleep_quality, time_of_day, route_name, notes, is_sample,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                user_id, run_date, activity_strava_id, rpe, feeling, sleep_hours,
                sleep_quality, time_of_day, route_name, notes, now_iso, now_iso,
            ),
        )

    entries = list_journal_entries(user_id)
    return entries[0] if entries else {}


def delete_journal_entry(user_id: int, entry_id: int) -> bool:
    with get_db() as db:
        existing = db.fetchone(
            "SELECT id FROM journal_entries WHERE id = ? AND user_id = ?",
            (entry_id, user_id),
        )
        if not existing:
            return False
        db.execute("DELETE FROM journal_entries WHERE id = ? AND user_id = ?", (entry_id, user_id))
    return True


def compute_journal_insights(user_id: int) -> dict[str, Any]:
    entries = list_journal_entries(user_id)
    with get_db() as db:
        act_dates = db.fetchall(
            "SELECT DISTINCT run_date FROM activities WHERE user_id = ? ORDER BY run_date ASC",
            (user_id,),
        )
    sorted_run_dates = [date.fromisoformat(r["run_date"]) for r in act_dates]

    if not entries:
        return {
            "total_entries": 0,
            "highlights": [],
            "by_time_of_day": [],
            "by_sleep": [],
            "by_route": [],
            "by_rest_gap": [],
        }

    def avg(vals: list[float]) -> float | None:
        return round(sum(vals) / len(vals), 2) if vals else None

    tod_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in entries:
        if e["time_of_day"]:
            tod_groups[e["time_of_day"]].append(e)

    by_time_of_day = []
    for tod, items in sorted(tod_groups.items()):
        paces = [x["linked_run"]["pace_sec_km"] for x in items if x["linked_run"] and x["linked_run"]["pace_sec_km"]]
        by_time_of_day.append(
            {
                "label": tod.capitalize(),
                "count": len(items),
                "avg_feeling_score": avg([FEELING_SCORE[x["feeling"]] for x in items]),
                "avg_rpe": avg([x["rpe"] for x in items]),
                "avg_pace_fmt": format_pace(avg(paces)),
            }
        )

    sleep_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in entries:
        if e["sleep_hours"] is not None:
            sleep_groups["7+ hrs sleep" if e["sleep_hours"] >= 7.0 else "< 7 hrs sleep"].append(e)

    by_sleep = []
    for label in ("7+ hrs sleep", "< 7 hrs sleep"):
        items = sleep_groups.get(label, [])
        if items:
            paces = [x["linked_run"]["pace_sec_km"] for x in items if x["linked_run"] and x["linked_run"]["pace_sec_km"]]
            by_sleep.append(
                {
                    "label": label,
                    "count": len(items),
                    "avg_feeling_score": avg([FEELING_SCORE[x["feeling"]] for x in items]),
                    "avg_rpe": avg([x["rpe"] for x in items]),
                    "avg_pace_fmt": format_pace(avg(paces)),
                }
            )

    route_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in entries:
        if e["route_name"]:
            route_groups[e["route_name"]].append(e)

    by_route = []
    for route, items in sorted(route_groups.items(), key=lambda kv: -len(kv[1]))[:6]:
        paces = [x["linked_run"]["pace_sec_km"] for x in items if x["linked_run"] and x["linked_run"]["pace_sec_km"]]
        by_route.append(
            {
                "route": route,
                "count": len(items),
                "avg_feeling_score": avg([FEELING_SCORE[x["feeling"]] for x in items]),
                "avg_rpe": avg([x["rpe"] for x in items]),
                "avg_pace_fmt": format_pace(avg(paces)),
            }
        )

    rest_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in entries:
        d = date.fromisoformat(e["run_date"])
        prev_dates = [pd for pd in sorted_run_dates if pd < d]
        if prev_dates:
            gap = (d - prev_dates[-1]).days
            bucket = "Back-to-back (1 day)" if gap <= 1 else ("1 rest day (2 days)" if gap == 2 else "2+ rest days")
            rest_groups[bucket].append(e)

    by_rest_gap = []
    for label in ("Back-to-back (1 day)", "1 rest day (2 days)", "2+ rest days"):
        items = rest_groups.get(label, [])
        if items:
            by_rest_gap.append(
                {
                    "label": label,
                    "count": len(items),
                    "avg_feeling_score": avg([FEELING_SCORE[x["feeling"]] for x in items]),
                    "avg_rpe": avg([x["rpe"] for x in items]),
                }
            )

    highlights = []
    if len(by_time_of_day) >= 2:
        best_tod = max(by_time_of_day, key=lambda x: x["avg_feeling_score"] or 0)
        highlights.append(
            f"Best time of day: {best_tod['label']} runs rate highest ({best_tod['avg_feeling_score']}/5 across {best_tod['count']} runs)."
        )
    if len(by_sleep) == 2 and (by_sleep[0]["avg_feeling_score"] or 0) > (by_sleep[1]["avg_feeling_score"] or 0):
        highlights.append(
            f"Sleep impact: 7+ hours of sleep correlates with stronger runs ({by_sleep[0]['avg_feeling_score']}/5 vs {by_sleep[1]['avg_feeling_score']}/5)."
        )
    if by_route:
        fav = max(by_route, key=lambda x: (x["avg_feeling_score"] or 0, x["count"]))
        highlights.append(
            f"Top route: {fav['route']} averages {fav['avg_feeling_score']}/5 feel ({fav['avg_pace_fmt']}/km)."
        )
    if len(by_rest_gap) >= 2:
        best_rest = max(by_rest_gap, key=lambda x: x["avg_feeling_score"] or 0)
        highlights.append(
            f"Optimal rest rhythm: '{best_rest['label']}' scores highest on feel ({best_rest['avg_feeling_score']}/5)."
        )

    return {
        "total_entries": len(entries),
        "highlights": highlights,
        "by_time_of_day": by_time_of_day,
        "by_sleep": by_sleep,
        "by_route": by_route,
        "by_rest_gap": by_rest_gap,
    }
