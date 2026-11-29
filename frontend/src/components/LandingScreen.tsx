import React, { useState } from "react";
import { Loader2, Moon, Sun } from "lucide-react";
import { useTheme } from "../ThemeContext";
import type { UserProfile } from "../types";
import { StrideLogo } from "./StrideLogo";

interface LandingScreenProps {
  user: UserProfile;
  exiting: boolean;
  onEnter: () => void;
}

export const LandingScreen: React.FC<LandingScreenProps> = ({ user, exiting, onEnter }) => {
  const { theme, toggleTheme } = useTheme();
  const [entering, setEntering] = useState(false);

  const handleContinue = () => {
    if (entering) return;
    setEntering(true);
    window.setTimeout(() => {
      onEnter();
    }, 420);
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

      {/* Centered Editorial Welcome + Continue */}
      <div
        className={`relative z-10 flex w-full max-w-md flex-col items-center text-center ${
          exiting ? "animate-slide-up-exit" : ""
        }`}
      >
        <h1 className="animate-slide-up text-3xl font-light tracking-[-0.025em] text-[var(--text-secondary)] sm:text-[34px]">
          Welcome,{" "}
          <span className="font-editorial italic font-semibold text-[var(--text-primary)]">
            {user.name}
          </span>
        </h1>

        <div className="animate-slide-up-delay mt-7">
          <button
            type="button"
            onClick={handleContinue}
            disabled={entering}
            className="btn-accent inline-flex h-12 min-w-[152px] items-center justify-center gap-2 rounded-full px-10 text-sm disabled:opacity-85"
          >
            {entering ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <span>Continue</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
