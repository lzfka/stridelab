"""
Running Shoe Mileage Tracker (Multi-User)
=========================================
Tracks running shoe rotation, cumulative logged mileage, default shoe selection,
retirement status, and replacement alerts (warning at 80%, replace at 100%).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from execution.config import MALAYSIA_TZ
from execution.db import get_db


def list_shoes(user_id: int) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT id, name, brand, max_km, initial_km, is_default, retired, created_at
            FROM shoes
            WHERE user_id = ?
            ORDER BY retired ASC, is_default DESC, id DESC
            """,
            (user_id,),
        )
        mileage_rows = db.fetchall(
            """
            SELECT shoe_id, COUNT(*) AS run_count, COALESCE(SUM(distance_m), 0) AS total_m
            FROM activities
            WHERE user_id = ? AND shoe_id IS NOT NULL
            GROUP BY shoe_id
            """,
            (user_id,),
        )

    mileage_map = {
        int(r["shoe_id"]): (int(r["run_count"]), float(r["total_m"]) / 1000.0)
        for r in mileage_rows
    }

    result = []
    for s in rows:
        sid = int(s["id"])
        run_count, logged_km = mileage_map.get(sid, (0, 0.0))
        initial_km = float(s["initial_km"] or 0.0)
        max_km = max(100.0, float(s["max_km"] or 700.0))
        total_km = round(initial_km + logged_km, 1)
        pct_used = round((total_km / max_km) * 100.0, 1)
        if pct_used >= 100.0:
            status = "replace"
        elif pct_used >= 80.0:
            status = "warning"
        else:
            status = "healthy"
        result.append(
            {
                "id": sid,
                "name": s["name"],
                "brand": s.get("brand") or "",
                "max_km": round(max_km, 0),
                "initial_km": round(initial_km, 1),
                "logged_km": round(logged_km, 1),
                "total_km": total_km,
                "remaining_km": round(max(0.0, max_km - total_km), 1),
                "pct_used": min(120.0, pct_used),
                "run_count": run_count,
                "is_default": bool(s["is_default"]),
                "retired": bool(s["retired"]),
                "status": status,
                "created_at": s.get("created_at"),
            }
        )
    return result


def get_default_shoe_id(user_id: int) -> int | None:
    with get_db() as db:
        row = db.fetchone(
            "SELECT id FROM shoes WHERE user_id = ? AND is_default = 1 AND retired = 0 LIMIT 1",
            (user_id,),
        )
    return int(row["id"]) if row else None


def create_shoe(
    user_id: int,
    name: str,
    brand: str = "",
    max_km: float = 700.0,
    initial_km: float = 0.0,
    is_default: bool = False,
) -> list[dict[str, Any]]:
    clean_name = name.strip()
    if len(clean_name) < 2:
        raise ValueError("Please enter a shoe name (at least 2 characters).")
    clean_brand = brand.strip()[:60]
    clean_max = max(100.0, min(2000.0, float(max_km)))
    clean_init = max(0.0, min(2000.0, float(initial_km)))
    now_iso = datetime.now(MALAYSIA_TZ).isoformat()

    with get_db() as db:
        existing_cnt = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM shoes WHERE user_id = ? AND retired = 0",
            (user_id,),
        )
        make_default = bool(is_default) or (existing_cnt and int(existing_cnt["cnt"]) == 0)
        if make_default:
            db.execute("UPDATE shoes SET is_default = 0 WHERE user_id = ?", (user_id,))
        db.execute(
            """
            INSERT INTO shoes (user_id, name, brand, max_km, initial_km, is_default, retired, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (user_id, clean_name[:80], clean_brand, clean_max, clean_init, 1 if make_default else 0, now_iso),
        )
    return list_shoes(user_id)


def update_shoe(
    user_id: int,
    shoe_id: int,
    name: str | None = None,
    brand: str | None = None,
    max_km: float | None = None,
    initial_km: float | None = None,
    is_default: bool | None = None,
    retired: bool | None = None,
) -> list[dict[str, Any]]:
    with get_db() as db:
        existing = db.fetchone(
            "SELECT * FROM shoes WHERE id = ? AND user_id = ?",
            (shoe_id, user_id),
        )
        if not existing:
            raise ValueError("Shoe not found.")

        new_name = name.strip()[:80] if name is not None else existing["name"]
        if len(new_name) < 2:
            raise ValueError("Shoe name must be at least 2 characters.")
        new_brand = brand.strip()[:60] if brand is not None else (existing.get("brand") or "")
        new_max = max(100.0, min(2000.0, float(max_km))) if max_km is not None else float(existing["max_km"])
        new_init = max(0.0, min(2000.0, float(initial_km))) if initial_km is not None else float(existing["initial_km"])
        new_retired = bool(retired) if retired is not None else bool(existing["retired"])
        new_default = bool(is_default) if is_default is not None else bool(existing["is_default"])
        if new_retired:
            new_default = False

        if new_default:
            db.execute("UPDATE shoes SET is_default = 0 WHERE user_id = ?", (user_id,))

        db.execute(
            """
            UPDATE shoes
            SET name = ?, brand = ?, max_km = ?, initial_km = ?, is_default = ?, retired = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                new_name,
                new_brand,
                new_max,
                new_init,
                1 if new_default else 0,
                1 if new_retired else 0,
                shoe_id,
                user_id,
            ),
        )
    return list_shoes(user_id)


def delete_shoe(user_id: int, shoe_id: int) -> list[dict[str, Any]]:
    with get_db() as db:
        db.execute(
            "UPDATE activities SET shoe_id = NULL WHERE user_id = ? AND shoe_id = ?",
            (user_id, shoe_id),
        )
        db.execute("DELETE FROM shoes WHERE id = ? AND user_id = ?", (shoe_id, user_id))
    return list_shoes(user_id)


def assign_activity_shoe(user_id: int, strava_id: int, shoe_id: int | None) -> bool:
    with get_db() as db:
        act = db.fetchone(
            "SELECT id FROM activities WHERE user_id = ? AND strava_id = ?",
            (user_id, strava_id),
        )
        if not act:
            return False
        if shoe_id is not None:
            shoe = db.fetchone(
                "SELECT id FROM shoes WHERE id = ? AND user_id = ?",
                (shoe_id, user_id),
            )
            if not shoe:
                raise ValueError("Selected shoe not found.")
        db.execute(
            "UPDATE activities SET shoe_id = ? WHERE user_id = ? AND strava_id = ?",
            (shoe_id, user_id, strava_id),
        )
    return True
