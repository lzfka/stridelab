import React, { useState } from "react";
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
import { useTheme } from "../ThemeContext";
import type { EfficiencyData } from "../types";
import { GlassCard, MetricCell } from "./GlassCard";

interface EfficiencyTabProps {
  data: EfficiencyData | null;
  loading: boolean;
  rangeKey: string;
  onRangeChange: (val: string) => void;
}

const RANGES = [
  { key: "90d", label: "90D" },
  { key: "180d", label: "6M" },
  { key: "365d", label: "1Y" },
  { key: "all", label: "All" },
];

function formatPaceTick(val: number): string {
  const mins = Math.floor(val);
  const secs = Math.round((val - mins) * 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export const EfficiencyTab: React.FC<EfficiencyTabProps> = ({
  data,
  loading,
  rangeKey,
  onRangeChange,
}) => {
  const { chart } = useTheme();
  const [chartView, setChartView] = useState<"ef" | "pace150">("ef");

  if (loading && !data) {
    return <div className="glass-surface h-72 animate-pulse rounded-[24px]" />;
  }
  if (!data) return null;

  const summary = data.summary;
  const statusColor =
    summary?.status === "improving"
      ? "var(--positive)"
      : summary?.status === "declining"
      ? "var(--danger)"
      : "var(--warning)";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Running Economy
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Elevation-adjusted pace relative to heart rate
          </p>
        </div>
        <div
          className="inline-flex items-center gap-0.5 rounded-full p-1"
          style={{
            backgroundColor: "var(--glass-bg-subtle)",
            border: "1px solid var(--glass-border)",
          }}
        >
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => onRangeChange(r.key)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                rangeKey === r.key
                  ? "glass-pill-active text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {!data.has_sufficient_data || !summary ? (
        <GlassCard>
          <p className="py-10 text-center text-sm text-[var(--text-secondary)]">{data.message}</p>
        </GlassCard>
      ) : (
        <>
          <GlassCard>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: statusColor }}
                  />
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {summary.status_label}
                  </h3>
                  <span className="text-xs font-medium tabular-nums" style={{ color: statusColor }}>
                    {summary.recent_monthly_change_pct >= 0 ? "+" : ""}
                    {summary.recent_monthly_change_pct}% / mo (6w)
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {summary.interpretation}
                </p>
              </div>
              <span className="shrink-0 text-xs text-[var(--text-tertiary)] tabular-nums">
                {summary.runs_analyzed} HR runs
              </span>
            </div>
          </GlassCard>

          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <MetricCell
              label="Current EF"
              value={summary.current_ef.toFixed(3)}
              subtext={`Started ${summary.starting_ef.toFixed(3)} m/beat`}
              highlight
            />
            <MetricCell
              label="Overall Change"
              value={`${summary.total_change_pct >= 0 ? "+" : ""}${summary.total_change_pct.toFixed(1)}%`}
              subtext="Early 4 vs. latest 4 runs"
            />
            <MetricCell
              label={`Pace @ ${summary.reference_hr_bpm} bpm`}
              value={summary.current_pace_at_150_fmt}
              subtext={`Started ${summary.starting_pace_at_150_fmt} /km`}
            />
            <MetricCell
              label="Aerobic Gain"
              value={`${summary.pace_gain_sec_per_km >= 0 ? "-" : "+"}${Math.abs(summary.pace_gain_sec_per_km).toFixed(0)} s/km`}
              subtext={summary.pace_gain_sec_per_km >= 0 ? "Faster at same HR" : "Slower at same HR"}
            />
          </div>

          <GlassCard>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {chartView === "ef" ? "Aerobic Efficiency Factor (EF)" : "Pace at Fixed 150 bpm"}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {chartView === "ef"
                    ? "4-run rolling average + linear trend (higher = better economy)"
                    : "Normalized flat pace at 150 bpm (higher on chart = faster)"}
                </p>
              </div>
              <div
                className="inline-flex rounded-full p-0.5 text-xs"
                style={{
                  backgroundColor: "var(--glass-bg-subtle)",
                  border: "1px solid var(--glass-border)",
                }}
              >
                <button
                  onClick={() => setChartView("ef")}
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    chartView === "ef"
                      ? "glass-pill-active text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Efficiency
                </button>
                <button
                  onClick={() => setChartView("pace150")}
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    chartView === "pace150"
                      ? "glass-pill-active text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Pace @ 150
                </button>
              </div>
            </div>

            <div className="h-64 w-full sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.series} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke={chart.grid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: chart.axis, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    reversed={chartView === "pace150"}
                    domain={["auto", "auto"]}
                    tickFormatter={(v: number) =>
                      chartView === "ef" ? v.toFixed(2) : formatPaceTick(v)
                    }
                    tick={{ fill: chart.axis, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const p = payload[0].payload;
                      return (
                        <div style={chart.tooltipStyle} className="p-3">
                          <p className="font-semibold">{p.name}</p>
                          <p className="text-[11px] opacity-65">
                            {p.date} · {p.distance_km} km · +{p.elevation_m}m
                          </p>
                          <div className="mt-1.5 space-y-0.5 tabular-nums">
                            <p>EF: {p.ef.toFixed(3)} m/beat</p>
                            <p>Pace @ 150: {p.pace_at_150_fmt}/km</p>
                            <p>
                              Raw: {p.raw_pace_fmt}/km · HR: {p.avg_hr} bpm
                            </p>
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartView === "ef" ? (
                    <>
                      <Scatter dataKey="ef" fill={chart.secondary} />
                      <Line
                        type="monotone"
                        dataKey="ef_rolling"
                        stroke={chart.positive}
                        strokeWidth={2.4}
                        dot={false}
                      />
                      <Line
                        type="linear"
                        dataKey="ef_trend"
                        stroke={chart.accent}
                        strokeDasharray="5 5"
                        strokeWidth={1.6}
                        dot={false}
                      />
                    </>
                  ) : (
                    <>
                      <Scatter dataKey="pace_at_150_min_km" fill={chart.secondary} />
                      <Line
                        type="monotone"
                        dataKey="pace_at_150_rolling"
                        stroke={chart.accent}
                        strokeWidth={2.4}
                        dot={false}
                      />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        </>
      )}

      {/* Formulas */}
      <GlassCard>
        <h3 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
          Methodology & Equations
        </h3>
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {data.formulas.map((f) => (
            <div
              key={f.name}
              className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4"
            >
              <p className="text-xs font-semibold text-[var(--text-primary)]">{f.name}</p>
              <code className="mt-2 block rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 font-mono text-[11px] text-[var(--accent)]">
                {f.equation}
              </code>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {f.explanation}
              </p>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};
