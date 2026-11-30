"""
Module 2: Adaptive Training Plan Generator (Multi-User)
"""

from __future__ import annotations

import json
import math
from datetime import date, datetime, timedelta
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.dashboard_metrics import format_pace
from execution.db import get_db
from execution.race_predictor import get_race_predictions

ALL_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

DEFAULT_DAYS_BY_COUNT = {
    2: ["Wed", "Sun"],
    3: ["Tue", "Thu", "Sun"],
    4: ["Tue", "Thu", "Sat", "Sun"],
    5: ["Tue", "Wed", "Thu", "Sat", "Sun"],
    6: ["Mon", "Tue", "Wed", "Thu", "Sat", "Sun"],
}

FLEXIBLE_STRENGTH_MENU = [
    {
        "title": "Lower-Body Resilience & Stability (25–35 min)",
        "focus": "Single-leg balance, glutes, calves & knee durability",
        "no_equipment": "3×12 Bulgarian split squats, 3×15 single-leg glute bridges, 3×20 slow calf raises, 3×40s side planks",
        "dumbbells": "3×10 dumbbell RDLs, 3×10 goblet reverse lunges, 3×15 weighted calf raises, 3×12 dead bugs",
        "full_gym": "3×8 trap-bar or barbell RDLs, 3×10 leg press / split squats, 3×15 standing calf raises, cable Pallof press",
    },
    {
        "title": "Core, Hip Power & Running Posture (20–30 min)",
        "focus": "Anti-rotation core, hip flexors & upper-back posture",
        "no_equipment": "3×12 push-ups, 3×15 hip thrusts, 3×30s hollow body hold, 3×12 bird-dogs/side, 3×12 step-ups",
        "dumbbells": "3×10 single-arm dumbbell rows, 3×12 weighted step-ups, 3×12 overhead press, 3×40s farmer's carry",
        "full_gym": "3×10 lat pulldowns / pull-ups, 3×10 barbell hip thrusts, 3×12 cable woodchoppers, hanging knee raises",
    },
]

DISCLAIMER = (
    "General Training Guidance — Not Medical Advice: Plans are calculated from your logged running history. "
    "Listen to your body and replace hard sessions with easy jogging or rest if you feel sharp pain, illness, or unusual fatigue."
)


def _estimate_recent_baseline(user_id: int) -> dict[str, Any]:
    today = datetime.now(MALAYSIA_TZ).date()
    cutoff_28 = (today - timedelta(days=28)).isoformat()
    cutoff_84 = (today - timedelta(days=84)).isoformat()

    with get_db() as db:
        recent = db.fetchall(
            """
            SELECT distance_m, moving_time_s, run_type, run_date
            FROM activities
            WHERE user_id = ? AND run_date >= ?
            ORDER BY run_date ASC
            """,
            (user_id, cutoff_28),
        )
        if not recent:
            recent = db.fetchall(
                """
                SELECT distance_m, moving_time_s, run_type, run_date
                FROM activities
                WHERE user_id = ? AND run_date >= ?
                ORDER BY run_date ASC
                """,
                (user_id, cutoff_84),
            )
            weeks_divisor = 12.0
        else:
            weeks_divisor = 4.0

    if not recent:
        weekly_km = 18.0
        easy_pace_s = 370.0
    else:
        total_km = sum(float(r["distance_m"]) / 1000.0 for r in recent)
        weekly_km = max(12.0, min(85.0, round(total_km / weeks_divisor, 1)))
        easy_runs = [r for r in recent if r["run_type"] in ("easy", "long_run", "recovery")] or recent
        tot_d = sum(float(r["distance_m"]) / 1000.0 for r in easy_runs)
        tot_t = sum(float(r["moving_time_s"]) for r in easy_runs)
        easy_pace_s = tot_t / max(tot_d, 0.1)

    preds = get_race_predictions(user_id)
    five_k_pace_s = None
    if preds.get("has_sufficient_data"):
        for p in preds["predictions"]:
            if p["label"] == "5K":
                five_k_pace_s = p["recommended_time_s"] / 5.0
                break

    if five_k_pace_s is None:
        five_k_pace_s = easy_pace_s * 0.84

    zones = {
        "easy": (five_k_pace_s * 1.18, five_k_pace_s * 1.28),
        "long_run": (five_k_pace_s * 1.16, five_k_pace_s * 1.26),
        "tempo": (five_k_pace_s * 1.05, five_k_pace_s * 1.09),
        "intervals": (five_k_pace_s * 0.96, five_k_pace_s * 1.01),
    }

    return {
        "baseline_weekly_km": round(weekly_km, 1),
        "pace_zones_sec": zones,
        "pace_zones_fmt": {k: f"{format_pace(v[0])}–{format_pace(v[1])} /km" for k, v in zones.items()},
        "estimated_5k_pace_fmt": format_pace(five_k_pace_s),
    }


def _next_monday() -> date:
    today = datetime.now(MALAYSIA_TZ).date()
    days_ahead = (7 - today.weekday()) % 7
    return today if days_ahead == 0 else today + timedelta(days=days_ahead)


def generate_training_plan(
    user_id: int,
    mode: str = "general_fitness",
    target_distance_km: float | None = None,
    target_date: str | None = None,
    target_time_s: int | None = None,
    days_per_week: int = 4,
    preferred_days: list[str] | None = None,
    weeks: int = 8,
    intensity_scale: float = 1.0,
    base_weekly_km: float | None = None,
    session_overrides: list[dict[str, Any]] | None = None,
    coach_note: str | None = None,
    event_description: str | None = None,
    route_analysis: dict[str, Any] | None = None,
    save: bool = True,
) -> dict[str, Any]:
    mode = "race" if mode == "race" else "general_fitness"
    days_per_week = max(2, min(6, int(days_per_week)))
    intensity_scale = max(0.7, min(1.15, float(intensity_scale)))

    # If a GPX route was uploaded and target_distance_km wasn't explicitly chosen, use the GPX distance
    if route_analysis and not target_distance_km and route_analysis.get("distance_km"):
        target_distance_km = float(route_analysis["distance_km"])
    is_hilly_route = bool(
        route_analysis and float(route_analysis.get("climb_per_km") or 0) >= 14.0
    )

    if preferred_days and len(preferred_days) == days_per_week:
        chosen_days = [d for d in ALL_WEEKDAYS if d in preferred_days]
        if len(chosen_days) != days_per_week:
            chosen_days = DEFAULT_DAYS_BY_COUNT[days_per_week]
    else:
        chosen_days = DEFAULT_DAYS_BY_COUNT[days_per_week]

    baseline = _estimate_recent_baseline(user_id)
    start_monday = _next_monday()

    if mode == "race" and target_date:
        try:
            race_dt = date.fromisoformat(target_date)
            total_weeks = max(4, min(16, int(math.ceil((race_dt - start_monday).days / 7.0))))
        except ValueError:
            total_weeks = max(4, min(16, int(weeks)))
    else:
        total_weeks = max(4, min(12, int(weeks)))

    zones_fmt = dict(baseline["pace_zones_fmt"])
    if mode == "race" and target_distance_km and target_time_s and target_time_s > 0:
        zones_fmt["race_goal"] = f"{format_pace(target_time_s / float(target_distance_km))} /km"

    starting_km = (
        max(5.0, min(150.0, float(base_weekly_km)))
        if base_weekly_km is not None
        else baseline["baseline_weekly_km"]
    )
    base_km = round(starting_km * intensity_scale, 1)
    if mode == "race" and target_distance_km:
        if target_distance_km >= 40:
            peak_cap = max(base_km * 1.45, 58.0)
        elif target_distance_km >= 20:
            peak_cap = max(base_km * 1.40, 44.0)
        elif target_distance_km >= 10:
            peak_cap = max(base_km * 1.35, 36.0)
        else:
            peak_cap = max(base_km * 1.30, 30.0)
    else:
        peak_cap = base_km * 1.32

    weekly_volumes: list[tuple[float, str]] = []
    current_build = base_km
    for wk in range(1, total_weeks + 1):
        is_taper = mode == "race" and wk == total_weeks
        is_pre_taper = mode == "race" and total_weeks >= 8 and wk == total_weeks - 1
        is_recovery = (wk % 4 == 0) and not is_taper

        if is_taper:
            vol = round(current_build * 0.65, 1)
            phase = "Race Taper"
        elif is_pre_taper:
            vol = round(current_build * 0.85, 1)
            phase = "Sharpening"
        elif is_recovery:
            vol = round(current_build * 0.80, 1)
            phase = "Recovery Week"
        else:
            if wk > 1:
                current_build = min(peak_cap, current_build * 1.065)
            vol = round(current_build, 1)
            phase = "Base & Aerobic Build" if wk <= total_weeks // 2 else "Strength & Speed Build"
        weekly_volumes.append((vol, phase))

    non_run_days = [d for d in ALL_WEEKDAYS if d not in chosen_days]
    strength_days = non_run_days[:2] if len(non_run_days) >= 2 else (non_run_days + chosen_days[: 2 - len(non_run_days)])

    split_templates = {
        2: [("tempo", 0.42), ("long_run", 0.58)],
        3: [("easy", 0.28), ("tempo", 0.30), ("long_run", 0.42)],
        4: [("easy", 0.22), ("quality", 0.24), ("easy", 0.20), ("long_run", 0.34)],
        5: [("easy", 0.18), ("quality", 0.20), ("easy", 0.16), ("easy", 0.16), ("long_run", 0.30)],
        6: [("easy", 0.14), ("quality", 0.18), ("easy", 0.14), ("tempo", 0.16), ("easy", 0.12), ("long_run", 0.26)],
    }
    template = split_templates[days_per_week]

    weeks_out = []
    for wk_idx, (wk_km, phase) in enumerate(weekly_volumes, start=1):
        wk_start = start_monday + timedelta(days=(wk_idx - 1) * 7)
        wk_end = wk_start + timedelta(days=6)
        is_recovery = phase == "Recovery Week"
        is_taper = phase == "Race Taper"

        sessions = []
        for day_name, (slot_type, pct) in zip(chosen_days, template):
            day_offset = ALL_WEEKDAYS.index(day_name)
            sess_date = (wk_start + timedelta(days=day_offset)).isoformat()
            dist_km = round(max(3.0, wk_km * pct), 1)

            if slot_type == "quality":
                if is_recovery:
                    rtype, title, pace = "easy", "Easy Aerobic Run + 4 Strides", zones_fmt["easy"]
                    desc = "Keep effort relaxed in Zone 2. Finish with 4×20s smooth accelerations."
                elif wk_idx % 2 == 1:
                    rtype = "intervals"
                    if is_hilly_route:
                        reps = 6 if dist_km < 7.0 else 8
                        title = f"Hill Repeats: {reps} × 90s Climb"
                        pace = zones_fmt["intervals"]
                        desc = (
                            f"Tailored for your {route_analysis['terrain'].lower()} route (+{route_analysis['elevation_gain_m']}m): "
                            f"1.5 km easy warm-up → {reps}×90s strong uphill repeats (jog down recovery) → 1.5 km cool-down."
                        )
                    else:
                        reps = 4 if dist_km < 6.5 else (5 if dist_km < 8.5 else 6)
                        title = f"Intervals: {reps} × 800m"
                        pace = zones_fmt["intervals"]
                        desc = f"1.5 km easy warm-up → {reps}×800m at interval pace (2 min easy jog) → 1.5 km cool-down."
                else:
                    rtype = "tempo"
                    tempo_km = max(2.5, round(dist_km - 3.0, 1))
                    title = (
                        f"Rolling Route Tempo ({tempo_km} km)"
                        if is_hilly_route
                        else f"Threshold Tempo ({tempo_km} km)"
                    )
                    pace = zones_fmt["tempo"]
                    desc = (
                        f"1.5 km warm-up → {tempo_km} km steady threshold effort over undulating terrain (hold effort, not pace, on climbs) → 1.5 km cool-down."
                        if is_hilly_route
                        else f"1.5 km warm-up → {tempo_km} km comfortably hard threshold effort → 1.5 km cool-down."
                    )
            elif slot_type == "tempo":
                if is_recovery:
                    rtype, title, pace = "easy", "Easy Recovery Cruise", zones_fmt["easy"]
                    desc = "Conversational pace to absorb the previous 3 weeks of training."
                else:
                    rtype = "tempo"
                    tempo_km = max(2.5, round(dist_km - 2.5, 1))
                    title = f"Tempo Cruise ({tempo_km} km)"
                    pace = zones_fmt["tempo"]
                    desc = f"Warm up easy, hold {tempo_km} km steady at threshold effort, then cool down."
            elif slot_type == "long_run":
                if is_taper and mode == "race" and target_distance_km:
                    rtype = "race"
                    dist_km = round(float(target_distance_km), 1)
                    title = f"Race Day — {dist_km} km"
                    pace = zones_fmt.get("race_goal", zones_fmt["tempo"])
                    desc = "Start controlled in the first half and finish strong."
                else:
                    rtype = "long_run"
                    title = "Sunday Long Run" if day_name == "Sun" else "Weekly Long Run"
                    pace = zones_fmt["long_run"]
                    desc = "Steady aerobic endurance run. Hydrate well in humid conditions."
            else:
                rtype, title, pace = "easy", "Easy Base Run", zones_fmt["easy"]
                desc = "Relaxed aerobic mileage to build durability without heavy fatigue."

            sessions.append(
                {
                    "day": day_name,
                    "date": sess_date,
                    "run_type": rtype,
                    "title": title,
                    "distance_km": dist_km,
                    "target_pace": pace,
                    "description": desc,
                }
            )

        # Apply any specific workout overrides requested by the AI Coach
        if session_overrides:
            for ov in session_overrides:
                if not isinstance(ov, dict):
                    continue
                ov_wk = ov.get("week_number")
                if ov_wk is not None and int(ov_wk) != wk_idx:
                    continue
                ov_day = str(ov.get("day") or "")[:3].title()
                for s in sessions:
                    if s["day"] == ov_day:
                        if ov.get("run_type") in ("easy", "long_run", "tempo", "intervals", "race"):
                            s["run_type"] = ov["run_type"]
                            if ov["run_type"] in zones_fmt:
                                s["target_pace"] = zones_fmt[ov["run_type"]]
                        if ov.get("title"):
                            s["title"] = str(ov["title"])[:80]
                        if ov.get("distance_km") is not None:
                            s["distance_km"] = round(max(1.0, min(60.0, float(ov["distance_km"]))), 1)
                        if ov.get("target_pace"):
                            s["target_pace"] = str(ov["target_pace"])[:40]
                        if ov.get("description"):
                            s["description"] = str(ov["description"])[:240]

        strength_sessions = [
            {"day": s_day, "optional": True, **FLEXIBLE_STRENGTH_MENU[i % len(FLEXIBLE_STRENGTH_MENU)]}
            for i, s_day in enumerate(strength_days)
        ]

        weeks_out.append(
            {
                "week_number": wk_idx,
                "start_date": wk_start.isoformat(),
                "end_date": wk_end.isoformat(),
                "phase": phase,
                "is_recovery_week": is_recovery,
                "total_distance_km": round(sum(s["distance_km"] for s in sessions), 1),
                "sessions": sessions,
                "strength_sessions": strength_sessions,
            }
        )

    plan_payload = {
        "generated_at": datetime.now(MALAYSIA_TZ).isoformat(),
        "mode": mode,
        "target_distance_km": target_distance_km,
        "target_date": target_date,
        "target_time_s": target_time_s,
        "days_per_week": days_per_week,
        "preferred_days": chosen_days,
        "baseline_weekly_km": round(starting_km, 1),
        "pace_zones": zones_fmt,
        "total_weeks": len(weeks_out),
        "coach_note": coach_note,
        "event_description": (event_description or "").strip() or None,
        "route_analysis": route_analysis,
        "weeks": weeks_out,
        "disclaimer": DISCLAIMER,
    }

    if save:
        with get_db() as db:
            db.execute(
                """
                INSERT INTO training_plans (
                    user_id, created_at, mode, target_distance_km, target_date, target_time_s,
                    days_per_week, preferred_days_json, baseline_weekly_km, plan_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    plan_payload["generated_at"],
                    mode,
                    target_distance_km,
                    target_date,
                    target_time_s,
                    days_per_week,
                    json.dumps(chosen_days),
                    baseline["baseline_weekly_km"],
                    json.dumps(plan_payload),
                ),
            )

    return plan_payload


def get_latest_training_plan(user_id: int) -> dict[str, Any]:
    with get_db() as db:
        row = db.fetchone(
            "SELECT plan_json FROM training_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1",
            (user_id,),
        )
    if row and row.get("plan_json"):
        return json.loads(row["plan_json"])
    return generate_training_plan(user_id=user_id, mode="general_fitness", days_per_week=4, weeks=8, save=True)
