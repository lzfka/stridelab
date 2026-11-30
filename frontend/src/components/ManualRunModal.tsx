import React, { useEffect, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { api } from "../api";
import type { ShoeItem } from "../types";

interface ManualRunModalProps {
  open: boolean;
  shoes: ShoeItem[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}

const RUN_TYPES = [
  { key: "easy", label: "Easy" },
  { key: "long_run", label: "Long" },
  { key: "tempo", label: "Tempo" },
  { key: "intervals", label: "Intervals" },
  { key: "race", label: "Race" },
];

function todayMalaysiaIso(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export const ManualRunModal: React.FC<ManualRunModalProps> = ({
  open,
  shoes,
  onClose,
  onCreated,
}) => {
  const defaultShoe = shoes.find((s) => s.is_default && !s.retired);

  const [name, setName] = useState("Morning Run");
  const [runDate, setRunDate] = useState(todayMalaysiaIso);
  const [runType, setRunType] = useState("easy");
  const [distanceKm, setDistanceKm] = useState("5.0");
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [seconds, setSeconds] = useState("0");
  const [elevationM, setElevationM] = useState("0");
  const [avgHr, setAvgHr] = useState("");
  const [shoeId, setShoeId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (open) {
      setRunDate(todayMalaysiaIso());
      setShoeId(defaultShoe ? String(defaultShoe.id) : "");
      setError(null);
      setDone(false);
    }
  }, [open, defaultShoe]);

  if (!open) return null;

  const distNum = Number(distanceKm) || 0;
  const totalSec =
    (Number(hours) || 0) * 3600 + (Number(minutes) || 0) * 60 + (Number(seconds) || 0);
  const paceSecPerKm = distNum > 0 && totalSec > 0 ? totalSec / distNum : 0;
  const pacePreview =
    paceSecPerKm > 0
      ? `${Math.floor(paceSecPerKm / 60)}:${Math.round(paceSecPerKm % 60)
          .toString()
          .padStart(2, "0")} /km`
      : "--:-- /km";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (distNum <= 0.1) {
      setError("Enter a valid distance (> 0.1 km).");
      return;
    }
    if (totalSec < 30) {
      setError("Enter a valid duration (at least 30 seconds).");
      return;
    }
    setSaving(true);
    try {
      await api.createManualActivity({
        name: name.trim() || "Manual Run",
        run_date: runDate,
        distance_km: distNum,
        moving_time_s: totalSec,
        run_type: runType,
        elevation_m: Number(elevationM) || 0,
        avg_hr: avgHr.trim() ? Number(avgHr) : null,
        shoe_id: shoeId ? Number(shoeId) : null,
        use_default_shoe: false,
      });
      setDone(true);
      await onCreated();
      window.setTimeout(() => onClose(), 380);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log run.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex flex-col items-center justify-end bg-[#182748]/40 p-3 backdrop-blur-md sm:justify-center sm:p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close Log Run"
        className="glass-circle-btn animate-modal-sheet mb-3 flex h-10 w-10 items-center justify-center rounded-full"
      >
        <X className="h-4 w-4" />
      </button>

      <div
        className="glass-surface animate-modal-sheet max-h-[84vh] w-full max-w-md overflow-y-auto rounded-[28px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Log Manual Run</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Add a treadmill or watch-less workout directly to your analytics
            </p>
          </div>
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] tabular-nums">
            {pacePreview}
          </span>
        </div>

        {error && (
          <div
            className="mt-4 rounded-2xl px-3.5 py-2.5 text-xs"
            style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Run Title</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Treadmill Tempo or Campus Loop"
              className="apple-input w-full rounded-full px-4 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-[var(--text-secondary)]">Date</label>
              <input
                type="date"
                required
                value={runDate}
                onChange={(e) => setRunDate(e.target.value)}
                className="apple-input h-10 w-full min-w-0 rounded-xl px-3 py-2"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[var(--text-secondary)]">Distance (km)</label>
              <input
                type="number"
                step="0.01"
                min="0.1"
                max="250"
                required
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                className="apple-input h-10 w-full min-w-0 rounded-xl px-3 py-2 tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Run Type</label>
            <div className="flex flex-wrap gap-1.5">
              {RUN_TYPES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setRunType(t.key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    runType === t.key ? "btn-accent" : "btn-subtle text-[var(--text-secondary)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Duration (H : M : S)</label>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min="0"
                max="23"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Hrs"
                className="apple-input h-10 w-full rounded-xl px-3 text-center tabular-nums"
              />
              <input
                type="number"
                min="0"
                max="59"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="Min"
                className="apple-input h-10 w-full rounded-xl px-3 text-center tabular-nums"
              />
              <input
                type="number"
                min="0"
                max="59"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                placeholder="Sec"
                className="apple-input h-10 w-full rounded-xl px-3 text-center tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Avg HR (optional)</label>
              <input
                type="number"
                min="40"
                max="230"
                value={avgHr}
                onChange={(e) => setAvgHr(e.target.value)}
                placeholder="e.g., 152 bpm"
                className="apple-input h-10 w-full rounded-xl px-3 tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Elevation (m)</label>
              <input
                type="number"
                min="0"
                max="8000"
                value={elevationM}
                onChange={(e) => setElevationM(e.target.value)}
                placeholder="0"
                className="apple-input h-10 w-full rounded-xl px-3 tabular-nums"
              />
            </div>
          </div>

          {shoes.filter((s) => !s.retired).length > 0 && (
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Running Shoe</label>
              <select
                value={shoeId}
                onChange={(e) => setShoeId(e.target.value)}
                className="apple-input h-10 w-full rounded-xl px-3 text-xs"
              >
                <option value="">None</option>
                {shoes
                  .filter((s) => !s.retired)
                  .map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      {sh.name} ({sh.total_km}/{sh.max_km} km)
                    </option>
                  ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="btn-accent mt-2 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold disabled:opacity-50"
          >
            {done ? (
              <>
                <Check className="h-4 w-4" />
                <span>Run Saved!</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                <span>{saving ? "Saving..." : "Log Run"}</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
