"""
Module 4: Running Economy & Aerobic Efficiency Analysis (Multi-User)
"""

from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np

from execution.dashboard_metrics import format_pace
from execution.db import get_db

ELEVATION_EQUIVALENT_FACTOR = 10.0
REFERENCE_HR_BPM = 150.0


def analyze_efficiency(user_id: int, range_key: str = "all") -> dict[str, Any]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT strava_id, name, run_date, run_type, distance_m,
                   moving_time_s, elevation_gain_m, average_hr
            FROM activities
            WHERE user_id = ?
              AND average_hr IS NOT NULL
              AND average_hr >= 95
              AND distance_m >= 2000
              AND moving_time_s >= 600
            ORDER BY start_date_local ASC
            """,
            (user_id,),
        )

    if range_key in {"30d", "90d", "180d", "365d"} and rows:
        days = int(range_key[:-1])
        latest = date.fromisoformat(rows[-1]["run_date"])
        rows = [
            r for r in rows if (latest - date.fromisoformat(r["run_date"])).days <= days
        ]

    formulas = [
        {
            "name": "Grade-Adjusted Distance",
            "equation": "d_eff = distance_m + 10 × elevation_gain_m",
            "explanation": "Accounts for hills by treating every 1 m of vertical climb as 10 m of flat-running effort.",
        },
        {
            "name": "Aerobic Efficiency Factor (EF)",
            "equation": "EF = (d_eff / moving_time_min) ÷ avg_HR",
            "explanation": "Meters covered per heartbeat (m/beat). Rising EF signals stronger cardiovascular economy.",
        },
        {
            "name": "Pace at Fixed 150 bpm",
            "equation": "Pace@150 = 1000 ÷ (EF × 150)  [min/km]",
            "explanation": "Estimates how fast you would run at a steady 150 bpm aerobic heart rate.",
        },
    ]

    if len(rows) < 2:
        return {
            "has_sufficient_data": False,
            "message": "Need at least 2 runs (≥ 2 km) with heart rate data to analyze aerobic efficiency.",
            "summary": None,
            "series": [],
            "formulas": formulas,
        }

    first_date = date.fromisoformat(rows[0]["run_date"])
    points = []
    x_days = []
    ef_vals = []

    for r in rows:
        dist_m = float(r["distance_m"])
        elev_m = float(r["elevation_gain_m"] or 0.0)
        time_min = float(r["moving_time_s"]) / 60.0
        hr = float(r["average_hr"])

        d_eff = dist_m + ELEVATION_EQUIVALENT_FACTOR * elev_m
        v_gap_m_min = d_eff / time_min
        ef = v_gap_m_min / hr
        pace_at_150_min_km = 1000.0 / (ef * REFERENCE_HR_BPM)
        raw_pace_min_km = time_min / (dist_m / 1000.0)
        gap_pace_min_km = time_min / (d_eff / 1000.0)

        d = date.fromisoformat(r["run_date"])
        day_num = (d - first_date).days
        x_days.append(day_num)
        ef_vals.append(ef)

        points.append(
            {
                "strava_id": r["strava_id"],
                "date": r["run_date"],
                "label": d.strftime("%d %b"),
                "name": r["name"],
                "run_type": r["run_type"],
                "distance_km": round(dist_m / 1000.0, 2),
                "elevation_m": round(elev_m, 1),
                "avg_hr": round(hr, 1),
                "raw_pace_min_km": round(raw_pace_min_km, 2),
                "raw_pace_fmt": format_pace(raw_pace_min_km * 60.0),
                "gap_pace_min_km": round(gap_pace_min_km, 2),
                "gap_pace_fmt": format_pace(gap_pace_min_km * 60.0),
                "ef": round(ef, 4),
                "pace_at_150_min_km": round(pace_at_150_min_km, 2),
                "pace_at_150_fmt": format_pace(pace_at_150_min_km * 60.0),
            }
        )

    for idx in range(len(points)):
        window = ef_vals[max(0, idx - 3) : idx + 1]
        rolling_ef = float(np.mean(window))
        points[idx]["ef_rolling"] = round(rolling_ef, 4)
        points[idx]["pace_at_150_rolling"] = round(1000.0 / (rolling_ef * REFERENCE_HR_BPM), 2)

    x_arr = np.array(x_days, dtype=float)
    y_arr = np.array(ef_vals, dtype=float)
    if np.ptp(x_arr) > 0:
        slope_per_day, intercept = np.polyfit(x_arr, y_arr, 1)
    else:
        slope_per_day, intercept = 0.0, float(np.mean(y_arr))

    for idx, pt in enumerate(points):
        pt["ef_trend"] = round(float(slope_per_day * x_arr[idx] + intercept), 4)

    max_day = x_arr[-1]
    recent_mask = x_arr >= (max_day - 42)
    if int(np.sum(recent_mask)) >= 4 and np.ptp(x_arr[recent_mask]) >= 10:
        recent_slope_day, _ = np.polyfit(x_arr[recent_mask], y_arr[recent_mask], 1)
    else:
        recent_slope_day = slope_per_day

    mean_ef = float(np.mean(y_arr))
    pct_change_per_month = (slope_per_day * 30.0 / mean_ef) * 100.0 if mean_ef > 0 else 0.0
    recent_pct_per_month = (recent_slope_day * 30.0 / mean_ef) * 100.0 if mean_ef > 0 else 0.0

    early_ef = float(np.mean(y_arr[: min(4, len(y_arr))]))
    latest_ef = float(np.mean(y_arr[-min(4, len(y_arr)) :]))
    total_change_pct = ((latest_ef - early_ef) / early_ef) * 100.0 if early_ef > 0 else 0.0

    early_pace_150_s = (1000.0 / (early_ef * REFERENCE_HR_BPM)) * 60.0
    latest_pace_150_s = (1000.0 / (latest_ef * REFERENCE_HR_BPM)) * 60.0
    pace_gain_sec = round(early_pace_150_s - latest_pace_150_s, 1)

    if recent_pct_per_month >= 0.8:
        status = "improving"
        status_label = "Aerobic Fitness Improving"
        interpretation = (
            f"Your elevation-adjusted Efficiency Factor is rising (+{recent_pct_per_month:.1f}%/month recently). "
            f"At 150 bpm, you run roughly {abs(pace_gain_sec):.0f} sec/km {'faster' if pace_gain_sec >= 0 else 'slower'} than at the start of this window."
        )
    elif recent_pct_per_month <= -1.2:
        status = "declining"
        status_label = "Fatigue or Heat Drift Detected"
        interpretation = (
            f"Your recent 6-week Efficiency Factor dipped ({recent_pct_per_month:.1f}%/month). "
            "This often reflects accumulated fatigue, reduced sleep, or hotter running conditions — consider an easier recovery week."
        )
    else:
        status = "plateau"
        status_label = "Fitness Plateau Detected"
        interpretation = (
            f"Your recent 6-week Efficiency Factor has leveled off ({recent_pct_per_month:+.1f}%/month). "
            "Adding a structured tempo session or gently extending your long run can trigger fresh aerobic adaptation."
        )

    return {
        "has_sufficient_data": True,
        "summary": {
            "status": status,
            "status_label": status_label,
            "interpretation": interpretation,
            "current_ef": round(latest_ef, 4),
            "starting_ef": round(early_ef, 4),
            "total_change_pct": round(total_change_pct, 2),
            "recent_monthly_change_pct": round(recent_pct_per_month, 2),
            "overall_monthly_change_pct": round(pct_change_per_month, 2),
            "current_pace_at_150_fmt": format_pace(latest_pace_150_s),
            "starting_pace_at_150_fmt": format_pace(early_pace_150_s),
            "pace_gain_sec_per_km": pace_gain_sec,
            "runs_analyzed": len(points),
            "reference_hr_bpm": int(REFERENCE_HR_BPM),
        },
        "series": points,
        "formulas": formulas,
    }
