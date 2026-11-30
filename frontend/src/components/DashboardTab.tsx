import React, { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarCheck,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Flag,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { TabId } from "../App";
import { useTheme } from "../ThemeContext";
import type {
  DashboardData,
  HabitsPayload,
  PersonalBest,
  ProactiveCheckin,
  RaceCountdownData,
} from "../types";
import { GlassCard, MetricCell, RunTypeTag } from "./GlassCard";

interface DashboardTabProps {
  data: DashboardData | null;
  habits: HabitsPayload | null;
  checkin: ProactiveCheckin | null;
  raceCountdown: RaceCountdownData | null;
  weeklyGoalKm?: number;
  loading: boolean;
  rangeKey: string;
  runType: string;
  onRangeChange: (val: string) => void;
  onRunTypeChange: (val: string) => void;
  onOpenAccount: () => void;
  onOpenManualRun: () => void;
  onSelectRun: (stravaId: number) => void;
  onSharePb: (pb: PersonalBest | null) => void;
  onShareSummary: () => void;
  onCheckinAction: (checkin: ProactiveCheckin) => void;
  onToggleRaceChecklist: (raceKey: string, itemKey: string) => Promise<void>;
  onNavigate: (tab: TabId) => void;
  onDeleteActivity: (stravaId: number, name: string) => Promise<void>;
  onClearAllActivities: () => Promise<void>;
}

const RANGES = [
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
  { key: "180d", label: "6M" },
  { key: "365d", label: "1Y" },
  { key: "all", label: "All" },
];

const RUN_TYPES = [
  { key: "all", label: "All" },
  { key: "easy", label: "Easy" },
  { key: "long_run", label: "Long" },
  { key: "tempo", label: "Tempo" },
  { key: "intervals", label: "Intervals" },
  { key: "race", label: "Race" },
];

function formatPaceTick(val: number): string {
  const mins = Math.floor(val);
  const secs = Math.round((val - mins) * 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  data,
  habits: _habits,
  checkin,
  raceCountdown,
  weeklyGoalKm = 30,
  loading,
  rangeKey,
  runType,
  onRangeChange,
  onRunTypeChange,
  onOpenAccount,
  onOpenManualRun,
  onSelectRun,
  onSharePb,
  onShareSummary,
  onCheckinAction,
  onToggleRaceChecklist,
  onNavigate,
  onDeleteActivity,
  onClearAllActivities,
}) => {
  const { chart } = useTheme();
  const [mileageMode, setMileageMode] = useState<"weekly" | "monthly">("weekly");
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [checkinDismissed, setCheckinDismissed] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(true);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  const handleConfirmDelete = async (stravaId: number, name: string) => {
    setDeletingId(stravaId);
    try {
      await onDeleteActivity(stravaId, name);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmClearAll = async () => {
    setClearingAll(true);
    try {
      await onClearAllActivities();
      setConfirmClearAll(false);
    } finally {
      setClearingAll(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="glass-surface h-44 animate-pulse rounded-[24px]" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="glass-surface h-64 animate-pulse rounded-[24px]" />
          <div className="glass-surface h-64 animate-pulse rounded-[24px]" />
        </div>
      </div>
    );
  }

  if (!data) return null;
  const { summary } = data;

  // Clean Empty State (only when the account has no runs all-time)
  if ((summary.all_time_runs ?? summary.total_runs) === 0 && runType === "all") {
    return (
      <GlassCard className="mx-auto max-w-lg py-12 text-center">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--accent)]">
          Get Started
        </p>
        <h2 className="mt-2 text-2xl font-normal tracking-tight text-[var(--text-primary)]">
          Import or connect your runs
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--text-secondary)]">
          Upload runs from Zepp, Garmin, COROS, Suunto, or Strava — or connect Strava API in Data
          Sync.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            onClick={onOpenAccount}
            className="btn-accent inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
          >
            <span>Open Data Sync</span>
            <ArrowUpRight className="h-4 w-4" />
          </button>
          <button
            onClick={onOpenManualRun}
            className="btn-subtle inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-medium"
          >
            <Plus className="h-4 w-4" />
            <span>Log Run Manually</span>
          </button>
        </div>
      </GlassCard>
    );
  }

  const mileageSeries =
    mileageMode === "weekly" ? data.weekly_mileage : data.monthly_mileage;
  const latestMileageIdx = mileageSeries.length - 1;
  const latestMileageKm =
    latestMileageIdx >= 0 ? mileageSeries[latestMileageIdx].distance_km : 0;

  const latestWeekKm =
    data.weekly_mileage.length > 0
      ? data.weekly_mileage[data.weekly_mileage.length - 1].distance_km
      : 0;

  // Weekly distance goal progress (Payno diagonal-hatched pill bar)
  const weeklyGoalPct = Math.min(
    100,
    Math.round((latestWeekKm / Math.max(1, weeklyGoalKm)) * 100)
  );

  return (
    <div className="space-y-5">
      {/* Compact Glass Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="glass-surface inline-flex items-center gap-0.5 rounded-full p-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => onRangeChange(r.key)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                rangeKey === r.key
                  ? "glass-pill-active text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {RUN_TYPES.map((t) => (
            <button
              key={t.key}
              onClick={() => onRunTypeChange(t.key)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                runType === t.key ? "btn-accent" : "btn-subtle text-[var(--text-secondary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Proactive AI Coach Check-In Banner */}
      {checkin?.active && !checkinDismissed && (
        <div
          className="glass-surface animate-view-enter flex flex-col gap-3 rounded-[22px] p-4 sm:flex-row sm:items-center sm:justify-between"
          style={
            checkin.severity === "warning"
              ? { borderColor: "var(--warning)" }
              : { borderColor: "var(--accent)" }
          }
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={
                checkin.severity === "warning"
                  ? { backgroundColor: "var(--warning-soft)", color: "var(--warning)" }
                  : { backgroundColor: "var(--accent-soft)", color: "var(--accent)" }
              }
            >
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{checkin.title}</p>
                <button
                  type="button"
                  onClick={() => setCheckinDismissed(true)}
                  aria-label="Dismiss check-in"
                  className="glass-circle-btn -mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {checkin.message}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {checkin.action_label && (
              <button
                type="button"
                onClick={() => onCheckinAction(checkin)}
                className="btn-accent w-full rounded-full px-4 py-2.5 text-xs font-semibold sm:w-auto sm:py-2"
              >
                {checkin.action_label}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCheckinDismissed(true)}
              aria-label="Dismiss check-in"
              className="glass-circle-btn hidden h-8 w-8 items-center justify-center rounded-full sm:flex"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Race-Day Countdown & Taper Checklist Card */}
      {raceCountdown?.has_race && (
        <GlassCard className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <Flag className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {raceCountdown.route_name || `${raceCountdown.target_distance_km} km Target Race`}
                  </h3>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                    style={
                      raceCountdown.is_taper_window
                        ? { backgroundColor: "var(--positive-soft)", color: "var(--positive)" }
                        : { backgroundColor: "var(--accent-soft)", color: "var(--accent)" }
                    }
                  >
                    {raceCountdown.phase}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  {raceCountdown.target_date || "Race date TBD"}
                  {raceCountdown.target_time_fmt ? ` · Goal ${raceCountdown.target_time_fmt}` : ""} ·{" "}
                  {raceCountdown.completed_count}/{raceCountdown.total_count} checklist ready
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {raceCountdown.days_remaining !== null &&
                raceCountdown.days_remaining !== undefined && (
                  <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-1.5 text-center tabular-nums">
                    <span className="block text-lg font-semibold leading-none text-[var(--accent)]">
                      {raceCountdown.days_remaining > 0
                        ? raceCountdown.days_remaining
                        : raceCountdown.days_remaining === 0
                        ? "TODAY"
                        : "DONE"}
                    </span>
                    {raceCountdown.days_remaining > 0 && (
                      <span className="text-[10px] text-[var(--text-tertiary)]">days left</span>
                    )}
                  </div>
                )}
              <button
                type="button"
                onClick={() => onNavigate("predictor")}
                className="btn-subtle rounded-full px-3 py-1.5 text-[11px] font-medium"
              >
                Pacing
              </button>
              <button
                type="button"
                onClick={() => setChecklistOpen((v) => !v)}
                aria-label="Toggle Taper Checklist"
                className="glass-circle-btn flex h-8 w-8 items-center justify-center rounded-full"
              >
                {checklistOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {checklistOpen && raceCountdown.checklist && (
            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[var(--hairline)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
              {raceCountdown.checklist.map((item) => {
                const busy = togglingKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!raceCountdown.race_key) return;
                      setTogglingKey(item.key);
                      try {
                        await onToggleRaceChecklist(raceCountdown.race_key, item.key);
                      } finally {
                        setTogglingKey(null);
                      }
                    }}
                    className={`flex items-start gap-2.5 rounded-2xl border p-3 text-left transition ${
                      item.completed
                        ? "border-[var(--positive)]/40 bg-[var(--positive-soft)]/50"
                        : "border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] hover:border-[var(--glass-border-hover)]"
                    }`}
                  >
                    <span
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                      style={
                        item.completed
                          ? {
                              backgroundColor: "var(--positive)",
                              borderColor: "var(--positive)",
                              color: "#fff",
                            }
                          : { borderColor: "var(--glass-border-hover)" }
                      }
                    >
                      {item.completed && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-medium ${
                          item.completed
                            ? "text-[var(--text-secondary)] line-through"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-tertiary)]">
                        {item.detail}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </GlassCard>
      )}

      {/* PAYNO 3-COLUMN BENTO TOP GRID (matches Payno Web + Mobile Home) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Column 1: Hero Distance Card + 4 Circular Quick Actions */}
        <div className="space-y-4 lg:col-span-5">
          <GlassCard className="p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <Activity className="h-4 w-4 text-[var(--accent)]" />
                <span>Total Mileage</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onShareSummary}
                  title="Share Mileage Summary Card"
                  aria-label="Share Mileage Summary Card"
                  className="glass-circle-btn flex h-9 w-9 items-center justify-center rounded-full"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => onNavigate("efficiency")}
                  title="Inspect Running Economy"
                  className="btn-accent flex h-9 w-9 items-center justify-center rounded-full"
                >
                  <ArrowUpRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Payno-style Light/Regular Hero Display Figure */}
            <div className="mt-4 flex items-baseline gap-2 tabular-nums">
              <span className="text-4xl font-light tracking-[-0.035em] text-[var(--text-primary)] sm:text-[46px]">
                {summary.total_distance_km.toFixed(1)}
              </span>
              <span className="text-base font-normal text-[var(--text-secondary)]">km</span>
            </div>

            {/* Payno Signature Diagonal-Hatched Pill Progress Bar */}
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
                <span className="text-[var(--text-secondary)]">Weekly Mileage Goal</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {latestWeekKm.toFixed(1)} / {weeklyGoalKm} km
                </span>
              </div>
              <div className="payno-hatch-track relative flex h-6 items-center overflow-hidden rounded-full p-0.5">
                <div
                  className="payno-hatch-fill h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(12, Math.min(100, weeklyGoalPct))}%` }}
                />
                <span className="glass-pill-active absolute right-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {weeklyGoalPct}%
                </span>
              </div>
            </div>
          </GlassCard>

          {/* Payno 4 Circular Frosted Quick Actions */}
          <div>
            <p className="mb-2.5 text-xs font-medium text-[var(--text-secondary)]">Quick Actions</p>
            <div className="grid grid-cols-4 gap-2">
              {[
                {
                  label: "Data Sync",
                  icon: <RefreshCw className="h-[18px] w-[18px]" />,
                  action: onOpenAccount,
                },
                {
                  label: "AI Coach",
                  icon: <CalendarCheck className="h-[18px] w-[18px]" />,
                  action: () => onNavigate("plan"),
                },
                {
                  label: "Log Run",
                  icon: <Plus className="h-[18px] w-[18px]" />,
                  action: onOpenManualRun,
                },
                {
                  label: "Habits",
                  icon: <CheckSquare className="h-[18px] w-[18px]" />,
                  action: () => onNavigate("habits"),
                },
              ].map((qa) => (
                <button
                  key={qa.label}
                  onClick={qa.action}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="glass-circle-btn flex h-13 w-13 items-center justify-center rounded-full p-3.5">
                    {qa.icon}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {qa.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Column 2: Twin KPIs + Payno Capsule Bar Chart ("Earning Activity" -> "Mileage Activity") */}
        <div className="space-y-4 lg:col-span-4">
          <div className="grid grid-cols-2 gap-3.5">
            <MetricCell
              label="Avg Pace"
              value={summary.avg_pace_fmt}
              subtext="min / km"
              delta={`${summary.total_runs} runs`}
            />
            <MetricCell
              label="Avg Heart Rate"
              value={summary.avg_hr ? `${Math.round(summary.avg_hr)}` : "—"}
              subtext="beats / min"
              deltaTone="negative"
              delta={summary.avg_hr ? "HR" : undefined}
            />
          </div>

          {/* Payno Minimalist Vertical Capsule Bar Chart */}
          <GlassCard className="p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">
                Mileage Activity
              </h3>
              <div
                className="inline-flex rounded-full p-0.5 text-[11px]"
                style={{
                  backgroundColor: "var(--glass-bg-subtle)",
                  border: "1px solid var(--glass-border)",
                }}
              >
                {(["weekly", "monthly"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setMileageMode(m)}
                    className={`rounded-full px-2.5 py-0.5 font-medium capitalize transition ${
                      mileageMode === m
                        ? "glass-pill-active text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="shrink-0 pb-1 tabular-nums">
                <p className="text-2xl font-normal tracking-[-0.03em] text-[var(--text-primary)]">
                  {latestMileageKm.toFixed(1)} km
                </p>
                <p className="mt-0.5 text-[11px]" style={{ color: "var(--positive)" }}>
                  Latest {mileageMode === "weekly" ? "week" : "month"}
                </p>
              </div>

              <div className="h-32 flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={mileageSeries.slice(-8)}
                    margin={{ top: 6, right: 2, left: 2, bottom: 0 }}
                  >
                    <XAxis
                      dataKey="label"
                      tick={{ fill: chart.axis, fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={chart.tooltipStyle}
                      cursor={{ fill: "transparent" }}
                      formatter={(val: number) => [`${val.toFixed(1)} km`, "Distance"]}
                    />
                    <Bar dataKey="distance_km" radius={[999, 999, 999, 999]} maxBarSize={18}>
                      {mileageSeries.slice(-8).map((_, idx, arr) => (
                        <Cell
                          key={idx}
                          fill={idx === arr.length - 1 ? chart.accent : chart.barMuted}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </GlassCard>
        </div>

        {/* Column 3: Payno Metallic Frosted Showcase Card (Personal Bests & Athlete Pass) */}
        <div className="space-y-4 lg:col-span-3">
          <div className="payno-metallic-card flex min-h-[224px] flex-col justify-between rounded-[24px] p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/70">
                  StrideLab Pass
                </p>
                <p className="mt-1 text-lg font-medium tracking-tight text-white">
                  Personal Bests
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSharePb(data.personal_bests[0] || null)}
                title="Share Personal Best Card"
                aria-label="Share Personal Best Card"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/30 bg-white/15 text-white transition hover:bg-white/25"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {data.personal_bests.length === 0 ? (
              <p className="my-4 text-xs text-white/75">
                Sync runs ≥ 5 km to unlock your benchmark PB card.
              </p>
            ) : (
              <div className="my-4 space-y-2 tabular-nums">
                {data.personal_bests.slice(0, 3).map((pb) => (
                  <button
                    key={pb.label}
                    type="button"
                    onClick={() => onSharePb(pb)}
                    title={`Share ${pb.label} PB card`}
                    className="flex w-full items-center justify-between rounded-xl bg-white/12 px-3 py-1.5 backdrop-blur-md transition hover:bg-white/20"
                  >
                    <span className="text-xs font-medium text-white/85">{pb.label}</span>
                    <span className="text-sm font-semibold text-white">{pb.time_fmt}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-white/20 pt-2.5 text-[11px] text-white/80 tabular-nums">
              <span>Longest: {summary.longest_run_km.toFixed(1)} km</span>
              <span>+{Math.round(summary.total_elevation_m).toLocaleString()}m</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <MetricCell
              label="Moving"
              value={`${summary.total_time_hours}h`}
              subtext="Total time"
            />
            <MetricCell
              label="Elevation"
              value={`${Math.round(summary.total_elevation_m)}m`}
              subtext="Climb gain"
            />
          </div>
        </div>
      </div>

      {/* Row 2: Pace Trend + HR vs Pace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard>
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Pace Trend</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Per-run pace in min/km (higher on chart = faster)
            </p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.pace_trend} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                <CartesianGrid stroke={chart.grid} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: chart.axis, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  reversed
                  domain={["auto", "auto"]}
                  tickFormatter={formatPaceTick}
                  tick={{ fill: chart.axis, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={chart.tooltipStyle}
                  formatter={(val: number) => [`${formatPaceTick(val)} /km`, "Pace"]}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload
                      ? `${payload[0].payload.date} · ${payload[0].payload.name}`
                      : ""
                  }
                />
                <Line
                  type="monotone"
                  dataKey="pace_min_km"
                  stroke={chart.accent}
                  strokeWidth={2.2}
                  dot={{ r: 2.5, fill: chart.accent, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Heart Rate vs. Pace</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Lower-left points show faster pace at lower heart rate
            </p>
          </div>
          {data.hr_vs_pace.length === 0 ? (
            <p className="py-12 text-center text-xs text-[var(--text-secondary)]">
              No heart-rate runs in this filter window.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid stroke={chart.grid} />
                  <XAxis
                    type="number"
                    dataKey="avg_hr"
                    domain={["dataMin - 5", "dataMax + 5"]}
                    unit=" bpm"
                    tick={{ fill: chart.axis, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="number"
                    dataKey="pace_min_km"
                    domain={["auto", "auto"]}
                    tickFormatter={formatPaceTick}
                    tick={{ fill: chart.axis, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ZAxis type="number" dataKey="distance_km" range={[40, 180]} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div style={chart.tooltipStyle} className="p-3">
                          <p className="font-semibold">{pt.name}</p>
                          <p className="text-[11px] opacity-65">{pt.date}</p>
                          <p className="mt-1.5 tabular-nums">
                            {pt.distance_km} km · {pt.pace_fmt}/km · {pt.avg_hr} bpm
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Scatter data={data.hr_vs_pace} fill={chart.accent} fillOpacity={0.78} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassCard>
      </div>

      {/* Recent Runs (Payno Clean Frosted Transaction-Style Rows) */}
      <GlassCard>
        {(() => {
          const visibleRuns = showAllRuns ? data.recent_runs : data.recent_runs.slice(0, 25);
          return (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Past Activities
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tap any run for splits, shoes &amp; reflection · UTC+8
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenManualRun}
                    className="btn-accent inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Log Run</span>
                  </button>
                  <span className="text-xs text-[var(--text-tertiary)] tabular-nums">
                    {showAllRuns || data.recent_runs.length <= 25
                      ? `${data.recent_runs.length} total`
                      : `${visibleRuns.length} of ${data.recent_runs.length}`}
                  </span>
                  {data.recent_runs.length > 0 &&
                    (confirmClearAll ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleConfirmClearAll}
                          disabled={clearingAll}
                          className="rounded-full px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50"
                          style={{
                            backgroundColor: "var(--danger-soft)",
                            color: "var(--danger)",
                          }}
                        >
                          {clearingAll ? "Clearing..." : "Confirm Clear"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          disabled={clearingAll}
                          className="btn-subtle rounded-full px-2.5 py-1 text-[11px] font-medium"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setConfirmClearAll(true);
                        }}
                        className="btn-subtle rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--danger)]"
                      >
                        Clear all
                      </button>
                    ))}
                </div>
              </div>

              {visibleRuns.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-xs text-[var(--text-secondary)]">
                    No runs found in this filter window.
                  </p>
                  {(rangeKey !== "all" || runType !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        onRangeChange("all");
                        onRunTypeChange("all");
                      }}
                      className="btn-subtle mt-3 rounded-full px-4 py-1.5 text-xs font-medium"
                    >
                      Show all activities
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile List */}
                  <div className="divide-y divide-[var(--hairline)] sm:hidden">
                {visibleRuns.map((run) => {
                  const isConfirming = confirmDeleteId === run.strava_id;
                  const isDeleting = deletingId === run.strava_id;
                  return (
                    <div
                      key={run.strava_id}
                      onClick={() => {
                        if (!isConfirming) onSelectRun(run.strava_id);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2.5 py-3 transition first:pt-0 last:pb-0 hover:opacity-85"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {run.name}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                          <span className="tabular-nums">{run.run_date}</span>
                          <RunTypeTag type={run.run_type} />
                        </div>
                      </div>

                      {isConfirming ? (
                        <div
                          className="flex shrink-0 items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(run.strava_id, run.name)}
                            disabled={isDeleting}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
                            style={{
                              backgroundColor: "var(--danger-soft)",
                              color: "var(--danger)",
                            }}
                          >
                            {isDeleting ? "..." : "Remove"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isDeleting}
                            className="btn-subtle rounded-full px-2.5 py-1 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right tabular-nums">
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {run.distance_km.toFixed(1)} km
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              {run.pace_fmt}/km {run.avg_hr ? `· ${Math.round(run.avg_hr)} bpm` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmClearAll(false);
                              setConfirmDeleteId(run.strava_id);
                            }}
                            aria-label={`Remove ${run.name}`}
                            className="rounded-lg p-1.5 text-[var(--text-tertiary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--hairline)] text-[11px] uppercase tracking-wider text-[var(--text-tertiary)]">
                      <th className="pb-2.5 pr-3 font-medium">Date</th>
                      <th className="pb-2.5 pr-3 font-medium">Activity</th>
                      <th className="pb-2.5 pr-3 font-medium">Type</th>
                      <th className="pb-2.5 pr-3 text-right font-medium">Distance</th>
                      <th className="pb-2.5 pr-3 text-right font-medium">Time</th>
                      <th className="pb-2.5 pr-3 text-right font-medium">Pace</th>
                      <th className="pb-2.5 pr-3 text-right font-medium">Avg HR</th>
                      <th className="pb-2.5 pr-3 text-right font-medium">Elev</th>
                      <th className="pb-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hairline)] tabular-nums">
                    {visibleRuns.map((run) => {
                      const isConfirming = confirmDeleteId === run.strava_id;
                      const isDeleting = deletingId === run.strava_id;
                      return (
                        <tr
                          key={run.strava_id}
                          onClick={() => {
                            if (!isConfirming) onSelectRun(run.strava_id);
                          }}
                          className="cursor-pointer transition hover:bg-[var(--glass-bg-subtle)]"
                        >
                          <td className="whitespace-nowrap py-3 pr-3 text-[var(--text-secondary)]">
                            {run.run_date}
                          </td>
                          <td className="max-w-[240px] truncate py-3 pr-3 font-medium text-[var(--text-primary)]">
                            {run.name}
                          </td>
                          <td className="py-3 pr-3">
                            <RunTypeTag type={run.run_type} />
                          </td>
                          <td className="py-3 pr-3 text-right font-semibold text-[var(--text-primary)]">
                            {run.distance_km.toFixed(2)} km
                          </td>
                          <td className="py-3 pr-3 text-right text-[var(--text-secondary)]">
                            {run.duration_fmt}
                          </td>
                          <td className="py-3 pr-3 text-right font-medium text-[var(--accent)]">
                            {run.pace_fmt}/km
                          </td>
                          <td className="py-3 pr-3 text-right text-[var(--text-secondary)]">
                            {run.avg_hr ? `${run.avg_hr} bpm` : "—"}
                          </td>
                          <td className="py-3 pr-3 text-right text-[var(--text-tertiary)]">
                            +{Math.round(run.elevation_m)}m
                          </td>
                          <td className="whitespace-nowrap py-3 text-right">
                            {isConfirming ? (
                              <div
                                className="inline-flex items-center gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDelete(run.strava_id, run.name)}
                                  disabled={isDeleting}
                                  className="rounded-full px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
                                  style={{
                                    backgroundColor: "var(--danger-soft)",
                                    color: "var(--danger)",
                                  }}
                                >
                                  {isDeleting ? "..." : "Remove"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  disabled={isDeleting}
                                  className="btn-subtle rounded-full px-2 py-1 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmClearAll(false);
                                  setConfirmDeleteId(run.strava_id);
                                }}
                                aria-label={`Remove ${run.name}`}
                                title="Remove activity"
                                className="inline-flex rounded-lg p-1.5 text-[var(--text-tertiary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
                </>
              )}

              {data.recent_runs.length > 25 && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllRuns((v) => !v)}
                    className="btn-subtle rounded-full px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {showAllRuns
                      ? "Show latest 25"
                      : `Show all ${data.recent_runs.length} activities`}
                  </button>
                </div>
              )}
            </>
          );
        })()}
      </GlassCard>
    </div>
  );
};
