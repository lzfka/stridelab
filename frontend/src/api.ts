import type {
  ActivityDetail,
  CoachPayload,
  DashboardData,
  EfficiencyData,
  HabitsPayload,
  JournalPayload,
  NotificationSettingsPayload,
  PacingStrategyData,
  ProactiveCheckin,
  RaceCountdownData,
  RacePredictorData,
  RouteAnalysis,
  ShoeItem,
  StravaStatus,
  TodayAgenda,
  TrainingPlanData,
  UserProfile,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "stridelab_session_token";
const CACHED_USER_KEY = "stridelab_cached_user";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CACHED_USER_KEY);
  }
}

export function getCachedUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user: UserProfile | null): void {
  try {
    if (user) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore quota errors
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/auth/login") {
      setStoredToken(null);
    }
    let detail = `Request failed (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  register: async (name: string, email: string, password: string) => {
    const res = await request<{ token: string; user: UserProfile }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setStoredToken(res.token);
    setCachedUser(res.user);
    return res;
  },
  login: async (email: string, password: string) => {
    const res = await request<{ token: string; user: UserProfile }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setCachedUser(res.user);
    return res;
  },
  demoLogin: async () => {
    const res = await request<{ token: string; user: UserProfile }>("/api/auth/demo", {
      method: "POST",
    });
    setStoredToken(res.token);
    setCachedUser(res.user);
    return res;
  },
  logout: () => {
    setStoredToken(null);
    setCachedUser(null);
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "CLEAR_API_CACHE" });
    }
  },
  me: () => request<{ user: UserProfile; strava: StravaStatus }>("/api/auth/me"),
  updateProfile: (payload: {
    name?: string;
    bio?: string;
    avatar_url?: string;
    avatar_color?: string;
    weekly_goal_km?: number;
  }) =>
    request<{ user: UserProfile }>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  stravaStatus: () => request<StravaStatus>("/api/strava/status"),
  saveStravaCredentials: (clientId: string, clientSecret: string) =>
    request<{ ok: boolean; auth_url: string; status: StravaStatus }>("/api/strava/credentials", {
      method: "POST",
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
    }),
  stravaAuthUrl: () => request<{ auth_url: string }>("/api/strava/auth-url"),
  stravaSync: () =>
    request<{ ok: boolean; synced_runs: number; last_synced_at: string; status: StravaStatus }>(
      "/api/strava/sync",
      { method: "POST" }
    ),
  importStravaCsv: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ ok: boolean; imported_runs: number; status: StravaStatus }>(
      "/api/strava/import-csv",
      { method: "POST", body: form }
    );
  },
  importActivityFiles: (files: FileList | File[], sourceApp: string) => {
    const form = new FormData();
    Array.from(files).forEach((f) => form.append("files", f));
    form.append("source_app", sourceApp);
    return request<{
      ok: boolean;
      imported_runs: number;
      files_processed: number;
      source_app: string;
      warnings: string[];
      status: StravaStatus;
    }>("/api/import/files", { method: "POST", body: form });
  },

  dashboard: (rangeKey: string, runType: string) =>
    request<DashboardData>(
      `/api/dashboard?range_key=${encodeURIComponent(rangeKey)}&run_type=${encodeURIComponent(runType)}`
    ),
  deleteActivity: (stravaId: number) =>
    request<{ ok: boolean; deleted_strava_id: number }>(`/api/activities/${stravaId}`, {
      method: "DELETE",
    }),
  deleteAllActivities: () =>
    request<{ ok: boolean; deleted_count: number }>("/api/activities", {
      method: "DELETE",
    }),

  efficiency: (rangeKey: string) =>
    request<EfficiencyData>(`/api/efficiency?range_key=${encodeURIComponent(rangeKey)}`),

  predictions: () => request<RacePredictorData>("/api/predictions"),

  pacing: (payload: {
    distance_km: number;
    target_time_s: number;
    strategy: string;
    elevation_gain_m: number;
    course_profile: string;
  }) =>
    request<PacingStrategyData>("/api/pacing", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  journalList: () => request<JournalPayload>("/api/journal"),
  journalCreate: (payload: {
    run_date: string;
    rpe: number;
    feeling: string;
    sleep_hours: number | null;
    sleep_quality: number | null;
    time_of_day: string;
    route_name: string;
    notes: string;
  }) =>
    request<JournalPayload>("/api/journal", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  journalDelete: (id: number) =>
    request<JournalPayload>(`/api/journal/${id}`, { method: "DELETE" }),

  trainingPlan: () => request<TrainingPlanData>("/api/training-plan"),
  analyzeEventGpx: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<RouteAnalysis>("/api/training-plan/analyze-gpx", {
      method: "POST",
      body: form,
    });
  },
  generateTrainingPlan: (payload: {
    mode: "general_fitness" | "race";
    target_distance_km: number | null;
    target_date: string | null;
    target_time_s: number | null;
    days_per_week: number;
    preferred_days: string[];
    weeks: number;
    event_description?: string | null;
    route_analysis?: RouteAnalysis | null;
  }) =>
    request<TrainingPlanData>("/api/training-plan/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  habitsList: () => request<HabitsPayload>("/api/habits"),
  habitsCreate: (payload: { title: string; category: string; target_per_week: number }) =>
    request<HabitsPayload>("/api/habits", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  habitsToggle: (habitId: number, logDate: string) =>
    request<HabitsPayload>(`/api/habits/${habitId}/toggle`, {
      method: "POST",
      body: JSON.stringify({ log_date: logDate }),
    }),
  habitsDelete: (habitId: number) =>
    request<HabitsPayload>(`/api/habits/${habitId}`, { method: "DELETE" }),

  coachHistory: () => request<CoachPayload>("/api/coach/history"),
  coachSend: (message: string) =>
    request<CoachPayload>("/api/coach/message", {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  coachClear: () => request<CoachPayload>("/api/coach/history", { method: "DELETE" }),

  notificationsAgenda: () => request<TodayAgenda>("/api/notifications/agenda"),
  notificationsSettings: () =>
    request<NotificationSettingsPayload>("/api/notifications/settings"),
  notificationsUpdateSettings: (payload: {
    enabled?: boolean;
    reminder_time?: string;
    include_workout?: boolean;
    include_strength?: boolean;
    include_habits?: boolean;
  }) =>
    request<NotificationSettingsPayload>("/api/notifications/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  notificationsSubscribe: (payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    user_agent?: string;
  }) =>
    request<{ ok: boolean; subscriptions_count: number }>("/api/notifications/subscribe", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  notificationsUnsubscribe: (endpoint?: string) =>
    request<{ ok: boolean; subscriptions_count: number }>("/api/notifications/subscribe", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: endpoint ?? null }),
    }),
  notificationsTest: () =>
    request<{
      ok: boolean;
      sent: number;
      failed: number;
      subscriptions_count: number;
      web_push_ready: boolean;
      errors: string[];
      agenda: TodayAgenda;
    }>("/api/notifications/test", { method: "POST" }),

  activityDetail: (stravaId: number) =>
    request<ActivityDetail>(`/api/activities/${stravaId}`),
  createManualActivity: (payload: {
    name: string;
    run_date: string;
    distance_km: number;
    moving_time_s: number;
    run_type: string;
    elevation_m: number;
    avg_hr: number | null;
    max_hr?: number | null;
    shoe_id: number | null;
    use_default_shoe?: boolean;
  }) =>
    request<{ ok: boolean; activity: ActivityDetail }>("/api/activities/manual", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  assignActivityShoe: (stravaId: number, shoeId: number | null) =>
    request<{ ok: boolean; activity: ActivityDetail; shoes: ShoeItem[] }>(
      `/api/activities/${stravaId}/shoe`,
      {
        method: "PUT",
        body: JSON.stringify({ shoe_id: shoeId }),
      }
    ),

  shoesList: () => request<{ shoes: ShoeItem[] }>("/api/shoes"),
  shoesCreate: (payload: {
    name: string;
    brand: string;
    max_km: number;
    initial_km: number;
    is_default: boolean;
  }) =>
    request<{ shoes: ShoeItem[] }>("/api/shoes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  shoesUpdate: (
    shoeId: number,
    payload: {
      name?: string;
      brand?: string;
      max_km?: number;
      initial_km?: number;
      is_default?: boolean;
      retired?: boolean;
    }
  ) =>
    request<{ shoes: ShoeItem[] }>(`/api/shoes/${shoeId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  shoesDelete: (shoeId: number) =>
    request<{ shoes: ShoeItem[] }>(`/api/shoes/${shoeId}`, { method: "DELETE" }),

  coachCheckin: () => request<ProactiveCheckin>("/api/coach/checkin"),

  raceCountdown: () => request<RaceCountdownData>("/api/race-countdown"),
  raceCountdownToggle: (raceKey: string, itemKey: string) =>
    request<RaceCountdownData>("/api/race-countdown/toggle", {
      method: "POST",
      body: JSON.stringify({ race_key: raceKey, item_key: itemKey }),
    }),
};
