"""
Configuration, Security & Token Signing
=======================================
Loads environment variables from .env and provides:
- Secure PBKDF2-HMAC-SHA256 password hashing (per-user random salt)
- Lightweight HMAC-SHA256 signed bearer tokens for multi-user authentication
- Signed short-lived OAuth state tokens so each user connects their own Strava account
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

# Malaysia Standard Time (UTC+8)
MALAYSIA_TZ = timezone(timedelta(hours=8))

# Strava OAuth configuration
STRAVA_CLIENT_ID = os.getenv("STRAVA_CLIENT_ID", "").strip()
STRAVA_CLIENT_SECRET = os.getenv("STRAVA_CLIENT_SECRET", "").strip()
STRAVA_REDIRECT_URI = os.getenv(
    "STRAVA_REDIRECT_URI", "http://localhost:8000/api/strava/callback"
).strip()
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").strip().rstrip("/")

# Optional Gemini Free-Tier API key for AI Running Coach
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview").strip()

# Optional Web Push VAPID keys (auto-generated and stored in DB if omitted)
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:coach@stridelab.app").strip()

# Auth secret for signing user session tokens
OWNER_PASSWORD = os.getenv("OWNER_PASSWORD", "run2026").strip()
AUTH_SECRET = os.getenv("AUTH_SECRET", "").strip() or hashlib.sha256(
    f"stridelab-v2-{OWNER_PASSWORD}".encode("utf-8")
).hexdigest()

# Database: empty DATABASE_URL -> local SQLite; postgres URL -> PostgreSQL
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
SQLITE_PATH = ROOT_DIR / "data" / "running_tracker.db"

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
OAUTH_STATE_TTL_SECONDS = 60 * 15  # 15 minutes


def strava_is_configured() -> bool:
    return (
        bool(STRAVA_CLIENT_ID)
        and bool(STRAVA_CLIENT_SECRET)
        and STRAVA_CLIENT_ID != "your_strava_client_id"
        and STRAVA_CLIENT_SECRET != "your_strava_client_secret"
    )


def gemini_is_configured() -> bool:
    return bool(GEMINI_API_KEY) and not GEMINI_API_KEY.startswith("your_")


def hash_password(password: str) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with a 16-byte random salt."""
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"pbkdf2_sha256${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2 hash."""
    try:
        algo, salt_hex, hash_hex = stored_hash.split("$", 2)
        if algo != "pbkdf2_sha256":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _sign_payload(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_payload(token: str | None) -> dict[str, Any] | None:
    if not token or "." not in token:
        return None
    try:
        b64, sig = token.split(".", 1)
        expected = hmac.new(
            AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        padding = "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64 + padding).decode("utf-8"))
        if int(payload.get("exp", 0)) <= int(time.time()):
            return None
        return payload
    except Exception:
        return None


def create_user_token(user_id: int, email: str, name: str, is_demo: bool = False) -> str:
    return _sign_payload(
        {
            "typ": "session",
            "uid": int(user_id),
            "email": email,
            "name": name,
            "demo": bool(is_demo),
            "iat": int(time.time()),
            "exp": int(time.time()) + TOKEN_TTL_SECONDS,
        }
    )


def verify_user_token(token: str | None) -> dict[str, Any] | None:
    payload = _verify_payload(token)
    if not payload or payload.get("typ") != "session":
        return None
    return payload


def create_oauth_state(user_id: int) -> str:
    return _sign_payload(
        {
            "typ": "strava_oauth",
            "uid": int(user_id),
            "nonce": secrets.token_hex(6),
            "exp": int(time.time()) + OAUTH_STATE_TTL_SECONDS,
        }
    )


def verify_oauth_state(state: str | None) -> int | None:
    payload = _verify_payload(state)
    if not payload or payload.get("typ") != "strava_oauth":
        return None
    return int(payload["uid"])
