import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Dumbbell,
  Loader2,
  Mountain,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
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
import type {
  CoachPayload,
  RouteAnalysis,
  StrengthSession,
  TrainingPlanData,
  TrainingSession,
} from "../types";
import { GlassCard, RunTypeTag } from "./GlassCard";

interface TrainingPlanTabProps {
  plan: TrainingPlanData | null;
  coach: CoachPayload | null;
  loading: boolean;
  pendingCoachPrompt?: string | null;
  onPendingPromptConsumed?: () => void;
  onPlanUpdated: (plan: TrainingPlanData) => void;
  onCoachUpdated: (payload: CoachPayload) => void;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FULL_WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const RUN_TYPE_COLORS: Record<string, { bg: string; fg: string; short: string }> = {
  easy: { bg: "var(--accent-soft)", fg: "var(--accent)", short: "Easy" },
  long_run: { bg: "var(--accent-soft)", fg: "var(--accent)", short: "Long" },
  tempo: { bg: "var(--warning-soft)", fg: "var(--warning)", short: "Tempo" },
  intervals: { bg: "var(--danger-soft)", fg: "var(--danger)", short: "Int" },
  race: { bg: "var(--positive-soft)", fg: "var(--positive)", short: "Race" },
};

function renderFormattedText(content: string): React.ReactNode {
  const parts = content.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface CalendarDayItem {
  idx: number;
  day: string;
  fullDay: string;
  dateStr: string;
  dayNum: number;
  monthShort: string;
  run: TrainingSession | null;
  strength: StrengthSession | null;
}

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
  pendingCoachPrompt,
  onPendingPromptConsumed,
  onPlanUpdated,
  onCoachUpdated,
}) => {
  const { chart } = useTheme();
  const [subTab, setSubTab] = useState<"coach" | "schedule">("coach");
  const [subFading, setSubFading] = useState(false);
  const [displayedSub, setDisplayedSub] = useState<"coach" | "schedule">("coach");
  const subTimerRef = useRef<number | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [pendingUserMsg, setPendingUserMsg] = useState<string | null>(null);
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
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);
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
  }, [coach?.messages.length, pendingUserMsg, sending]);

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
    setPendingUserMsg(msg);
    if (!textOverride) setChatInput("");
    try {
      const res = await api.coachSend(msg);
      onCoachUpdated(res);
      if (res.updated_plan) {
        onPlanUpdated(res.updated_plan);
        setSelectedWeekIdx(0);
      }
    } catch (err) {
      if (!textOverride) setChatInput(msg);
      setChatError(err instanceof Error ? err.message : "Could not reach coach");
    } finally {
      setPendingUserMsg(null);
      setSending(false);
    }
  };

  useEffect(() => {
    if (!pendingCoachPrompt || sending) return;
    setSubTab("coach");
    setDisplayedSub("coach");
    onPendingPromptConsumed?.();
    sendMessage(pendingCoachPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCoachPrompt]);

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

  const activeWeek = plan?.weeks[selectedWeekIdx] || plan?.weeks[0] || null;

  const calendarDays = useMemo<CalendarDayItem[]>(() => {
    if (!activeWeek) return [];
    const [y, m, d] = activeWeek.start_date.split("-").map(Number);
    return WEEKDAYS.map((day, idx) => {
      const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + idx));
      const dateStr = dt.toISOString().slice(0, 10);
      const run = activeWeek.sessions.find((s) => s.day === day) || null;
      const strength = activeWeek.strength_sessions.find((st) => st.day === day) || null;
      return {
        idx,
        day,
        fullDay: FULL_WEEKDAYS[idx],
        dateStr,
        dayNum: dt.getUTCDate(),
        monthShort: SHORT_MONTHS[dt.getUTCMonth()],
        run,
        strength,
      };
    });
  }, [activeWeek]);

  useEffect(() => {
    if (calendarDays.length === 0) return;
    const todayIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const todayMatch = calendarDays.find((c) => c.dateStr === todayIso);
    if (todayMatch) {
      setSelectedDayIdx(todayMatch.idx);
      return;
    }
    const firstActive = calendarDays.find((c) => c.run || c.strength);
    setSelectedDayIdx(firstActive ? firstActive.idx : 0);
  }, [activeWeek?.week_number, activeWeek?.start_date, calendarDays]);

  const selectedDay = calendarDays[selectedDayIdx] || calendarDays[0] || null;

  if (loading && !plan) {
    return <div className="glass-surface h-72 animate-pulse rounded-[24px]" />;
  }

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
                {(!coach || coach.messages.length === 0) && !pendingUserMsg && (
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
                          type="button"
                          disabled={sending}
                          onClick={() => sendMessage(q)}
                          className="btn-subtle rounded-full px-3.5 py-2 text-xs text-[var(--text-primary)] disabled:opacity-50"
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
                      {m.role === "assistant" ? renderFormattedText(m.content) : m.content}
                      {m.plan_applied && (
                        <button
                          type="button"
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

                {pendingUserMsg && (
                  <div className="flex justify-end">
                    <div
                      className="max-w-[85%] rounded-[20px] px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap opacity-90"
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                    >
                      {pendingUserMsg}
                    </div>
                  </div>
                )}

                {sending && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      <span>Coach is thinking...</span>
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
              <GlassCard className="space-y-5">
                {/* Week Header + Prev/Next Week Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Week {activeWeek.week_number} · {activeWeek.phase}
                      </h3>
                      {activeWeek.is_recovery_week && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: "var(--positive-soft)",
                            color: "var(--positive)",
                          }}
                        >
                          Recovery
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      {activeWeek.start_date} – {activeWeek.end_date} ·{" "}
                      <strong className="text-[var(--accent)]">
                        {activeWeek.total_distance_km} km
                      </strong>{" "}
                      · {activeWeek.sessions.length} runs · {activeWeek.strength_sessions.length}{" "}
                      strength
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedWeekIdx((i) => Math.max(0, i - 1))}
                      disabled={selectedWeekIdx === 0}
                      aria-label="Previous week"
                      className="glass-circle-btn flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                      {activeWeek.week_number} / {plan.weeks.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedWeekIdx((i) => Math.min(plan.weeks.length - 1, i + 1))
                      }
                      disabled={selectedWeekIdx >= plan.weeks.length - 1}
                      aria-label="Next week"
                      className="glass-circle-btn flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* 7-Day Week Calendar Grid (Mon–Sun) */}
                <div>
                  <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
                    {calendarDays.map((item) => {
                      const isSelected = selectedDay?.idx === item.idx;
                      const runColor = item.run
                        ? RUN_TYPE_COLORS[item.run.run_type] || RUN_TYPE_COLORS.easy
                        : null;
                      return (
                        <button
                          key={item.dateStr}
                          type="button"
                          onClick={() => setSelectedDayIdx(item.idx)}
                          aria-pressed={isSelected}
                          className={`group flex min-h-[86px] flex-col justify-between rounded-2xl border p-2 text-left transition-all duration-150 sm:min-h-[126px] sm:p-3 ${
                            isSelected
                              ? "glass-pill-active border-[var(--accent)] ring-1 ring-[var(--accent)]"
                              : "border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] hover:border-[var(--glass-border-hover)]"
                          }`}
                        >
                          {/* Day Name & Date Number */}
                          <div className="flex flex-col items-center sm:flex-row sm:items-baseline sm:justify-between">
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider ${
                                isSelected
                                  ? "text-[var(--accent)]"
                                  : "text-[var(--text-tertiary)]"
                              }`}
                            >
                              {item.day}
                            </span>
                            <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums sm:text-sm">
                              {item.dayNum}
                            </span>
                          </div>

                          {/* Workout Indicators (Compact on Mobile, Rich on Desktop) */}
                          <div className="mt-1.5 flex flex-col items-center gap-1 sm:items-stretch sm:gap-1.5">
                            {item.run && runColor && (
                              <div
                                className="flex w-full flex-col items-center rounded-xl px-1 py-1 sm:items-start sm:px-2 sm:py-1.5"
                                style={{
                                  backgroundColor: runColor.bg,
                                  color: runColor.fg,
                                }}
                              >
                                <div className="flex items-center gap-1 text-[10px] font-semibold tabular-nums">
                                  <Activity className="hidden h-3 w-3 shrink-0 sm:inline" />
                                  <span>{item.run.distance_km}k</span>
                                  <span className="hidden md:inline">· {runColor.short}</span>
                                </div>
                                <p className="mt-0.5 hidden w-full truncate text-[10px] font-medium opacity-85 sm:block">
                                  {item.run.title}
                                </p>
                              </div>
                            )}

                            {item.strength && (
                              <div
                                className="flex w-full items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold sm:justify-start sm:px-2"
                                style={{
                                  backgroundColor: "var(--positive-soft)",
                                  color: "var(--positive)",
                                }}
                              >
                                <Dumbbell className="h-3 w-3 shrink-0" />
                                <span className="hidden truncate sm:inline">Strength</span>
                              </div>
                            )}

                            {!item.run && !item.strength && (
                              <span className="py-1 text-center text-[10px] text-[var(--text-tertiary)] sm:text-left">
                                Rest
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Compact Legend & Tap Hint */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--accent)" }}
                        />
                        Run
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--positive)" }}
                        />
                        Strength
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--glass-border-hover)" }}
                        />
                        Rest
                      </span>
                    </div>
                    <span>Tap any day to view workout details</span>
                  </div>
                </div>

                {/* Selected Day Workout Detail Panel */}
                {selectedDay && (
                  <div
                    key={`${activeWeek.week_number}-${selectedDay.dateStr}`}
                    className="animate-view-enter rounded-[22px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] pb-3.5">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                          Workout Details
                        </p>
                        <h4 className="mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                          {selectedDay.fullDay}, {selectedDay.dayNum} {selectedDay.monthShort}
                        </h4>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedDayIdx((d) => (d + 6) % 7)}
                          aria-label="Previous day"
                          className="glass-circle-btn flex h-8 w-8 items-center justify-center rounded-full"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedDayIdx((d) => (d + 1) % 7)}
                          aria-label="Next day"
                          className="glass-circle-btn flex h-8 w-8 items-center justify-center rounded-full"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 space-y-4">
                      {/* Running Workout Details */}
                      {selectedDay.run && (
                        <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: "var(--accent-soft)",
                                    color: "var(--accent)",
                                  }}
                                >
                                  <Activity className="h-3 w-3" />
                                  Running Session
                                </span>
                                <RunTypeTag type={selectedDay.run.run_type} />
                              </div>
                              <h5 className="mt-2 text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                                {selectedDay.run.title}
                              </h5>
                            </div>

                            <div className="flex items-center gap-3 text-right tabular-nums">
                              <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3 py-1.5">
                                <span className="block text-[10px] text-[var(--text-tertiary)]">
                                  Distance
                                </span>
                                <span className="text-sm font-semibold text-[var(--text-primary)]">
                                  {selectedDay.run.distance_km} km
                                </span>
                              </div>
                              <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3 py-1.5">
                                <span className="block text-[10px] text-[var(--text-tertiary)]">
                                  Target Pace
                                </span>
                                <span className="text-sm font-semibold text-[var(--accent)]">
                                  {selectedDay.run.target_pace}
                                </span>
                              </div>
                            </div>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {selectedDay.run.description}
                          </p>
                        </div>
                      )}

                      {/* Strength Training Workout Details */}
                      {selectedDay.strength && (
                        <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: "var(--positive-soft)",
                                    color: "var(--positive)",
                                  }}
                                >
                                  <Dumbbell className="h-3 w-3" />
                                  Strength Training
                                </span>
                                {selectedDay.strength.optional && (
                                  <span className="rounded-full border border-[var(--glass-border)] px-2 py-0.5 text-[10px] text-[var(--text-tertiary)]">
                                    Optional
                                  </span>
                                )}
                              </div>
                              <h5 className="mt-2 text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                                {selectedDay.strength.title}
                              </h5>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                Focus: {selectedDay.strength.focus}
                              </p>
                            </div>

                            {/* Equipment Switcher */}
                            <div
                              className="grid grid-cols-3 rounded-full p-0.5 text-[11px]"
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
                                  type="button"
                                  onClick={() => setStrengthGear(g.key as typeof strengthGear)}
                                  className={`rounded-full px-2.5 py-1 font-medium transition ${
                                    strengthGear === g.key
                                      ? "glass-pill-active text-[var(--text-primary)]"
                                      : "text-[var(--text-secondary)]"
                                  }`}
                                >
                                  {g.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {selectedDay.strength[strengthGear]
                              .split(/,\s*/)
                              .filter(Boolean)
                              .map((exercise, i) => (
                                <div
                                  key={i}
                                  className="flex items-start gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                                >
                                  <span
                                    className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: "var(--positive)" }}
                                  />
                                  <span>{exercise}</span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* Rest Day State */}
                      {!selectedDay.run && !selectedDay.strength && (
                        <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-6 text-center">
                          <span className="glass-circle-btn flex h-10 w-10 items-center justify-center rounded-full">
                            <Coffee className="h-4 w-4 text-[var(--text-secondary)]" />
                          </span>
                          <p className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">
                            Rest &amp; Recovery Day
                          </p>
                          <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                            Let your muscles adapt and rebuild. Optional 15–20 min easy walk, gentle
                            mobility stretching, hydration, and 7+ hours of sleep.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </GlassCard>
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
