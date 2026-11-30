import React, { useState } from "react";
import { Eye, EyeOff, Loader2, Lock, Mail, Moon, Sun, User } from "lucide-react";
import { api } from "../api";
import { useTheme } from "../ThemeContext";
import type { UserProfile } from "../types";
import { StrideLogo } from "./StrideLogo";

interface AuthScreenProps {
  exiting: boolean;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ exiting, onAuthenticated }) => {
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<"submit" | "demo" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = busyAction !== null || exiting;

  const waitRemaining = async (startedAt: number, minMs = 380) => {
    const remaining = minMs - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remaining));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusyAction("submit");
    const startedAt = Date.now();
    try {
      const res =
        mode === "register"
          ? await api.register(name, email, password)
          : await api.login(email, password);
      await waitRemaining(startedAt);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
      setBusyAction(null);
    }
  };

  const handleDemo = async () => {
    if (busy) return;
    setError(null);
    setBusyAction("demo");
    const startedAt = Date.now();
    try {
      const res = await api.demoLogin();
      await waitRemaining(startedAt);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load demo");
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 flex h-[100dvh] flex-col items-center justify-center overflow-hidden overscroll-none px-4 py-6">
      <div className="canvas-backdrop" />

      {/* Minimal Top Bar */}
      <div className="fixed inset-x-0 top-0 z-20 mx-auto flex max-w-5xl items-center justify-between px-5 py-4 sm:py-5">
        <div className="flex items-center gap-2.5">
          <StrideLogo size={36} />
          <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            StrideLab
          </span>
        </div>
        <button
          onClick={toggleTheme}
          aria-label="Toggle Light/Dark Mode"
          className="glass-circle-btn flex h-9 w-9 items-center justify-center rounded-full"
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Payno-Style Editorial Header + Frosted Auth Card */}
      <div
        className={`relative z-10 w-full max-w-[410px] ${
          exiting ? "animate-slide-up-exit" : ""
        }`}
      >
        <div className="animate-slide-up mb-5 text-center sm:mb-7">
          <h1 className="text-[28px] font-light tracking-[-0.025em] text-[var(--text-secondary)] sm:text-[34px]">
            More Control,{" "}
            <span className="font-editorial block italic font-semibold text-[var(--text-primary)]">
              Built Into Every Stride.
            </span>
          </h1>
        </div>

        <div className="animate-slide-up-delay glass-surface rounded-[28px] p-5 sm:p-7">
          {error && (
            <div
              className="animate-toast-in mb-4 rounded-2xl px-3.5 py-2.5 text-xs"
              style={{
                backgroundColor: "var(--danger-soft)",
                color: "var(--danger)",
                border: "1px solid var(--danger)",
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "register" && (
              <div className="relative">
                <User className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="apple-input w-full rounded-full py-3 pl-11 pr-4 text-sm"
                />
              </div>
            )}

            <div className="relative">
              <Mail className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="example@gmail.com"
                className="apple-input w-full rounded-full py-3 pl-11 pr-4 text-sm"
              />
            </div>

            <div className="relative">
              <Lock className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Create Password" : "Password"}
                className="apple-input w-full rounded-full py-3 pl-11 pr-11 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                title={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--pill-active-bg)] hover:text-[var(--text-primary)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn-accent mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm disabled:opacity-85"
            >
              {busyAction === "submit" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <span>{mode === "register" ? "Create Account" : "Sign In"}</span>
              )}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--hairline)]" />
            <span className="text-[11px] text-[var(--text-tertiary)]">Or</span>
            <div className="h-px flex-1 bg-[var(--hairline)]" />
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={busy}
            className="btn-subtle inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-medium disabled:opacity-85"
          >
            {busyAction === "demo" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span>Continue with Interactive Demo</span>
            )}
          </button>

          <p className="mt-5 text-center text-xs text-[var(--text-secondary)]">
            {mode === "register" ? (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className="font-semibold text-[var(--text-primary)] hover:underline"
                >
                  Sign In
                </button>
              </>
            ) : (
              <>
                New to StrideLab?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError(null);
                  }}
                  className="font-semibold text-[var(--text-primary)] hover:underline"
                >
                  Create Account
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
};
