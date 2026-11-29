import React, { useState } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import { api } from "../api";
import type { JournalPayload } from "../types";
import { GlassCard, RunTypeTag } from "./GlassCard";

interface JournalTabProps {
  data: JournalPayload | null;
  loading: boolean;
  onUpdated: (payload: JournalPayload) => void;
}

const FEELINGS = ["great", "good", "okay", "tired", "sore"] as const;

export const JournalTab: React.FC<JournalTabProps> = ({ data, loading, onUpdated }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [runDate, setRunDate] = useState(today);
  const [rpe, setRpe] = useState(6);
  const [feeling, setFeeling] = useState<string>("good");
  const [sleepHours, setSleepHours] = useState("7.5");
  const [sleepQuality, setSleepQuality] = useState(4);
  const [timeOfDay, setTimeOfDay] = useState("morning");
  const [routeName, setRouteName] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.journalCreate({
        run_date: runDate,
        rpe,
        feeling,
        sleep_hours: sleepHours ? Number(sleepHours) : null,
        sleep_quality: sleepQuality,
        time_of_day: timeOfDay,
        route_name: routeName,
        notes,
      });
      onUpdated(updated);
      setNotes("");
      setRouteName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save reflection");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    const updated = await api.journalDelete(id);
    onUpdated(updated);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          Run Journal
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Private post-run reflections automatically linked to your Strava runs by date
        </p>
      </div>

      {/* Insights */}
      {data && data.insights.total_entries > 0 && (
        <GlassCard>
          <h3 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
            Observed Patterns
          </h3>
          {data.insights.highlights.length > 0 && (
            <div className="mb-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {data.insights.highlights.map((h, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]"
                >
                  {h}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Sleep
              </p>
              <div className="space-y-1.5 text-xs tabular-nums">
                {data.insights.by_sleep.map((s) => (
                  <div key={s.label} className="flex justify-between text-[var(--text-secondary)]">
                    <span>{s.label}</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {s.avg_feeling_score}/5 · RPE {s.avg_rpe}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Time of Day
              </p>
              <div className="space-y-1.5 text-xs tabular-nums">
                {data.insights.by_time_of_day.map((t) => (
                  <div key={t.label} className="flex justify-between text-[var(--text-secondary)]">
                    <span>
                      {t.label} ({t.count})
                    </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {t.avg_feeling_score}/5 · {t.avg_pace_fmt}/km
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Rest Rhythm
              </p>
              <div className="space-y-1.5 text-xs tabular-nums">
                {data.insights.by_rest_gap.map((r) => (
                  <div key={r.label} className="flex justify-between text-[var(--text-secondary)]">
                    <span>{r.label}</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {r.avg_feeling_score}/5 · RPE {r.avg_rpe}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <GlassCard className="lg:col-span-2">
          <h3 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
            Log a Reflection
          </h3>

          {error && (
            <div
              className="mb-3 rounded-xl px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="mb-1 block text-[var(--text-secondary)]">Date</label>
                <input
                  type="date"
                  value={runDate}
                  onChange={(e) => setRunDate(e.target.value)}
                  required
                  className="apple-input h-10 w-full min-w-0 max-w-full rounded-xl px-3 py-2.5"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-[var(--text-secondary)]">Time of Day</label>
                <select
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value)}
                  className="apple-input h-10 w-full min-w-0 max-w-full rounded-xl px-3 py-2.5"
                >
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                  <option value="evening">Evening</option>
                  <option value="night">Night</option>
                </select>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between">
                <label className="text-[var(--text-secondary)]">Perceived Effort (RPE)</label>
                <span className="font-semibold text-[var(--accent)] tabular-nums">{rpe} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={rpe}
                onChange={(e) => setRpe(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[var(--text-secondary)]">How It Felt</label>
              <div className="flex flex-wrap gap-1.5">
                {FEELINGS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFeeling(f)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition ${
                      feeling === f
                        ? "btn-accent"
                        : "btn-subtle text-[var(--text-secondary)]"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="mb-1 block text-[var(--text-secondary)]">Sleep (hrs)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={16}
                  value={sleepHours}
                  onChange={(e) => setSleepHours(e.target.value)}
                  className="apple-input h-10 w-full min-w-0 rounded-xl px-3 py-2.5 tabular-nums"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-[var(--text-secondary)]">Sleep Quality</label>
                <select
                  value={sleepQuality}
                  onChange={(e) => setSleepQuality(Number(e.target.value))}
                  className="apple-input h-10 w-full min-w-0 rounded-xl px-3 py-2.5"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Route (Optional)</label>
              <input
                type="text"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
                placeholder="e.g., UTP Campus Loop"
                className="apple-input w-full rounded-xl px-3 py-2.5"
              />
            </div>

            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Legs, weather, hydration, cadence..."
                className="apple-input w-full rounded-xl px-3 py-2.5"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="btn-accent flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-xs"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? "Saving..." : "Save Reflection"}</span>
            </button>
          </form>
        </GlassCard>

        <GlassCard className="lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Saved Entries</h3>
            <span className="text-xs text-[var(--text-tertiary)] tabular-nums">
              {data?.entries.length ?? 0} total
            </span>
          </div>

          {loading && !data ? (
            <div className="h-48 animate-pulse rounded-2xl bg-[var(--glass-bg-subtle)]" />
          ) : !data || data.entries.length === 0 ? (
            <p className="py-12 text-center text-xs text-[var(--text-secondary)]">
              No reflections logged yet. Add your first note after your next run.
            </p>
          ) : (
            <div className="max-h-[540px] divide-y divide-[var(--hairline)] overflow-y-auto pr-1">
              {data.entries.map((entry) => (
                <div key={entry.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {entry.run_date}
                      </span>
                      <span className="capitalize text-[var(--text-secondary)]">
                        · {entry.feeling}
                      </span>
                      <span className="text-[var(--accent)] tabular-nums">
                        · RPE {entry.rpe}/10
                      </span>
                      {entry.sleep_hours !== null && (
                        <span className="text-[var(--text-tertiary)] tabular-nums">
                          · {entry.sleep_hours}h sleep
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleDelete(entry.id)}
                      aria-label="Delete reflection"
                      className="rounded-lg p-1 text-[var(--text-tertiary)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {entry.linked_run && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3 py-1.5 text-[11px] tabular-nums">
                      <Link2 className="h-3 w-3 text-[var(--accent)]" />
                      <span className="font-medium text-[var(--text-primary)]">
                        {entry.linked_run.name}
                      </span>
                      <RunTypeTag type={entry.linked_run.run_type} />
                      <span className="text-[var(--text-secondary)]">
                        {entry.linked_run.distance_km} km · {entry.linked_run.pace_fmt}/km
                      </span>
                    </div>
                  )}

                  {entry.notes && (
                    <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {entry.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
};
