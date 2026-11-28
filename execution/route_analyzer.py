"""
Event GPX Route Analyzer
========================
Parses an uploaded race/event .GPX file and produces engineering-grade
course telemetry to feed directly into the Adaptive Training Plan and AI Coach:
- Total route distance (km)
- Total elevation gain & loss (m)
- Minimum & maximum altitude (m)
- Climb density (m/km) & steepest sustained 200m grade (%)
- Terrain classification (Flat & Fast, Rolling, Hilly, Mountain / Trail)
- Sampled elevation profile points for plotting
- Course-specific training recommendations
"""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def analyze_event_gpx(raw_bytes: bytes, filename: str = "event.gpx") -> dict[str, Any]:
    """Analyze an uploaded event GPX file and return course metrics + elevation profile."""
    try:
        root = ET.fromstring(raw_bytes)
    except ET.ParseError as exc:
        raise ValueError(f"Could not read GPX file: {exc}")

    route_name = Path(filename).stem.replace("_", " ").strip() or "Uploaded Race Route"
    for elem in root.iter():
        if elem.tag.split("}")[-1].lower() == "name" and elem.text and elem.text.strip():
            route_name = elem.text.strip()
            break

    # Collect trackpoints (<trkpt>) or fallback to route points (<rtept>)
    points: list[tuple[float, float, float | None]] = []
    for tag_target in ("trkpt", "rtept"):
        for pt in root.iter():
            if pt.tag.split("}")[-1] != tag_target:
                continue
            try:
                lat = float(pt.attrib["lat"])
                lon = float(pt.attrib["lon"])
            except (KeyError, ValueError):
                continue
            ele: float | None = None
            for child in pt:
                if child.tag.split("}")[-1].lower() == "ele" and child.text:
                    try:
                        ele = float(child.text.strip())
                    except ValueError:
                        pass
            points.append((lat, lon, ele))
        if len(points) >= 2:
            break

    if len(points) < 2:
        raise ValueError("This GPX file does not contain enough GPS track points to analyze.")

    cum_dist_m = 0.0
    elev_gain_m = 0.0
    elev_loss_m = 0.0
    last_ele_ref: float | None = None
    has_elevation = any(p[2] is not None for p in points)

    raw_profile: list[tuple[float, float]] = []  # (dist_m, ele_m)
    all_eles: list[float] = []

    for i, (lat, lon, ele) in enumerate(points):
        if i > 0:
            step = _haversine_m(points[i - 1][0], points[i - 1][1], lat, lon)
            if step < 500:
                cum_dist_m += step
        if ele is not None:
            all_eles.append(ele)
            raw_profile.append((cum_dist_m, ele))
            if last_ele_ref is None:
                last_ele_ref = ele
            elif ele - last_ele_ref >= 2.0:
                elev_gain_m += ele - last_ele_ref
                last_ele_ref = ele
            elif last_ele_ref - ele >= 2.0:
                elev_loss_m += last_ele_ref - ele
                last_ele_ref = ele

    distance_km = round(cum_dist_m / 1000.0, 2)
    if distance_km < 0.5:
        raise ValueError("Uploaded GPX route is shorter than 0.5 km.")

    # Compute max sustained ~200m grade (%)
    max_grade_pct = 0.0
    if len(raw_profile) >= 2:
        j = 0
        for i in range(len(raw_profile)):
            while j < i and raw_profile[i][0] - raw_profile[j][0] > 220:
                j += 1
            seg_d = raw_profile[i][0] - raw_profile[j][0]
            if seg_d >= 120:
                grade = ((raw_profile[i][1] - raw_profile[j][1]) / seg_d) * 100.0
                if grade > max_grade_pct:
                    max_grade_pct = grade

    climb_per_km = round(elev_gain_m / max(distance_km, 0.1), 1)

    if not has_elevation:
        terrain = "Flat / No Elevation Data"
        course_focus = "GPX file had GPS path without altitude tags; focus on steady rhythm and even pacing."
    elif climb_per_km < 8.0:
        terrain = "Flat & Fast"
        course_focus = "Fast, flat course — prioritize sustained threshold tempo runs and even/negative-split pacing."
    elif climb_per_km < 18.0:
        terrain = "Rolling Hills"
        course_focus = "Rolling undulations — include weekly hill strides, aerobic surges, and steady effort pacing over rises."
    elif climb_per_km < 35.0:
        terrain = "Hilly"
        course_focus = "Demanding climbs — incorporate dedicated hill repeats, eccentric quad strength, and conservative uphill effort."
    else:
        terrain = "Mountain / Trail"
        course_focus = "Steep vertical profile — emphasize hill repeats, power-hiking steep pitches, downhill quad durability, and long time-on-feet."

    # Sample up to 48 clean points for the elevation chart
    profile_points: list[dict[str, float]] = []
    if raw_profile:
        step_n = max(1, len(raw_profile) // 48)
        sampled = raw_profile[::step_n]
        if sampled[-1] != raw_profile[-1]:
            sampled.append(raw_profile[-1])
        profile_points = [
            {"distance_km": round(d / 1000.0, 2), "elevation_m": round(e, 1)}
            for d, e in sampled
        ]

    return {
        "route_name": route_name,
        "distance_km": distance_km,
        "elevation_gain_m": round(elev_gain_m, 1),
        "elevation_loss_m": round(elev_loss_m, 1),
        "min_elevation_m": round(min(all_eles), 1) if all_eles else None,
        "max_elevation_m": round(max(all_eles), 1) if all_eles else None,
        "climb_per_km": climb_per_km,
        "max_grade_pct": round(min(40.0, max_grade_pct), 1),
        "terrain": terrain,
        "has_elevation": has_elevation,
        "course_focus": course_focus,
        "profile_points": profile_points,
    }
