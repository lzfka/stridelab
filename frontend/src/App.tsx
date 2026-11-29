import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  CalendarCheck,
  CheckSquare,
  Compass,
  Gauge,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { api } from "./api";
import { AccountModal } from "./components/AccountModal";
import { DashboardTab } from "./components/DashboardTab";
import { EfficiencyTab } from "./components/EfficiencyTab";
import { HabitsTab } from "./components/HabitsTab";
import { JournalTab } from "./components/JournalTab";
import { LandingScreen } from "./components/LandingScreen";
import { PredictorTab } from "./components/PredictorTab";
import { ProfileModal } from "./components/ProfileModal";
import { StrideLogo } from "./components/StrideLogo";
import { TrainingPlanTab } from "./components/TrainingPlanTab";
import { useTheme } from "./ThemeContext";
import type {
  CoachPayload,
  DashboardData,
  EfficiencyData,
  HabitsPayload,
  JournalPayload,
  RacePredictorData,
  StravaStatus,
  TrainingPlanData,
  UserProfile,
} from "./types";

export type TabId = "dashboard" | "habits" | "efficiency" | "predictor" | "plan" | "journal";

const TABS: { id: TabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "Home", shortLabel: "Home", icon: <Activity className="h-[18px] w-[18px]" /> },
  { id: "habits", label: "Habits", shortLabel: "Habits", icon: <CheckSquare className="h-[18px] w-[18px]" /> },
  { id: "efficiency", label: "Economy", shortLabel: "Econ", icon: <Gauge className="h-[18px] w-[18px]" /> },
  { id: "predictor", label: "Predictor", shortLabel: "Race", icon: <Compass className="h-[18px] w-[18px]" /> },
  { id: "plan", label: "Coach & Plan", shortLabel: "Coach", icon: <CalendarCheck className="h-[18px] w-[18px]" /> },
  { id: "journal", label: "Journal", shortLabel: "Log", icon: <BookOpen className="h-[18px] w-[18px]" /> },
];

export default function App() {
  const { theme, toggleTheme } = useTheme();

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [entered, setEntered] = useState(false);
  const [landingBlurring, setLandingBlurring] = useState(false);
  const [stravaStatus, setStravaStatus] = useState<StravaStatus | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [displayedTab, setDisplayedTab] = useState<TabId>("dashboard");
  const [tabBlurring, setTabBlurring] = useState(false);
  const blurTimerRef = useRef<number | null>(null);
  const landingTimerRef = useRef<number | null>(null);

  const [dashRange, setDashRange] = useState("all");
  const [dashRunType, setDashRunType] = useState("all");
  const [effRange, setEffRange] = useState("all");

  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [habitsData, setHabitsData] = useState<HabitsPayload | null>(null);
  const [efficiencyData, setEfficiencyData] = useState<EfficiencyData | null>(null);
  const [predictorData, setPredictorData] = useState<RacePredictorData | null>(null);
  const [planData, setPlanData] = useState<TrainingPlanData | null>(null);
  const [coachData, setCoachData] = useState<CoachPayload | null>(null);
  const [journalData, setJournalData] = useState<JournalPayload | null>(null);

  const [loadingDash, setLoadingDash] = useState(false);
  const [loadingHabits, setLoadingHabits] = useState(false);
  const [loadingEff, setLoadingEff] = useState(false);
  const [loadingPred, setLoadingPred] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [loadingJournal, setLoadingJournal] = useState(false);
  const [syncingQuick, setSyncingQuick] = useState(false);
  const [banner, setBanner] = useState<{
    text: string;
    tone: "info" | "error";
    leaving: boolean;
  } | null>(null);

  const showBanner = (text: string, tone: "info" | "error") =>
    setBanner({ text, tone, leaving: false });

  const handleSelectTab = (next: TabId) => {
    if (next === activeTab) return;
    setActiveTab(next);
    if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    setTabBlurring(true);
    blurTimerRef.current = window.setTimeout(() => {
      setDisplayedTab(next);
      setTabBlurring(false);
    }, 90);
  };

  useEffect(() => {
    if (!banner || banner.leaving) return;
    const fadeTimer = window.setTimeout(
      () => setBanner((cur) => (cur ? { ...cur, leaving: true } : null)),
      3800
    );
    const clearTimer = window.setTimeout(() => setBanner(null), 4150);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [banner]);

  const loadOwnerProfile = useCallback(() => {
    setLoadingProfile(true);
    setProfileError(null);
    api
      .profile()
      .then((res) => {
        setUser(res.user);
        setStravaStatus(res.strava);
      })
      .catch((err) => {
        setProfileError(err instanceof Error ? err.message : "Could not connect to StrideLab API.");
      })
      .finally(() => setLoadingProfile(false));
  }, []);

  const handleEnterApp = () => {
    if (landingTimerRef.current) window.clearTimeout(landingTimerRef.current);
    setLandingBlurring(true);
    landingTimerRef.current = window.setTimeout(() => {
      setEntered(true);
      setActiveTab("dashboard");
      setDisplayedTab("dashboard");
      setLandingBlurring(false);
    }, 260);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stravaParam = params.get("strava");
    if (stravaParam === "connected") {
      setEntered(true);
      showBanner("Strava connected and synced.", "info");
      window.history.replaceState({}, "", "/");
    } else if (stravaParam === "error") {
      setEntered(true);
      showBanner("Strava connection failed.", "error");
      window.history.replaceState({}, "", "/");
    }

    loadOwnerProfile();
  }, [loadOwnerProfile]);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setLoadingDash(true);
    try {
      setDashboardData(await api.dashboard(dashRange, dashRunType));
    } finally {
      setLoadingDash(false);
    }
  }, [user, dashRange, dashRunType]);

  const loadEfficiency = useCallback(async () => {
    if (!user) return;
    setLoadingEff(true);
    try {
      setEfficiencyData(await api.efficiency(effRange));
    } finally {
      setLoadingEff(false);
    }
  }, [user, effRange]);

  const loadSecondary = useCallback(async () => {
    if (!user) return;
    setLoadingHabits(true);
    setLoadingPred(true);
    setLoadingPlan(true);
    setLoadingJournal(true);
    try {
      const [status, hab, pred, plan, coach, jour] = await Promise.all([
        api.stravaStatus(),
        api.habitsList(),
        api.predictions(),
        api.trainingPlan(),
        api.coachHistory(),
        api.journalList(),
      ]);
      setStravaStatus(status);
      setHabitsData(hab);
      setPredictorData(pred);
      setPlanData(plan);
      setCoachData(coach);
      setJournalData(jour);
    } finally {
      setLoadingHabits(false);
      setLoadingPred(false);
      setLoadingPlan(false);
      setLoadingJournal(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) loadSecondary();
  }, [user, loadSecondary]);

  useEffect(() => {
    if (user) loadDashboard();
  }, [user, loadDashboard]);

  useEffect(() => {
    if (user) loadEfficiency();
  }, [user, loadEfficiency]);

  const refreshAll = async () => {
    await Promise.all([loadDashboard(), loadEfficiency(), loadSecondary()]);
  };

  const handleDeleteActivity = async (stravaId: number, name: string) => {
    try {
      await api.deleteActivity(stravaId);
      showBanner(`Removed "${name}".`, "info");
      await refreshAll();
    } catch (err) {
      showBanner(err instanceof Error ? err.message : "Could not remove activity.", "error");
    }
  };

  const handleClearAllActivities = async () => {
    try {
      const res = await api.deleteAllActivities();
      showBanner(`Removed ${res.deleted_count} activities.`, "info");
      await refreshAll();
    } catch (err) {
      showBanner(err instanceof Error ? err.message : "Could not clear activities.", "error");
    }
  };

  const handleQuickSync = async () => {
    if (stravaStatus?.connected) {
      setSyncingQuick(true);
      try {
        const res = await api.stravaSync();
        showBanner(`Synced ${res.synced_runs} runs.`, "info");
        await refreshAll();
      } catch (err) {
        showBanner(err instanceof Error ? err.message : "Strava sync failed.", "error");
      } finally {
        setSyncingQuick(false);
      }
      return;
    }

    setAccountOpen(true);
  };

  if (loadingProfile) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="canvas-backdrop" />
        <div
          aria-label="Loading StrideLab"
          className="relative z-10 h-7 w-7 animate-spin rounded-full border-2 border-[var(--glass-border-hover)] border-t-[var(--accent)]"
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="canvas-backdrop" />
        <div className="glass-surface relative z-10 max-w-sm rounded-[24px] p-6 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            Unable to load StrideLab
          </p>
          {profileError && (
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{profileError}</p>
          )}
          <button
            onClick={loadOwnerProfile}
            className="btn-accent mt-4 rounded-full px-5 py-2.5 text-xs"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!entered) {
    return <LandingScreen user={user} exiting={landingBlurring} onEnter={handleEnterApp} />;
  }

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <div className="canvas-backdrop" />

      <div className="animate-slide-up relative z-10 min-h-screen pb-28 md:pb-12">
        <div className="mx-auto max-w-[1340px] px-4 pt-4 sm:px-6 lg:px-8">
          {/* Payno Top Greeting Header */}
          <header className="mb-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <StrideLogo size={42} />
              <div className="leading-tight">
                <p className="text-[11px] font-normal text-[var(--text-secondary)]">
                  {user.bio ? user.bio : "Welcome Back"}
                </p>
                <h1 className="text-base font-medium tracking-[-0.015em] text-[var(--text-primary)] sm:text-lg">
                  {user.name}
                </h1>
              </div>
            </div>

            {/* Right Circular Frosted Action Buttons */}
            <div className="relative flex items-center gap-2">
              <button
                onClick={handleQuickSync}
                disabled={syncingQuick}
                title={stravaStatus?.connected ? "Sync Runs" : "Data Sync"}
                className="glass-circle-btn inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingQuick ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">
                  {stravaStatus?.connected ? "Sync" : "Data Sync"}
                </span>
              </button>

              <button
                onClick={toggleTheme}
                aria-label="Toggle Light/Dark Mode"
                className="glass-circle-btn flex h-10 w-10 items-center justify-center rounded-full"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <button
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Profile Menu"
                className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border-2 border-white/75 text-xs font-semibold text-white shadow-sm transition active:scale-95"
                style={{
                  backgroundColor: user.avatar_color || "var(--accent)",
                }}
              >
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initials
                )}
              </button>
            </div>
          </header>

          {/* Main Shell: Payno Floating Vertical Left Rail (Desktop) + Content Canvas */}
          <div className="flex items-start gap-6">
            <aside className="sticky top-6 z-30 hidden shrink-0 flex-col items-center gap-4 md:flex">
              <nav
                aria-label="Primary Navigation"
                className="glass-dock flex flex-col items-center gap-1.5 rounded-full p-2"
              >
                {TABS.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => handleSelectTab(t.id)}
                      title={t.label}
                      aria-label={t.label}
                      className="group relative flex h-11 w-11 items-center justify-center rounded-full transition-all duration-150"
                      style={
                        active
                          ? {
                              backgroundColor: "var(--accent)",
                              color: "var(--accent-contrast)",
                              boxShadow: "0 8px 18px -6px rgba(34, 54, 97, 0.45)",
                            }
                          : { color: "var(--text-secondary)" }
                      }
                    >
                      {t.icon}
                      <span className="pointer-events-none absolute left-14 z-30 whitespace-nowrap rounded-full border border-[var(--nav-tooltip-border)] bg-[var(--nav-tooltip-bg)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                        {t.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </aside>

            {/* Main View Column */}
            <div className="min-w-0 flex-1">
              <main
                className="blur-transition-shell"
                data-blurring={tabBlurring ? "true" : "false"}
              >
                {displayedTab === "dashboard" && (
                  <DashboardTab
                    data={dashboardData}
                    habits={habitsData}
                    weeklyGoalKm={user.weekly_goal_km || 30}
                    loading={loadingDash}
                    rangeKey={dashRange}
                    runType={dashRunType}
                    onRangeChange={setDashRange}
                    onRunTypeChange={setDashRunType}
                    onOpenAccount={() => setAccountOpen(true)}
                    onNavigate={handleSelectTab}
                    onDeleteActivity={handleDeleteActivity}
                    onClearAllActivities={handleClearAllActivities}
                  />
                )}
                {displayedTab === "habits" && (
                  <HabitsTab data={habitsData} loading={loadingHabits} onUpdated={setHabitsData} />
                )}
                {displayedTab === "efficiency" && (
                  <EfficiencyTab
                    data={efficiencyData}
                    loading={loadingEff}
                    rangeKey={effRange}
                    onRangeChange={setEffRange}
                  />
                )}
                {displayedTab === "predictor" && (
                  <PredictorTab data={predictorData} loading={loadingPred} />
                )}
                {displayedTab === "plan" && (
                  <TrainingPlanTab
                    plan={planData}
                    coach={coachData}
                    loading={loadingPlan}
                    onPlanUpdated={setPlanData}
                    onCoachUpdated={setCoachData}
                  />
                )}
                {displayedTab === "journal" && (
                  <JournalTab data={journalData} loading={loadingJournal} onUpdated={setJournalData} />
                )}
              </main>
            </div>
          </div>
        </div>
      </div>

      {/* Viewport-Fixed Mobile Bottom Dock (rendered outside transformed wrapper so it ALWAYS stays fixed!) */}
      <nav
        aria-label="Mobile Navigation"
        className="glass-dock fixed inset-x-4 bottom-3 z-40 flex items-center justify-between rounded-full px-3 py-2 md:hidden"
      >
        <button
          onClick={() => handleSelectTab("dashboard")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition ${
            activeTab === "dashboard" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
          }`}
        >
          <Activity className="h-[18px] w-[18px]" />
          <span className="text-[10px] font-medium">Home</span>
        </button>

        <button
          onClick={() => handleSelectTab("habits")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition ${
            activeTab === "habits" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
          }`}
        >
          <CheckSquare className="h-[18px] w-[18px]" />
          <span className="text-[10px] font-medium">Habits</span>
        </button>

        <button
          onClick={() => handleSelectTab("efficiency")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition ${
            activeTab === "efficiency" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
          }`}
        >
          <Gauge className="h-[18px] w-[18px]" />
          <span className="text-[10px] font-medium">Econ</span>
        </button>

        <button
          onClick={() => handleSelectTab("plan")}
          aria-label="AI Coach and Training Plan"
          className="btn-accent mx-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-lg"
        >
          <Plus className="h-5 w-5 stroke-[2.4]" />
        </button>

        <button
          onClick={() => handleSelectTab("predictor")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition ${
            activeTab === "predictor" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
          }`}
        >
          <Compass className="h-[18px] w-[18px]" />
          <span className="text-[10px] font-medium">Race</span>
        </button>

        <button
          onClick={() => handleSelectTab("journal")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 transition ${
            activeTab === "journal" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
          }`}
        >
          <BookOpen className="h-[18px] w-[18px]" />
          <span className="text-[10px] font-medium">Log</span>
        </button>
      </nav>

      {/* Floating Overlay Warning / Status Banner (below top menu, overlaps interface with zero shift) */}
      {banner && (
        <div className="pointer-events-none fixed inset-x-0 top-[74px] z-[60] flex justify-center px-4">
          <div
            key={banner.text}
            className={`glass-surface max-w-sm rounded-2xl px-4 py-2.5 text-center text-xs font-medium shadow-xl ${
              banner.leaving ? "toast-fade-out" : "animate-toast-in"
            }`}
            style={
              banner.tone === "error"
                ? { borderColor: "var(--danger)", color: "var(--danger)" }
                : { color: "var(--text-primary)" }
            }
          >
            {banner.text}
          </div>
        </div>
      )}

      {/* Profile Menu Popover with Blurred Backdrop (overlay — ZERO layout shift!) */}
      {profileMenuOpen && (
        <>
          <div
            className="animate-modal-backdrop fixed inset-0 z-40 bg-[#101b33]/30 backdrop-blur-md"
            onClick={() => setProfileMenuOpen(false)}
          />
          <div className="glass-surface animate-modal-sheet fixed right-4 top-16 z-50 w-60 rounded-[22px] p-2.5 sm:right-6 lg:right-8">
            <div className="border-b border-[var(--hairline)] px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {user.name}
              </p>
              {user.bio && (
                <p className="truncate text-[11px] text-[var(--text-secondary)]">{user.bio}</p>
              )}
            </div>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                setProfileOpen(true);
              }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <UserIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Customize Profile</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                setAccountOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Data Sync</span>
            </button>
          </div>
        </>
      )}

      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={user}
        stravaStatus={stravaStatus}
        onDataRefreshed={refreshAll}
      />

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        onProfileSaved={(updated) => setUser(updated)}
      />
    </>
  );
}
