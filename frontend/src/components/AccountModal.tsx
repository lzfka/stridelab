import React, { useEffect, useState } from "react";
import { Check, ExternalLink, RefreshCw, Upload, X } from "lucide-react";
import { api } from "../api";
import type { StravaStatus, UserProfile } from "../types";

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  stravaStatus: StravaStatus | null;
  onDataRefreshed: () => Promise<void>;
}

type SyncTier = "without_strava_sub" | "with_strava_sub";
type FreeAppId = "zepp" | "garmin" | "coros" | "suunto" | "strava";

const WATCH_APP_GUIDES: {
  id: FreeAppId;
  name: string;
  formats: string;
  steps: string[];
}[] = [
  {
    id: "zepp",
    name: "Zepp",
    formats: ".gpx, .tcx, .fit, .csv, or .zip",
    steps: [
      "Open the Zepp app → tap any run → Share / Export as GPX, TCX, or FIT.",
      "Or export your full history ZIP: Profile → Settings → Account & Security → Exercise Data Export.",
      "Upload one file, multiple files, or the entire .zip below.",
    ],
  },
  {
    id: "garmin",
    name: "Garmin",
    formats: ".fit, .gpx, .tcx, Activities.csv, or .zip",
    steps: [
      "On connect.garmin.com, open Activities → click Export CSV to download all runs at once.",
      "Or open any run → gear icon → Export Original (.FIT) or Export to GPX.",
      "Upload your exported file(s) below.",
    ],
  },
  {
    id: "coros",
    name: "COROS",
    formats: ".fit, .gpx, .tcx, or .zip",
    steps: [
      "In the COROS app or Training Hub, open a workout → Export Data (.FIT / .GPX / .TCX).",
      "Select one or multiple files below to import them together.",
    ],
  },
  {
    id: "suunto",
    name: "Suunto",
    formats: ".fit, .gpx, or .zip",
    steps: [
      "Open the Suunto app → select your run → tap the menu → Download FIT or GPX.",
      "Upload one or multiple files below.",
    ],
  },
  {
    id: "strava",
    name: "Strava",
    formats: "Strava .zip archive, activities.csv, or .gpx",
    steps: [
      "On strava.com go to Settings → My Account → Download or Delete Your Account → Get Started.",
      "Click Request Your Archive — Strava emails a free .zip with all your runs.",
      "Upload that .zip (or activities.csv / .gpx) right below.",
    ],
  },
];

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  user,
  stravaStatus,
  onDataRefreshed,
}) => {
  const [tier, setTier] = useState<SyncTier>("without_strava_sub");
  const [freeApp, setFreeApp] = useState<FreeAppId>("zepp");
  const [stravaClientId, setStravaClientId] = useState(stravaStatus?.client_id || "");
  const [stravaClientSecret, setStravaClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    tone: "ok" | "err";
    leaving: boolean;
  } | null>(null);

  useEffect(() => {
    if (stravaStatus?.client_id) {
      setStravaClientId(stravaStatus.client_id);
    }
  }, [stravaStatus?.client_id]);

  useEffect(() => {
    if (!notice || notice.leaving) return;
    const fadeTimer = window.setTimeout(
      () => setNotice((cur) => (cur ? { ...cur, leaving: true } : null)),
      3800
    );
    const clearTimer = window.setTimeout(() => setNotice(null), 4150);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [notice]);

  if (!open) return null;

  const activeGuide = WATCH_APP_GUIDES.find((g) => g.id === freeApp) || WATCH_APP_GUIDES[0];

  const showNotice = (text: string, tone: "ok" | "err") =>
    setNotice({ text, tone, leaving: false });

  const handleSaveAndConnectStrava = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (stravaClientId.trim() && stravaClientSecret.trim()) {
        const res = await api.saveStravaCredentials(
          stravaClientId.trim(),
          stravaClientSecret.trim()
        );
        window.location.href = res.auth_url;
        return;
      }
      const { auth_url } = await api.stravaAuthUrl();
      window.location.href = auth_url;
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Strava connection failed.", "err");
      setBusy(false);
    }
  };

  const handleSyncStrava = async () => {
    setBusy(true);
    try {
      const res = await api.stravaSync();
      showNotice(`Synced ${res.synced_runs} runs.`, "ok");
      await onDataRefreshed();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Strava sync failed.", "err");
    } finally {
      setBusy(false);
    }
  };

  const handleFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const res = await api.importActivityFiles(files, freeApp);
      if (res.imported_runs === 0) {
        showNotice("No running workouts found in uploaded file(s).", "err");
      } else {
        showNotice(
          `Imported ${res.imported_runs} run${res.imported_runs === 1 ? "" : "s"} from ${activeGuide.name}.`,
          "ok"
        );
        await onDataRefreshed();
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "File import failed.", "err");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex flex-col items-center justify-end bg-[#182748]/40 p-3 backdrop-blur-md sm:justify-center sm:p-4"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        aria-label="Close Data Sync"
        className="glass-circle-btn animate-modal-sheet mb-3 flex h-10 w-10 items-center justify-center rounded-full"
      >
        <X className="h-4 w-4" />
      </button>

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4">
          <div
            className={`glass-surface max-w-sm rounded-2xl px-4 py-2.5 text-xs font-medium shadow-xl ${
              notice.leaving ? "toast-fade-out" : "animate-toast-in"
            }`}
            style={
              notice.tone === "err"
                ? { borderColor: "var(--danger)", color: "var(--danger)" }
                : { borderColor: "var(--positive)", color: "var(--positive)" }
            }
          >
            <div className="flex items-center gap-2">
              {notice.tone === "ok" && <Check className="h-4 w-4 shrink-0" />}
              <span>{notice.text}</span>
            </div>
          </div>
        </div>
      )}

      <div
        className="glass-surface animate-modal-sheet max-h-[82vh] w-full max-w-xl overflow-y-auto rounded-[28px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">Data Sync</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Sync or import runs into {user.name}&apos;s dashboard
          </p>
        </div>

        {/* 2-Path Selector */}
        <div className="mt-5">
          <div
            className="grid grid-cols-2 gap-1 rounded-full p-1 text-xs font-medium"
            style={{
              backgroundColor: "var(--glass-bg-subtle)",
              border: "1px solid var(--glass-border)",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setTier("with_strava_sub");
                setNotice(null);
              }}
              className={`rounded-full px-3 py-2 text-center transition-all duration-150 ${
                tier === "with_strava_sub"
                  ? "glass-pill-active text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              1. With Strava Sub
            </button>
            <button
              type="button"
              onClick={() => {
                setTier("without_strava_sub");
                setNotice(null);
              }}
              className={`rounded-full px-3 py-2 text-center transition-all duration-150 ${
                tier === "without_strava_sub"
                  ? "glass-pill-active text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              2. No Subscription (Free)
            </button>
          </div>
        </div>

        {/* PATH 1: WITH STRAVA SUBSCRIPTION */}
        {tier === "with_strava_sub" && (
          <div
            key="guide-1"
            className="animate-view-enter mt-4 rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                Strava API Auto-Sync
              </h4>
              <span className="text-[11px] text-[var(--text-secondary)]">
                {stravaStatus?.connected
                  ? stravaStatus.athlete_name || "Connected"
                  : "Requires Strava Sub"}
              </span>
            </div>

            <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              <li>
                Open{" "}
                <a
                  href="https://www.strava.com/settings/api"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:underline"
                >
                  strava.com/settings/api <ExternalLink className="h-3 w-3" />
                </a>{" "}
                on your subscribed Strava account and create an API app.
              </li>
              <li>
                Paste your <strong className="text-[var(--text-primary)]">Client ID</strong> and{" "}
                <strong className="text-[var(--text-primary)]">Client Secret</strong> below.
              </li>
              <li>
                Click{" "}
                <strong className="text-[var(--text-primary)]">Save &amp; Connect Strava</strong>{" "}
                and tick <em>&ldquo;View data about your private activities&rdquo;</em>.
              </li>
            </ol>

            {user.is_demo ? (
              <p className="mt-3 text-xs text-[var(--text-tertiary)]">
                Create your own account to connect Strava.
              </p>
            ) : (
              <form onSubmit={handleSaveAndConnectStrava} className="mt-4 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={stravaClientId}
                    onChange={(e) => setStravaClientId(e.target.value)}
                    placeholder={
                      stravaStatus?.configured
                        ? "Client ID (saved — leave blank to keep)"
                        : "Strava Client ID"
                    }
                    className="apple-input w-full rounded-full px-4 py-2.5 text-xs"
                  />
                  <input
                    type="password"
                    value={stravaClientSecret}
                    onChange={(e) => setStravaClientSecret(e.target.value)}
                    placeholder={
                      stravaStatus?.configured
                        ? "Client Secret (saved — leave blank to keep)"
                        : "Strava Client Secret"
                    }
                    className="apple-input w-full rounded-full px-4 py-2.5 text-xs"
                  />
                </div>

                <div className="flex gap-2">
                  {stravaStatus?.connected && (
                    <button
                      type="button"
                      onClick={handleSyncStrava}
                      disabled={busy}
                      className="btn-accent flex flex-1 items-center justify-center gap-2 rounded-full py-2.5 text-xs disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                      <span>{busy ? "Syncing..." : "Sync Strava Now"}</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={
                      busy ||
                      (!stravaStatus?.configured &&
                        (!stravaClientId.trim() || !stravaClientSecret.trim()))
                    }
                    className={`${
                      stravaStatus?.connected ? "btn-subtle px-4" : "btn-accent flex-1"
                    } rounded-full py-2.5 text-xs font-medium disabled:opacity-45`}
                  >
                    {stravaStatus?.connected
                      ? stravaClientSecret.trim()
                        ? "Save & Reconnect"
                        : "Reconnect"
                      : "Save & Connect Strava"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* PATH 2: NO SUBSCRIPTION (WATCH APP & STRAVA FILE UPLOAD TABS) */}
        {tier === "without_strava_sub" && (
          <div key="guide-2" className="animate-view-enter mt-4 space-y-3">
            <div
              className="grid grid-cols-5 gap-1 rounded-2xl p-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--glass-bg-subtle)",
                border: "1px solid var(--glass-border)",
              }}
            >
              {WATCH_APP_GUIDES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setFreeApp(g.id);
                    setNotice(null);
                  }}
                  className={`rounded-xl py-2 text-[11px] transition-all duration-150 ${
                    freeApp === g.id
                      ? "glass-pill-active text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {g.name}
                </button>
              ))}
            </div>

            <div
              key={freeApp}
              className="animate-view-enter rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  Import from {activeGuide.name}
                </h4>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  {activeGuide.formats}
                </span>
              </div>

              <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                {activeGuide.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>

              {user.is_demo ? (
                <p className="mt-3 text-xs text-[var(--text-tertiary)]">
                  Create your own account to upload personal runs.
                </p>
              ) : (
                <label className="btn-accent mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-full py-3 text-xs font-semibold">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{busy ? "Importing..." : `Upload ${activeGuide.name} Files`}</span>
                  <input
                    type="file"
                    multiple
                    accept=".fit,.gpx,.tcx,.csv,.zip"
                    onChange={handleFilesUpload}
                    disabled={busy}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
