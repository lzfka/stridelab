"""
StrideLab v2 Multi-User FastAPI Backend
=======================================
Every user has their own isolated account, Strava connection, dashboard,
habit tracker, efficiency analysis, race predictions, AI running coach,
training plan, and reflection journal.
"""

from __future__ import annotations

import asyncio
import contextlib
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
from execution.coach import (
    clear_coach_history,
    get_coach_history,
    get_proactive_checkin,
    send_coach_message,
)
from execution.config import FRONTEND_URL, verify_oauth_state, verify_user_token
from execution.dashboard_metrics import (
    create_manual_activity,
    delete_activity,
    delete_all_activities,
    get_activity_detail,
    get_dashboard_data,
)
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
from execution.notifications import (
    build_today_agenda,
    delete_push_subscription,
    dispatch_due_daily_reminders,
    get_notification_settings_payload,
    save_push_subscription,
    send_agenda_push_to_user,
    update_notification_prefs,
)
from execution.race_checklist import get_race_countdown, toggle_checklist_item
from execution.race_predictor import generate_pacing_strategy, get_race_predictions
from execution.route_analyzer import analyze_event_gpx
from execution.shoes import (
    assign_activity_shoe,
    create_shoe,
    delete_shoe,
    list_shoes,
    update_shoe,
)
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


_reminder_task: asyncio.Task[Any] | None = None


async def _reminder_scheduler_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(dispatch_due_daily_reminders)
        except Exception:
            pass
        await asyncio.sleep(60)


@app.on_event("startup")
async def on_startup() -> None:
    global _reminder_task
    init_db()
    if _reminder_task is None or _reminder_task.done():
        _reminder_task = asyncio.create_task(_reminder_scheduler_loop())


@app.on_event("shutdown")
async def on_shutdown() -> None:
    global _reminder_task
    if _reminder_task and not _reminder_task.done():
        _reminder_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await _reminder_task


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
    range_key: str = Query(default="30d"),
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


class ManualActivityRequest(BaseModel):
    name: str = Field(default="Manual Run")
    run_date: str
    distance_km: float = Field(gt=0.1, le=250.0)
    moving_time_s: int = Field(ge=30, le=86400)
    run_type: str = Field(default="easy")
    elevation_m: float = Field(default=0.0, ge=0.0, le=10000.0)
    avg_hr: float | None = Field(default=None, ge=40.0, le=240.0)
    max_hr: float | None = Field(default=None, ge=40.0, le=250.0)
    shoe_id: int | None = Field(default=None)
    use_default_shoe: bool = Field(default=True)


class AssignShoeRequest(BaseModel):
    shoe_id: int | None = None


@app.post("/api/activities/manual")
def api_create_manual_activity(
    body: ManualActivityRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        activity = create_manual_activity(
            user_id=user["id"],
            name=body.name,
            run_date=body.run_date,
            distance_km=body.distance_km,
            moving_time_s=body.moving_time_s,
            run_type=body.run_type,
            elevation_m=body.elevation_m,
            avg_hr=body.avg_hr,
            max_hr=body.max_hr,
            shoe_id=body.shoe_id,
            use_default_shoe=body.use_default_shoe,
        )
        return {"ok": True, "activity": activity}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/activities/{strava_id}")
def api_get_activity_detail(
    strava_id: int,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    detail = get_activity_detail(user["id"], strava_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Activity not found.")
    return detail


@app.put("/api/activities/{strava_id}/shoe")
def api_assign_activity_shoe(
    strava_id: int,
    body: AssignShoeRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        if not assign_activity_shoe(user["id"], strava_id, body.shoe_id):
            raise HTTPException(status_code=404, detail="Activity not found.")
        return {
            "ok": True,
            "activity": get_activity_detail(user["id"], strava_id),
            "shoes": list_shoes(user["id"]),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/activities/{strava_id}")
def api_delete_activity(
    strava_id: int,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    if not delete_activity(user["id"], strava_id):
        raise HTTPException(status_code=404, detail="Activity not found.")
    return {"ok": True, "deleted_strava_id": strava_id}


@app.delete("/api/activities")
def api_delete_all_activities(
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    deleted_count = delete_all_activities(user["id"])
    return {"ok": True, "deleted_count": deleted_count}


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


# ---------------------------------------------------------------------------
# Module 8: Today's Agenda & Push Notifications
# ---------------------------------------------------------------------------

class NotificationPrefsRequest(BaseModel):
    enabled: bool | None = None
    reminder_time: str | None = None
    include_workout: bool | None = None
    include_strength: bool | None = None
    include_habits: bool | None = None


class PushSubscriptionKeys(BaseModel):
    p256dh: str
    auth: str


class PushSubscribeRequest(BaseModel):
    endpoint: str
    keys: PushSubscriptionKeys
    user_agent: str | None = ""


class PushUnsubscribeRequest(BaseModel):
    endpoint: str | None = None


@app.get("/api/notifications/agenda")
def api_notifications_agenda(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return build_today_agenda(user["id"])


@app.get("/api/notifications/settings")
def api_notifications_settings(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_notification_settings_payload(user["id"])


@app.put("/api/notifications/settings")
def api_notifications_update_settings(
    body: NotificationPrefsRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        update_notification_prefs(
            user_id=user["id"],
            enabled=body.enabled,
            reminder_time=body.reminder_time,
            include_workout=body.include_workout,
            include_strength=body.include_strength,
            include_habits=body.include_habits,
        )
        return get_notification_settings_payload(user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/notifications/subscribe")
def api_notifications_subscribe(
    body: PushSubscribeRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        count = save_push_subscription(
            user_id=user["id"],
            endpoint=body.endpoint,
            p256dh=body.keys.p256dh,
            auth=body.keys.auth,
            user_agent=body.user_agent or "",
        )
        return {"ok": True, "subscriptions_count": count}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/notifications/subscribe")
def api_notifications_unsubscribe(
    body: PushUnsubscribeRequest | None = None,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    count = delete_push_subscription(
        user_id=user["id"],
        endpoint=body.endpoint if body else None,
    )
    return {"ok": True, "subscriptions_count": count}


@app.post("/api/notifications/test")
def api_notifications_test(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return send_agenda_push_to_user(user["id"], mark_sent_today=False)


# ---------------------------------------------------------------------------
# Module 9: Running Shoe Mileage Tracker
# ---------------------------------------------------------------------------

class ShoeCreateRequest(BaseModel):
    name: str
    brand: str = ""
    max_km: float = Field(default=700.0, ge=100.0, le=2000.0)
    initial_km: float = Field(default=0.0, ge=0.0, le=2000.0)
    is_default: bool = False


class ShoeUpdateRequest(BaseModel):
    name: str | None = None
    brand: str | None = None
    max_km: float | None = Field(default=None, ge=100.0, le=2000.0)
    initial_km: float | None = Field(default=None, ge=0.0, le=2000.0)
    is_default: bool | None = None
    retired: bool | None = None


@app.get("/api/shoes")
def api_shoes_list(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"shoes": list_shoes(user["id"])}


@app.post("/api/shoes")
def api_shoes_create(
    body: ShoeCreateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        shoes = create_shoe(
            user_id=user["id"],
            name=body.name,
            brand=body.brand,
            max_km=body.max_km,
            initial_km=body.initial_km,
            is_default=body.is_default,
        )
        return {"shoes": shoes}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.put("/api/shoes/{shoe_id}")
def api_shoes_update(
    shoe_id: int,
    body: ShoeUpdateRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        shoes = update_shoe(
            user_id=user["id"],
            shoe_id=shoe_id,
            name=body.name,
            brand=body.brand,
            max_km=body.max_km,
            initial_km=body.initial_km,
            is_default=body.is_default,
            retired=body.retired,
        )
        return {"shoes": shoes}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/shoes/{shoe_id}")
def api_shoes_delete(
    shoe_id: int,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"shoes": delete_shoe(user["id"], shoe_id)}


# ---------------------------------------------------------------------------
# Module 10: Proactive Coach Check-In & Race-Day Countdown Checklist
# ---------------------------------------------------------------------------

class RaceChecklistToggleRequest(BaseModel):
    race_key: str
    item_key: str


@app.get("/api/coach/checkin")
def api_coach_checkin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_proactive_checkin(user["id"])


@app.get("/api/race-countdown")
def api_race_countdown(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return get_race_countdown(user["id"])


@app.post("/api/race-countdown/toggle")
def api_race_countdown_toggle(
    body: RaceChecklistToggleRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return toggle_checklist_item(user["id"], body.race_key, body.item_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
