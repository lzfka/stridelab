import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckSquare,
  Compass,
  Footprints,
  Gauge,
  LogOut,
  Monitor,
  Plus,
  RefreshCw,
  Settings,
  User as UserIcon,
  WifiOff,
} from "lucide-react";
import { api, getCachedUser, getStoredToken, setCachedUser } from "./api";
import { AuthScreen } from "./components/AuthScreen";
import type { SettingsSection } from "./components/SettingsTab";
import type { ShareMilestonePayload } from "./components/ShareCardModal";
import { StrideLogo } from "./components/StrideLogo";
import { getNotificationPermission, showLocalNotification } from "./push";

const DashboardTab = lazy(() =>
  import("./components/DashboardTab").then((m) => ({ default: m.DashboardTab }))
);
const EfficiencyTab = lazy(() =>
  import("./components/EfficiencyTab").then((m) => ({ default: m.EfficiencyTab }))
);
const HabitsTab = lazy(() =>
  import("./components/HabitsTab").then((m) => ({ default: m.HabitsTab }))
);
const JournalTab = lazy(() =>
  import("./components/JournalTab").then((m) => ({ default: m.JournalTab }))
);
const PredictorTab = lazy(() =>
  import("./components/PredictorTab").then((m) => ({ default: m.PredictorTab }))
);
const TrainingPlanTab = lazy(() =>
  import("./components/TrainingPlanTab").then((m) => ({ default: m.TrainingPlanTab }))
);
const SettingsTab = lazy(() =>
  import("./components/SettingsTab").then((m) => ({ default: m.SettingsTab }))
);
const RunDetailDrawer = lazy(() =>
  import("./components/RunDetailDrawer").then((m) => ({ default: m.RunDetailDrawer }))
);
const ManualRunModal = lazy(() =>
  import("./components/ManualRunModal").then((m) => ({ default: m.ManualRunModal }))
);
const ShareCardModal = lazy(() =>
  import("./components/ShareCardModal").then((m) => ({ default: m.ShareCardModal }))
);
import type {
  ActivityDetail,
  CoachPayload,
  DashboardData,
  EfficiencyData,
  HabitsPayload,
  JournalPayload,
  NotificationSettingsPayload,
  PersonalBest,
  ProactiveCheckin,
  RaceCountdownData,
  RacePredictorData,
  ShoeItem,
  StravaStatus,
  TrainingPlanData,
  UserProfile,
} from "./types";

export type TabId =
  | "dashboard"
  | "habits"
  | "efficiency"
  | "predictor"
  | "plan"
  | "journal"
  | "settings";

const DEFAULT_RANGE_KEY = "stridelab_default_dash_range";

function getStoredDefaultRange(): string {
  const saved = localStorage.getItem(DEFAULT_RANGE_KEY);
  if (saved && ["30d", "90d", "180d", "365d", "all"].includes(saved)) {
    return saved;
  }
  return "30d";
}

const TABS: { id: TabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "Home", shortLabel: "Home", icon: <Activity className="h-[18px] w-[18px]" /> },
  { id: "habits", label: "Habits", shortLabel: "Habits", icon: <CheckSquare className="h-[18px] w-[18px]" /> },
  { id: "efficiency", label: "Economy", shortLabel: "Econ", icon: <Gauge className="h-[18px] w-[18px]" /> },
  { id: "predictor", label: "Predictor", shortLabel: "Race", icon: <Compass className="h-[18px] w-[18px]" /> },
  { id: "plan", label: "Coach & Plan", shortLabel: "Coach", icon: <CalendarCheck className="h-[18px] w-[18px]" /> },
  { id: "journal", label: "Journal", shortLabel: "Log", icon: <BookOpen className="h-[18px] w-[18px]" /> },
];

export default function App() {
  const initialToken = getStoredToken();
  const initialCachedUser = initialToken ? getCachedUser() : null;

  const [checkingSession, setCheckingSession] = useState<boolean>(
    Boolean(initialToken && !initialCachedUser)
  );
  const [user, setUser] = useState<UserProfile | null>(initialCachedUser);
  const [authBlurring, setAuthBlurring] = useState(false);
  const [stravaStatus, setStravaStatus] = useState<StravaStatus | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("profile");
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettingsPayload | null>(null);
  const [shoes, setShoes] = useState<ShoeItem[]>([]);
  const [coachCheckin, setCoachCheckin] = useState<ProactiveCheckin | null>(null);
  const [raceCountdown, setRaceCountdown] = useState<RaceCountdownData | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [manualRunOpen, setManualRunOpen] = useState(false);
  const [sharePayload, setSharePayload] = useState<ShareMilestonePayload | null>(null);
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [displayedTab, setDisplayedTab] = useState<TabId>("dashboard");
  const [tabBlurring, setTabBlurring] = useState(false);
  const blurTimerRef = useRef<number | null>(null);
  const authTimerRef = useRef<number | null>(null);
  const lastMainTabRef = useRef<TabId>("dashboard");

  const [defaultDashRange, setDefaultDashRange] = useState<string>(() => getStoredDefaultRange());
  const [dashRange, setDashRange] = useState<string>(() => getStoredDefaultRange());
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
  const [banner, setBanner] = useState<{
    text: string;
    tone: "info" | "error";
    leaving: boolean;
  } | null>(null);

  const showBanner = (text: string, tone: "info" | "error") =>
    setBanner({ text, tone, leaving: false });

  const handleSelectTab = (next: TabId) => {
    if (next !== "settings") {
      lastMainTabRef.current = next;
    }
    if (next === activeTab) return;
    setActiveTab(next);
    if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    setTabBlurring(true);
    blurTimerRef.current = window.setTimeout(() => {
      setDisplayedTab(next);
      setTabBlurring(false);
    }, 90);
  };

  const openSettings = (section: SettingsSection = "profile") => {
    setSettingsSection(section);
    handleSelectTab("settings");
  };

  const handleDefaultDashRangeChange = (nextRange: string) => {
    localStorage.setItem(DEFAULT_RANGE_KEY, nextRange);
    setDefaultDashRange(nextRange);
    setDashRange(nextRange);
  };

  const handleAuthenticated = (nextUser: UserProfile) => {
    if (authTimerRef.current) window.clearTimeout(authTimerRef.current);
    setAuthBlurring(true);
    authTimerRef.current = window.setTimeout(() => {
      setUser(nextUser);
      setDashRange(getStoredDefaultRange());
      setDashRunType("all");
      setActiveTab("dashboard");
      setDisplayedTab("dashboard");
      setAuthBlurring(false);
    }, 260);
  };

  // Disable scrolling on mobile during loading and sign-in screens
  useEffect(() => {
    const locked = checkingSession || !user;
    document.documentElement.classList.toggle("mobile-scroll-lock", locked);
    document.body.classList.toggle("mobile-scroll-lock", locked);
    return () => {
      document.documentElement.classList.remove("mobile-scroll-lock");
      document.body.classList.remove("mobile-scroll-lock");
    };
  }, [checkingSession, user]);

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stravaParam = params.get("strava");
    const tabParam = params.get("tab") as TabId | null;
    if (
      tabParam &&
      ["dashboard", "habits", "efficiency", "predictor", "plan", "journal", "settings"].includes(
        tabParam
      )
    ) {
      setActiveTab(tabParam);
      setDisplayedTab(tabParam);
      window.history.replaceState({}, "", "/");
    }
    if (stravaParam === "connected") {
      showBanner("Strava connected and synced.", "info");
      window.history.replaceState({}, "", "/");
    } else if (stravaParam === "error") {
      showBanner("Strava connection failed.", "error");
      window.history.replaceState({}, "", "/");
    }

    const token = getStoredToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }

    api
      .me()
      .then((res) => {
        setUser(res.user);
        setCachedUser(res.user);
        setStravaStatus(res.strava);
      })
      .catch(() => {
        // Keep cached user if strictly offline; otherwise clear expired session
        if (navigator.onLine) {
          api.logout();
          setUser(null);
        }
      })
      .finally(() => setCheckingSession(false));
  }, []);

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
      const [status, hab, pred, plan, coach, jour, notif, shoeRes, chk, raceCd] = await Promise.all([
        api.stravaStatus(),
        api.habitsList(),
        api.predictions(),
        api.trainingPlan(),
        api.coachHistory(),
        api.journalList(),
        api.notificationsSettings().catch(() => null),
        api.shoesList().catch(() => ({ shoes: [] })),
        api.coachCheckin().catch(() => null),
        api.raceCountdown().catch(() => null),
      ]);
      setStravaStatus(status);
      setHabitsData(hab);
      setPredictorData(pred);
      setPlanData(plan);
      setCoachData(coach);
      setJournalData(jour);
      if (notif) setNotificationSettings(notif);
      setShoes(shoeRes.shoes || []);
      if (chk) setCoachCheckin(chk);
      if (raceCd) setRaceCountdown(raceCd);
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

  // Foreground daily agenda reminder fallback when app is open
  useEffect(() => {
    if (!user || !notificationSettings?.prefs.enabled) return;
    if (getNotificationPermission() !== "granted") return;

    const checkAndNotify = async () => {
      const nowMy = new Date(Date.now() + 8 * 3600 * 1000);
      const todayIso = nowMy.toISOString().slice(0, 10);
      const hhmm = nowMy.toISOString().slice(11, 16);
      if (hhmm < notificationSettings.prefs.reminder_time) return;
      if (notificationSettings.prefs.last_sent_date === todayIso) return;

      const localKey = `stridelab_reminded_${user.id}_${todayIso}`;
      if (localStorage.getItem(localKey)) return;

      try {
        const fresh = await api.notificationsSettings();
        setNotificationSettings(fresh);
        if (!fresh.prefs.enabled || fresh.prefs.last_sent_date === todayIso) return;
        const shown = await showLocalNotification(fresh.agenda.notification);
        if (shown) localStorage.setItem(localKey, "1");
      } catch {
        // ignore transient network failures
      }
    };

    checkAndNotify();
    const timer = window.setInterval(checkAndNotify, 30_000);
    return () => window.clearInterval(timer);
  }, [user, notificationSettings?.prefs.enabled, notificationSettings?.prefs.reminder_time, notificationSettings?.prefs.last_sent_date]);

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

  const handleLoggedOut = () => {
    if (authTimerRef.current) window.clearTimeout(authTimerRef.current);
    setAuthBlurring(true);
    authTimerRef.current = window.setTimeout(() => {
      setUser(null);
      setStravaStatus(null);
      setNotificationSettings(null);
      setShoes([]);
      setCoachCheckin(null);
      setRaceCountdown(null);
      setSelectedRunId(null);
      setManualRunOpen(false);
      setSharePayload(null);
      setDashRange(getStoredDefaultRange());
      setDashRunType("all");
      setDashboardData(null);
      setHabitsData(null);
      setEfficiencyData(null);
      setPredictorData(null);
      setPlanData(null);
      setCoachData(null);
      setJournalData(null);
      setAuthBlurring(false);
    }, 260);
  };

  if (checkingSession) {
    return (
      <div className="fixed inset-0 flex h-[100dvh] items-center justify-center overflow-hidden overscroll-none">
        <div className="canvas-backdrop" />
        <div
          aria-label="Loading StrideLab"
          className="relative z-10 h-7 w-7 animate-spin rounded-full border-2 border-[var(--glass-border-hover)] border-t-[var(--accent)]"
        />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen exiting={authBlurring} onAuthenticated={handleAuthenticated} />;
  }

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleSharePb = (pb: PersonalBest | null) => {
    if (pb) {
      setSharePayload({
        kind: "pb",
        kicker: `${pb.label} Personal Best`,
        headline: pb.time_fmt,
        subheadline: `${pb.pace_fmt}/km · ${pb.run_name}`,
        stats: [
          { label: "Distance", value: `${pb.distance_km} km` },
          { label: "Avg Pace", value: `${pb.pace_fmt}/km` },
          { label: "Date", value: pb.run_date },
          { label: "Streak", value: `${dashboardData?.summary.weekly_streak ?? 0} wks` },
        ],
        athleteName: user.name,
      });
      return;
    }
    handleShareSummary();
  };

  const handleShareSummary = () => {
    if (!dashboardData) return;
    const s = dashboardData.summary;
    const rangeLabel =
      dashRange === "30d"
        ? "Last 30 Days"
        : dashRange === "90d"
        ? "Last 90 Days"
        : dashRange === "180d"
        ? "Last 6 Months"
        : dashRange === "365d"
        ? "Last 1 Year"
        : "All-Time";
    setSharePayload({
      kind: "summary",
      kicker: rangeLabel,
      headline: `${s.total_distance_km.toFixed(1)} km`,
      subheadline: `${s.total_runs} runs · ${s.weekly_streak}-week streak`,
      stats: [
        { label: "Avg Pace", value: `${s.avg_pace_fmt}/km` },
        { label: "Moving Time", value: `${s.total_time_hours} hrs` },
        { label: "Elevation", value: `+${Math.round(s.total_elevation_m)} m` },
        { label: "Longest Run", value: `${s.longest_run_km.toFixed(1)} km` },
      ],
      athleteName: user.name,
    });
  };

  const handleShareRun = (detail: ActivityDetail) => {
    setSharePayload({
      kind: "run",
      kicker: detail.run_type.replace("_", " "),
      headline: `${detail.distance_km.toFixed(2)} km`,
      subheadline: `${detail.name} · ${detail.run_date}`,
      stats: [
        { label: "Avg Pace", value: `${detail.pace_fmt}/km` },
        { label: "Moving Time", value: detail.duration_fmt },
        { label: "Avg HR", value: detail.avg_hr ? `${Math.round(detail.avg_hr)} bpm` : "—" },
        { label: "Elevation", value: `+${Math.round(detail.elevation_m)} m` },
      ],
      athleteName: user.name,
    });
  };

  const handleCheckinAction = (chk: ProactiveCheckin) => {
    if (chk.action_type === "open_shoes") {
      openSettings("shoes");
      return;
    }
    if (chk.coach_prompt) {
      setPendingCoachPrompt(chk.coach_prompt);
      handleSelectTab("plan");
    }
  };

  const handleToggleRaceChecklist = async (raceKey: string, itemKey: string) => {
    const updated = await api.raceCountdownToggle(raceKey, itemKey);
    setRaceCountdown(updated);
  };

  return (
    <>
      <div className="canvas-backdrop" />

      <div
        className={`${
          authBlurring ? "animate-slide-up-exit" : "animate-slide-up"
        } relative z-10 min-h-screen ${
          activeTab === "settings" ? "pb-10" : "pb-28 md:pb-12"
        }`}
      >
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
                  {user.is_demo && (
                    <span className="ml-2 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      Demo
                    </span>
                  )}
                </h1>
              </div>
            </div>

            {/* Right Circular Frosted Action Buttons */}
            <div className="relative flex items-center gap-2">
              {isOffline && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    backgroundColor: "var(--warning-soft)",
                    color: "var(--warning)",
                  }}
                >
                  <WifiOff className="h-3 w-3" />
                  <span>Offline</span>
                </span>
              )}
              <button
                onClick={() => openSettings(settingsSection)}
                aria-label="Settings"
                title="Settings"
                className="glass-circle-btn relative flex h-10 w-10 items-center justify-center rounded-full"
                style={
                  activeTab === "settings"
                    ? {
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-contrast)",
                        borderColor: "transparent",
                      }
                    : undefined
                }
              >
                <Settings className="h-4 w-4" />
                {notificationSettings?.prefs.enabled && activeTab !== "settings" && (
                  <span
                    className="absolute right-2 top-2 h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--positive)" }}
                  />
                )}
              </button>

              <button
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Account Menu"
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
                <div className="my-0.5 h-px w-6 bg-[var(--hairline)]" />
                <button
                  onClick={() => openSettings(settingsSection)}
                  title="Settings"
                  aria-label="Settings"
                  className="group relative flex h-11 w-11 items-center justify-center rounded-full transition-all duration-150"
                  style={
                    activeTab === "settings"
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-contrast)",
                          boxShadow: "0 8px 18px -6px rgba(34, 54, 97, 0.45)",
                        }
                      : { color: "var(--text-secondary)" }
                  }
                >
                  <Settings className="h-[18px] w-[18px]" />
                  <span className="pointer-events-none absolute left-14 z-30 whitespace-nowrap rounded-full border border-[var(--nav-tooltip-border)] bg-[var(--nav-tooltip-bg)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                    Settings
                  </span>
                </button>
              </nav>
            </aside>

            {/* Main View Column */}
            <div className="min-w-0 flex-1">
              <main
                className="blur-transition-shell"
                data-blurring={tabBlurring ? "true" : "false"}
              >
                <Suspense
                  fallback={
                    <div className="space-y-4">
                      <div className="glass-surface h-44 animate-pulse rounded-[24px]" />
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="glass-surface h-56 animate-pulse rounded-[24px]" />
                        <div className="glass-surface h-56 animate-pulse rounded-[24px]" />
                      </div>
                    </div>
                  }
                >
                  {displayedTab === "dashboard" && (
                  <DashboardTab
                    data={dashboardData}
                    habits={habitsData}
                    checkin={coachCheckin}
                    raceCountdown={raceCountdown}
                    weeklyGoalKm={user.weekly_goal_km || 30}
                    loading={loadingDash}
                    rangeKey={dashRange}
                    runType={dashRunType}
                    onRangeChange={setDashRange}
                    onRunTypeChange={setDashRunType}
                    onOpenAccount={() => openSettings("sync")}
                    onOpenManualRun={() => setManualRunOpen(true)}
                    onSelectRun={(id) => setSelectedRunId(id)}
                    onSharePb={handleSharePb}
                    onShareSummary={handleShareSummary}
                    onCheckinAction={handleCheckinAction}
                    onToggleRaceChecklist={handleToggleRaceChecklist}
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
                    pendingCoachPrompt={pendingCoachPrompt}
                    onPendingPromptConsumed={() => setPendingCoachPrompt(null)}
                    onPlanUpdated={(nextPlan) => {
                      setPlanData(nextPlan);
                      api.raceCountdown().then(setRaceCountdown).catch(() => {});
                    }}
                    onCoachUpdated={setCoachData}
                  />
                )}
                {displayedTab === "journal" && (
                  <JournalTab
                    data={journalData}
                    loading={loadingJournal}
                    onUpdated={(nextJournal) => {
                      setJournalData(nextJournal);
                      api.coachCheckin().then(setCoachCheckin).catch(() => {});
                    }}
                  />
                )}
                {displayedTab === "settings" && (
                  <SettingsTab
                    user={user}
                    stravaStatus={stravaStatus}
                    notificationSettings={notificationSettings}
                    shoes={shoes}
                    activeSection={settingsSection}
                    defaultDashRange={defaultDashRange}
                    onSectionChange={setSettingsSection}
                    onProfileSaved={(updated) => {
                      setUser(updated);
                      setCachedUser(updated);
                    }}
                    onNotificationSettingsUpdated={setNotificationSettings}
                    onShoesUpdated={(nextShoes) => {
                      setShoes(nextShoes);
                      api.coachCheckin().then(setCoachCheckin).catch(() => {});
                    }}
                    onDefaultDashRangeChange={handleDefaultDashRangeChange}
                    onDataRefreshed={refreshAll}
                    onBack={() => handleSelectTab(lastMainTabRef.current || "dashboard")}
                    onSignOut={() => {
                      api.logout();
                      handleLoggedOut();
                    }}
                  />
                )}
                </Suspense>
              </main>
            </div>
          </div>
        </div>
      </div>

      {/* Viewport-Fixed Mobile Bottom Dock — 5 balanced items with centered Plus (hidden in Settings) */}
      {activeTab !== "settings" && (
        <nav
          aria-label="Mobile Navigation"
          className="glass-dock fixed inset-x-4 bottom-3 z-40 grid grid-cols-5 items-center rounded-full px-2 py-2 md:hidden"
        >
          <button
            onClick={() => handleSelectTab("dashboard")}
            className={`flex flex-col items-center gap-0.5 py-1 transition ${
              activeTab === "dashboard" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
            }`}
          >
            <Activity className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium">Home</span>
          </button>

          <button
            onClick={() => handleSelectTab("habits")}
            className={`flex flex-col items-center gap-0.5 py-1 transition ${
              activeTab === "habits" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
            }`}
          >
            <CheckSquare className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium">Habits</span>
          </button>

          <div className="flex justify-center">
            <button
              onClick={() => handleSelectTab("plan")}
              aria-label="AI Coach and Training Plan"
              className="btn-accent flex h-12 w-12 items-center justify-center rounded-full shadow-lg"
            >
              <Plus className="h-5 w-5 stroke-[2.4]" />
            </button>
          </div>

          <button
            onClick={() => handleSelectTab("predictor")}
            className={`flex flex-col items-center gap-0.5 py-1 transition ${
              activeTab === "predictor" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
            }`}
          >
            <Compass className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium">Race</span>
          </button>

          <button
            onClick={() => handleSelectTab("journal")}
            className={`flex flex-col items-center gap-0.5 py-1 transition ${
              activeTab === "journal" ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
            }`}
          >
            <BookOpen className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium">Log</span>
          </button>
        </nav>
      )}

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
              <p className="truncate text-[11px] text-[var(--text-secondary)]">{user.email}</p>
            </div>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                handleSelectTab("efficiency");
              }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)] md:hidden"
            >
              <Gauge className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Running Economy</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                openSettings("profile");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)] md:mt-1"
            >
              <UserIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Profile Customization</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                openSettings("notifications");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <Bell className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Notifications</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                openSettings("display");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <Monitor className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Display Settings</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                openSettings("shoes");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <Footprints className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Running Shoes</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                openSettings("sync");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--pill-active-bg)]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Data Sync</span>
            </button>
            <button
              onClick={() => {
                setProfileMenuOpen(false);
                api.logout();
                handleLoggedOut();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition hover:bg-[var(--danger-soft)]"
              style={{ color: "var(--danger)" }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </>
      )}

      <Suspense fallback={null}>
        {selectedRunId !== null && (
          <RunDetailDrawer
            stravaId={selectedRunId}
            shoes={shoes}
            onClose={() => setSelectedRunId(null)}
            onShoesUpdated={(nextShoes) => {
              setShoes(nextShoes);
              api.coachCheckin().then(setCoachCheckin).catch(() => {});
            }}
            onLogJournal={() => handleSelectTab("journal")}
            onShareRun={(detail) => {
              setSelectedRunId(null);
              handleShareRun(detail);
            }}
          />
        )}

        {manualRunOpen && (
          <ManualRunModal
            open={manualRunOpen}
            shoes={shoes}
            onClose={() => setManualRunOpen(false)}
            onCreated={async () => {
              showBanner("Manual run logged!", "info");
              await refreshAll();
            }}
          />
        )}

        {sharePayload && (
          <ShareCardModal payload={sharePayload} onClose={() => setSharePayload(null)} />
        )}
      </Suspense>
    </>
  );
}
