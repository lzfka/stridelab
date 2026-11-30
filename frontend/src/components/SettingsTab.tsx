import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckSquare,
  Clock,
  Dumbbell,
  ExternalLink,
  Footprints,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Send,
  Star,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
} from "lucide-react";
import { api } from "../api";
import {
  getNotificationPermission,
  isIosNonStandalone,
  requestBrowserNotificationPermission,
  showLocalNotification,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
  type PushPermissionState,
} from "../push";
import { useTheme } from "../ThemeContext";
import type {
  NotificationSettingsPayload,
  ShoeItem,
  StravaStatus,
  UserProfile,
} from "../types";
import { GlassCard } from "./GlassCard";

export type SettingsSection = "profile" | "notifications" | "display" | "shoes" | "sync";

interface SettingsTabProps {
  user: UserProfile;
  stravaStatus: StravaStatus | null;
  notificationSettings: NotificationSettingsPayload | null;
  shoes: ShoeItem[];
  activeSection: SettingsSection;
  defaultDashRange: string;
  onSectionChange: (section: SettingsSection) => void;
  onProfileSaved: (user: UserProfile) => void;
  onNotificationSettingsUpdated: (next: NotificationSettingsPayload) => void;
  onShoesUpdated: (shoes: ShoeItem[]) => void;
  onDefaultDashRangeChange: (rangeKey: string) => void;
  onDataRefreshed: () => Promise<void>;
  onBack: () => void;
  onSignOut: () => void;
}

const AVATAR_COLORS = [
  "#223661",
  "#405881",
  "#1e4d4f",
  "#2d5a3c",
  "#4c3b6e",
  "#7c4a2d",
];

const TIME_PRESETS = [
  { label: "6:00 AM", value: "06:00" },
  { label: "7:00 AM", value: "07:00" },
  { label: "5:30 PM", value: "17:30" },
  { label: "8:00 PM", value: "20:00" },
];

const DASH_RANGES = [
  { key: "30d", label: "30 Days" },
  { key: "90d", label: "90 Days" },
  { key: "180d", label: "6 Months" },
  { key: "365d", label: "1 Year" },
  { key: "all", label: "All Time" },
];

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

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image format."));
      img.onload = () => {
        const size = 240;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable."));
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  user,
  stravaStatus,
  notificationSettings,
  shoes,
  activeSection,
  defaultDashRange,
  onSectionChange,
  onProfileSaved,
  onNotificationSettingsUpdated,
  onShoesUpdated,
  onDefaultDashRangeChange,
  onDataRefreshed,
  onBack,
  onSignOut,
}) => {
  const { theme, setTheme } = useTheme();

  // Toast state
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err"; leaving: boolean } | null>(
    null
  );

  // Profile state
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio || "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url || "");
  const [avatarColor, setAvatarColor] = useState(user.avatar_color || "#223661");
  const [weeklyGoalKm, setWeeklyGoalKm] = useState(String(user.weekly_goal_km || 30));
  const [savingProfile, setSavingProfile] = useState(false);

  // Notification state
  const [notifEnabled, setNotifEnabled] = useState(
    notificationSettings?.prefs.enabled ?? false
  );
  const [reminderTime, setReminderTime] = useState(
    notificationSettings?.prefs.reminder_time || "07:00"
  );
  const [includeWorkout, setIncludeWorkout] = useState(
    notificationSettings?.prefs.include_workout ?? true
  );
  const [includeStrength, setIncludeStrength] = useState(
    notificationSettings?.prefs.include_strength ?? true
  );
  const [includeHabits, setIncludeHabits] = useState(
    notificationSettings?.prefs.include_habits ?? true
  );
  const [permission, setPermission] = useState<PushPermissionState>(getNotificationPermission());
  const [savingNotif, setSavingNotif] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);

  // Data Sync state
  const [tier, setTier] = useState<SyncTier>("without_strava_sub");
  const [freeApp, setFreeApp] = useState<FreeAppId>("zepp");
  const [stravaClientId, setStravaClientId] = useState(stravaStatus?.client_id || "");
  const [stravaClientSecret, setStravaClientSecret] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);

  // Shoes state
  const [shoeName, setShoeName] = useState("");
  const [shoeBrand, setShoeBrand] = useState("");
  const [shoeMaxKm, setShoeMaxKm] = useState("700");
  const [shoeInitKm, setShoeInitKm] = useState("0");
  const [shoeBusy, setShoeBusy] = useState(false);

  const showToast = (text: string, tone: "ok" | "err") =>
    setToast({ text, tone, leaving: false });

  useEffect(() => {
    if (!toast || toast.leaving) return;
    const t1 = window.setTimeout(
      () => setToast((cur) => (cur ? { ...cur, leaving: true } : null)),
      3600
    );
    const t2 = window.setTimeout(() => setToast(null), 3950);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [toast]);

  useEffect(() => {
    setName(user.name);
    setBio(user.bio || "");
    setAvatarUrl(user.avatar_url || "");
    setAvatarColor(user.avatar_color || "#223661");
    setWeeklyGoalKm(String(user.weekly_goal_km || 30));
  }, [user]);

  useEffect(() => {
    if (stravaStatus?.client_id) {
      setStravaClientId(stravaStatus.client_id);
    }
  }, [stravaStatus?.client_id]);

  useEffect(() => {
    if (activeSection !== "notifications") return;
    setPermission(getNotificationPermission());
    api
      .notificationsSettings()
      .then((fresh) => {
        onNotificationSettingsUpdated(fresh);
        setNotifEnabled(fresh.prefs.enabled);
        setReminderTime(fresh.prefs.reminder_time);
        setIncludeWorkout(fresh.prefs.include_workout);
        setIncludeStrength(fresh.prefs.include_strength);
        setIncludeHabits(fresh.prefs.include_habits);
      })
      .catch(() => {
        if (notificationSettings) {
          setNotifEnabled(notificationSettings.prefs.enabled);
          setReminderTime(notificationSettings.prefs.reminder_time);
          setIncludeWorkout(notificationSettings.prefs.include_workout);
          setIncludeStrength(notificationSettings.prefs.include_strength);
          setIncludeHabits(notificationSettings.prefs.include_habits);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection]);

  const initials = (name.trim() || user.name)
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const activeGuide = WATCH_APP_GUIDES.find((g) => g.id === freeApp) || WATCH_APP_GUIDES[0];
  const iosNeedsInstall = isIosNonStandalone();
  const agenda = notificationSettings?.agenda;

  // Profile handlers
  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not process image", "err");
    } finally {
      e.target.value = "";
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        name: name.trim(),
        bio: bio.trim(),
        avatar_url: avatarUrl,
        avatar_color: avatarColor,
        weekly_goal_km: Math.max(5, Math.min(250, Number(weeklyGoalKm) || 30)),
      });
      onProfileSaved(res.user);
      showToast("Profile saved.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save profile", "err");
    } finally {
      setSavingProfile(false);
    }
  };

  // Notification handlers
  const handleToggleNotifEnabled = async () => {
    const next = !notifEnabled;
    if (next) {
      const perm = await requestBrowserNotificationPermission();
      setPermission(perm);
      if (perm === "unsupported") {
        showToast("This browser does not support push notifications.", "err");
        return;
      }
      if (perm !== "granted") {
        showToast("Notifications are blocked — allow them in your browser settings.", "err");
        return;
      }
    }
    setNotifEnabled(next);
  };

  const handleSaveNotifications = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotif(true);
    try {
      let vapidKey = notificationSettings?.vapid_public_key || null;

      if (notifEnabled) {
        const perm = await requestBrowserNotificationPermission();
        setPermission(perm);
        if (perm !== "granted") {
          showToast("Allow browser notifications to enable daily reminders.", "err");
          setSavingNotif(false);
          return;
        }
        if (!vapidKey) {
          const fresh = await api.notificationsSettings();
          vapidKey = fresh.vapid_public_key;
        }
        const sub = await subscribeBrowserPush(vapidKey);
        if (sub) {
          await api.notificationsSubscribe({
            ...sub,
            user_agent: navigator.userAgent,
          });
        }
      } else {
        const oldEndpoint = await unsubscribeBrowserPush();
        if (oldEndpoint) {
          await api.notificationsUnsubscribe(oldEndpoint).catch(() => {});
        }
      }

      const updated = await api.notificationsUpdateSettings({
        enabled: notifEnabled,
        reminder_time: reminderTime,
        include_workout: includeWorkout,
        include_strength: includeStrength,
        include_habits: includeHabits,
      });
      onNotificationSettingsUpdated(updated);
      showToast(
        notifEnabled
          ? `Daily reminder saved for ${reminderTime} (UTC+8).`
          : "Daily reminders paused.",
        "ok"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save reminder settings.", "err");
    } finally {
      setSavingNotif(false);
    }
  };

  const handleSendTestNotif = async () => {
    setTestingNotif(true);
    try {
      const perm = await requestBrowserNotificationPermission();
      setPermission(perm);
      if (perm !== "granted") {
        showToast("Allow notifications in your browser to receive the test alert.", "err");
        return;
      }

      let vapidKey = notificationSettings?.vapid_public_key || null;
      if (!vapidKey) {
        const fresh = await api.notificationsSettings();
        onNotificationSettingsUpdated(fresh);
        vapidKey = fresh.vapid_public_key;
      }
      const sub = await subscribeBrowserPush(vapidKey);
      if (sub) {
        await api.notificationsSubscribe({
          ...sub,
          user_agent: navigator.userAgent,
        });
      }

      const res = await api.notificationsTest();
      if (res.sent > 0) {
        showToast("Push notification sent with today's agenda!", "ok");
      } else {
        const shown = await showLocalNotification(res.agenda.notification);
        if (shown) {
          showToast("Today's agenda notification delivered!", "ok");
        } else {
          showToast("Could not display browser notification.", "err");
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Test notification failed.", "err");
    } finally {
      setTestingNotif(false);
    }
  };

  // Data Sync handlers
  const handleSaveAndConnectStrava = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncBusy(true);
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
      showToast(err instanceof Error ? err.message : "Strava connection failed.", "err");
      setSyncBusy(false);
    }
  };

  const handleSyncStrava = async () => {
    setSyncBusy(true);
    try {
      const res = await api.stravaSync();
      showToast(`Synced ${res.synced_runs} runs.`, "ok");
      await onDataRefreshed();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Strava sync failed.", "err");
    } finally {
      setSyncBusy(false);
    }
  };

  const handleFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setSyncBusy(true);
    try {
      const res = await api.importActivityFiles(files, freeApp);
      if (res.imported_runs === 0) {
        showToast("No running workouts found in uploaded file(s).", "err");
      } else {
        showToast(
          `Imported ${res.imported_runs} run${res.imported_runs === 1 ? "" : "s"} from ${activeGuide.name}.`,
          "ok"
        );
        await onDataRefreshed();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "File import failed.", "err");
    } finally {
      setSyncBusy(false);
      e.target.value = "";
    }
  };

  const handleAddShoe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shoeName.trim()) return;
    setShoeBusy(true);
    try {
      const res = await api.shoesCreate({
        name: shoeName.trim(),
        brand: shoeBrand.trim(),
        max_km: Number(shoeMaxKm) || 700,
        initial_km: Number(shoeInitKm) || 0,
        is_default: shoes.filter((s) => !s.retired).length === 0,
      });
      onShoesUpdated(res.shoes);
      setShoeName("");
      setShoeBrand("");
      setShoeInitKm("0");
      showToast("Running shoe added.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add shoe.", "err");
    } finally {
      setShoeBusy(false);
    }
  };

  const handleSetDefaultShoe = async (shoeId: number) => {
    setShoeBusy(true);
    try {
      const res = await api.shoesUpdate(shoeId, { is_default: true, retired: false });
      onShoesUpdated(res.shoes);
      showToast("Default shoe updated.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update shoe.", "err");
    } finally {
      setShoeBusy(false);
    }
  };

  const handleToggleRetireShoe = async (shoe: ShoeItem) => {
    setShoeBusy(true);
    try {
      const res = await api.shoesUpdate(shoe.id, { retired: !shoe.retired });
      onShoesUpdated(res.shoes);
      showToast(shoe.retired ? "Shoe reactivated." : "Shoe retired.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update shoe.", "err");
    } finally {
      setShoeBusy(false);
    }
  };

  const handleDeleteShoe = async (shoeId: number) => {
    setShoeBusy(true);
    try {
      const res = await api.shoesDelete(shoeId);
      onShoesUpdated(res.shoes);
      showToast("Shoe removed.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not remove shoe.", "err");
    } finally {
      setShoeBusy(false);
    }
  };

  const NAV_ITEMS: {
    id: SettingsSection;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    badge?: string;
    badgeTone?: "positive" | "accent";
  }[] = [
    {
      id: "profile",
      label: "Profile",
      subtitle: "Avatar, bio & weekly goal",
      icon: <UserIcon className="h-4 w-4" />,
    },
    {
      id: "notifications",
      label: "Notifications",
      subtitle: "Today's agenda reminders",
      icon: <Bell className="h-4 w-4" />,
      badge: notificationSettings?.prefs.enabled ? "On" : undefined,
      badgeTone: "positive",
    },
    {
      id: "display",
      label: "Display",
      subtitle: "Theme & default view",
      icon: <Monitor className="h-4 w-4" />,
      badge: theme === "dark" ? "Dark" : "Light",
      badgeTone: "accent",
    },
    {
      id: "shoes",
      label: "Shoes",
      subtitle: "Mileage & midsole wear",
      icon: <Footprints className="h-4 w-4" />,
      badge: shoes.filter((s) => !s.retired).length
        ? `${shoes.filter((s) => !s.retired).length}`
        : undefined,
      badgeTone: "accent",
    },
    {
      id: "sync",
      label: "Data Sync",
      subtitle: "Strava & watch imports",
      icon: <RefreshCw className="h-4 w-4" />,
      badge: stravaStatus?.connected ? "Connected" : undefined,
      badgeTone: "positive",
    },
  ];

  return (
    <div className="space-y-6">
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-[74px] z-[70] flex justify-center px-4">
          <div
            className={`glass-surface max-w-sm rounded-2xl px-4 py-2.5 text-xs font-medium shadow-xl ${
              toast.leaving ? "toast-fade-out" : "animate-toast-in"
            }`}
            style={
              toast.tone === "err"
                ? { borderColor: "var(--danger)", color: "var(--danger)" }
                : { borderColor: "var(--positive)", color: "var(--positive)" }
            }
          >
            <div className="flex items-center gap-2">
              {toast.tone === "ok" && <Check className="h-3.5 w-3.5 shrink-0" />}
              <span>{toast.text}</span>
            </div>
          </div>
        </div>
      )}

      {/* Header with Back Button */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          title="Back"
          className="glass-circle-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Settings
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Customize your profile, daily reminders, display preferences, and activity sync
          </p>
        </div>
      </div>

      {/* Mobile Compact 5-Section Switcher */}
      <div
        className="grid grid-cols-5 gap-1 rounded-2xl p-1 lg:hidden"
        style={{
          backgroundColor: "var(--glass-bg-subtle)",
          border: "1px solid var(--glass-border)",
        }}
      >
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSectionChange(item.id)}
              className={`flex flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-medium transition ${
                active
                  ? "glass-pill-active text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <span className={active ? "text-[var(--accent)]" : ""}>{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Desktop Settings Sidebar */}
        <div className="hidden space-y-4 lg:col-span-4 lg:block">
          <GlassCard className="p-4">
            {/* Compact User Summary */}
            <div className="flex items-center gap-3 border-b border-[var(--hairline)] pb-4">
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="h-12 w-12 shrink-0 rounded-full border-2 border-white/75 object-cover shadow-sm"
                />
              ) : (
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-white/75 text-sm font-semibold text-white shadow-sm"
                  style={{ backgroundColor: user.avatar_color || "var(--accent)" }}
                >
                  {initials || "R"}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {user.name}
                  {user.is_demo && (
                    <span className="ml-1.5 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      Demo
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-[var(--text-secondary)]">{user.email}</p>
              </div>
            </div>

            {/* Section Links */}
            <div className="mt-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSectionChange(item.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition ${
                      active
                        ? "glass-pill-active text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--glass-bg-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                          active
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--glass-bg-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">{item.subtitle}</p>
                      </div>
                    </div>
                    {item.badge && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={
                          item.badgeTone === "positive"
                            ? {
                                backgroundColor: "var(--positive-soft)",
                                color: "var(--positive)",
                              }
                            : {
                                backgroundColor: "var(--accent-soft)",
                                color: "var(--accent)",
                              }
                        }
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </GlassCard>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8">
          {/* 1. PROFILE CUSTOMIZATION */}
          {activeSection === "profile" && (
            <GlassCard key="sec-profile" className="animate-view-enter">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Profile Customization
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Personalize your avatar, runner bio, and weekly mileage target
              </p>

              <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="relative">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={name}
                        className="h-16 w-16 rounded-full border-2 border-white/80 object-cover shadow-md"
                      />
                    ) : (
                      <div
                        className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/80 text-lg font-semibold text-white shadow-md"
                        style={{ backgroundColor: avatarColor }}
                      >
                        {initials || "R"}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <label className="btn-subtle inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium">
                        <Camera className="h-3.5 w-3.5" />
                        <span>Upload Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoPick}
                          className="hidden"
                        />
                      </label>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl("")}
                          className="btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs"
                          style={{ color: "var(--danger)" }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {AVATAR_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            setAvatarColor(hex);
                            setAvatarUrl("");
                          }}
                          aria-label={`Color ${hex}`}
                          className="h-6 w-6 rounded-full transition active:scale-90"
                          style={{
                            backgroundColor: hex,
                            outline:
                              !avatarUrl && avatarColor === hex
                                ? "2px solid var(--text-primary)"
                                : "none",
                            outlineOffset: "2px",
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="apple-input w-full rounded-full px-4 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Weekly Distance Goal (km)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={250}
                      step={1}
                      value={weeklyGoalKm}
                      onChange={(e) => setWeeklyGoalKm(e.target.value)}
                      className="apple-input w-full rounded-full px-4 py-2.5 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Runner Bio / Goal Tagline
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="e.g., Building aerobic base · UTP Malaysia"
                    className="apple-input w-full rounded-full px-4 py-2.5 text-sm"
                  />
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="btn-accent w-full rounded-full py-3 text-sm disabled:opacity-50 sm:w-auto sm:px-8"
                  >
                    {savingProfile ? "Saving..." : "Save Profile"}
                  </button>
                </div>
              </form>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-5">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Account Session</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Signed in as {user.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition sm:w-auto"
                  style={{
                    backgroundColor: "var(--danger-soft)",
                    color: "var(--danger)",
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </GlassCard>
          )}

          {/* 2. NOTIFICATIONS */}
          {activeSection === "notifications" && (
            <GlassCard key="sec-notifications" className="animate-view-enter">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    Daily Agenda Reminders
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Push notifications for today&apos;s workout, strength, and habits (UTC+8)
                  </p>
                </div>
                <span
                  className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold"
                  style={
                    permission === "granted" && notifEnabled
                      ? { backgroundColor: "var(--positive-soft)", color: "var(--positive)" }
                      : permission === "denied"
                      ? { backgroundColor: "var(--danger-soft)", color: "var(--danger)" }
                      : {
                          backgroundColor: "var(--glass-bg-subtle)",
                          color: "var(--text-secondary)",
                          border: "1px solid var(--glass-border)",
                        }
                  }
                >
                  {permission === "denied"
                    ? "Blocked"
                    : permission === "granted" && notifEnabled
                    ? "Active"
                    : "Off"}
                </span>
              </div>

              {iosNeedsInstall && (
                <div
                  className="mt-4 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    backgroundColor: "var(--warning-soft)",
                    color: "var(--warning)",
                  }}
                >
                  On iPhone/iPad, tap <strong>Share → Add to Home Screen</strong> first, then open
                  StrideLab from your Home Screen to enable background push notifications.
                </div>
              )}

              {agenda && (
                <div className="mt-4 rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                      Today&apos;s Agenda Preview
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {agenda.day_label}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-start gap-3">
                    <span className="btn-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
                      <Bell className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {agenda.notification.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {agenda.notification.body}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-medium">
                    {agenda.run && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                        style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                      >
                        <Activity className="h-3 w-3" />
                        {agenda.run.distance_km} km · {agenda.run.target_pace}
                      </span>
                    )}
                    {agenda.strength && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                        style={{
                          backgroundColor: "var(--positive-soft)",
                          color: "var(--positive)",
                        }}
                      >
                        <Dumbbell className="h-3 w-3" />
                        Strength
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-2.5 py-1 text-[var(--text-secondary)]">
                      <CheckSquare className="h-3 w-3" />
                      {agenda.habits_done}/{agenda.habits_total} habits done
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveNotifications} className="mt-5 space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    {notifEnabled ? (
                      <Bell className="h-4 w-4 text-[var(--accent)]" />
                    ) : (
                      <BellOff className="h-4 w-4 text-[var(--text-tertiary)]" />
                    )}
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Daily Push Notification
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {notificationSettings && notificationSettings.subscriptions_count > 0
                          ? `${notificationSettings.subscriptions_count} device${
                              notificationSettings.subscriptions_count === 1 ? "" : "s"
                            } subscribed`
                          : "Remind me automatically every day"}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifEnabled}
                    onClick={handleToggleNotifEnabled}
                    className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
                    style={{
                      backgroundColor: notifEnabled
                        ? "var(--accent)"
                        : "var(--glass-border-hover)",
                    }}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        notifEnabled ? "translate-x-[22px]" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Reminder Time (Malaysia UTC+8)</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={reminderTime}
                      onChange={(e) => setReminderTime(e.target.value)}
                      required
                      className="apple-input h-10 w-32 rounded-full px-4 text-sm tabular-nums"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {TIME_PRESETS.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          onClick={() => setReminderTime(p.value)}
                          className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                            reminderTime === p.value
                              ? "glass-pill-active text-[var(--text-primary)]"
                              : "btn-subtle text-[var(--text-secondary)]"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                    Include in Reminder
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      {
                        label: "Run Plan",
                        active: includeWorkout,
                        toggle: () => setIncludeWorkout((v) => !v),
                      },
                      {
                        label: "Strength",
                        active: includeStrength,
                        toggle: () => setIncludeStrength((v) => !v),
                      },
                      {
                        label: "Habits",
                        active: includeHabits,
                        toggle: () => setIncludeHabits((v) => !v),
                      },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.toggle}
                        className={`flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium transition ${
                          item.active
                            ? "glass-pill-active text-[var(--text-primary)]"
                            : "btn-subtle text-[var(--text-secondary)]"
                        }`}
                      >
                        {item.active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <button
                    type="submit"
                    disabled={savingNotif}
                    className="btn-accent flex-1 rounded-full py-3 text-xs font-semibold disabled:opacity-50"
                  >
                    {savingNotif ? "Saving..." : "Save Reminder Settings"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSendTestNotif}
                    disabled={testingNotif}
                    className="btn-subtle inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-3 text-xs font-medium disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{testingNotif ? "Sending..." : "Send Test Now"}</span>
                  </button>
                </div>
              </form>
            </GlassCard>
          )}

          {/* 3. DISPLAY SETTINGS */}
          {activeSection === "display" && (
            <GlassCard key="sec-display" className="animate-view-enter space-y-6">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Display Settings
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Choose your visual theme and default dashboard view
                </p>
              </div>

              {/* Appearance */}
              <div>
                <p className="mb-2.5 text-xs font-medium text-[var(--text-secondary)]">
                  Appearance
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    {
                      id: "light" as const,
                      title: "Light Mode",
                      desc: "Crisp frosted daylight glass",
                      icon: <Sun className="h-4 w-4" />,
                      previewBg: "linear-gradient(135deg, #eef2f7 0%, #dce5f2 100%)",
                      previewCard: "rgba(255,255,255,0.86)",
                      previewBar: "#223661",
                    },
                    {
                      id: "dark" as const,
                      title: "Dark Mode",
                      desc: "Low-glare midnight obsidian",
                      icon: <Moon className="h-4 w-4" />,
                      previewBg: "linear-gradient(135deg, #0a101d 0%, #15223c 100%)",
                      previewCard: "rgba(24,38,68,0.82)",
                      previewBar: "#7da2e3",
                    },
                  ].map((opt) => {
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id)}
                        className={`rounded-[22px] border p-4 text-left transition ${
                          active
                            ? "glass-pill-active border-[var(--accent)] ring-1 ring-[var(--accent)]"
                            : "border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] hover:border-[var(--glass-border-hover)]"
                        }`}
                      >
                        {/* Mini Preview Swatch */}
                        <div
                          className="mb-3 flex h-16 items-end justify-between rounded-2xl p-3"
                          style={{ background: opt.previewBg }}
                        >
                          <div
                            className="h-7 w-2/3 rounded-xl"
                            style={{ backgroundColor: opt.previewCard }}
                          />
                          <div
                            className="h-4 w-7 rounded-full"
                            style={{ backgroundColor: opt.previewBar }}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[var(--accent)]">{opt.icon}</span>
                            <div>
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                {opt.title}
                              </p>
                              <p className="text-[11px] text-[var(--text-secondary)]">{opt.desc}</p>
                            </div>
                          </div>
                          {active && (
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-contrast)",
                              }}
                            >
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Default Dashboard Timeframe */}
              <div className="border-t border-[var(--hairline)] pt-5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  Default Dashboard Timeframe
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                  Select which activity window loads first when you open StrideLab
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {DASH_RANGES.map((r) => {
                    const active = defaultDashRange === r.key;
                    return (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => {
                          onDefaultDashRangeChange(r.key);
                          showToast(`Default dashboard view set to ${r.label}.`, "ok");
                        }}
                        className={`rounded-full px-4 py-2 text-xs font-medium transition ${
                          active
                            ? "btn-accent"
                            : "btn-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Regional Info */}
              <div className="flex items-center justify-between rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] px-4 py-3 text-xs">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Units &amp; Time Zone</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Metric (km, min/km, m) · Malaysia Standard Time (UTC+8)
                  </p>
                </div>
                <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[10px] font-semibold text-[var(--accent)]">
                  UTC+8
                </span>
              </div>
            </GlassCard>
          )}

          {/* 4. SHOE MILEAGE TRACKER */}
          {activeSection === "shoes" && (
            <GlassCard key="sec-shoes" className="animate-view-enter space-y-5">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Running Shoe Tracker
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Track cumulative shoe mileage and get notified before midsole foam wears out
                </p>
              </div>

              {/* Add Shoe Form */}
              <form
                onSubmit={handleAddShoe}
                className="rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4"
              >
                <p className="text-xs font-semibold text-[var(--text-primary)]">Add a Shoe</p>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={shoeName}
                    onChange={(e) => setShoeName(e.target.value)}
                    placeholder="Model (e.g., Pegasus 41)"
                    className="apple-input w-full rounded-full px-4 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={shoeBrand}
                    onChange={(e) => setShoeBrand(e.target.value)}
                    placeholder="Brand (e.g., Nike, ASICS)"
                    className="apple-input w-full rounded-full px-4 py-2 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                      Max km
                    </span>
                    <input
                      type="number"
                      min={100}
                      max={2000}
                      value={shoeMaxKm}
                      onChange={(e) => setShoeMaxKm(e.target.value)}
                      className="apple-input w-full rounded-full px-3.5 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                      Prior km
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      step="0.5"
                      value={shoeInitKm}
                      onChange={(e) => setShoeInitKm(e.target.value)}
                      className="apple-input w-full rounded-full px-3.5 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={shoeBusy || !shoeName.trim()}
                  className="btn-accent mt-3 inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{shoeBusy ? "Adding..." : "Add Shoe"}</span>
                </button>
              </form>

              {/* Shoe List */}
              {shoes.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                  No shoes added yet. Add your primary trainer above and assign it to runs in the
                  Run Detail Drawer or Manual Run logger.
                </p>
              ) : (
                <div className="space-y-3">
                  {shoes.map((sh) => {
                    const barColor =
                      sh.status === "replace"
                        ? "var(--danger)"
                        : sh.status === "warning"
                        ? "var(--warning)"
                        : "var(--accent)";
                    return (
                      <div
                        key={sh.id}
                        className={`rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg-subtle)] p-4 ${
                          sh.retired ? "opacity-65" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {sh.name}
                              </p>
                              {sh.brand && (
                                <span className="text-xs text-[var(--text-secondary)]">
                                  {sh.brand}
                                </span>
                              )}
                              {sh.is_default && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: "var(--accent-soft)",
                                    color: "var(--accent)",
                                  }}
                                >
                                  <Star className="h-2.5 w-2.5 fill-current" />
                                  Default
                                </span>
                              )}
                              {sh.retired && (
                                <span className="rounded-full border border-[var(--glass-border)] px-2 py-0.5 text-[10px] text-[var(--text-tertiary)]">
                                  Retired
                                </span>
                              )}
                              {!sh.retired && sh.status !== "healthy" && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor:
                                      sh.status === "replace"
                                        ? "var(--danger-soft)"
                                        : "var(--warning-soft)",
                                    color: barColor,
                                  }}
                                >
                                  {sh.status === "replace" ? "Replace Soon" : "80%+ Worn"}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                              <strong className="text-[var(--text-primary)]">
                                {sh.total_km} km
                              </strong>{" "}
                              / {sh.max_km} km · {sh.run_count} logged run
                              {sh.run_count === 1 ? "" : "s"} · {sh.remaining_km} km left
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!sh.is_default && !sh.retired && (
                              <button
                                type="button"
                                onClick={() => handleSetDefaultShoe(sh.id)}
                                disabled={shoeBusy}
                                className="btn-subtle rounded-full px-2.5 py-1 text-[11px] font-medium"
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleRetireShoe(sh)}
                              disabled={shoeBusy}
                              className="btn-subtle rounded-full px-2.5 py-1 text-[11px] font-medium"
                            >
                              {sh.retired ? "Unretire" : "Retire"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteShoe(sh.id)}
                              disabled={shoeBusy}
                              aria-label={`Delete ${sh.name}`}
                              className="rounded-lg p-1.5 text-[var(--text-tertiary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--glass-border)]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(2, sh.pct_used))}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </GlassCard>
          )}

          {/* 5. DATA SYNC */}
          {activeSection === "sync" && (
            <GlassCard key="sec-sync" className="animate-view-enter">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">Data Sync</h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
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
                    onClick={() => setTier("with_strava_sub")}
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
                    onClick={() => setTier("without_strava_sub")}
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
                      Paste your <strong className="text-[var(--text-primary)]">Client ID</strong>{" "}
                      and <strong className="text-[var(--text-primary)]">Client Secret</strong>{" "}
                      below.
                    </li>
                    <li>
                      Click{" "}
                      <strong className="text-[var(--text-primary)]">
                        Save &amp; Connect Strava
                      </strong>{" "}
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
                            disabled={syncBusy}
                            className="btn-accent flex flex-1 items-center justify-center gap-2 rounded-full py-2.5 text-xs disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? "animate-spin" : ""}`} />
                            <span>{syncBusy ? "Syncing..." : "Sync Strava Now"}</span>
                          </button>
                        )}

                        <button
                          type="submit"
                          disabled={
                            syncBusy ||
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
                        onClick={() => setFreeApp(g.id)}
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
                        <span>{syncBusy ? "Importing..." : `Upload ${activeGuide.name} Files`}</span>
                        <input
                          type="file"
                          multiple
                          accept=".fit,.gpx,.tcx,.csv,.zip"
                          onChange={handleFilesUpload}
                          disabled={syncBusy}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
};
