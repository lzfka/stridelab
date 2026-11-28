"""
Module 3: Race Predictor & Pacing Strategy (Multi-User)
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from execution.dashboard_metrics import format_duration, format_pace
from execution.db import get_db

RIEGEL_EXPONENT = 1.06

TARGET_RACES = [
    ("5K", 5.0),
    ("10K", 10.0),
    ("Half Marathon", 21.0975),
    ("Marathon", 42.195),
]


def _extract_benchmark_efforts(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    buckets = [
        (2.5, 4.2),
        (4.2, 6.2),
        (6.2, 8.8),
        (8.8, 11.5),
        (11.5, 16.5),
        (16.5, 23.0),
        (23.0, 45.0),
    ]
    selected: list[dict[str, Any]] = []
    for lo, hi in buckets:
        in_bucket = []
        for r in rows:
            dist_km = float(r["distance_m"]) / 1000.0
            time_s = float(r["moving_time_s"])
            if lo <= dist_km < hi and time_s > 0:
                pace_s = time_s / dist_km
                bonus = 0.96 if r["run_type"] == "race" else (0.985 if r["run_type"] in ("tempo", "intervals") else 1.0)
                in_bucket.append((pace_s * bonus, dist_km, time_s, r))
        if in_bucket:
            in_bucket.sort(key=lambda x: x[0])
            for _, dist_km, time_s, r in in_bucket[:2]:
                selected.append(
                    {
                        "strava_id": r["strava_id"],
                        "name": r["name"],
                        "run_date": r["run_date"],
                        "run_type": r["run_type"],
                        "distance_km": round(dist_km, 2),
                        "time_s": int(round(time_s)),
                        "time_fmt": format_duration(time_s),
                        "pace_fmt": format_pace(time_s / dist_km),
                    }
                )
    return selected


def _pick_riegel_anchor(efforts: list[dict[str, Any]]) -> dict[str, Any]:
    def equiv_5k(e: dict[str, Any]) -> float:
        return e["time_s"] * ((5.0 / e["distance_km"]) ** RIEGEL_EXPONENT)

    qualifying = [e for e in efforts if e["distance_km"] >= 4.5] or efforts
    return min(qualifying, key=equiv_5k)


def get_race_predictions(user_id: int) -> dict[str, Any]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT strava_id, name, run_date, run_type, distance_m, moving_time_s, average_hr
            FROM activities
            WHERE user_id = ? AND distance_m >= 2500 AND moving_time_s >= 600
            ORDER BY start_date_local ASC
            """,
            (user_id,),
        )

    efforts = _extract_benchmark_efforts(rows)
    if len(efforts) < 2:
        return {
            "has_sufficient_data": False,
            "message": "Need at least 2 qualifying runs (≥ 2.5 km) to fit and compare race prediction models.",
            "predictions": [],
            "model_comparison": None,
            "curve_points": [],
            "benchmark_efforts": efforts,
        }

    anchor = _pick_riegel_anchor(efforts)
    anchor_d = anchor["distance_km"]
    anchor_t = float(anchor["time_s"])

    def predict_riegel(dist_km: float) -> float:
        return anchor_t * ((dist_km / anchor_d) ** RIEGEL_EXPONENT)

    d_arr = np.array([e["distance_km"] for e in efforts], dtype=float)
    t_arr = np.array([e["time_s"] for e in efforts], dtype=float)
    ln_d = np.log(d_arr)
    ln_t = np.log(t_arr)

    if np.ptp(d_arr) >= 1.5:
        raw_b, _ = np.polyfit(ln_d, ln_t, 1)
        b_fitted = float(np.clip(raw_b, 1.01, 1.22))
        a_fitted = math.exp(float(np.mean(ln_t - b_fitted * ln_d)))
    else:
        b_fitted = RIEGEL_EXPONENT
        a_fitted = anchor_t / (anchor_d ** b_fitted)

    def predict_personal(dist_km: float) -> float:
        return a_fitted * (dist_km ** b_fitted)

    riegel_preds = np.array([predict_riegel(d) for d in d_arr], dtype=float)
    personal_preds = np.array([predict_personal(d) for d in d_arr], dtype=float)

    riegel_mape = float(np.mean(np.abs((t_arr - riegel_preds) / t_arr)) * 100.0)
    personal_mape = float(np.mean(np.abs((t_arr - personal_preds) / t_arr)) * 100.0)
    riegel_rmse = float(np.sqrt(np.mean((t_arr - riegel_preds) ** 2)))
    personal_rmse = float(np.sqrt(np.mean((t_arr - personal_preds) ** 2)))

    ss_tot = float(np.sum((ln_t - np.mean(ln_t)) ** 2)) or 1e-9
    riegel_r2 = float(1.0 - np.sum((ln_t - np.log(riegel_preds)) ** 2) / ss_tot)
    personal_r2 = float(1.0 - np.sum((ln_t - np.log(personal_preds)) ** 2) / ss_tot)

    if personal_mape + 0.15 < riegel_mape:
        winner = "personal_fitted"
        winner_label = "Personal Data-Fitted Power-Law Model"
        winner_reason = (
            f"Fits your historical efforts with {personal_mape:.2f}% average error vs. {riegel_mape:.2f}% for Riegel. "
            f"Your personal fatigue exponent is {b_fitted:.3f} (Riegel assumes 1.060)."
        )
    elif riegel_mape + 0.15 < personal_mape:
        winner = "riegel"
        winner_label = "Classic Riegel Formula"
        winner_reason = (
            f"Classic Riegel fits your benchmark runs slightly tighter ({riegel_mape:.2f}% vs. {personal_mape:.2f}% error)."
        )
    else:
        winner = "tie"
        winner_label = "Both Models Agree Closely"
        winner_reason = (
            f"Both models agree within ~0.15% (Riegel: {riegel_mape:.2f}%, Personal Fit: {personal_mape:.2f}%, exponent {b_fitted:.3f})."
        )

    predictions = []
    for label, dist_km in TARGET_RACES:
        t_riegel = predict_riegel(dist_km)
        t_personal = predict_personal(dist_km)
        recommended_t = t_personal if winner == "personal_fitted" else t_riegel
        predictions.append(
            {
                "label": label,
                "distance_km": dist_km,
                "riegel_time_s": int(round(t_riegel)),
                "riegel_time_fmt": format_duration(t_riegel),
                "riegel_pace_fmt": format_pace(t_riegel / dist_km),
                "personal_time_s": int(round(t_personal)),
                "personal_time_fmt": format_duration(t_personal),
                "personal_pace_fmt": format_pace(t_personal / dist_km),
                "recommended_time_s": int(round(recommended_t)),
                "recommended_time_fmt": format_duration(recommended_t),
                "recommended_pace_fmt": format_pace(recommended_t / dist_km),
                "diff_seconds": int(round(t_personal - t_riegel)),
            }
        )

    curve_points = sorted(
        [
            {
                "distance_km": e["distance_km"],
                "name": e["name"],
                "run_date": e["run_date"],
                "actual_min": round(e["time_s"] / 60.0, 2),
                "riegel_min": round(float(riegel_preds[idx]) / 60.0, 2),
                "personal_min": round(float(personal_preds[idx]) / 60.0, 2),
            }
            for idx, e in enumerate(efforts)
        ],
        key=lambda x: x["distance_km"],
    )

    return {
        "has_sufficient_data": True,
        "predictions": predictions,
        "model_comparison": {
            "winner": winner,
            "winner_label": winner_label,
            "winner_reason": winner_reason,
            "anchor_effort": anchor,
            "riegel": {
                "formula": "T₂ = T₁ × (D₂ / D₁)^1.06",
                "exponent": RIEGEL_EXPONENT,
                "mape_pct": round(riegel_mape, 2),
                "rmse_sec": round(riegel_rmse, 1),
                "r2": round(riegel_r2, 4),
            },
            "personal_fitted": {
                "formula": f"T(D) = {a_fitted:.1f} × D^{b_fitted:.3f}",
                "a_coeff": round(a_fitted, 2),
                "exponent": round(b_fitted, 3),
                "mape_pct": round(personal_mape, 2),
                "rmse_sec": round(personal_rmse, 1),
                "r2": round(personal_r2, 4),
            },
        },
        "curve_points": curve_points,
        "benchmark_efforts": efforts,
    }


def generate_pacing_strategy(
    distance_km: float,
    target_time_s: int,
    strategy: str = "negative_split",
    elevation_gain_m: float = 0.0,
    course_profile: str = "flat",
) -> dict[str, Any]:
    distance_km = max(1.0, float(distance_km))
    target_time_s = max(180, int(target_time_s))

    full_kms = int(math.floor(distance_km))
    rem_km = round(distance_km - full_kms, 4)
    split_distances = [1.0] * full_kms + ([rem_km] if rem_km >= 0.05 else [])
    n_splits = len(split_distances)

    base_mults = []
    for i in range(n_splits):
        frac = i / max(1, n_splits - 1)
        base_mults.append(1.016 - 0.032 * frac if strategy == "negative_split" else 1.0)

    elev_per_split = [0.0] * n_splits
    if elevation_gain_m > 0 and course_profile != "flat":
        weights = []
        for i in range(n_splits):
            frac = i / max(1, n_splits - 1)
            if course_profile == "early_hills":
                w = max(0.15, 1.6 - 1.4 * frac)
            elif course_profile == "late_hills":
                w = max(0.15, 0.2 + 1.4 * frac)
            else:
                w = 1.0 + 0.55 * math.sin(frac * math.pi * 3.0)
            weights.append(max(0.1, w))
        w_sum = sum(weights)
        elev_per_split = [elevation_gain_m * (w / w_sum) for w in weights]
    elif elevation_gain_m > 0:
        elev_per_split = [elevation_gain_m * (d / distance_km) for d in split_distances]

    avg_pace_s = target_time_s / distance_km
    raw_split_times = [
        d * avg_pace_s * mult + (gain_m / 10.0) * 1.5
        for d, mult, gain_m in zip(split_distances, base_mults, elev_per_split)
    ]

    scale = target_time_s / sum(raw_split_times)
    adjusted_times = [t * scale for t in raw_split_times]

    splits = []
    cumulative_s = 0.0
    cumulative_km = 0.0
    for idx, (d, seg_s, gain_m) in enumerate(zip(split_distances, adjusted_times, elev_per_split), start=1):
        cumulative_s += seg_s
        cumulative_km += d
        pace_s = seg_s / d
        if idx == 1:
            cue = "Controlled start — stay relaxed" if strategy == "negative_split" else "Lock onto goal rhythm"
        elif idx == n_splits:
            cue = "Strong finish — empty the tank"
        elif gain_m >= 12:
            cue = "Shorten stride on climb, hold steady effort"
        elif strategy == "negative_split" and idx > n_splits // 2:
            cue = "Gently press pace, keep cadence light"
        else:
            cue = "Smooth aerobic cruise"

        splits.append(
            {
                "split_no": idx,
                "label": f"KM {idx}" if d >= 0.99 else f"Final {int(round(d * 1000))}m",
                "segment_km": round(d, 3),
                "cumulative_km": round(cumulative_km, 2),
                "elevation_gain_m": round(gain_m, 1),
                "pace_sec_km": round(pace_s, 1),
                "pace_fmt": format_pace(pace_s),
                "segment_time_fmt": format_duration(seg_s),
                "cumulative_time_s": int(round(cumulative_s)),
                "cumulative_time_fmt": format_duration(cumulative_s),
                "cue": cue,
            }
        )

    half_idx = max(1, n_splits // 2)
    return {
        "distance_km": round(distance_km, 2),
        "target_time_s": target_time_s,
        "target_time_fmt": format_duration(target_time_s),
        "avg_pace_fmt": format_pace(avg_pace_s),
        "strategy": strategy,
        "elevation_gain_m": round(elevation_gain_m, 1),
        "course_profile": course_profile,
        "first_half_fmt": format_duration(sum(adjusted_times[:half_idx])),
        "second_half_fmt": format_duration(sum(adjusted_times[half_idx:])),
        "splits": splits,
    }
