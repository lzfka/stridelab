"""
StrideLab v2 Multi-User FastAPI Backend
=======================================
Every user has their own isolated account, Strava connection, dashboard,
habit tracker, efficiency analysis, race predictions, AI running coach,
training plan, and reflection journal.
"""

from __future__ import annotations

import urllib.parse
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from execution.auth import (
    get_or_create_demo_session,
    get_user_by_id,
    login_user,
    register_user,
    update_user_profile,
)
from execution.coach import clear_coach_history, get_coach_history, send_coach_message
from execution.config import FRONTEND_URL, verify_oauth_state, verify_user_token
from execution.dashboard_metrics import get_dashboard_data
from execution.db import init_db
from execution.efficiency import analyze_efficiency
from execution.habits import (
    create_habit,
    delete_habit,
    get_habits_overview,
    toggle_habit_log,
)
from execution.importers import import_activity_files
from execution.journal import (
    compute_journal_insights,
    create_journal_entry,
    delete_journal_entry,
    list_journal_entries,
)
from execution.race_predictor import generate_pacing_strategy, get_race_predictions
from execution.route_analyzer import analyze_event_gpx
from execution.strava_sync import (
    build_strava_auth_url,
    exchange_code_for_tokens,
    get_strava_status,
    import_strava_csv,
    save_user_strava_credentials,
    sync_strava_activities,
)
from execution.training_plan import generate_training_plan, get_latest_training_plan

app = FastAPI(
    title="StrideLab — Multi-User Running Analytics & AI Coach API",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL, "http://localhost:5173", "http://127.0.0.1:5173", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    token = _extract_bearer(authorization)
    payload = verify_user_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Please sign in to access your running dashboard.")
    user = get_user_by_id(int(payload["uid"]))
    if not user:
        raise HTTPException(status_code=401, detail="Account session expired. Please sign in again.")
    return user


# ---------------------------------------------------------------------------
# Health & Multi-User Auth
# ---------------------------------------------------------------------------

class RegisterRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "version": "2.0.0"}


@app.post("/api/auth/register")
def api_register(body: RegisterRequest) -> dict[str, Any]:
    try:
        return register_user(body.name, body.email, body.password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/auth/login")
def api_login(body: LoginRequest) -> dict[str, Any]:
    try:
        return login_user(body.email, body.password)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))


@app.post("/api/auth/demo")
def api_demo() -> dict[str, Any]:
    return get_or_create_demo_session()


class ProfileUpdateRequest(BaseModel):
    name: str | None = None
    bio: str | None = None
    avatar_url: str | None = None
    avatar_color: str | None = None
    weekly_goal_km: float | None = Field(default=None, ge=5.0, le=250.0)


@app.get("/api/auth/me")
def api_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "user": user,
        "strava": get_strava_status(user["id"]),
    }


@app.put("/api/auth/profile")
def api_update_profile(
    body: ProfileUpdateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        updated = update_user_profile(
            user_id=user["id"],
            name=body.name,
            bio=body.bio,
            avatar_url=body.avatar_url,
            avatar_color=body.avatar_color,
            weekly_goal_km=body.weekly_goal_km,
        )
        return {"user": updated}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# Strava OAuth & Sync (Per User)
# ---------------------------------------------------------------------------

class StravaCredsRequest(BaseModel):
    client_id: str
    client_secret: str


@app.get("/api/strava/status")
def api_strava_status(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_strava_status(user["id"])


@app.post("/api/strava/credentials")
def api_strava_save_credentials(
    body: StravaCredsRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return save_user_strava_credentials(user["id"], body.client_id, body.client_secret)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/strava/auth-url")
def api_strava_auth_url(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    status = get_strava_status(user["id"])
    if not status["configured"]:
        raise HTTPException(
            status_code=400,
            detail="Strava Client ID & Secret are not configured on the server (.env).",
        )
    return {"auth_url": build_strava_auth_url(user["id"])}


@app.get("/api/strava/callback")
def api_strava_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    if error or not code:
        return RedirectResponse(url=f"{FRONTEND_URL}/?strava=cancelled")
    user_id = verify_oauth_state(state)
    if user_id is None:
        return RedirectResponse(url=f"{FRONTEND_URL}/?strava=error&msg=Session+expired+during+Strava+login")
    try:
        exchange_code_for_tokens(user_id, code)
        sync_strava_activities(user_id)
        return RedirectResponse(url=f"{FRONTEND_URL}/?strava=connected")
    except Exception as exc:
        msg = urllib.parse.quote(str(exc)[:180])
        return RedirectResponse(url=f"{FRONTEND_URL}/?strava=error&msg={msg}")


@app.post("/api/strava/sync")
def api_strava_sync(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    try:
        result = sync_strava_activities(user["id"])
        return {"ok": True, **result, "status": get_strava_status(user["id"])}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/strava/import-csv")
async def api_strava_import_csv(
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    content = await file.read()
    res = import_strava_csv(user["id"], content)
    return {"ok": True, **res, "status": get_strava_status(user["id"])}


@app.post("/api/import/files")
async def api_import_files(
    files: list[UploadFile] = File(...),
    source_app: str = Form(default="zepp"),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    payload: list[tuple[str, bytes]] = []
    for f in files:
        payload.append((f.filename or "run.gpx", await f.read()))
    res = import_activity_files(user["id"], payload, source_app=source_app)
    return {"ok": True, **res, "status": get_strava_status(user["id"])}


# ---------------------------------------------------------------------------
# Module 1: Dashboard
# ---------------------------------------------------------------------------

@app.get("/api/dashboard")
def api_dashboard(
    range_key: str = Query(default="all"),
    run_type: str = Query(default="all"),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return get_dashboard_data(
        user_id=user["id"],
        range_key=range_key,
        run_type=run_type,
        start_date=start_date,
        end_date=end_date,
    )


# ---------------------------------------------------------------------------
# Module 4: Running Economy / Efficiency
# ---------------------------------------------------------------------------

@app.get("/api/efficiency")
def api_efficiency(
    range_key: str = Query(default="all"),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return analyze_efficiency(user_id=user["id"], range_key=range_key)


# ---------------------------------------------------------------------------
# Module 3: Race Predictor & Pacing Strategy
# ---------------------------------------------------------------------------

@app.get("/api/predictions")
def api_predictions(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_race_predictions(user["id"])


class PacingRequest(BaseModel):
    distance_km: float = Field(gt=0.5, le=100.0)
    target_time_s: int = Field(gt=120, le=50000)
    strategy: str = Field(default="negative_split")
    elevation_gain_m: float = Field(default=0.0, ge=0.0, le=5000.0)
    course_profile: str = Field(default="flat")


@app.post("/api/pacing")
def api_pacing(req: PacingRequest, _: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return generate_pacing_strategy(
        distance_km=req.distance_km,
        target_time_s=req.target_time_s,
        strategy=req.strategy,
        elevation_gain_m=req.elevation_gain_m,
        course_profile=req.course_profile,
    )


# ---------------------------------------------------------------------------
# Module 5: Run Journal & Insights
# ---------------------------------------------------------------------------

class JournalCreateRequest(BaseModel):
    run_date: str
    rpe: int = Field(ge=1, le=10)
    feeling: str = Field(default="good")
    sleep_hours: float | None = Field(default=None, ge=0.0, le=24.0)
    sleep_quality: int | None = Field(default=None, ge=1, le=5)
    time_of_day: str | None = Field(default="morning")
    route_name: str | None = Field(default=None)
    notes: str = Field(default="")
    activity_strava_id: int | None = Field(default=None)


@app.get("/api/journal")
def api_journal_list(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "entries": list_journal_entries(user["id"]),
        "insights": compute_journal_insights(user["id"]),
    }


@app.post("/api/journal")
def api_journal_create(
    req: JournalCreateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    entry = create_journal_entry(user["id"], req.model_dump())
    return {
        "entry": entry,
        "entries": list_journal_entries(user["id"]),
        "insights": compute_journal_insights(user["id"]),
    }


@app.delete("/api/journal/{entry_id}")
def api_journal_delete(entry_id: int, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if not delete_journal_entry(user["id"], entry_id):
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    return {
        "ok": True,
        "entries": list_journal_entries(user["id"]),
        "insights": compute_journal_insights(user["id"]),
    }


# ---------------------------------------------------------------------------
# Module 2: Adaptive Training Plan
# ---------------------------------------------------------------------------

class PlanGenerateRequest(BaseModel):
    mode: str = Field(default="general_fitness")
    target_distance_km: float | None = Field(default=None)
    target_date: str | None = Field(default=None)
    target_time_s: int | None = Field(default=None)
    days_per_week: int = Field(default=4, ge=2, le=6)
    preferred_days: list[str] | None = Field(default=None)
    weeks: int = Field(default=8, ge=4, le=16)
    event_description: str | None = Field(default=None)
    route_analysis: dict[str, Any] | None = Field(default=None)


@app.post("/api/training-plan/analyze-gpx")
async def api_analyze_event_gpx(
    file: UploadFile = File(...),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        raw = await file.read()
        return analyze_event_gpx(raw, file.filename or "event.gpx")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/training-plan")
def api_get_training_plan(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_latest_training_plan(user["id"])


@app.post("/api/training-plan/generate")
def api_generate_training_plan(
    req: PlanGenerateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return generate_training_plan(
        user_id=user["id"],
        mode=req.mode,
        target_distance_km=req.target_distance_km,
        target_date=req.target_date,
        target_time_s=req.target_time_s,
        days_per_week=req.days_per_week,
        preferred_days=req.preferred_days,
        weeks=req.weeks,
        event_description=req.event_description,
        route_analysis=req.route_analysis,
        save=True,
    )


# ---------------------------------------------------------------------------
# Module 6: Running Habit Tracker
# ---------------------------------------------------------------------------

class HabitCreateRequest(BaseModel):
    title: str
    category: str = Field(default="running")
    target_per_week: int = Field(default=4, ge=1, le=7)


class HabitToggleRequest(BaseModel):
    log_date: str


@app.get("/api/habits")
def api_habits_list(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_habits_overview(user["id"])


@app.post("/api/habits")
def api_habits_create(
    req: HabitCreateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return create_habit(user["id"], req.title, req.category, req.target_per_week)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/habits/{habit_id}/toggle")
def api_habits_toggle(
    habit_id: int,
    req: HabitToggleRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return toggle_habit_log(user["id"], habit_id, req.log_date)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.delete("/api/habits/{habit_id}")
def api_habits_delete(habit_id: int, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return delete_habit(user["id"], habit_id)


# ---------------------------------------------------------------------------
# Module 7: AI Running Coach Chat
# ---------------------------------------------------------------------------

class CoachMessageRequest(BaseModel):
    message: str


@app.get("/api/coach/history")
def api_coach_history(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_coach_history(user["id"])


@app.post("/api/coach/message")
def api_coach_message(
    req: CoachMessageRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return send_coach_message(user["id"], req.message)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/coach/history")
def api_coach_clear(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return clear_coach_history(user["id"])
