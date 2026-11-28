"""
Module 6: Running Habit Tracker
===============================
Tracks daily running & recovery habits with:
- Automatic sync from Strava activities (auto-checks 'Complete Scheduled Run'
  on any date with a synced run!)
- 84-day (12-week) Running Consistency Heatmap
- Interactive Mon–Sun weekly check-in grid
- Current streak, best streak, and weekly completion rate per habit
- Full CRUD to add or remove custom running/lifestyle habits
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.db import get_db


def _compute_streaks(completed_dates: set[str], today: date) -> tuple[int, int]:
    """Return (current_day_streak, longest_day_streak) for a set of YYYY-MM-DD dates."""
    if not completed_dates:
        return 0, 0

    # Current streak (counts up to today or yesterday so an unfinished today doesn't break it)
    cur = today if today.isoformat() in completed_dates else (today - timedelta(days=1))
    current_streak = 0
    while cur.isoformat() in completed_dates:
        current_streak += 1
        cur -= timedelta(days=1)

    # Longest streak
    sorted_dates = sorted(date.fromisoformat(d) for d in completed_dates)
    best = 1
    run = 1
    for i in range(1, len(sorted_dates)):
        if (sorted_dates[i] - sorted_dates[i - 1]).days == 1:
            run += 1
            best = max(best, run)
        else:
            run = 1

    return current_streak, best


def get_habits_overview(user_id: int) -> dict[str, Any]:
    today = datetime.now(MALAYSIA_TZ).date()
    monday = today - timedelta(days=today.weekday())
    week_dates = [(monday + timedelta(days=i)) for i in range(7)]
    week_iso = [d.isoformat() for d in week_dates]

    with get_db() as db:
        habits = db.fetchall(
            """
            SELECT id, title, category, target_per_week, auto_sync_strava
            FROM habits
            WHERE user_id = ? AND archived = 0
            ORDER BY id ASC
            """,
            (user_id,),
        )
        logs = db.fetchall(
            "SELECT habit_id, log_date FROM habit_logs WHERE user_id = ? AND completed = 1",
            (user_id,),
        )
        runs = db.fetchall(
            """
            SELECT run_date, SUM(distance_m) AS dist_m, COUNT(*) AS cnt
            FROM activities
            WHERE user_id = ?
            GROUP BY run_date
            """,
            (user_id,),
        )

    run_by_date = {
        r["run_date"]: {"distance_km": round(float(r["dist_m"]) / 1000.0, 2), "count": int(r["cnt"])}
        for r in runs
    }
    strava_run_dates = set(run_by_date.keys())

    logs_by_habit: dict[int, set[str]] = {}
    for lg in logs:
        logs_by_habit.setdefault(int(lg["habit_id"]), set()).add(lg["log_date"])

    habit_cards = []
    total_week_done = 0
    total_week_target = 0

    for h in habits:
        hid = int(h["id"])
        auto_sync = bool(h["auto_sync_strava"])
        done_dates = set(logs_by_habit.get(hid, set()))
        if auto_sync:
            done_dates |= strava_run_dates

        week_checks = [d in done_dates for d in week_iso]
        week_count = sum(1 for c in week_checks if c)
        target = max(1, int(h["target_per_week"]))
        total_week_done += min(week_count, target)
        total_week_target += target

        cur_streak, best_streak = _compute_streaks(done_dates, today)
        habit_cards.append(
            {
                "id": hid,
                "title": h["title"],
                "category": h["category"],
                "target_per_week": target,
                "auto_sync_strava": auto_sync,
                "week_checks": week_checks,
                "week_count": week_count,
                "week_pct": min(100, int(round((week_count / target) * 100))),
                "current_streak": cur_streak,
                "best_streak": best_streak,
                "today_done": today.isoformat() in done_dates,
            }
        )

    # 84-day (12-week) Running Consistency Heatmap ending on Sunday of current week
    end_sunday = monday + timedelta(days=6)
    start_heat = end_sunday - timedelta(days=83)
    heatmap = []
    active_run_days_84 = 0
    for offset in range(84):
        d = start_heat + timedelta(days=offset)
        ds = d.isoformat()
        info = run_by_date.get(ds)
        dist_km = info["distance_km"] if info else 0.0
        if dist_km > 0:
            active_run_days_84 += 1
        level = 0 if dist_km == 0 else (1 if dist_km < 5 else (2 if dist_km < 10 else (3 if dist_km < 16 else 4)))
        heatmap.append(
            {
                "date": ds,
                "day_label": d.strftime("%a %d %b"),
                "distance_km": dist_km,
                "level": level,
                "is_today": d == today,
                "is_future": d > today,
            }
        )

    # Weekly running streak (consecutive weeks with >= 1 run)
    week_run_counts = sum(1 for ds in week_iso if ds in strava_run_dates)

    return {
        "today": today.isoformat(),
        "week_days": [
            {"date": d.isoformat(), "short": d.strftime("%a"), "day_num": d.day, "is_today": d == today}
            for d in week_dates
        ],
        "summary": {
            "weekly_completion_pct": int(round((total_week_done / max(1, total_week_target)) * 100)),
            "runs_this_week": week_run_counts,
            "active_run_days_12w": active_run_days_84,
            "total_habits": len(habit_cards),
        },
        "habits": habit_cards,
        "heatmap": heatmap,
    }


def toggle_habit_log(user_id: int, habit_id: int, log_date: str) -> dict[str, Any]:
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        habit = db.fetchone(
            "SELECT id FROM habits WHERE id = ? AND user_id = ? AND archived = 0",
            (habit_id, user_id),
        )
        if not habit:
            raise ValueError("Habit not found.")

        existing = db.fetchone(
            "SELECT id FROM habit_logs WHERE user_id = ? AND habit_id = ? AND log_date = ?",
            (user_id, habit_id, log_date),
        )
        if existing:
            db.execute("DELETE FROM habit_logs WHERE id = ?", (existing["id"],))
        else:
            db.execute(
                "INSERT INTO habit_logs (user_id, habit_id, log_date, completed, created_at) VALUES (?, ?, ?, 1, ?)",
                (user_id, habit_id, log_date, now_iso),
            )
    return get_habits_overview(user_id)


def create_habit(user_id: int, title: str, category: str = "running", target_per_week: int = 4) -> dict[str, Any]:
    clean_title = title.strip()
    if len(clean_title) < 2:
        raise ValueError("Habit title must be at least 2 characters.")
    target = max(1, min(7, int(target_per_week)))
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        db.execute(
            """
            INSERT INTO habits (user_id, title, category, target_per_week, auto_sync_strava, archived, created_at)
            VALUES (?, ?, ?, ?, 0, 0, ?)
            """,
            (user_id, clean_title, category, target, now_iso),
        )
    return get_habits_overview(user_id)


def delete_habit(user_id: int, habit_id: int) -> dict[str, Any]:
    with get_db() as db:
        db.execute("UPDATE habits SET archived = 1 WHERE id = ? AND user_id = ?", (habit_id, user_id))
    return get_habits_overview(user_id)
