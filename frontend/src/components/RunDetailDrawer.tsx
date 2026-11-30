import React, { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  Footprints,
  Heart,
  Mountain,
  Share2,
  Timer,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { useTheme } from "../ThemeContext";
import type { ActivityDetail, ShoeItem } from "../types";
import { RunTypeTag } from "./GlassCard";

interface RunDetailDrawerProps {
  stravaId: number | null;
  shoes: ShoeItem[];
  onClose: () => void;
  onShoesUpdated: (shoes: ShoeItem[]) => void;
  onLogJournal: () => void;
  onShareRun: (detail: ActivityDetail) => void;
}

function formatPaceTick(val: number): string {
  const mins = Math.floor(val);
  const secs = Math.round((val - mins) * 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export const RunDetailDrawer: React.FC<RunDetailDrawerProps> = ({
  stravaId,
  shoes,
  onClose,
  onShoesUpdated,
  onLogJournal,
  onShareRun,
}) => {
  const { chart } = useTheme();
  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingShoe, setSavingShoe] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (stravaId === null) {
      setDetail(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .activityDetail(stravaId)
      .then((res) => setDetail(res))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load run details."))
      .finally(() => setLoading(false));
  }, [stravaId]);

  if (stravaId === null) return null;

  const handleShoeChange = async (val: string) => {
    if (!detail) return;
    setSavingShoe(true);
    try {
      const nextShoeId = val ? Number(val) : null;
      const res = await api.assignActivityShoe(detail.strava_id, nextShoeId);
      setDetail(res.activity);
      onShoesUpdated(res.shoes);
    } catch {
      // ignore
    } finally {
      setSavingShoe(false);
    }
  };

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-end bg-[#182748]/40 backdrop-blur-md sm:items-stretch"
      onClick={onClose}
    >
      <div
        className="glass-surface animate-modal-sheet flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-[28px] sm:max-h-screen sm:max-w-lg sm:rounded-l-[28px] sm:rounded-tr-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--hairline)] px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
              Run Details
            </p>
            <h3 className="truncate text-base font-semibold text-[var(--text-primary)]">
              {detail ? detail.name : "Loading activity..."}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {detail && (
              <button
                type="button"
                onClick={() => onShareRun(detail)}
                aria-label="Share run card"
                title="Share Milestone Card"
                className="glass-circle-btn flex h-9 w-9 items-center justify-center rounded-full"
              >
                <Share2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close run details"
              className="glass-circle-btn flex h-9 w-9 items-center justify-center rounded-full"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading && !detail && (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--glass-bg-subtle)]" />
              <div className="h-40 animate-pulse rounded-2xl bg-[var(--glass-bg-subtle)]" />
            </div>
          )}

          {error && (
            <div
              className="rounded-2xl px-4 py-3 text-xs"
              style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
            >
              {error}
            </div>
          )}

          {detail && (
            <>
              {/* Date + Type */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {detail.run_date} · {detail.sport_type}
                </span>
                <RunTypeTag type={detail.run_type} />
              </div>

              {/* Core Metrics Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Distance</span>
                  </div>
                  <p className="mt-1.5 text-lg font-semibold text-[var(--text-primary)]">
                    {detail.distance_km.toFixed(2)} km
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Timer className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Moving Time</span>
                  </div>
                  <p className="mt-1.5 text-lg font-semibold text-[var(--text-primary)]">
                    {detail.duration_fmt}
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <span className="text-[11px] text-[var(--text-secondary)]">Avg Pace</span>
                  <p className="mt-1.5 text-lg font-semibold text-[var(--accent)]">
                    {detail.pace_fmt}
                    <span className="ml-0.5 text-xs font-normal text-[var(--text-secondary)]">
                      /km
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Heart className="h-3.5 w-3.5 text-[var(--danger)]" />
                    <span>Heart Rate</span>
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[var(--text-primary)]">
                    {detail.avg_hr ? `${Math.round(detail.avg_hr)} bpm` : "—"}
                  </p>
                  {detail.max_hr && (
                    <p className="text-[10px] text-[var(--text-tertiary)]">
                      Max {Math.round(detail.max_hr)} bpm
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Mountain className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Elevation</span>
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[var(--text-primary)]">
                    +{Math.round(detail.elevation_m)} m
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3.5 tabular-nums">
                  <span className="text-[11px] text-[var(--text-secondary)]">Cadence</span>
                  <p className="mt-1.5 text-base font-semibold text-[var(--text-primary)]">
                    {detail.avg_cadence ? `${Math.round(detail.avg_cadence)} spm` : "—"}
                  </p>
                </div>
              </div>

              {/* Shoe Assignment */}
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Footprints className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Running Shoe</span>
                  </label>
                  {savingShoe && (
                    <span className="text-[11px] text-[var(--text-tertiary)]">Saving...</span>
                  )}
                </div>
                {shoes.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                    Add your running shoes in Settings → Shoes to track midsole wear per run.
                  </p>
                ) : (
                  <select
                    value={detail.shoe_id ?? ""}
                    onChange={(e) => handleShoeChange(e.target.value)}
                    disabled={savingShoe}
                    className="apple-input mt-2.5 w-full rounded-full px-4 py-2 text-xs"
                  >
                    <option value="">Unassigned</option>
                    {shoes.map((sh) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.name}
                        {sh.brand ? ` (${sh.brand})` : ""} · {sh.total_km}/{sh.max_km} km
                        {sh.retired ? " [Retired]" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Per-KM Splits */}
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                    Kilometer Splits
                  </h4>
                  <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
                    {detail.splits.length > 0 ? `${detail.splits.length} splits` : "No split data"}
                  </span>
                </div>

                {detail.splits.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    Per-kilometer split telemetry is available for GPS watch &amp; Strava API
                    activities.
                  </p>
                ) : (
                  <>
                    <div className="mt-3 h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={detail.splits}
                          margin={{ top: 4, right: 4, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid stroke={chart.grid} vertical={false} />
                          <XAxis
                            dataKey="km"
                            tick={{ fill: chart.axis, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            domain={["dataMin - 0.3", "dataMax + 0.3"]}
                            tickFormatter={formatPaceTick}
                            tick={{ fill: chart.axis, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            contentStyle={chart.tooltipStyle}
                            formatter={(val: number) => [`${formatPaceTick(val)} /km`, "Pace"]}
                            labelFormatter={(k) => `KM ${k}`}
                          />
                          <Bar
                            dataKey="pace_min_km"
                            fill={chart.accent}
                            radius={[8, 8, 8, 8]}
                            maxBarSize={20}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="mt-3 max-h-44 overflow-y-auto">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-[var(--hairline)] text-[10px] uppercase text-[var(--text-tertiary)]">
                            <th className="pb-1.5">KM</th>
                            <th className="pb-1.5 text-right">Pace</th>
                            <th className="pb-1.5 text-right">Elev</th>
                            <th className="pb-1.5 text-right">Avg HR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--hairline)]">
                          {detail.splits.map((sp) => (
                            <tr key={sp.km}>
                              <td className="py-1.5 font-medium text-[var(--text-primary)]">
                                {sp.km}
                              </td>
                              <td className="py-1.5 text-right font-semibold text-[var(--accent)]">
                                {sp.pace_fmt}/km
                              </td>
                              <td className="py-1.5 text-right text-[var(--text-secondary)]">
                                {sp.elevation_diff_m >= 0 ? "+" : ""}
                                {sp.elevation_diff_m}m
                              </td>
                              <td className="py-1.5 text-right text-[var(--text-secondary)]">
                                {sp.avg_hr ? `${Math.round(sp.avg_hr)} bpm` : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              {/* Linked Journal Reflection */}
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Run Reflection</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLogJournal();
                    }}
                    className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    {detail.journal ? "Open Journal" : "+ Log Reflection"}
                  </button>
                </div>

                {detail.journal ? (
                  <div className="mt-2.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)]">
                        RPE {detail.journal.rpe}/10
                      </span>
                      <span className="rounded-full border border-[var(--glass-border)] px-2.5 py-0.5 capitalize">
                        Feeling: {detail.journal.feeling}
                      </span>
                      {detail.journal.sleep_hours && (
                        <span className="rounded-full border border-[var(--glass-border)] px-2.5 py-0.5 tabular-nums">
                          Sleep: {detail.journal.sleep_hours}h
                        </span>
                      )}
                    </div>
                    {detail.journal.notes && (
                      <p className="leading-relaxed text-[var(--text-secondary)]">
                        {detail.journal.notes}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                    No journal note logged for this run yet. Record RPE, sleep, and how your legs
                    felt to sharpen Coach insights.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
