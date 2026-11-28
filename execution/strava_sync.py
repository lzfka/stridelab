"""
Multi-User Strava API OAuth & Activity Sync
===========================================
Each user connects and syncs their own Strava account independently.
Uses signed OAuth `state` to link Strava's callback back to the exact user_id.
"""

from __future__ import annotations

import csv
import io
import json
import time
import urllib.parse
from datetime import datetime, timezone
from typing import Any

import httpx

from execution.config import (
    MALAYSIA_TZ,
    STRAVA_CLIENT_ID,
    STRAVA_CLIENT_SECRET,
    STRAVA_REDIRECT_URI,
    create_oauth_state,
    strava_is_configured,
)
from execution.db import get_db

STRAVA_AUTH_URL = "https://www.strava.com/oauth/authorize"
STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token"
STRAVA_API_BASE = "https://www.strava.com/api/v3"

RUN_SPORT_TYPES = {"Run", "TrailRun", "VirtualRun", "Treadmill"}


def get_user_strava_credentials(user_id: int) -> tuple[str, str, bool]:
    """
    Return (client_id, client_secret, has_custom_user_creds) for a user.
    Checks the user's own saved Strava API credentials first, then falls back
    to server-level .env credentials if available.
    """
    with get_db() as db:
        row = db.fetchone(
            "SELECT client_id, client_secret FROM strava_app_creds WHERE user_id = ?",
            (user_id,),
        )
    if row and row.get("client_id") and row.get("client_secret"):
        return str(row["client_id"]).strip(), str(row["client_secret"]).strip(), True
    if strava_is_configured():
        return STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, False
    return "", "", False


def save_user_strava_credentials(user_id: int, client_id: str, client_secret: str) -> dict[str, Any]:
    cid = client_id.strip()
    csec = client_secret.strip()
    if not cid or not csec:
        raise ValueError("Please enter both your Strava Client ID and Client Secret.")
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    with get_db() as db:
        existing = db.fetchone("SELECT user_id FROM strava_app_creds WHERE user_id = ?", (user_id,))
        if existing:
            db.execute(
                "UPDATE strava_app_creds SET client_id = ?, client_secret = ?, updated_at = ? WHERE user_id = ?",
                (cid, csec, now_iso, user_id),
            )
        else:
            db.execute(
                "INSERT INTO strava_app_creds (user_id, client_id, client_secret, updated_at) VALUES (?, ?, ?, ?)",
                (user_id, cid, csec, now_iso),
            )
    return {
        "ok": True,
        "auth_url": build_strava_auth_url(user_id),
        "status": get_strava_status(user_id),
    }


def build_strava_auth_url(user_id: int) -> str:
    cid, _, _ = get_user_strava_credentials(user_id)
    if not cid:
        raise ValueError("Please enter your Strava Client ID and Client Secret first.")
    state = create_oauth_state(user_id)
    params = {
        "client_id": cid,
        "response_type": "code",
        "redirect_uri": STRAVA_REDIRECT_URI,
        "approval_prompt": "force",
        "scope": "read,activity:read_all",
        "state": state,
    }
    return f"{STRAVA_AUTH_URL}?{urllib.parse.urlencode(params)}"


def get_strava_status(user_id: int) -> dict[str, Any]:
    cid, csec, has_custom = get_user_strava_credentials(user_id)
    with get_db() as db:
        token_row = db.fetchone(
            "SELECT athlete_id, athlete_name, expires_at, last_synced_at FROM strava_tokens WHERE user_id = ?",
            (user_id,),
        )
        counts = db.fetchone(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN is_sample = 1 THEN 1 ELSE 0 END) AS sample_cnt,
                SUM(CASE WHEN is_sample = 0 THEN 1 ELSE 0 END) AS real_cnt
            FROM activities
            WHERE user_id = ?
            """,
            (user_id,),
        )

    total = int(counts["total"] or 0) if counts else 0
    sample_cnt = int(counts["sample_cnt"] or 0) if counts else 0
    real_cnt = int(counts["real_cnt"] or 0) if counts else 0

    return {
        "configured": bool(cid and csec),
        "has_custom_credentials": has_custom,
        "client_id": cid if has_custom else None,
        "connected": token_row is not None,
        "athlete_name": token_row["athlete_name"] if token_row else None,
        "last_synced_at": token_row["last_synced_at"] if token_row else None,
        "total_runs": total,
        "real_runs": real_cnt,
        "using_sample_data": real_cnt == 0 and sample_cnt > 0,
    }


def exchange_code_for_tokens(user_id: int, code: str) -> dict[str, Any]:
    cid, csec, _ = get_user_strava_credentials(user_id)
    if not cid or not csec:
        raise ValueError("Strava Client ID and Client Secret are not set yet.")

    with httpx.Client(timeout=20.0) as client:
        resp = client.post(
            STRAVA_TOKEN_URL,
            data={
                "client_id": cid,
                "client_secret": csec,
                "code": code,
                "grant_type": "authorization_code",
            },
        )
        resp.raise_for_status()
        data = resp.json()

    athlete = data.get("athlete") or {}
    athlete_id = athlete.get("id")
    first = athlete.get("firstname", "")
    last = athlete.get("lastname", "")
    athlete_name = f"{first} {last}".strip() or "Strava Athlete"

    with get_db() as db:
        existing = db.fetchone("SELECT user_id FROM strava_tokens WHERE user_id = ?", (user_id,))
        if existing:
            db.execute(
                """
                UPDATE strava_tokens
                SET athlete_id = ?, athlete_name = ?, access_token = ?,
                    refresh_token = ?, expires_at = ?
                WHERE user_id = ?
                """,
                (
                    athlete_id,
                    athlete_name,
                    data["access_token"],
                    data["refresh_token"],
                    int(data["expires_at"]),
                    user_id,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO strava_tokens (user_id, athlete_id, athlete_name, access_token, refresh_token, expires_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    athlete_id,
                    athlete_name,
                    data["access_token"],
                    data["refresh_token"],
                    int(data["expires_at"]),
                ),
            )
    return {"athlete_id": athlete_id, "athlete_name": athlete_name}


def _get_valid_access_token(user_id: int) -> str:
    with get_db() as db:
        row = db.fetchone(
            "SELECT access_token, refresh_token, expires_at FROM strava_tokens WHERE user_id = ?",
            (user_id,),
        )
    if not row:
        raise ValueError("Strava is not connected for this account yet.")

    if int(row["expires_at"]) > int(time.time()) + 300:
        return str(row["access_token"])

    cid, csec, _ = get_user_strava_credentials(user_id)
    with httpx.Client(timeout=20.0) as client:
        resp = client.post(
            STRAVA_TOKEN_URL,
            data={
                "client_id": cid,
                "client_secret": csec,
                "grant_type": "refresh_token",
                "refresh_token": row["refresh_token"],
            },
        )
        resp.raise_for_status()
        data = resp.json()

    with get_db() as db:
        db.execute(
            """
            UPDATE strava_tokens
            SET access_token = ?, refresh_token = ?, expires_at = ?
            WHERE user_id = ?
            """,
            (data["access_token"], data["refresh_token"], int(data["expires_at"]), user_id),
        )
    return str(data["access_token"])


def classify_run_type(
    name: str,
    distance_m: float,
    workout_type_raw: int | None,
    avg_hr: float | None = None,
) -> str:
    lower = (name or "").lower()
    if workout_type_raw == 1 or any(k in lower for k in ("race", "time trial", "tt", "marathon", "parkrun")):
        return "race"
    if any(k in lower for k in ("interval", "track", "repeat", "400m", "800m", "1km", "vo2", "fartlek", "speed")):
        return "intervals"
    if any(k in lower for k in ("tempo", "threshold", "progression", "steady", "lt ", "cruise")):
        return "tempo"
    if workout_type_raw == 3:
        return "tempo"
    if workout_type_raw == 2 or "long" in lower or distance_m >= 12000:
        return "long_run"
    if any(k in lower for k in ("recovery", "shakeout", "jog")):
        return "recovery"
    if avg_hr and avg_hr >= 172 and distance_m >= 3000:
        return "tempo"
    return "easy"


def _parse_strava_utc_to_malaysia(start_date_utc: str) -> tuple[str, str]:
    dt_utc = datetime.fromisoformat(start_date_utc.replace("Z", "+00:00"))
    if dt_utc.tzinfo is None:
        dt_utc = dt_utc.replace(tzinfo=timezone.utc)
    dt_my = dt_utc.astimezone(MALAYSIA_TZ)
    return dt_my.isoformat(), dt_my.date().isoformat()


def sync_strava_activities(user_id: int, max_pages: int = 10) -> dict[str, Any]:
    token = _get_valid_access_token(user_id)
    headers = {"Authorization": f"Bearer {token}"}

    fetched: list[dict[str, Any]] = []
    with httpx.Client(timeout=25.0) as client:
        for page in range(1, max_pages + 1):
            resp = client.get(
                f"{STRAVA_API_BASE}/athlete/activities",
                headers=headers,
                params={"per_page": 100, "page": page},
            )
            if resp.status_code == 401:
                raise ValueError("Strava permission denied. Please reconnect.")
            if resp.status_code == 403:
                body_lower = resp.text.lower()
                if "inactive" in body_lower:
                    raise ValueError(
                        "Strava API inactive — subscription required, or use Free Sync."
                    )
                raise ValueError("Strava denied access (403).")
            resp.raise_for_status()
            batch = resp.json()
            if not batch:
                break
            for act in batch:
                sport = str(act.get("sport_type") or act.get("type") or "")
                if (sport in RUN_SPORT_TYPES or "run" in sport.lower()) and float(act.get("distance", 0) or 0) >= 200:
                    fetched.append(act)
            if len(batch) < 100:
                break

    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    imported = 0

    with get_db() as db:
        if fetched:
            db.execute("DELETE FROM activities WHERE user_id = ? AND is_sample = 1", (user_id,))
            db.execute("DELETE FROM journal_entries WHERE user_id = ? AND is_sample = 1", (user_id,))

        for act in fetched:
            sid = int(act["id"])
            name = str(act.get("name") or "Untitled Run").strip()
            start_utc = str(act.get("start_date") or "")
            local_iso, run_date = _parse_strava_utc_to_malaysia(start_utc)

            distance_m = float(act.get("distance") or 0.0)
            moving_time_s = max(1, int(act.get("moving_time") or 1))
            elapsed_time_s = max(moving_time_s, int(act.get("elapsed_time") or moving_time_s))
            elevation_gain_m = float(act.get("total_elevation_gain") or 0.0)
            avg_speed = float(act.get("average_speed") or (distance_m / moving_time_s))
            max_speed = float(act.get("max_speed") or 0.0)
            avg_hr = float(act["average_heartrate"]) if act.get("average_heartrate") else None
            max_hr = float(act["max_heartrate"]) if act.get("max_heartrate") else None
            cadence_raw = act.get("average_cadence")
            avg_cadence = round(float(cadence_raw) * 2.0, 1) if cadence_raw else None
            suffer_score = float(act["suffer_score"]) if act.get("suffer_score") is not None else None
            workout_type_raw = act.get("workout_type")
            sport_type = str(act.get("sport_type") or act.get("type") or "Run")
            polyline = (act.get("map") or {}).get("summary_polyline")
            run_type = classify_run_type(name, distance_m, workout_type_raw, avg_hr)

            existing = db.fetchone(
                "SELECT id FROM activities WHERE user_id = ? AND strava_id = ?",
                (user_id, sid),
            )
            if existing:
                db.execute(
                    """
                    UPDATE activities
                    SET name = ?, start_date_utc = ?, start_date_local = ?, run_date = ?,
                        run_type = ?, sport_type = ?, distance_m = ?, moving_time_s = ?,
                        elapsed_time_s = ?, elevation_gain_m = ?, average_speed_mps = ?,
                        max_speed_mps = ?, average_hr = ?, max_hr = ?, average_cadence = ?,
                        suffer_score = ?, workout_type_raw = ?, map_summary_polyline = ?,
                        is_sample = 0, updated_at = ?
                    WHERE user_id = ? AND strava_id = ?
                    """,
                    (
                        name, start_utc, local_iso, run_date,
                        run_type, sport_type, distance_m, moving_time_s,
                        elapsed_time_s, elevation_gain_m, avg_speed,
                        max_speed, avg_hr, max_hr, avg_cadence,
                        suffer_score, workout_type_raw, polyline,
                        now_iso, user_id, sid,
                    ),
                )
            else:
                db.execute(
                    """
                    INSERT INTO activities (
                        user_id, strava_id, name, start_date_utc, start_date_local, run_date,
                        run_type, sport_type, distance_m, moving_time_s, elapsed_time_s,
                        elevation_gain_m, average_speed_mps, max_speed_mps, average_hr,
                        max_hr, average_cadence, suffer_score, workout_type_raw,
                        map_summary_polyline, splits_json, is_sample, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (
                        user_id, sid, name, start_utc, local_iso, run_date,
                        run_type, sport_type, distance_m, moving_time_s, elapsed_time_s,
                        elevation_gain_m, avg_speed, max_speed, avg_hr,
                        max_hr, avg_cadence, suffer_score, workout_type_raw,
                        polyline, json.dumps([]), now_iso,
                    ),
                )
            imported += 1

        db.execute(
            """
            UPDATE journal_entries
            SET activity_strava_id = (
                SELECT a.strava_id FROM activities a
                WHERE a.user_id = journal_entries.user_id
                  AND a.run_date = journal_entries.run_date
                ORDER BY a.distance_m DESC
                LIMIT 1
            )
            WHERE user_id = ? AND activity_strava_id IS NULL
            """,
            (user_id,),
        )

        db.execute(
            "UPDATE strava_tokens SET last_synced_at = ? WHERE user_id = ?",
            (now_iso, user_id),
        )

    return {"synced_runs": imported, "last_synced_at": now_iso}


def import_strava_csv(user_id: int, csv_bytes: bytes) -> dict[str, Any]:
    text = csv_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    imported = 0

    rows_to_save: list[tuple[Any, ...]] = []
    for row in reader:
        act_type = (row.get("Activity Type") or "").strip().lower()
        if "run" not in act_type:
            continue
        try:
            sid = int(row.get("Activity ID") or 0)
            if sid == 0:
                continue
            raw_dist = float(row.get("Distance") or 0)
            distance_m = raw_dist if raw_dist > 100 else raw_dist * 1000.0
            if distance_m < 200:
                continue
            moving_time_s = max(1, int(float(row.get("Moving Time") or row.get("Elapsed Time") or 1)))
            elapsed_time_s = max(moving_time_s, int(float(row.get("Elapsed Time") or moving_time_s)))
            elev = float(row.get("Elevation Gain") or 0.0)
            avg_hr_raw = row.get("Average Heart Rate")
            max_hr_raw = row.get("Max Heart Rate")
            avg_hr = float(avg_hr_raw) if avg_hr_raw not in (None, "") else None
            max_hr = float(max_hr_raw) if max_hr_raw not in (None, "") else None
            name = (row.get("Activity Name") or "Imported Run").strip()

            raw_date = (row.get("Activity Date") or "").strip()
            dt_utc = None
            for fmt in ("%b %d, %Y, %I:%M:%S %p", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%SZ"):
                try:
                    dt_utc = datetime.strptime(raw_date, fmt).replace(tzinfo=timezone.utc)
                    break
                except ValueError:
                    continue
            if dt_utc is None:
                continue

            dt_my = dt_utc.astimezone(MALAYSIA_TZ)
            avg_speed = distance_m / moving_time_s
            run_type = classify_run_type(name, distance_m, None, avg_hr)

            rows_to_save.append(
                (
                    user_id, sid, name, dt_utc.isoformat().replace("+00:00", "Z"),
                    dt_my.isoformat(), dt_my.date().isoformat(), run_type, "Run",
                    distance_m, moving_time_s, elapsed_time_s, elev, avg_speed,
                    avg_speed * 1.15, avg_hr, max_hr, None, None, None, None,
                    json.dumps([]), 0, now_iso,
                )
            )
        except Exception:
            continue

    with get_db() as db:
        if rows_to_save:
            db.execute("DELETE FROM activities WHERE user_id = ? AND is_sample = 1", (user_id,))
            db.execute("DELETE FROM journal_entries WHERE user_id = ? AND is_sample = 1", (user_id,))
        for r in rows_to_save:
            existing = db.fetchone(
                "SELECT id FROM activities WHERE user_id = ? AND strava_id = ?",
                (user_id, r[1]),
            )
            if existing:
                db.execute(
                    """
                    UPDATE activities SET name=?, distance_m=?, moving_time_s=?,
                    elevation_gain_m=?, average_speed_mps=?, average_hr=?, max_hr=?,
                    run_type=?, is_sample=0, updated_at=? WHERE user_id=? AND strava_id=?
                    """,
                    (r[2], r[8], r[9], r[11], r[12], r[14], r[15], r[6], now_iso, user_id, r[1]),
                )
            else:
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
                    r,
                )
            imported += 1

    return {"imported_runs": imported}
