import React, { useEffect, useRef, useState } from "react";
import { Check, Mountain, RefreshCw, RotateCcw, Send, ShieldAlert, Upload, X } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { useTheme } from "../ThemeContext";
import type { CoachPayload, RouteAnalysis, TrainingPlanData } from "../types";
import { GlassCard, RunTypeTag } from "./GlassCard";

interface TrainingPlanTabProps {
  plan: TrainingPlanData | null;
  coach: CoachPayload | null;
  loading: boolean;
  onPlanUpdated: (plan: TrainingPlanData) => void;
  onCoachUpdated: (payload: CoachPayload) => void;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const QUICK_PROMPTS = [
  "Build a 4-day base & speed plan",
  "Prep me for a 10K in 10 weeks",
  "Busy exam week — make it 3 days & lighter",
  "Review my aerobic efficiency",
];

export const TrainingPlanTab: React.FC<TrainingPlanTabProps> = ({
  plan,
  coach,
  loading,
  onPlanUpdated,
  onCoachUpdated,
}) => {
  const { chart } = useTheme();
  const [subTab, setSubTab] = useState<"coach" | "schedule">("coach");
  const [subFading, setSubFading] = useState(false);
  const [displayedSub, setDisplayedSub] = useState<"coach" | "schedule">("coach");
  const subTimerRef = useRef<number | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<"general_fitness" | "race">(plan?.mode || "general_fitness");
  const [targetDist, setTargetDist] = useState<number>(plan?.target_distance_km || 10);
  const [targetDate, setTargetDate] = useState<string>(plan?.target_date || "");
  const [goalMins, setGoalMins] = useState<string>("");
  const [preferredDays, setPreferredDays] = useState<string[]>(
    plan?.preferred_days || ["Tue", "Thu", "Sat", "Sun"]
  );
  const [weeksCount, setWeeksCount] = useState<number>(plan?.total_weeks || 8);
  const [eventDescription, setEventDescription] = useState<string>(plan?.event_description || "");
  const [routeAnalysis, setRouteAnalysis] = useState<RouteAnalysis | null>(
    plan?.route_analysis || null
  );
  const [analyzingGpx, setAnalyzingGpx] = useState(false);
  const [gpxError, setGpxError] = useState<string | null>(null);

  const [strengthGear, setStrengthGear] = useState<"no_equipment" | "dumbbells" | "full_gym">(
    "no_equipment"
  );
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(0);
  const [generating, setGenerating] = useState(false);

  const switchSubTab = (next: "coach" | "schedule") => {
    if (next === subTab) return;
    setSubTab(next);
    if (subTimerRef.current) window.clearTimeout(subTimerRef.current);
    setSubFading(true);
    subTimerRef.current = window.setTimeout(() => {
      setDisplayedSub(next);
      setSubFading(false);
    }, 95);
  };

  useEffect(() => {
    if (plan) {
      setMode(plan.mode);
      if (plan.target_distance_km) setTargetDist(plan.target_distance_km);
      if (plan.preferred_days?.length) setPreferredDays(plan.preferred_days);
      setWeeksCount(plan.total_weeks);
      if (plan.event_description !== undefined) {
        setEventDescription(plan.event_description || "");
      }
      if (plan.route_analysis !== undefined) {
        setRouteAnalysis(plan.route_analysis || null);
      }
    }
  }, [plan]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [coach?.messages.length]);

  useEffect(() => {
    if (!gpxError) return;
    const t = window.setTimeout(() => setGpxError(null), 5000);
    return () => window.clearTimeout(t);
  }, [gpxError]);

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? chatInput).trim();
    if (!msg || sending) return;
    setChatError(null);
    setSending(true);
    if (!textOverride) setChatInput("");
    try {
      const res = await api.coachSend(msg);
      onCoachUpdated(res);
      if (res.updated_plan) {
        onPlanUpdated(res.updated_plan);
        setSelectedWeekIdx(0);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not reach coach");
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    const res = await api.coachClear();
    onCoachUpdated(res);
  };

  const toggleDay = (d: string) => {
    setPreferredDays((prev) => {
      if (prev.includes(d)) return prev.length > 2 ? prev.filter((x) => x !== d) : prev;
      return prev.length < 6 ? [...prev, d] : prev;
    });
  };

  const handleGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGpxError(null);
    setAnalyzingGpx(true);
    try {
      const analysis = await api.analyzeEventGpx(file);
      setRouteAnalysis(analysis);
      setMode("race");
      setTargetDist(analysis.distance_km);
    } catch (err) {
      setGpxError(err instanceof Error ? err.message : "Could not analyze GPX route");
    } finally {
      setAnalyzingGpx(false);
      e.target.value = "";
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const updated = await api.generateTrainingPlan({
        mode,
        target_distance_km: mode === "race" ? targetDist : null,
        target_date: mode === "race" && targetDate ? targetDate : null,
        target_time_s: mode === "race" && goalMins ? Math.round(Number(goalMins) * 60) : null,
        days_per_week: preferredDays.length,
        preferred_days: WEEKDAYS.filter((d) => preferredDays.includes(d)),
        weeks: weeksCount,
        event_description: eventDescription.trim() || null,
        route_analysis: routeAnalysis,
      });
      onPlanUpdated(updated);
      setSelectedWeekIdx(0);
    } finally {
      setGenerating(false);
    }
  };

  if (loading && !plan) {
    return <div className="glass-surface h-72 animate-pulse rounded-[24px]" />;
  }

  const activeWeek = plan?.weeks[selectedWeekIdx] || plan?.weeks[0];

  return (
    <div className="space-y-6">
      {/* Header + Segmented View Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            AI Coach & Training Plan
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Chat with your coach to build or adjust your schedule live from your running data
          </p>
        </div>

        <div
          className="inline-flex rounded-full p-1 text-xs font-medium"
          style={{
            backgroundColor: "var(--glass-bg-subtle)",
            border: "1px solid var(--glass-border)",
          }}
        >
          <button
            onClick={() => switchSubTab("coach")}
            className={`rounded-full px-4 py-1.5 transition ${
              subTab === "coach"
                ? "glass-pill-active text-[var(--text-primary)]"
                : "text-[var(--text-secondary)]"
            }`}
          >
            AI Coach
          </button>
          <button
            onClick={() => switchSubTab("schedule")}
            className={`rounded-full px-4 py-1.5 transition ${
              subTab === "schedule"
                ? "glass-pill-active text-[var(--text-primary)]"
                : "text-[var(--text-secondary)]"
            }`}
          >
            Schedule ({plan?.total_weeks ?? 8}w)
          </button>
        </div>
      </div>

      <div className="blur-transition-shell" data-blurring={subFading ? "true" : "false"}>
        {/* SECTION A: ONLINE AI RUNNING COACH */}
        {displayedSub === "coach" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <GlassCard className="flex h-[540px] flex-col lg:col-span-8">
              <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    StrideLab Coach
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {coach?.gemini_configured
                      ? "Powered by Gemini AI · Reads your live running metrics"
                      : "Interactive Coach Active · Reads your live running metrics"}
                  </p>
                </div>
                {coach && coach.messages.length > 0 && (
                  <button
                    onClick={handleClearChat}
                    title="Start fresh conversation"
                    className="btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto py-4 pr-1">
                {(!coach || coach.messages.length === 0) && (
                  <div className="py-8 text-center">
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      Tell me what you&apos;re training for.
                    </p>
                    <p className="mx-auto mt-1.5 max-w-md text-xs text-[var(--text-secondary)]">
                      Ask me to build a race plan, shift your running days, dial back volume for
                      busy weeks, or review your aerobic efficiency. Changes apply straight to your
                      plan.
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      {QUICK_PROMPTS.map((q) => (
                        <button
                          key={q}
                          onClick={() => sendMessage(q)}
                          className="btn-subtle rounded-full px-3.5 py-2 text-xs text-[var(--text-primary)]"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {coach?.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className="max-w-[85%] rounded-[20px] px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap"
                      style={
                        m.role === "user"
                          ? { backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }
                          : {
                              backgroundColor: "var(--glass-bg-subtle)",
                              border: "1px solid var(--glass-border)",
                              color: "var(--text-primary)",
                            }
                      }
                    >
                      {m.content}
                      {m.plan_applied && (
                        <button
                          onClick={() => switchSubTab("schedule")}
                          className="mt-2.5 flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--positive-soft)",
                            color: "var(--positive)",
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Training Plan Updated — View Schedule</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {sending && (
                  <div className="flex justify-start">
                    <div className="rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                      Coach is thinking...
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {chatError && (
                <p className="mb-2 text-xs" style={{ color: "var(--danger)" }}>
                  {chatError}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex items-center gap-2 border-t border-[var(--hairline)] pt-3"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="e.g., Build a 10K plan for 10 weeks on Tue, Thu, Sat, Sun..."
                  className="apple-input flex-1 rounded-full px-4 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={sending || !chatInput.trim()}
                  aria-label="Send message"
                  className="btn-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </GlassCard>

            {/* Right Live Plan Snapshot */}
            {plan && (
              <GlassCard className="flex flex-col justify-between lg:col-span-4">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                    Active Plan Snapshot
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">
                    {plan.mode === "race"
                      ? `${plan.target_distance_km} km Race Prep`
                      : "Base & Speed Building"}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                    {plan.days_per_week} days/wk ({plan.preferred_days.join(", ")}) ·{" "}
                    {plan.total_weeks} weeks
                  </p>

                  {plan.route_analysis && (
                    <div className="mt-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3 text-xs">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {plan.route_analysis.route_name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {plan.route_analysis.distance_km} km · +{plan.route_analysis.elevation_gain_m}
                        m · {plan.route_analysis.terrain}
                      </p>
                    </div>
                  )}

                  {plan.event_description && (
                    <p className="mt-2.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {plan.event_description}
                    </p>
                  )}

                  {plan.coach_note && (
                    <p className="mt-2.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {plan.coach_note}
                    </p>
                  )}

                  <div className="mt-4 divide-y divide-[var(--hairline)] text-xs tabular-nums">
                    {[
                      ["Baseline Load", `${plan.baseline_weekly_km} km / wk`],
                      ["Easy Pace", plan.pace_zones.easy],
                      ["Tempo Pace", plan.pace_zones.tempo],
                      ["Intervals", plan.pace_zones.intervals],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between py-2.5">
                        <span className="text-[var(--text-secondary)]">{k}</span>
                        <span className="font-medium text-[var(--text-primary)]">{v || "—"}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => switchSubTab("schedule")}
                  className="btn-subtle mt-5 w-full rounded-2xl py-2.5 text-xs font-medium"
                >
                  Open Full Week-by-Week Schedule
                </button>
              </GlassCard>
            )}
          </div>
        )}

        {/* SECTION B: PLAN BUILDER + ROUTE GPX ANALYZER + SCHEDULE */}
        {displayedSub === "schedule" && plan && (
          <div className="space-y-6">
            <GlassCard className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                    Focus
                  </label>
                  <div className="flex flex-col gap-1.5">
                    <button
                      onClick={() => setMode("general_fitness")}
                      className={`rounded-xl px-3 py-2 text-left text-xs font-medium ${
                        mode === "general_fitness"
                          ? "glass-pill-active text-[var(--text-primary)]"
                          : "btn-subtle text-[var(--text-secondary)]"
                      }`}
                    >
                      General Fitness & Speed
                    </button>
                    <button
                      onClick={() => setMode("race")}
                      className={`rounded-xl px-3 py-2 text-left text-xs font-medium ${
                        mode === "race"
                          ? "glass-pill-active text-[var(--text-primary)]"
                          : "btn-subtle text-[var(--text-secondary)]"
                      }`}
                    >
                      Target Race Prep
                    </button>
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                    Running Days ({preferredDays.length}/week)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((d) => {
                      const active = preferredDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleDay(d)}
                          className={`rounded-xl px-3 py-2 text-xs font-medium transition ${
                            active ? "btn-accent" : "btn-subtle text-[var(--text-secondary)]"
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>

                  {mode === "race" ? (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="number"
                        step="0.1"
                        min={1}
                        max={100}
                        value={targetDist}
                        onChange={(e) => setTargetDist(Number(e.target.value) || 5)}
                        placeholder="Dist (km)"
                        className="apple-input h-10 w-full min-w-0 rounded-xl px-2.5 py-2 text-xs tabular-nums"
                      />
                      <input
                        type="date"
                        value={targetDate}
                        onChange={(e) => setTargetDate(e.target.value)}
                        className="apple-input h-10 w-full min-w-0 rounded-xl px-2.5 py-2 text-xs"
                      />
                      <input
                        type="number"
                        placeholder="Goal mins"
                        value={goalMins}
                        onChange={(e) => setGoalMins(e.target.value)}
                        className="apple-input h-10 w-full min-w-0 rounded-xl px-2.5 py-2 text-xs tabular-nums"
                      />
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">Length:</span>
                      {[6, 8, 10, 12].map((w) => (
                        <button
                          key={w}
                          onClick={() => setWeeksCount(w)}
                          className={`rounded-lg px-2.5 py-1 tabular-nums ${
                            weeksCount === w
                              ? "glass-pill-active text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {w}w
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-end">
                  <button
                    onClick={handleGenerate}
                    disabled={generating}
                    className="btn-accent flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${generating ? "animate-spin" : ""}`} />
                    <span>{generating ? "Building..." : "Build / Update Plan"}</span>
                  </button>
                </div>
              </div>

              {/* Event Description + GPX Route Upload */}
              <div className="grid grid-cols-1 gap-4 border-t border-[var(--hairline)] pt-5 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                    Event Description (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={eventDescription}
                    onChange={(e) => setEventDescription(e.target.value)}
                    placeholder="e.g., Penang Bridge Half Marathon — humid night start, long incline across the bridge mid-race, aiming to hold steady heart rate..."
                    className="apple-input w-full rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                      Event Course Route (.GPX Analysis)
                    </label>
                    {routeAnalysis && (
                      <button
                        type="button"
                        onClick={() => setRouteAnalysis(null)}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--danger)]"
                      >
                        <X className="h-3 w-3" /> Clear route
                      </button>
                    )}
                  </div>

                  <label className="btn-subtle flex cursor-pointer items-center justify-center gap-2 rounded-2xl py-3 text-xs font-medium">
                    <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>
                      {analyzingGpx
                        ? "Analyzing GPX elevation & grade..."
                        : routeAnalysis
                        ? `Replace GPX (${routeAnalysis.route_name})`
                        : "Upload Event .GPX Route to Analyze Terrain"}
                    </span>
                    <input
                      type="file"
                      accept=".gpx"
                      onChange={handleGpxUpload}
                      disabled={analyzingGpx}
                      className="hidden"
                    />
                  </label>

                  {gpxError && (
                    <p className="mt-2 text-xs" style={{ color: "var(--danger)" }}>
                      {gpxError}
                    </p>
                  )}

                  <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">
                    Uploading the official race GPX measures distance, total climb, max gradient,
                    and adapts your workouts (e.g., adding hill repeats for hilly routes).
                  </p>
                </div>
              </div>

              {/* Analyzed GPX Elevation & Course Telemetry Card */}
              {routeAnalysis && (
                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Mountain className="h-4 w-4 text-[var(--accent)]" />
                        <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                          {routeAnalysis.route_name}
                        </h4>
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: "var(--accent-soft)",
                            color: "var(--accent)",
                          }}
                        >
                          {routeAnalysis.terrain}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {routeAnalysis.course_focus}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-4 text-xs tabular-nums">
                      <div>
                        <span className="block text-[10px] text-[var(--text-tertiary)]">
                          Distance
                        </span>
                        <strong className="text-[var(--text-primary)]">
                          {routeAnalysis.distance_km} km
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-tertiary)]">
                          Climb / Loss
                        </span>
                        <strong className="text-[var(--text-primary)]">
                          +{routeAnalysis.elevation_gain_m}m / -{routeAnalysis.elevation_loss_m}m
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-tertiary)]">
                          Climb Density
                        </span>
                        <strong className="text-[var(--text-primary)]">
                          {routeAnalysis.climb_per_km} m/km
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-tertiary)]">
                          Max Grade
                        </span>
                        <strong className="text-[var(--accent)]">
                          {routeAnalysis.max_grade_pct}%
                        </strong>
                      </div>
                    </div>
                  </div>

                  {routeAnalysis.profile_points.length > 2 && (
                    <div className="mt-4 h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={routeAnalysis.profile_points}
                          margin={{ top: 6, right: 8, left: -18, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="routeEleGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={chart.accent} stopOpacity={0.35} />
                              <stop offset="100%" stopColor={chart.accent} stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke={chart.grid} vertical={false} />
                          <XAxis
                            dataKey="distance_km"
                            unit="k"
                            tick={{ fill: chart.axis, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            unit="m"
                            domain={["auto", "auto"]}
                            tick={{ fill: chart.axis, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            contentStyle={chart.tooltipStyle}
                            formatter={(val: number) => [`${val.toFixed(0)} m`, "Elevation"]}
                            labelFormatter={(v) => `KM ${v}`}
                          />
                          <Area
                            type="monotone"
                            dataKey="elevation_m"
                            stroke={chart.accent}
                            strokeWidth={2}
                            fill="url(#routeEleGrad)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}
            </GlassCard>

            {/* Week Selector Strip */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {plan.weeks.map((wk, idx) => (
                <button
                  key={wk.week_number}
                  onClick={() => setSelectedWeekIdx(idx)}
                  className={`shrink-0 rounded-2xl px-4 py-2.5 text-left transition ${
                    idx === selectedWeekIdx
                      ? "glass-pill-active text-[var(--text-primary)]"
                      : "btn-subtle text-[var(--text-secondary)]"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold">W{wk.week_number}</span>
                    {wk.is_recovery_week && (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                        style={{
                          backgroundColor: "var(--positive-soft)",
                          color: "var(--positive)",
                        }}
                      >
                        REC
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                    {wk.total_distance_km} km
                  </p>
                </button>
              ))}
            </div>

            {activeWeek && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <GlassCard className="lg:col-span-2">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Week {activeWeek.week_number} · {activeWeek.phase}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {activeWeek.start_date} – {activeWeek.end_date} ·{" "}
                        <strong className="text-[var(--accent)]">
                          {activeWeek.total_distance_km} km
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--hairline)]">
                    {activeWeek.sessions.map((s) => (
                      <div key={`${s.day}-${s.date}`} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <span className="flex h-9 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] text-xs font-semibold text-[var(--text-primary)]">
                              {s.day}
                            </span>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-[var(--text-primary)]">
                                  {s.title}
                                </p>
                                <RunTypeTag type={s.run_type} />
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                                {s.description}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {s.distance_km} km
                            </p>
                            <p className="text-[11px] text-[var(--accent)]">{s.target_pace}</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>

                <GlassCard>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Flexible Strength
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Adapt to whatever equipment is available
                  </p>

                  <div
                    className="my-3.5 grid grid-cols-3 rounded-full p-0.5 text-[11px]"
                    style={{
                      backgroundColor: "var(--glass-bg-subtle)",
                      border: "1px solid var(--glass-border)",
                    }}
                  >
                    {[
                      { key: "no_equipment", label: "No Gear" },
                      { key: "dumbbells", label: "Dumbbells" },
                      { key: "full_gym", label: "Gym" },
                    ].map((g) => (
                      <button
                        key={g.key}
                        onClick={() => setStrengthGear(g.key as typeof strengthGear)}
                        className={`rounded-full py-1.5 font-medium transition ${
                          strengthGear === g.key
                            ? "glass-pill-active text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    {activeWeek.strength_sessions.map((st, idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5"
                      >
                        <div className="flex justify-between text-[11px]">
                          <span className="font-semibold text-[var(--accent)]">{st.day}</span>
                          <span className="text-[var(--text-tertiary)]">Optional</span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                          {st.title}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {st[strengthGear]}
                        </p>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
              <p>{plan.disclaimer}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
