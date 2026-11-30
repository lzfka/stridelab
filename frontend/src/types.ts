export interface UserProfile {
  id: number;
  email: string;
  name: string;
  bio?: string;
  avatar_url?: string;
  avatar_color?: string;
  weekly_goal_km?: number;
  is_demo: boolean;
}

export interface StravaStatus {
  configured: boolean;
  has_custom_credentials?: boolean;
  client_id?: string | null;
  connected: boolean;
  athlete_name: string | null;
  last_synced_at: string | null;
  total_runs: number;
  real_runs: number;
  using_sample_data: boolean;
}

export interface DashboardSummary {
  total_runs: number;
  all_time_runs?: number;
  total_distance_km: number;
  total_elevation_m: number;
  total_time_hours: number;
  avg_pace_sec_km: number | null;
  avg_pace_fmt: string;
  avg_hr: number | null;
  longest_run_km: number;
  longest_run_date: string | null;
  runs_per_week: number;
  weekly_streak: number;
  using_sample_data: boolean;
}

export interface WeeklyMileagePoint {
  week_start: string;
  label: string;
  distance_km: number;
  runs: number;
  elevation_m: number;
  avg_pace_min_km: number | null;
}

export interface MonthlyMileagePoint {
  month: string;
  label: string;
  distance_km: number;
  runs: number;
  elevation_m: number;
}

export interface PaceTrendPoint {
  date: string;
  label: string;
  name: string;
  run_type: string;
  distance_km: number;
  pace_min_km: number;
  pace_fmt: string;
  avg_hr: number | null;
}

export interface HrPacePoint {
  date: string;
  name: string;
  run_type: string;
  distance_km: number;
  avg_hr: number;
  pace_min_km: number;
  pace_fmt: string;
  elevation_m: number;
}

export interface PersonalBest {
  label: string;
  distance_km: number;
  time_s: number;
  time_fmt: string;
  pace_fmt: string;
  run_date: string;
  run_name: string;
}

export interface RunRow {
  strava_id: number;
  name: string;
  run_date: string;
  start_date_local: string;
  run_type: string;
  distance_km: number;
  moving_time_s: number;
  duration_fmt: string;
  pace_fmt: string;
  pace_min_km: number;
  elevation_m: number;
  avg_hr: number | null;
  max_hr: number | null;
  shoe_id?: number | null;
}

export interface DashboardData {
  summary: DashboardSummary;
  weekly_mileage: WeeklyMileagePoint[];
  monthly_mileage: MonthlyMileagePoint[];
  pace_trend: PaceTrendPoint[];
  hr_vs_pace: HrPacePoint[];
  run_type_breakdown: { run_type: string; count: number; distance_km: number }[];
  personal_bests: PersonalBest[];
  recent_runs: RunRow[];
}

export interface EfficiencyFormula {
  name: string;
  equation: string;
  explanation: string;
}

export interface EfficiencyPoint {
  strava_id: number;
  date: string;
  label: string;
  name: string;
  run_type: string;
  distance_km: number;
  elevation_m: number;
  avg_hr: number;
  raw_pace_min_km: number;
  raw_pace_fmt: string;
  gap_pace_min_km: number;
  gap_pace_fmt: string;
  ef: number;
  ef_rolling: number;
  ef_trend: number;
  pace_at_150_min_km: number;
  pace_at_150_rolling: number;
  pace_at_150_fmt: string;
}

export interface EfficiencyData {
  has_sufficient_data: boolean;
  message?: string;
  summary: {
    status: "improving" | "plateau" | "declining";
    status_label: string;
    interpretation: string;
    current_ef: number;
    starting_ef: number;
    total_change_pct: number;
    recent_monthly_change_pct: number;
    overall_monthly_change_pct: number;
    current_pace_at_150_fmt: string;
    starting_pace_at_150_fmt: string;
    pace_gain_sec_per_km: number;
    runs_analyzed: number;
    reference_hr_bpm: number;
  } | null;
  series: EfficiencyPoint[];
  formulas: EfficiencyFormula[];
}

export interface RacePredictionItem {
  label: string;
  distance_km: number;
  riegel_time_s: number;
  riegel_time_fmt: string;
  riegel_pace_fmt: string;
  personal_time_s: number;
  personal_time_fmt: string;
  personal_pace_fmt: string;
  recommended_time_s: number;
  recommended_time_fmt: string;
  recommended_pace_fmt: string;
  diff_seconds: number;
}

export interface RacePredictorData {
  has_sufficient_data: boolean;
  message?: string;
  predictions: RacePredictionItem[];
  model_comparison: {
    winner: "personal_fitted" | "riegel" | "tie";
    winner_label: string;
    winner_reason: string;
    anchor_effort: {
      name: string;
      run_date: string;
      distance_km: number;
      time_fmt: string;
      pace_fmt: string;
    };
    riegel: {
      formula: string;
      exponent: number;
      mape_pct: number;
      rmse_sec: number;
      r2: number;
    };
    personal_fitted: {
      formula: string;
      a_coeff: number;
      exponent: number;
      mape_pct: number;
      rmse_sec: number;
      r2: number;
    };
  } | null;
  curve_points: {
    distance_km: number;
    name: string;
    run_date: string;
    actual_min: number;
    riegel_min: number;
    personal_min: number;
  }[];
}

export interface PacingStrategyData {
  distance_km: number;
  target_time_s: number;
  target_time_fmt: string;
  avg_pace_fmt: string;
  strategy: string;
  elevation_gain_m: number;
  course_profile: string;
  first_half_fmt: string;
  second_half_fmt: string;
  splits: {
    split_no: number;
    label: string;
    segment_km: number;
    cumulative_km: number;
    elevation_gain_m: number;
    pace_sec_km: number;
    pace_fmt: string;
    segment_time_fmt: string;
    cumulative_time_s: number;
    cumulative_time_fmt: string;
    cue: string;
  }[];
}

export interface JournalEntry {
  id: number;
  run_date: string;
  activity_strava_id: number | null;
  rpe: number;
  feeling: "great" | "good" | "okay" | "tired" | "sore";
  sleep_hours: number | null;
  sleep_quality: number | null;
  time_of_day: string | null;
  route_name: string | null;
  notes: string;
  linked_run: {
    name: string;
    distance_km: number | null;
    pace_fmt: string;
    avg_hr: number | null;
    run_type: string;
    elevation_m: number | null;
  } | null;
}

export interface JournalPayload {
  entries: JournalEntry[];
  insights: {
    total_entries: number;
    highlights: string[];
    by_time_of_day: {
      label: string;
      count: number;
      avg_feeling_score: number | null;
      avg_rpe: number | null;
      avg_pace_fmt: string;
    }[];
    by_sleep: {
      label: string;
      count: number;
      avg_feeling_score: number | null;
      avg_rpe: number | null;
      avg_pace_fmt: string;
    }[];
    by_route: {
      route: string;
      count: number;
      avg_feeling_score: number | null;
      avg_rpe: number | null;
      avg_pace_fmt: string;
    }[];
    by_rest_gap: {
      label: string;
      count: number;
      avg_feeling_score: number | null;
      avg_rpe: number | null;
    }[];
  };
}

export interface TrainingSession {
  day: string;
  date: string;
  run_type: string;
  title: string;
  distance_km: number;
  target_pace: string;
  description: string;
}

export interface StrengthSession {
  day: string;
  optional: boolean;
  title: string;
  focus: string;
  no_equipment: string;
  dumbbells: string;
  full_gym: string;
}

export interface TrainingWeek {
  week_number: number;
  start_date: string;
  end_date: string;
  phase: string;
  is_recovery_week: boolean;
  total_distance_km: number;
  sessions: TrainingSession[];
  strength_sessions: StrengthSession[];
}

export interface RouteAnalysis {
  route_name: string;
  distance_km: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  min_elevation_m: number | null;
  max_elevation_m: number | null;
  climb_per_km: number;
  max_grade_pct: number;
  terrain: string;
  has_elevation: boolean;
  course_focus: string;
  profile_points: { distance_km: number; elevation_m: number }[];
}

export interface TrainingPlanData {
  generated_at: string;
  mode: "general_fitness" | "race";
  target_distance_km: number | null;
  target_date: string | null;
  target_time_s: number | null;
  days_per_week: number;
  preferred_days: string[];
  baseline_weekly_km: number;
  pace_zones: Record<string, string>;
  total_weeks: number;
  coach_note?: string | null;
  event_description?: string | null;
  route_analysis?: RouteAnalysis | null;
  weeks: TrainingWeek[];
  disclaimer: string;
}

export interface HabitItem {
  id: number;
  title: string;
  category: string;
  target_per_week: number;
  auto_sync_strava: boolean;
  week_checks: boolean[];
  week_count: number;
  week_pct: number;
  current_streak: number;
  best_streak: number;
  today_done: boolean;
}

export interface HeatmapDay {
  date: string;
  day_label: string;
  distance_km: number;
  level: 0 | 1 | 2 | 3 | 4;
  is_today: boolean;
  is_future: boolean;
}

export interface HabitsPayload {
  today: string;
  week_days: { date: string; short: string; day_num: number; is_today: boolean }[];
  summary: {
    weekly_completion_pct: number;
    runs_this_week: number;
    active_run_days_12w: number;
    total_habits: number;
  };
  habits: HabitItem[];
  heatmap: HeatmapDay[];
}

export interface CoachMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  plan_applied: boolean;
  created_at: string;
}

export interface CoachPayload {
  ai_provider: "gemini" | "built_in";
  gemini_configured: boolean;
  messages: CoachMessage[];
  updated_plan?: TrainingPlanData | null;
}

export interface TodayAgenda {
  date: string;
  day_abbr: string;
  day_label: string;
  week_number: number | null;
  week_phase: string | null;
  run: {
    title: string;
    run_type: string;
    distance_km: number;
    target_pace: string;
    description: string;
  } | null;
  strength: {
    title: string;
    focus: string;
    optional: boolean;
  } | null;
  is_rest_day: boolean;
  habits_total: number;
  habits_done: number;
  habits_pending: string[];
  notification: {
    title: string;
    body: string;
    url: string;
    tag: string;
  };
}

export interface NotificationPrefs {
  enabled: boolean;
  reminder_time: string;
  include_workout: boolean;
  include_strength: boolean;
  include_habits: boolean;
  last_sent_date: string | null;
}

export interface NotificationSettingsPayload {
  prefs: NotificationPrefs;
  web_push_ready: boolean;
  vapid_public_key: string | null;
  subscriptions_count: number;
  agenda: TodayAgenda;
}

export interface ShoeItem {
  id: number;
  name: string;
  brand: string;
  max_km: number;
  initial_km: number;
  logged_km: number;
  total_km: number;
  remaining_km: number;
  pct_used: number;
  run_count: number;
  is_default: boolean;
  retired: boolean;
  status: "healthy" | "warning" | "replace";
  created_at?: string;
}

export interface ActivitySplit {
  km: number;
  distance_km: number;
  moving_time_s: number;
  pace_sec_km: number;
  pace_min_km: number;
  pace_fmt: string;
  elevation_diff_m: number;
  avg_hr: number | null;
}

export interface ActivityDetail {
  strava_id: number;
  name: string;
  run_date: string;
  start_date_local: string;
  run_type: string;
  sport_type: string;
  distance_km: number;
  moving_time_s: number;
  elapsed_time_s: number;
  duration_fmt: string;
  pace_fmt: string;
  pace_min_km: number;
  elevation_m: number;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
  shoe_id: number | null;
  shoe: { id: number; name: string; brand: string } | null;
  splits: ActivitySplit[];
  journal: {
    id: number;
    run_date: string;
    rpe: number;
    feeling: string;
    sleep_hours: number | null;
    sleep_quality: number | null;
    time_of_day: string | null;
    route_name: string | null;
    notes: string;
  } | null;
}

export interface ProactiveCheckin {
  active: boolean;
  severity: "info" | "warning" | "positive";
  signal_type: string;
  title: string;
  message: string;
  action_label: string | null;
  action_type: "coach_prompt" | "open_shoes" | null;
  coach_prompt: string | null;
}

export interface RaceChecklistItem {
  key: string;
  title: string;
  detail: string;
  completed: boolean;
}

export interface RaceCountdownData {
  has_race: boolean;
  race_key?: string;
  target_distance_km?: number;
  target_date?: string | null;
  days_remaining?: number | null;
  target_time_s?: number | null;
  target_time_fmt?: string | null;
  event_description?: string | null;
  route_name?: string | null;
  phase?: string;
  is_taper_window?: boolean;
  completed_count?: number;
  total_count?: number;
  checklist?: RaceChecklistItem[];
}
