"""
Module 7: Online AI Running Coach Agent
=======================================
Interactive conversational coaching agent that helps users build, tailor,
and adjust their training plan based on their real Strava analytics.

- Primary engine: Google Gemini API (free tier, `gemini-2.5-flash`) when
  `GEMINI_API_KEY` is configured in `.env`.
- Built-in intelligent fallback: Works immediately even without an API key,
  parsing natural-language goals (race distance, target time, days/week,
  preferred days, recovery/busy-week adjustments) and applying live updates
  to the user's Training Plan.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any

import httpx

from execution.config import GEMINI_API_KEY, GEMINI_MODEL, MALAYSIA_TZ, gemini_is_configured
from execution.dashboard_metrics import get_dashboard_data
from execution.db import get_db
from execution.efficiency import analyze_efficiency
from execution.race_predictor import get_race_predictions
from execution.training_plan import ALL_WEEKDAYS, generate_training_plan, get_latest_training_plan

PLAN_START_TAG = "<<<PLAN_UPDATE>>>"
PLAN_END_TAG = "<<<END_PLAN_UPDATE>>>"


def get_coach_history(user_id: int) -> dict[str, Any]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT id, role, content, plan_applied, created_at
            FROM coach_messages
            WHERE user_id = ?
            ORDER BY id ASC
            LIMIT 40
            """,
            (user_id,),
        )
    return {
        "ai_provider": "gemini" if gemini_is_configured() else "built_in",
        "gemini_configured": gemini_is_configured(),
        "messages": [
            {
                "id": r["id"],
                "role": r["role"],
                "content": r["content"],
                "plan_applied": bool(r["plan_applied"]),
                "created_at": r["created_at"],
            }
            for r in rows
        ],
    }


def clear_coach_history(user_id: int) -> dict[str, Any]:
    with get_db() as db:
        db.execute("DELETE FROM coach_messages WHERE user_id = ?", (user_id,))
    return get_coach_history(user_id)


def _build_athlete_context(user_id: int) -> dict[str, Any]:
    dash = get_dashboard_data(user_id, range_key="90d")
    eff = analyze_efficiency(user_id, range_key="90d")
    preds = get_race_predictions(user_id)
    plan = get_latest_training_plan(user_id)

    pred_map = {}
    if preds.get("has_sufficient_data"):
        for p in preds["predictions"]:
            pred_map[p["label"]] = p["recommended_time_fmt"]

    return {
        "recent_90d_runs": dash["summary"]["total_runs"],
        "recent_90d_km": dash["summary"]["total_distance_km"],
        "avg_pace": dash["summary"]["avg_pace_fmt"],
        "avg_hr": dash["summary"]["avg_hr"],
        "runs_per_week": dash["summary"]["runs_per_week"],
        "longest_run_km": dash["summary"]["longest_run_km"],
        "efficiency_status": eff["summary"]["status_label"] if eff.get("summary") else "Not enough HR runs yet",
        "pace_at_150_bpm": eff["summary"]["current_pace_at_150_fmt"] if eff.get("summary") else "N/A",
        "race_predictions": pred_map,
        "current_plan": {
            "mode": plan["mode"],
            "days_per_week": plan["days_per_week"],
            "preferred_days": plan["preferred_days"],
            "baseline_weekly_km": plan["baseline_weekly_km"],
            "total_weeks": plan["total_weeks"],
            "target_distance_km": plan.get("target_distance_km"),
            "target_date": plan.get("target_date"),
            "event_description": plan.get("event_description"),
            "route_summary": {
                "route_name": plan["route_analysis"]["route_name"],
                "distance_km": plan["route_analysis"]["distance_km"],
                "elevation_gain_m": plan["route_analysis"]["elevation_gain_m"],
                "terrain": plan["route_analysis"]["terrain"],
                "max_grade_pct": plan["route_analysis"]["max_grade_pct"],
            }
            if plan.get("route_analysis")
            else None,
        },
    }


def _apply_plan_update(user_id: int, update_spec: dict[str, Any]) -> dict[str, Any]:
    current = get_latest_training_plan(user_id)
    mode = str(update_spec.get("mode", current.get("mode", "general_fitness")))
    days_per_week = int(update_spec.get("days_per_week", current.get("days_per_week", 4)))
    preferred_days = update_spec.get("preferred_days") or current.get("preferred_days")
    if preferred_days and len(preferred_days) != days_per_week:
        preferred_days = None

    target_distance_km = update_spec.get("target_distance_km", current.get("target_distance_km"))
    if mode == "general_fitness":
        target_distance_km = None

    target_date = update_spec.get("target_date", current.get("target_date"))
    target_time_s = update_spec.get("target_time_s", current.get("target_time_s"))
    weeks = int(update_spec.get("weeks", current.get("total_weeks", 8)))
    intensity_scale = float(update_spec.get("intensity_scale", 1.0))
    coach_note = update_spec.get("coach_note")

    return generate_training_plan(
        user_id=user_id,
        mode=mode,
        target_distance_km=float(target_distance_km) if target_distance_km else None,
        target_date=target_date,
        target_time_s=int(target_time_s) if target_time_s else None,
        days_per_week=days_per_week,
        preferred_days=preferred_days,
        weeks=weeks,
        intensity_scale=intensity_scale,
        coach_note=coach_note,
        event_description=current.get("event_description"),
        route_analysis=current.get("route_analysis"),
        save=True,
    )


def _call_gemini_coach(
    athlete_ctx: dict[str, Any],
    history: list[dict[str, Any]],
    user_message: str,
) -> str:
    today_str = datetime.now(MALAYSIA_TZ).date().isoformat()
    system_prompt = f"""You are StrideLab Coach, a concise, knowledgeable, encouraging running coach built into an athlete's running analytics app.
Today's date (Malaysia UTC+8): {today_str}.
Athlete's real data snapshot (JSON):
{json.dumps(athlete_ctx, indent=2)}

Coaching Rules:
- Keep answers crisp, structured, practical, and easy to read (short paragraphs or tight bullet points).
- Use metric units (km, min/km) and respect safe progression (<=10% weekly jump, recovery weeks, flexible strength training).
- Never give medical diagnoses; remind the runner to rest if they mention sharp pain or injury.
- IMPORTANT: Whenever the athlete asks you to create, regenerate, or modify their training plan (e.g., changing days/week, race distance, weeks, making it lighter/easier, or setting a goal time), append ONE valid JSON block at the very end of your reply wrapped EXACTLY in these tags:
{PLAN_START_TAG}
{{"mode": "general_fitness" or "race", "target_distance_km": 5 or 10 or 21.1 or 42.2 or null, "target_date": "YYYY-MM-DD" or null, "target_time_s": integer_seconds or null, "days_per_week": 2..6, "preferred_days": ["Tue","Thu","Sat","Sun"] or null, "weeks": 4..16, "intensity_scale": 0.75..1.1, "coach_note": "short 1-sentence summary"}}
{PLAN_END_TAG}
Only include the {PLAN_START_TAG} block when the athlete actually wants to build or update their plan. Otherwise just coach them conversationally."""

    contents = []
    for msg in history[-10:]:
        contents.append(
            {
                "role": "user" if msg["role"] == "user" else "model",
                "parts": [{"text": msg["content"]}],
            }
        )
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.6, "maxOutputTokens": 900},
    }

    with httpx.Client(timeout=25.0) as client:
        resp = client.post(url, params={"key": GEMINI_API_KEY}, json=payload)
        resp.raise_for_status()
        data = resp.json()

    candidates = data.get("candidates") or []
    if not candidates:
        raise ValueError("Empty response from Gemini.")
    parts = candidates[0].get("content", {}).get("parts") or []
    return "".join(p.get("text", "") for p in parts).strip()


def _fallback_rule_coach(
    athlete_ctx: dict[str, Any],
    user_message: str,
) -> tuple[str, dict[str, Any] | None]:
    """
    Deterministic interactive coaching fallback when GEMINI_API_KEY is not configured.
    Understands race distances, days/week, preferred days, weeks, fatigue/busy-week requests,
    and efficiency/prediction questions.
    """
    text = user_message.lower()
    cur_plan = athlete_ctx["current_plan"]

    wants_plan = any(
        k in text
        for k in (
            "plan", "schedule", "build", "create", "update", "adjust", "switch",
            "prep", "train", "5k", "10k", "half", "marathon", "days", "easier",
            "lighter", "busy", "exam", "tired", "sore", "recovery",
        )
    )

    if not wants_plan:
        if any(k in text for k in ("efficiency", "economy", "heart rate", "hr", "aerobic", "plateau")):
            return (
                f"Based on your last 90 days ({athlete_ctx['recent_90d_runs']} runs, {athlete_ctx['recent_90d_km']} km): "
                f"your aerobic trend status is **{athlete_ctx['efficiency_status']}**, with an estimated pace at 150 bpm of "
                f"**{athlete_ctx['pace_at_150_bpm']}/km**.\n\n"
                "To push aerobic efficiency higher, keep ~80% of your weekly mileage genuinely easy (conversational pace) "
                "and add one controlled tempo or interval session per week. Tell me if you'd like me to build a fresh plan around this!",
                None,
            )
        if any(k in text for k in ("predict", "race time", "5k", "10k", "pace")):
            preds = athlete_ctx["race_predictions"]
            if preds:
                summary = ", ".join(f"**{k}:** {v}" for k, v in preds.items())
                return (
                    f"From your current Strava history, your projected race times are {summary}.\n\n"
                    "Want me to build a tailored training plan targeting one of these distances? Just tell me the distance, how many weeks you have, and how many days per week you want to run.",
                    None,
                )
        return (
            f"I'm looking at your recent baseline (**{cur_plan['baseline_weekly_km']} km/week**, "
            f"avg pace **{athlete_ctx['avg_pace']}/km**, **{cur_plan['days_per_week']} runs/week**).\n\n"
            "Tell me what you'd like to build — for example:\n"
            "• *\"Build a 10K plan for 10 weeks, 4 days a week\"*\n"
            "• *\"Prep me for a half marathon on Tue, Thu, Sat, Sun\"*\n"
            "• *\"I have a busy exam week — make my plan 3 days and lighter\"*",
            None,
        )

    spec: dict[str, Any] = {
        "mode": cur_plan["mode"],
        "days_per_week": cur_plan["days_per_week"],
        "weeks": cur_plan["total_weeks"],
        "intensity_scale": 1.0,
    }

    # Detect race distance
    if "half" in text or "21k" in text or "21.1" in text:
        spec["mode"] = "race"
        spec["target_distance_km"] = 21.1
        spec["weeks"] = max(8, spec["weeks"])
    elif "marathon" in text or "42k" in text or "42.2" in text:
        spec["mode"] = "race"
        spec["target_distance_km"] = 42.2
        spec["weeks"] = max(12, spec["weeks"])
    elif "10k" in text or "10 km" in text:
        spec["mode"] = "race"
        spec["target_distance_km"] = 10.0
    elif "5k" in text or "5 km" in text:
        spec["mode"] = "race"
        spec["target_distance_km"] = 5.0
    elif any(k in text for k in ("general", "fitness", "base", "speed")):
        spec["mode"] = "general_fitness"
        spec["target_distance_km"] = None

    # Detect days per week
    m_days = re.search(r"\b([2-6])\s*(?:days?|runs?)", text)
    if m_days:
        spec["days_per_week"] = int(m_days.group(1))

    # Detect specific preferred weekdays
    day_map = {
        "mon": "Mon", "tue": "Tue", "wed": "Wed",
        "thu": "Thu", "fri": "Fri", "sat": "Sat", "sun": "Sun",
    }
    mentioned_days = [canon for abbr, canon in day_map.items() if re.search(rf"\b{abbr}\w*\b", text)]
    if 2 <= len(mentioned_days) <= 6:
        spec["preferred_days"] = [d for d in ALL_WEEKDAYS if d in mentioned_days]
        spec["days_per_week"] = len(spec["preferred_days"])

    # Detect weeks duration
    m_wks = re.search(r"\b(\d{1,2})\s*weeks?\b", text)
    if m_wks:
        spec["weeks"] = max(4, min(16, int(m_wks.group(1))))
        if spec["mode"] == "race":
            race_day = datetime.now(MALAYSIA_TZ).date() + timedelta(weeks=spec["weeks"])
            spec["target_date"] = race_day.isoformat()

    # Detect goal time in minutes (e.g. "under 50 min" or "24 minutes")
    m_goal = re.search(r"(?:under|sub|in|goal)\s*(\d{2,3})\s*(?:min|minute|m\b)", text)
    if m_goal and spec["mode"] == "race":
        spec["target_time_s"] = int(m_goal.group(1)) * 60

    # Detect lighter / fatigue / exam week adjustments
    if any(k in text for k in ("tired", "sore", "busy", "exam", "easier", "lighter", "deload", "recovery")):
        spec["intensity_scale"] = 0.82
        spec["coach_note"] = "Adjusted to a lighter recovery-friendly load (-18% volume) while keeping consistency."
    elif spec["mode"] == "race":
        dist_label = {5.0: "5K", 10.0: "10K", 21.1: "Half Marathon", 42.2: "Marathon"}.get(
            spec.get("target_distance_km"), f"{spec.get('target_distance_km')} km"
        )
        spec["coach_note"] = f"Built a {spec['weeks']}-week {dist_label} progression ({spec['days_per_week']} runs/week) with recovery weeks and taper."
    else:
        spec["coach_note"] = f"Built a {spec['weeks']}-week Base & Speed plan ({spec['days_per_week']} runs/week) calibrated to your recent running volume."

    reply = (
        f"Done — I've updated your Training Plan!\n\n"
        f"• **Focus:** {'Race Prep (' + str(spec.get('target_distance_km')) + ' km)' if spec['mode'] == 'race' else 'General Fitness & Speed'}\n"
        f"• **Schedule:** {spec['days_per_week']} runs/week across {spec['weeks']} weeks\n"
        f"• **Load Note:** {spec['coach_note']}\n\n"
        "You can review the full week-by-week workouts and flexible strength swaps right below, or ask me to fine-tune any days or mileage."
    )
    return reply, spec


def send_coach_message(user_id: int, message: str) -> dict[str, Any]:
    clean_msg = message.strip()
    if not clean_msg:
        raise ValueError("Please type a message for your coach.")

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    history_payload = get_coach_history(user_id)
    athlete_ctx = _build_athlete_context(user_id)

    plan_spec: dict[str, Any] | None = None
    updated_plan: dict[str, Any] | None = None

    if gemini_is_configured():
        try:
            raw_reply = _call_gemini_coach(athlete_ctx, history_payload["messages"], clean_msg)
            if PLAN_START_TAG in raw_reply and PLAN_END_TAG in raw_reply:
                before, rest = raw_reply.split(PLAN_START_TAG, 1)
                json_part, after = rest.split(PLAN_END_TAG, 1)
                reply_text = (before + "\n" + after).strip()
                try:
                    plan_spec = json.loads(json_part.strip())
                except Exception:
                    plan_spec = None
            else:
                reply_text = raw_reply
        except Exception:
            reply_text, plan_spec = _fallback_rule_coach(athlete_ctx, clean_msg)
    else:
        reply_text, plan_spec = _fallback_rule_coach(athlete_ctx, clean_msg)

    if plan_spec:
        updated_plan = _apply_plan_update(user_id, plan_spec)

    with get_db() as db:
        db.execute(
            "INSERT INTO coach_messages (user_id, role, content, plan_applied, created_at) VALUES (?, 'user', ?, 0, ?)",
            (user_id, clean_msg, now_iso),
        )
        db.execute(
            "INSERT INTO coach_messages (user_id, role, content, plan_applied, created_at) VALUES (?, 'assistant', ?, ?, ?)",
            (user_id, reply_text, 1 if updated_plan else 0, datetime.now(MALAYSIA_TZ).isoformat()),
        )

    out = get_coach_history(user_id)
    out["updated_plan"] = updated_plan
    return out
