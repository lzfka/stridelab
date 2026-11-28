import React, { useEffect, useState } from "react";
import { Camera, Check, Trash2, X } from "lucide-react";
import { api } from "../api";
import type { UserProfile } from "../types";

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  onProfileSaved: (user: UserProfile) => void;
}

const AVATAR_COLORS = [
  "#223661",
  "#405881",
  "#1e4d4f",
  "#2d5a3c",
  "#4c3b6e",
  "#7c4a2d",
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

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  onClose,
  user,
  onProfileSaved,
}) => {
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio || "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url || "");
  const [avatarColor, setAvatarColor] = useState(user.avatar_color || "#223661");
  const [weeklyGoalKm, setWeeklyGoalKm] = useState(String(user.weekly_goal_km || 30));
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err"; leaving: boolean } | null>(
    null
  );

  useEffect(() => {
    if (open) {
      setName(user.name);
      setBio(user.bio || "");
      setAvatarUrl(user.avatar_url || "");
      setAvatarColor(user.avatar_color || "#223661");
      setWeeklyGoalKm(String(user.weekly_goal_km || 30));
      setToast(null);
    }
  }, [open, user]);

  useEffect(() => {
    if (!toast || toast.leaving) return;
    const t1 = window.setTimeout(
      () => setToast((cur) => (cur ? { ...cur, leaving: true } : null)),
      3400
    );
    const t2 = window.setTimeout(() => setToast(null), 3750);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [toast]);

  if (!open) return null;

  const initials = name
    .trim()
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setToast({
        text: err instanceof Error ? err.message : "Could not process image",
        tone: "err",
        leaving: false,
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        name: name.trim(),
        bio: bio.trim(),
        avatar_url: avatarUrl,
        avatar_color: avatarColor,
        weekly_goal_km: Math.max(5, Math.min(250, Number(weeklyGoalKm) || 30)),
      });
      onProfileSaved(res.user);
      setToast({ text: "Profile updated.", tone: "ok", leaving: false });
      window.setTimeout(() => onClose(), 550);
    } catch (err) {
      setToast({
        text: err instanceof Error ? err.message : "Failed to save profile",
        tone: "err",
        leaving: false,
      });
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
        onClick={onClose}
        aria-label="Close Profile"
        className="glass-circle-btn animate-modal-sheet mb-3 flex h-10 w-10 items-center justify-center rounded-full"
      >
        <X className="h-4 w-4" />
      </button>

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4">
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

      <div
        className="glass-surface animate-modal-sheet max-h-[84vh] w-full max-w-md overflow-y-auto rounded-[28px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-semibold text-[var(--text-primary)]">Customize Profile</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Personalize your avatar, runner bio, and weekly mileage goal
        </p>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          {/* Avatar Preview & Photo Picker */}
          <div className="flex items-center gap-4">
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

          <button
            type="submit"
            disabled={saving}
            className="btn-accent w-full rounded-full py-3 text-sm disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      </div>
    </div>
  );
};
