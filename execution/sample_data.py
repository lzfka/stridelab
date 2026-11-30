"""
Sample Data Seeder (Scoped per User, Primarily for Demo Account)
================================================================
Generates 16 weeks of realistic Malaysia running data, journal reflections,
and habit check-ins for a given user_id when requested.
"""

from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone as dt_tz

from execution.config import MALAYSIA_TZ
from execution.db import get_db

ROUTES = [
    ("UTP Campus Loop", 38.0),
    ("Seri Iskandar Lakeside", 24.0),
    ("Bandar Universiti Out & Back", 46.0),
    ("Ipoh Polo Ground Tempo", 18.0),
    ("UTP Hills & Masjid Loop", 82.0),
    ("Tronoh Trail Connector", 65.0),
]


def seed_sample_data_for_user(user_id: int) -> bool:
    """Seed realistic sample runs, journal entries, and habit logs if user has 0 runs."""
    with get_db() as db:
        row = db.fetchone("SELECT COUNT(*) AS cnt FROM activities WHERE user_id = ?", (user_id,))
        if row and int(row["cnt"]) > 0:
            return False

    rng = random.Random(42)
    now_my = datetime.now(MALAYSIA_TZ).replace(minute=0, second=0, microsecond=0)
    start_day = (now_my - timedelta(days=112)).date()

    activities = []
    journal_rows = []
    strava_id_counter = 900000001

    for week_idx in range(16):
        progress = week_idx / 15.0
        is_recovery_week = (week_idx + 1) % 4 == 0
        vol_scale = 0.80 if is_recovery_week else (0.85 + 0.25 * progress)

        week_plan = [
            (1, "easy", 6.2 * vol_scale, 7, "Morning Easy Run"),
            (
                3,
                "intervals" if week_idx % 2 == 0 else "tempo",
                7.4 * vol_scale,
                18,
                "Evening Track Intervals" if week_idx % 2 == 0 else "Evening Tempo Effort",
            ),
            (
                5,
                "race" if week_idx in (5, 11, 14) else "easy",
                5.0 if week_idx in (5, 14) else (10.0 if week_idx == 11 else 5.8 * vol_scale),
                7,
                "5K Time Trial" if week_idx in (5, 14) else ("10K Race Effort" if week_idx == 11 else "Saturday Shakeout"),
            ),
            (6, "long_run", (10.5 + 3.5 * progress) * (0.82 if is_recovery_week else 1.0), 6, "Sunday Long Run"),
        ]

        for day_offset, run_type, dist_km, hour, title_prefix in week_plan:
            run_date = start_day + timedelta(days=week_idx * 7 + day_offset)
            if run_date >= now_my.date():
                continue
            if run_type == "easy" and rng.random() < 0.08:
                continue

            route_name, base_elev = rng.choice(ROUTES)
            dist_km = round(max(3.5, dist_km + rng.uniform(-0.3, 0.3)), 2)
            distance_m = round(dist_km * 1000.0, 1)

            if run_type == "race":
                base_pace = (4.85 if dist_km <= 6 else 5.10) - 0.22 * progress
                base_hr = 176 - 2 * progress
            elif run_type == "intervals":
                base_pace = 5.05 - 0.25 * progress
                base_hr = 168 - 3 * progress
            elif run_type == "tempo":
                base_pace = 5.25 - 0.28 * progress
                base_hr = 165 - 3 * progress
            elif run_type == "long_run":
                base_pace = 6.15 - 0.32 * progress
                base_hr = 152 - 5 * progress
            else:
                base_pace = 6.00 - 0.30 * progress
                base_hr = 148 - 5 * progress

            elevation_gain_m = round(max(8.0, base_elev * (dist_km / 7.5) + rng.uniform(-6, 12)), 1)
            pace_min_km = base_pace + (elevation_gain_m / max(dist_km, 1.0)) * 0.004 + rng.uniform(-0.08, 0.08)
            moving_time_s = int(round(dist_km * pace_min_km * 60))
            elapsed_time_s = moving_time_s + rng.randint(15, 180)
            avg_speed_mps = round(distance_m / max(moving_time_s, 1), 3)
            avg_hr = round(base_hr + rng.uniform(-3.0, 3.0), 1)
            max_hr = round(min(196.0, avg_hr + rng.uniform(12.0, 22.0)), 1)

            dt_local = datetime(
                run_date.year,
                run_date.month,
                run_date.day,
                hour,
                rng.choice([0, 15, 30, 45]),
                tzinfo=MALAYSIA_TZ,
            )
            utc_iso = dt_local.astimezone(dt_tz.utc).isoformat().replace("+00:00", "Z")
            local_iso = dt_local.isoformat()
            now_iso = datetime.now(MALAYSIA_TZ).isoformat()

            sid = strava_id_counter
            strava_id_counter += 1

            activities.append(
                (
                    user_id, sid, f"{title_prefix} — {route_name}", utc_iso, local_iso,
                    run_date.isoformat(), run_type, "Run", distance_m, moving_time_s,
                    elapsed_time_s, elevation_gain_m, avg_speed_mps,
                    round(avg_speed_mps * rng.uniform(1.18, 1.38), 3), avg_hr, max_hr,
                    round(rng.uniform(168.0, 178.0), 1),
                    round(moving_time_s / 60.0 * (avg_hr / 145.0), 1),
                    1 if run_type == "race" else (3 if run_type in ("tempo", "intervals") else 0),
                    None, json.dumps([]), 1, now_iso,
                )
            )

            if rng.random() < 0.45:
                time_of_day = "morning" if hour < 11 else ("afternoon" if hour < 17 else "evening")
                sleep_h = round(rng.uniform(6.2, 8.4) if time_of_day == "morning" else rng.uniform(5.6, 7.8), 1)
                feeling = "great" if run_type == "race" else (rng.choice(["great", "good"]) if sleep_h >= 7.3 else rng.choice(["good", "okay", "tired"]))
                rpe = 9 if run_type == "race" else (rng.randint(4, 6) if run_type == "easy" else rng.randint(6, 8))
                notes_pool = [
                    "Legs felt springy after solid sleep; cool breeze early morning.",
                    "Held heart rate steady in Zone 2 on the flats, relaxed cadence on climbs.",
                    "Warm after 7:30am — extra electrolytes helped on the final 3 km.",
                    "Controlled negative split on the closing kilometers.",
                    "Slightly heavy quads from strength work yesterday, kept pace easy.",
                ]
                journal_rows.append(
                    (
                        user_id, run_date.isoformat(), sid, rpe, feeling, sleep_h,
                        4 if sleep_h >= 7.2 else 3, time_of_day, route_name,
                        rng.choice(notes_pool), 1, now_iso, now_iso,
                    )
                )

    with get_db() as db:
        for row in activities:
            db.execute(
                """
                INSERT INTO activities (
                    user_id, strava_id, name, start_date_utc, start_date_local, run_date,
                    run_type, sport_type, distance_m, moving_time_s, elapsed_time_s,
                    elevation_gain_m, average_speed_mps, max_speed_mps, average_hr,
                    max_hr, average_cadence, suffer_score, workout_type_raw,
                    map_summary_polyline, splits_json, is_sample, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                row,
            )
        for j in journal_rows:
            db.execute(
                """
                INSERT INTO journal_entries (
                    user_id, run_date, activity_strava_id, rpe, feeling, sleep_hours,
                    sleep_quality, time_of_day, route_name, notes, is_sample,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                j,
            )
        # Seed a few recent habit logs over the last 14 days
        habits = db.fetchall("SELECT id, auto_sync_strava FROM habits WHERE user_id = ?", (user_id,))
        now_iso = datetime.now(MALAYSIA_TZ).isoformat()
        for h in habits:
            if h["auto_sync_strava"]:
                continue
            for d_off in range(14):
                if rng.random() < 0.72:
                    d_str = (now_my.date() - timedelta(days=d_off)).isoformat()
                    try:
                        db.execute(
                            "INSERT INTO habit_logs (user_id, habit_id, log_date, completed, created_at) VALUES (?, ?, ?, 1, ?)",
                            (user_id, h["id"], d_str, now_iso),
                        )
                    except Exception:
                        pass
    return True
