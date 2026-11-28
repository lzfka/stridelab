import type {
  CoachPayload,
  DashboardData,
  EfficiencyData,
  HabitsPayload,
  JournalPayload,
  PacingStrategyData,
  RacePredictorData,
  RouteAnalysis,
  StravaStatus,
  TrainingPlanData,
  UserProfile,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "stridelab_session_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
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
    return res;
  },
  login: async (email: string, password: string) => {
    const res = await request<{ token: string; user: UserProfile }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    return res;
  },
  demoLogin: async () => {
    const res = await request<{ token: string; user: UserProfile }>("/api/auth/demo", {
      method: "POST",
    });
    setStoredToken(res.token);
    return res;
  },
  logout: () => setStoredToken(null),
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
};
