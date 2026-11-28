"""
Universal Multi-App Running Importer
====================================
Supports importing running activities from:
- Zepp (Amazfit): .gpx, .tcx, .fit, .csv, or bulk .zip export
- Garmin Connect: .fit, .gpx, .tcx, Activities.csv, or .zip
- COROS:          .fit, .gpx, .tcx, or .zip
- Suunto:         .fit, .gpx, or .zip
- Strava:         activities.csv, .fit, .gpx, .tcx, or .zip

Extracts distance, moving time, elevation gain, average/max heart rate,
cadence, and timestamps (converted to Malaysia UTC+8), deduplicates cleanly
via deterministic hash IDs, and upserts into the user's `activities` table.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.db import get_db
from execution.strava_sync import classify_run_type, import_strava_csv


def _deterministic_id(user_id: int, source: str, start_utc: str, distance_m: float) -> int:
    """Create a stable positive 53-bit integer ID so re-importing the same run updates rather than duplicates."""
    key = f"{user_id}:{source}:{start_utc[:16]}:{int(round(distance_m / 25.0))}"
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:13]
    return int(digest, 16)


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _parse_iso_utc(raw: str) -> datetime | None:
    raw = (raw or "").strip()
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        pass
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y/%m/%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%b %d, %Y, %I:%M:%S %p",
        "%d/%m/%Y %H:%M:%S",
    ):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _parse_hms_to_seconds(val: str) -> int:
    val = (val or "").strip()
    if not val:
        return 0
    if ":" in val:
        parts = [float(p) for p in val.split(":")]
        if len(parts) == 3:
            return int(round(parts[0] * 3600 + parts[1] * 60 + parts[2]))
        if len(parts) == 2:
            return int(round(parts[0] * 60 + parts[1]))
    try:
        return int(round(float(val)))
    except ValueError:
        return 0


def _parse_gpx(raw_bytes: bytes, filename: str, source_app: str) -> list[dict[str, Any]]:
    """Parse GPX files from Zepp, Garmin, COROS, Suunto, or Strava (including HR extensions)."""
    root = ET.fromstring(raw_bytes)
    # Track title
    title = Path(filename).stem.replace("_", " ").strip() or f"{source_app.title()} Run"
    for elem in root.iter():
        tag = elem.tag.split("}")[-1].lower()
        if tag == "name" and elem.text and elem.text.strip():
            title = elem.text.strip()
            break

    points: list[tuple[float, float, float | None, datetime | None, float | None]] = []
    for pt in root.iter():
        if pt.tag.split("}")[-1] != "trkpt":
            continue
        try:
            lat = float(pt.attrib["lat"])
            lon = float(pt.attrib["lon"])
        except (KeyError, ValueError):
            continue

        ele: float | None = None
        ts: datetime | None = None
        hr: float | None = None
        for child in pt.iter():
            ctag = child.tag.split("}")[-1].lower()
            if ctag == "ele" and child.text:
                try:
                    ele = float(child.text.strip())
                except ValueError:
                    pass
            elif ctag == "time" and child.text:
                ts = _parse_iso_utc(child.text)
            elif ctag in ("hr", "heartrate") and child.text:
                try:
                    v = float(child.text.strip())
                    if 40 <= v <= 230:
                        hr = v
                except ValueError:
                    pass
        points.append((lat, lon, ele, ts, hr))

    if len(points) < 2:
        return []

    total_dist_m = 0.0
    elev_gain_m = 0.0
    last_ele_ref: float | None = None
    moving_s = 0.0
    hrs: list[float] = []

    for i, (lat, lon, ele, ts, hr) in enumerate(points):
        if hr is not None:
            hrs.append(hr)
        if ele is not None:
            if last_ele_ref is None:
                last_ele_ref = ele
            elif ele - last_ele_ref >= 2.0:  # 2m hysteresis filters GPS altitude noise
                elev_gain_m += ele - last_ele_ref
                last_ele_ref = ele
            elif last_ele_ref - ele >= 2.0:
                last_ele_ref = ele
        if i > 0:
            p_lat, p_lon, _, p_ts, _ = points[i - 1]
            step_m = _haversine_m(p_lat, p_lon, lat, lon)
            if step_m < 250:  # ignore GPS teleport glitches
                total_dist_m += step_m
            if ts and p_ts:
                dt = (ts - p_ts).total_seconds()
                if 0 < dt <= 30:
                    # Count as moving if speed > 0.5 m/s or short interval
                    if step_m / dt >= 0.5 or dt <= 2:
                        moving_s += dt

    if total_dist_m < 200:
        return []

    timestamps = [p[3] for p in points if p[3] is not None]
    start_utc = timestamps[0] if timestamps else datetime.now(timezone.utc)
    elapsed_s = int(round((timestamps[-1] - timestamps[0]).total_seconds())) if len(timestamps) >= 2 else int(round(moving_s))
    moving_time_s = max(60, int(round(moving_s)) if moving_s >= 60 else max(60, elapsed_s))
    elapsed_time_s = max(moving_time_s, elapsed_s)

    return [
        {
            "name": title,
            "start_utc": start_utc,
            "distance_m": round(total_dist_m, 1),
            "moving_time_s": moving_time_s,
            "elapsed_time_s": elapsed_time_s,
            "elevation_gain_m": round(elev_gain_m, 1),
            "avg_hr": round(sum(hrs) / len(hrs), 1) if hrs else None,
            "max_hr": round(max(hrs), 1) if hrs else None,
            "avg_cadence": None,
            "source": source_app,
        }
    ]


def _parse_tcx(raw_bytes: bytes, filename: str, source_app: str) -> list[dict[str, Any]]:
    """Parse TCX files from Zepp, Garmin, or COROS."""
    root = ET.fromstring(raw_bytes)
    results: list[dict[str, Any]] = []

    for act in root.iter():
        if act.tag.split("}")[-1] != "Activity":
            continue
        sport = (act.attrib.get("Sport") or "Running").lower()
        if "run" not in sport and "other" not in sport:
            continue

        start_utc: datetime | None = None
        total_dist_m = 0.0
        total_time_s = 0.0
        hrs: list[float] = []
        elev_gain_m = 0.0
        last_ele: float | None = None

        for child in act:
            tag = child.tag.split("}")[-1]
            if tag == "Id" and child.text:
                start_utc = _parse_iso_utc(child.text)
            elif tag == "Lap":
                for lap_child in child:
                    ltag = lap_child.tag.split("}")[-1]
                    if ltag == "TotalTimeSeconds" and lap_child.text:
                        total_time_s += float(lap_child.text)
                    elif ltag == "DistanceMeters" and lap_child.text:
                        total_dist_m += float(lap_child.text)
                for tp in child.iter():
                    tptag = tp.tag.split("}")[-1]
                    if tptag == "AltitudeMeters" and tp.text:
                        try:
                            e = float(tp.text)
                            if last_ele is None:
                                last_ele = e
                            elif e - last_ele >= 2.0:
                                elev_gain_m += e - last_ele
                                last_ele = e
                            elif last_ele - e >= 2.0:
                                last_ele = e
                        except ValueError:
                            pass
                    elif tptag == "HeartRateBpm":
                        for v in tp:
                            if v.tag.split("}")[-1] == "Value" and v.text:
                                try:
                                    hrs.append(float(v.text))
                                except ValueError:
                                    pass

        if total_dist_m < 200 or total_time_s < 30:
            continue

        start_utc = start_utc or datetime.now(timezone.utc)
        title = Path(filename).stem.replace("_", " ").strip() or f"{source_app.title()} Run"
        results.append(
            {
                "name": title,
                "start_utc": start_utc,
                "distance_m": round(total_dist_m, 1),
                "moving_time_s": int(round(total_time_s)),
                "elapsed_time_s": int(round(total_time_s)),
                "elevation_gain_m": round(elev_gain_m, 1),
                "avg_hr": round(sum(hrs) / len(hrs), 1) if hrs else None,
                "max_hr": round(max(hrs), 1) if hrs else None,
                "avg_cadence": None,
                "source": source_app,
            }
        )
    return results


def _parse_fit(raw_bytes: bytes, filename: str, source_app: str) -> list[dict[str, Any]]:
    """Parse binary .FIT files from Zepp (Amazfit), Garmin, COROS, and Suunto."""
    import fitdecode

    sessions: list[dict[str, Any]] = []
    rec_hrs: list[float] = []
    rec_dist_max = 0.0
    rec_start: datetime | None = None
    rec_end: datetime | None = None

    with fitdecode.FitReader(io.BytesIO(raw_bytes)) as fit:
        for frame in fit:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            if frame.name == "session":
                fields = {f.name: f.value for f in frame.fields if f.value is not None}
                sport = str(fields.get("sport", "running")).lower()
                if "run" not in sport and "generic" not in sport and "track" not in sport:
                    continue
                dist_m = float(fields.get("total_distance") or 0.0)
                moving_s = float(fields.get("total_timer_time") or fields.get("total_elapsed_time") or 0.0)
                elapsed_s = float(fields.get("total_elapsed_time") or moving_s)
                if dist_m < 200 or moving_s < 30:
                    continue
                start_t = fields.get("start_time") or fields.get("timestamp")
                if isinstance(start_t, datetime):
                    start_utc = start_t.astimezone(timezone.utc) if start_t.tzinfo else start_t.replace(tzinfo=timezone.utc)
                else:
                    start_utc = datetime.now(timezone.utc)

                cad = fields.get("avg_running_cadence") or fields.get("avg_cadence")
                cad_spm = round(float(cad) * 2.0, 1) if cad and float(cad) < 120 else (round(float(cad), 1) if cad else None)

                sessions.append(
                    {
                        "name": Path(filename).stem.replace("_", " ").strip() or f"{source_app.title()} Run",
                        "start_utc": start_utc,
                        "distance_m": round(dist_m, 1),
                        "moving_time_s": max(1, int(round(moving_s))),
                        "elapsed_time_s": max(1, int(round(elapsed_s))),
                        "elevation_gain_m": round(float(fields.get("total_ascent") or 0.0), 1),
                        "avg_hr": round(float(fields["avg_heart_rate"]), 1) if fields.get("avg_heart_rate") else None,
                        "max_hr": round(float(fields["max_heart_rate"]), 1) if fields.get("max_heart_rate") else None,
                        "avg_cadence": cad_spm,
                        "source": source_app,
                    }
                )
            elif frame.name == "record":
                fields = {f.name: f.value for f in frame.fields if f.value is not None}
                if fields.get("heart_rate"):
                    rec_hrs.append(float(fields["heart_rate"]))
                if fields.get("distance"):
                    rec_dist_max = max(rec_dist_max, float(fields["distance"]))
                ts = fields.get("timestamp")
                if isinstance(ts, datetime):
                    ts_utc = ts.astimezone(timezone.utc) if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
                    if rec_start is None:
                        rec_start = ts_utc
                    rec_end = ts_utc

    if not sessions and rec_dist_max >= 200 and rec_start and rec_end:
        dur = max(60, int(round((rec_end - rec_start).total_seconds())))
        sessions.append(
            {
                "name": Path(filename).stem.replace("_", " ").strip() or f"{source_app.title()} Run",
                "start_utc": rec_start,
                "distance_m": round(rec_dist_max, 1),
                "moving_time_s": dur,
                "elapsed_time_s": dur,
                "elevation_gain_m": 0.0,
                "avg_hr": round(sum(rec_hrs) / len(rec_hrs), 1) if rec_hrs else None,
                "max_hr": round(max(rec_hrs), 1) if rec_hrs else None,
                "avg_cadence": None,
                "source": source_app,
            }
        )
    return sessions


def _parse_generic_csv(raw_bytes: bytes, source_app: str) -> list[dict[str, Any]]:
    """
    Parse CSV exports from Zepp (ACTIVITY_*.csv), Garmin Connect (Activities.csv),
    or generic running spreadsheets.
    """
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    headers = {h.strip().lower() for h in (reader.fieldnames or [])}
    results: list[dict[str, Any]] = []

    for row in reader:
        norm = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}

        # Filter to running rows if an activity type column exists
        type_val = (
            norm.get("activity type")
            or norm.get("type")
            or norm.get("sport")
            or norm.get("sport_type")
            or ""
        ).lower()
        # Zepp numeric sport types: 1 = Outdoor Run, 6 = Treadmill, 9 = Trail Run
        if type_val and not (
            "run" in type_val
            or "jog" in type_val
            or type_val in {"1", "6", "9"}
        ):
            continue

        # Distance
        dist_raw = norm.get("distance") or norm.get("distance (km)") or norm.get("distance_m") or ""
        try:
            dist_val = float(dist_raw.replace(",", ""))
        except ValueError:
            continue
        if dist_val <= 0:
            continue
        # Zepp CSV stores distance in meters (e.g. 5120); Garmin/Strava often km (e.g. 5.12)
        dist_m = dist_val if (dist_val > 100 or "distance_m" in headers or "sporttime" in headers) else dist_val * 1000.0
        if dist_m < 200:
            continue

        # Duration
        time_raw = (
            norm.get("moving time")
            or norm.get("time")
            or norm.get("sporttime")
            or norm.get("elapsed time")
            or norm.get("duration")
            or ""
        )
        moving_s = _parse_hms_to_seconds(time_raw)
        if moving_s < 30:
            continue

        # Date
        date_raw = (
            norm.get("date")
            or norm.get("activity date")
            or norm.get("starttime")
            or norm.get("start_time")
            or ""
        )
        start_utc: datetime | None = None
        if date_raw.isdigit() and len(date_raw) >= 10:
            ts = int(date_raw[:10])
            start_utc = datetime.fromtimestamp(ts, tz=timezone.utc)
        else:
            start_utc = _parse_iso_utc(date_raw)
        if start_utc is None:
            continue

        # Heart rate & Elevation
        def _opt_float(*keys: str) -> float | None:
            for k in keys:
                val = norm.get(k, "").replace(",", "")
                if val and val not in ("--", "-", "null", "None"):
                    try:
                        f = float(val)
                        if f > 0:
                            return f
                    except ValueError:
                        pass
            return None

        avg_hr = _opt_float("avg hr", "average heart rate", "avgheartrate", "avg_hr")
        max_hr = _opt_float("max hr", "max heart rate", "maxheartrate", "max_hr")
        elev = _opt_float("total ascent", "elevation gain", "elev gain", "ascent", "elevation") or 0.0
        title = norm.get("title") or norm.get("activity name") or f"{source_app.title()} Run"

        results.append(
            {
                "name": title,
                "start_utc": start_utc,
                "distance_m": round(dist_m, 1),
                "moving_time_s": moving_s,
                "elapsed_time_s": moving_s,
                "elevation_gain_m": round(elev, 1),
                "avg_hr": round(avg_hr, 1) if avg_hr else None,
                "max_hr": round(max_hr, 1) if max_hr else None,
                "avg_cadence": None,
                "source": source_app,
            }
        )
    return results


def _upsert_parsed_runs(user_id: int, parsed: list[dict[str, Any]]) -> int:
    if not parsed:
        return 0
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()
    count = 0

    with get_db() as db:
        db.execute("DELETE FROM activities WHERE user_id = ? AND is_sample = 1", (user_id,))
        db.execute("DELETE FROM journal_entries WHERE user_id = ? AND is_sample = 1", (user_id,))

        for item in parsed:
            start_utc: datetime = item["start_utc"]
            utc_iso = start_utc.isoformat().replace("+00:00", "Z")
            dt_my = start_utc.astimezone(MALAYSIA_TZ)
            local_iso = dt_my.isoformat()
            run_date = dt_my.date().isoformat()

            dist_m = float(item["distance_m"])
            moving_s = max(1, int(item["moving_time_s"]))
            elapsed_s = max(moving_s, int(item["elapsed_time_s"]))
            elev_m = float(item.get("elevation_gain_m") or 0.0)
            avg_speed = dist_m / moving_s
            avg_hr = item.get("avg_hr")
            max_hr = item.get("max_hr")
            name = str(item.get("name") or "Imported Run").strip()
            run_type = classify_run_type(name, dist_m, None, avg_hr)
            sid = _deterministic_id(user_id, str(item.get("source", "import")), utc_iso, dist_m)

            existing = db.fetchone(
                "SELECT id FROM activities WHERE user_id = ? AND strava_id = ?",
                (user_id, sid),
            )
            if existing:
                db.execute(
                    """
                    UPDATE activities
                    SET name = ?, distance_m = ?, moving_time_s = ?, elapsed_time_s = ?,
                        elevation_gain_m = ?, average_speed_mps = ?, average_hr = ?,
                        max_hr = ?, run_type = ?, is_sample = 0, updated_at = ?
                    WHERE user_id = ? AND strava_id = ?
                    """,
                    (
                        name, dist_m, moving_s, elapsed_s, elev_m, avg_speed,
                        avg_hr, max_hr, run_type, now_iso, user_id, sid,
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
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Run', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0, ?)
                    """,
                    (
                        user_id, sid, name, utc_iso, local_iso, run_date, run_type,
                        dist_m, moving_s, elapsed_s, elev_m, avg_speed, avg_speed * 1.15,
                        avg_hr, max_hr, item.get("avg_cadence"), json.dumps([]), now_iso,
                    ),
                )
            count += 1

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
    return count


def import_activity_files(
    user_id: int,
    files: list[tuple[str, bytes]],
    source_app: str = "zepp",
) -> dict[str, Any]:
    """
    Process one or more uploaded watch files (.fit, .gpx, .tcx, .csv, .zip)
    from Zepp, Garmin Connect, COROS, Suunto, or Strava.
    """
    expanded: list[tuple[str, bytes]] = []
    for fname, data in files:
        lower = fname.lower()
        if lower.endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as zf:
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        inner = info.filename.lower()
                        if inner.endswith((".fit", ".gpx", ".tcx", ".csv")):
                            expanded.append((Path(info.filename).name, zf.read(info)))
            except zipfile.BadZipFile:
                continue
        else:
            expanded.append((fname, data))

    parsed_all: list[dict[str, Any]] = []
    strava_csv_count = 0
    errors: list[str] = []

    for fname, data in expanded:
        lower = fname.lower()
        try:
            if lower.endswith(".fit"):
                parsed_all.extend(_parse_fit(data, fname, source_app))
            elif lower.endswith(".gpx"):
                parsed_all.extend(_parse_gpx(data, fname, source_app))
            elif lower.endswith(".tcx"):
                parsed_all.extend(_parse_tcx(data, fname, source_app))
            elif lower.endswith(".csv"):
                head = data[:300].decode("utf-8-sig", errors="replace").lower()
                if "activity id" in head and "activity date" in head:
                    res = import_strava_csv(user_id, data)
                    strava_csv_count += int(res.get("imported_runs", 0))
                else:
                    parsed_all.extend(_parse_generic_csv(data, source_app))
        except Exception as exc:
            errors.append(f"{fname}: {exc}")

    imported = _upsert_parsed_runs(user_id, parsed_all) + strava_csv_count
    return {
        "imported_runs": imported,
        "files_processed": len(expanded),
        "source_app": source_app,
        "warnings": errors[:5],
    }
