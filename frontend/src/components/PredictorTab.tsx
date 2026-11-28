import React, { useEffect, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { useTheme } from "../ThemeContext";
import type { PacingStrategyData, RacePredictorData } from "../types";
import { GlassCard } from "./GlassCard";

interface PredictorTabProps {
  data: RacePredictorData | null;
  loading: boolean;
}

const RACE_PRESETS = [
  { label: "5K", km: 5 },
  { label: "10K", km: 10 },
  { label: "Half", km: 21.0975 },
  { label: "Full", km: 42.195 },
];

export const PredictorTab: React.FC<PredictorTabProps> = ({ data, loading }) => {
  const { chart } = useTheme();
  const [selectedKm, setSelectedKm] = useState<number>(10);
  const [targetMins, setTargetMins] = useState<number>(52);
  const [targetSecs, setTargetSecs] = useState<number>(0);
  const [strategy, setStrategy] = useState<"negative_split" | "even">("negative_split");
  const [elevationGain, setElevationGain] = useState<number>(50);
  const [courseProfile, setCourseProfile] = useState<string>("rolling");
  const [pacing, setPacing] = useState<PacingStrategyData | null>(null);
  const [pacingLoading, setPacingLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!data?.has_sufficient_data) return;
    const match = data.predictions.find((p) => Math.abs(p.distance_km - selectedKm) < 0.2);
    if (match) {
      setTargetMins(Math.floor(match.recommended_time_s / 60));
      setTargetSecs(match.recommended_time_s % 60);
    }
  }, [data, selectedKm]);

  const computePacing = async () => {
    const totalSec = Math.max(180, targetMins * 60 + targetSecs);
    setPacingLoading(true);
    try {
      const res = await api.pacing({
        distance_km: selectedKm,
        target_time_s: totalSec,
        strategy,
        elevation_gain_m: elevationGain,
        course_profile: elevationGain > 0 ? courseProfile : "flat",
      });
      setPacing(res);
    } finally {
      setPacingLoading(false);
    }
  };

  useEffect(() => {
    if (data?.has_sufficient_data) {
      computePacing();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, selectedKm, strategy, courseProfile]);

  if (loading && !data) {
    return <div className="glass-surface h-72 animate-pulse rounded-[24px]" />;
  }
  if (!data) return null;

  const comp = data.model_comparison;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          Race Predictor & Pacing
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Riegel formula vs. personal power-law fit across your benchmark runs
        </p>
      </div>

      {!data.has_sufficient_data || !comp ? (
        <GlassCard>
          <p className="py-10 text-center text-sm text-[var(--text-secondary)]">{data.message}</p>
        </GlassCard>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            {data.predictions.map((p) => (
              <GlassCard key={p.label} interactive className="p-4 sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  {p.label}
                </p>
                <p className="mt-2.5 text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] tabular-nums">
                  {p.recommended_time_fmt}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  {p.recommended_pace_fmt} /km
                </p>

                <div className="mt-4 space-y-1 border-t border-[var(--hairline)] pt-3 text-[11px] tabular-nums">
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Riegel</span>
                    <span className="font-medium text-[var(--text-primary)]">{p.riegel_time_fmt}</span>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Personal</span>
                    <span className="font-medium" style={{ color: "var(--positive)" }}>
                      {p.personal_time_fmt}
                    </span>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <GlassCard className="lg:col-span-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                Best Fit
              </p>
              <h3 className="mt-1 text-base font-semibold text-[var(--text-primary)]">
                {comp.winner_label}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {comp.winner_reason}
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3">
                  <p className="font-semibold text-[var(--text-primary)]">Riegel</p>
                  <code className="mt-1 block font-mono text-[10px] text-[var(--text-tertiary)]">
                    {comp.riegel.formula}
                  </code>
                  <div className="mt-2.5 space-y-0.5 text-[var(--text-secondary)]">
                    <p>MAPE: {comp.riegel.mape_pct}%</p>
                    <p>RMSE: {comp.riegel.rmse_sec}s</p>
                    <p>R²: {comp.riegel.r2}</p>
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-3">
                  <p className="font-semibold" style={{ color: "var(--positive)" }}>
                    Personal Fit
                  </p>
                  <code className="mt-1 block font-mono text-[10px] text-[var(--text-tertiary)]">
                    {comp.personal_fitted.formula}
                  </code>
                  <div className="mt-2.5 space-y-0.5 text-[var(--text-secondary)]">
                    <p>MAPE: {comp.personal_fitted.mape_pct}%</p>
                    <p>RMSE: {comp.personal_fitted.rmse_sec}s</p>
                    <p>R²: {comp.personal_fitted.r2}</p>
                  </div>
                </div>
              </div>
            </GlassCard>

            <GlassCard className="lg:col-span-3">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Model Fit vs. Benchmark Runs
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Duration (min) vs. distance (km)
                </p>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.curve_points}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid stroke={chart.grid} vertical={false} />
                    <XAxis
                      dataKey="distance_km"
                      unit="k"
                      tick={{ fill: chart.axis, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      unit="m"
                      tick={{ fill: chart.axis, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={chart.tooltipStyle}
                      formatter={(val: number, name: string) => [`${val.toFixed(1)} min`, name]}
                    />
                    <Line
                      type="monotone"
                      dataKey="riegel_min"
                      stroke={chart.accent}
                      strokeWidth={1.8}
                      strokeDasharray="5 5"
                      dot={false}
                      name="Riegel"
                    />
                    <Line
                      type="monotone"
                      dataKey="personal_min"
                      stroke={chart.positive}
                      strokeWidth={2.4}
                      dot={false}
                      name="Personal Fit"
                    />
                    <Scatter dataKey="actual_min" fill={chart.axis} name="Actual" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>
        </>
      )}

      {/* Pacing Strategy Calculator */}
      <GlassCard>
        <div className="mb-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Split-by-Split Pacing Strategy
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Even vs. slight negative split with optional course climb adjustment
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
              Distance
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {RACE_PRESETS.map((r) => (
                <button
                  key={r.label}
                  onClick={() => setSelectedKm(r.km)}
                  className={`rounded-xl py-2 text-xs font-medium transition ${
                    Math.abs(selectedKm - r.km) < 0.2
                      ? "btn-accent"
                      : "btn-subtle text-[var(--text-secondary)]"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
              Goal Time (min : sec)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={10}
                max={420}
                value={targetMins}
                onChange={(e) => setTargetMins(Number(e.target.value) || 0)}
                className="apple-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
              />
              <span className="text-[var(--text-tertiary)]">:</span>
              <input
                type="number"
                min={0}
                max={59}
                value={targetSecs}
                onChange={(e) => setTargetSecs(Math.min(59, Math.max(0, Number(e.target.value) || 0)))}
                className="apple-input w-20 rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
              Pacing Style
            </label>
            <div className="flex flex-col gap-1.5">
              <button
                onClick={() => setStrategy("negative_split")}
                className={`rounded-xl px-3 py-2 text-left text-xs font-medium ${
                  strategy === "negative_split"
                    ? "glass-pill-active text-[var(--text-primary)]"
                    : "btn-subtle text-[var(--text-secondary)]"
                }`}
              >
                Slight Negative Split
              </button>
              <button
                onClick={() => setStrategy("even")}
                className={`rounded-xl px-3 py-2 text-left text-xs font-medium ${
                  strategy === "even"
                    ? "glass-pill-active text-[var(--text-primary)]"
                    : "btn-subtle text-[var(--text-secondary)]"
                }`}
              >
                Even Split
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
              Course Climb (m)
            </label>
            <input
              type="number"
              min={0}
              max={2500}
              step={10}
              value={elevationGain}
              onChange={(e) => setElevationGain(Math.max(0, Number(e.target.value) || 0))}
              className="apple-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
            />
            <select
              value={courseProfile}
              onChange={(e) => setCourseProfile(e.target.value)}
              className="apple-input mt-1.5 w-full rounded-xl px-2.5 py-1.5 text-xs"
            >
              <option value="flat">Flat / Even</option>
              <option value="rolling">Rolling Hills</option>
              <option value="early_hills">Early Hills</option>
              <option value="late_hills">Late Hills</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={computePacing}
              disabled={pacingLoading}
              className="btn-accent w-full rounded-2xl py-3 text-xs"
            >
              {pacingLoading ? "Updating..." : "Update Splits"}
            </button>
          </div>
        </div>

        {pacing && (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums sm:grid-cols-4">
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-2.5">
                <span className="block text-[10px] text-[var(--text-tertiary)]">Target</span>
                <strong className="text-sm text-[var(--text-primary)]">{pacing.target_time_fmt}</strong>
              </div>
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-2.5">
                <span className="block text-[10px] text-[var(--text-tertiary)]">Avg Pace</span>
                <strong className="text-sm text-[var(--accent)]">{pacing.avg_pace_fmt}/km</strong>
              </div>
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-2.5">
                <span className="block text-[10px] text-[var(--text-tertiary)]">1st Half</span>
                <strong className="text-sm text-[var(--text-primary)]">{pacing.first_half_fmt}</strong>
              </div>
              <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-3.5 py-2.5">
                <span className="block text-[10px] text-[var(--text-tertiary)]">2nd Half</span>
                <strong className="text-sm" style={{ color: "var(--positive)" }}>
                  {pacing.second_half_fmt}
                </strong>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-2xl border border-[var(--glass-border)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--tooltip-bg)] text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] backdrop-blur-md">
                  <tr>
                    <th className="px-3.5 py-2.5">Split</th>
                    <th className="px-3.5 py-2.5 text-right">Pace</th>
                    <th className="px-3.5 py-2.5 text-right">Elapsed</th>
                    <th className="hidden px-3.5 py-2.5 text-right sm:table-cell">Climb</th>
                    <th className="hidden px-3.5 py-2.5 sm:table-cell">Cue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hairline)] tabular-nums">
                  {pacing.splits.map((s) => (
                    <tr key={s.split_no}>
                      <td className="px-3.5 py-2.5 font-medium text-[var(--text-primary)]">
                        {s.label}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-[var(--accent)]">
                        {s.pace_fmt}/km
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                        {s.cumulative_time_fmt}
                      </td>
                      <td className="hidden px-3.5 py-2.5 text-right text-[var(--text-secondary)] sm:table-cell">
                        {s.elevation_gain_m > 0 ? `+${s.elevation_gain_m}m` : "—"}
                      </td>
                      <td className="hidden px-3.5 py-2.5 text-[var(--text-secondary)] sm:table-cell">
                        {s.cue}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  );
};
