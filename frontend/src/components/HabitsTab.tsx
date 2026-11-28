import React, { useState } from "react";
import { Check, Flame, Plus, Trash2 } from "lucide-react";
import { api } from "../api";
import type { HabitsPayload } from "../types";
import { GlassCard, MetricCell } from "./GlassCard";

interface HabitsTabProps {
  data: HabitsPayload | null;
  loading: boolean;
  onUpdated: (payload: HabitsPayload) => void;
}

const HEAT_VARS = [
  "var(--heat-0)",
  "var(--heat-1)",
  "var(--heat-2)",
  "var(--heat-3)",
  "var(--heat-4)",
];

export const HabitsTab: React.FC<HabitsTabProps> = ({ data, loading, onUpdated }) => {
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("running");
  const [newTarget, setNewTarget] = useState(4);
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  if (loading && !data) {
    return <div className="glass-surface h-72 animate-pulse rounded-[24px]" />;
  }
  if (!data) return null;

  const handleToggle = async (habitId: number, logDate: string) => {
    const key = `${habitId}-${logDate}`;
    setTogglingKey(key);
    try {
      const updated = await api.habitsToggle(habitId, logDate);
      onUpdated(updated);
    } finally {
      setTogglingKey(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setAdding(true);
    try {
      const updated = await api.habitsCreate({
        title: newTitle.trim(),
        category: newCategory,
        target_per_week: newTarget,
      });
      onUpdated(updated);
      setNewTitle("");
      setShowAdd(false);
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: number) => {
    const updated = await api.habitsDelete(id);
    onUpdated(updated);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Running Habits
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Daily consistency check-ins paired automatically with your Strava run days
          </p>
        </div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Habit</span>
        </button>
      </div>

      {/* Add Habit Drawer */}
      {showAdd && (
        <GlassCard>
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Habit Name
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., 10 min Mobility, Electrolytes, Foam Roll"
                className="apple-input w-full rounded-2xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="apple-input w-full rounded-2xl px-3 py-2.5 text-sm"
              >
                <option value="running">Running</option>
                <option value="recovery">Recovery</option>
                <option value="strength">Strength</option>
                <option value="sleep">Sleep</option>
                <option value="nutrition">Nutrition</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Weekly Goal
              </label>
              <div className="flex gap-2">
                <select
                  value={newTarget}
                  onChange={(e) => setNewTarget(Number(e.target.value))}
                  className="apple-input flex-1 rounded-2xl px-3 py-2.5 text-sm"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n}× / week
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={adding}
                  className="btn-accent rounded-2xl px-4 text-xs"
                >
                  Add
                </button>
              </div>
            </div>
          </form>
        </GlassCard>
      )}

      {/* Summary Row + Payno Diagonal-Hatched Weekly Goal Bar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <GlassCard className="lg:col-span-6">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Weekly Habit Completion</span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {data.summary.runs_this_week} runs logged this week
            </span>
          </div>
          <p className="mt-2 text-3xl font-light tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
            {data.summary.weekly_completion_pct}%
          </p>
          <div className="payno-hatch-track relative mt-3 flex h-6 items-center overflow-hidden rounded-full p-0.5">
            <div
              className="payno-hatch-fill h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.max(10, Math.min(100, data.summary.weekly_completion_pct))}%` }}
            />
            <span className="glass-pill-active absolute right-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] tabular-nums">
              {data.summary.weekly_completion_pct}%
            </span>
          </div>
        </GlassCard>

        <div className="grid grid-cols-2 gap-3.5 lg:col-span-6">
          <MetricCell
            label="Runs This Week"
            value={`${data.summary.runs_this_week}`}
            subtext="Synced automatically"
          />
          <MetricCell
            label="12-Week Active"
            value={`${data.summary.active_run_days_12w}d`}
            subtext="Days with a run"
          />
        </div>
      </div>

      {/* Weekly Habit Check-In Grid */}
      <GlassCard>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">This Week&apos;s Check-Ins</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Tap any day to mark complete
            </p>
          </div>
          <span className="hidden text-[11px] text-[var(--text-tertiary)] sm:inline">
            Mon – Sun
          </span>
        </div>

        <div className="divide-y divide-[var(--hairline)]">
          {data.habits.map((habit) => (
            <div key={habit.id} className="py-4 first:pt-1 last:pb-1">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {habit.title}
                    </span>
                    {habit.auto_sync_strava && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        Strava Auto
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-xs text-[var(--text-secondary)] tabular-nums">
                    <span>
                      {habit.week_count}/{habit.target_per_week} this week
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flame className="h-3 w-3 text-[var(--accent)]" />
                      {habit.current_streak}d streak
                    </span>
                    <span className="hidden text-[var(--text-tertiary)] sm:inline">
                      Best {habit.best_streak}d
                    </span>
                  </div>
                </div>

                {/* 7-Day Interactive Tap Row */}
                <div className="flex items-center justify-between gap-1.5 sm:justify-end sm:gap-2">
                  {data.week_days.map((day, idx) => {
                    const checked = habit.week_checks[idx];
                    const busy = togglingKey === `${habit.id}-${day.date}`;
                    return (
                      <button
                        key={day.date}
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggle(habit.id, day.date)}
                        title={`${habit.title} — ${day.short} ${day.day_num}`}
                        className="flex flex-col items-center gap-1"
                      >
                        <span
                          className={`text-[10px] font-medium ${
                            day.is_today
                              ? "text-[var(--accent)]"
                              : "text-[var(--text-tertiary)]"
                          }`}
                        >
                          {day.short.slice(0, 1)}
                        </span>
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full border transition-all duration-200 active:scale-90 ${
                            checked ? "animate-check-pop" : ""
                          }`}
                          style={{
                            backgroundColor: checked
                              ? habit.auto_sync_strava
                                ? "var(--accent)"
                                : "var(--positive)"
                              : "var(--glass-bg-subtle)",
                            borderColor: checked
                              ? "transparent"
                              : day.is_today
                              ? "var(--accent-border)"
                              : "var(--glass-border)",
                            color: checked
                              ? habit.auto_sync_strava
                                ? "var(--accent-contrast)"
                                : "#ffffff"
                              : "var(--text-tertiary)",
                          }}
                        >
                          {checked ? (
                            <Check className="h-4 w-4 stroke-[2.5]" />
                          ) : (
                            <span className="text-[11px] tabular-nums">{day.day_num}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}

                  {!habit.auto_sync_strava && (
                    <button
                      onClick={() => handleDelete(habit.id)}
                      aria-label={`Remove ${habit.title}`}
                      className="ml-1 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </GlassCard>

      {/* 12-Week Running Consistency Heatmap */}
      <GlassCard>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              12-Week Running Consistency
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Shaded by daily Strava mileage (darker coral = longer run)
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
            <span>Rest</span>
            {HEAT_VARS.map((bg, i) => (
              <span
                key={i}
                className="h-3 w-3 rounded-[4px]"
                style={{ backgroundColor: bg }}
              />
            ))}
            <span>16+ km</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="grid min-w-[300px] grid-cols-12 gap-1.5">
            {Array.from({ length: 12 }).map((_, wkIdx) => (
              <div key={wkIdx} className="grid grid-rows-7 gap-1.5">
                {data.heatmap.slice(wkIdx * 7, wkIdx * 7 + 7).map((cell) => (
                  <div
                    key={cell.date}
                    title={
                      cell.distance_km > 0
                        ? `${cell.day_label}: ${cell.distance_km} km`
                        : `${cell.day_label}: Rest`
                    }
                    className="aspect-square w-full rounded-[6px] transition"
                    style={{
                      backgroundColor: HEAT_VARS[cell.level],
                      opacity: cell.is_future ? 0.25 : 1,
                      outline: cell.is_today ? "1.5px solid var(--text-primary)" : "none",
                      outlineOffset: "1px",
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </GlassCard>
    </div>
  );
};
