import React from "react";

interface GlassCardProps {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  className = "",
  interactive = false,
}) => (
  <div
    className={`glass-surface rounded-[24px] p-5 sm:p-6 ${
      interactive ? "glass-surface-interactive" : ""
    } ${className}`}
  >
    {children}
  </div>
);

interface MetricCellProps {
  label: string;
  value: string;
  subtext?: string;
  highlight?: boolean;
  delta?: string;
  deltaTone?: "positive" | "negative" | "neutral";
}

export const MetricCell: React.FC<MetricCellProps> = ({
  label,
  value,
  subtext,
  highlight = false,
  delta,
  deltaTone = "neutral",
}) => (
  <GlassCard interactive className="p-4 sm:p-5">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs font-normal text-[var(--text-secondary)]">{label}</p>
      {delta && (
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums"
          style={{
            backgroundColor:
              deltaTone === "positive"
                ? "var(--positive-soft)"
                : deltaTone === "negative"
                ? "var(--danger-soft)"
                : "var(--glass-bg-subtle)",
            color:
              deltaTone === "positive"
                ? "var(--positive)"
                : deltaTone === "negative"
                ? "var(--danger)"
                : "var(--text-secondary)",
          }}
        >
          {delta}
        </span>
      )}
    </div>
    <p
      className={`mt-2.5 text-2xl sm:text-[30px] font-normal tracking-[-0.03em] tabular-nums ${
        highlight ? "text-[var(--accent)]" : "text-[var(--text-primary)]"
      }`}
    >
      {value}
    </p>
    {subtext && <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">{subtext}</p>}
  </GlassCard>
);

const RUN_TYPE_LABELS: Record<string, string> = {
  easy: "Easy",
  long_run: "Long Run",
  tempo: "Tempo",
  intervals: "Intervals",
  race: "Race",
  recovery: "Recovery",
};

export const RunTypeTag: React.FC<{ type: string }> = ({ type }) => {
  const isHard = type === "race" || type === "intervals" || type === "tempo";
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
      style={{
        backgroundColor: isHard ? "var(--accent-soft)" : "var(--glass-bg-subtle)",
        color: isHard ? "var(--accent)" : "var(--text-secondary)",
        border: `1px solid ${isHard ? "var(--accent-border)" : "var(--glass-border)"}`,
      }}
    >
      {RUN_TYPE_LABELS[type] || type}
    </span>
  );
};
