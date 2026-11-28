import React, { useState } from "react";
import { Lock, Mail, Moon, Sun, User } from "lucide-react";
import { api } from "../api";
import { useTheme } from "../ThemeContext";
import type { UserProfile } from "../types";
import { StrideLogo } from "./StrideLogo";

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === "register"
          ? await api.register(name, email, password)
          : await api.login(email, password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await api.demoLogin();
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load demo");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="canvas-backdrop" />

      {/* Minimal Top Bar */}
      <div className="fixed inset-x-0 top-0 z-20 mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2.5">
          <StrideLogo size={38} />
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
      <div className="relative z-10 w-full max-w-[410px]">
        <div className="mb-7 text-center">
          <h1 className="text-3xl font-light tracking-[-0.025em] text-[var(--text-secondary)] sm:text-[34px]">
            More Control,{" "}
            <span className="font-editorial block italic font-semibold text-[var(--text-primary)]">
              Built Into Every Stride.
            </span>
          </h1>
        </div>

        <div className="glass-surface rounded-[28px] p-6 sm:p-7">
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
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Create Password" : "Password"}
                className="apple-input w-full rounded-full py-3 pl-11 pr-4 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn-accent mt-2 w-full rounded-full py-3.5 text-sm disabled:opacity-50"
            >
              {busy
                ? "Please wait..."
                : mode === "register"
                ? "Create Account"
                : "Sign In"}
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
            className="btn-subtle w-full rounded-full py-3 text-xs font-medium"
          >
            Continue with Interactive Demo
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
