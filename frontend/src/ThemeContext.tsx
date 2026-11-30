import React, { createContext, useContext, useEffect, useRef, useState } from "react";

export type ThemeMode = "dark" | "light";

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  chart: {
    grid: string;
    axis: string;
    accent: string;
    barMuted: string;
    positive: string;
    danger: string;
    secondary: string;
    tooltipStyle: React.CSSProperties;
  };
}

const THEME_KEY = "stridelab_theme_v3";
const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
    return "light";
  });
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "dark" ? "#0a101d" : "#eef2f7");
    }
  }, [theme]);

  const applyThemeTransition = (next: ThemeMode) => {
    if (next === theme) return;
    const root = document.documentElement;
    if (timerRef.current) window.clearTimeout(timerRef.current);

    root.classList.add("theme-fading");
    timerRef.current = window.setTimeout(() => {
      setTheme(next);
      window.requestAnimationFrame(() => {
        timerRef.current = window.setTimeout(() => {
          root.classList.remove("theme-fading");
        }, 160);
      });
    }, 110);
  };

  const toggleTheme = () => {
    applyThemeTransition(theme === "dark" ? "light" : "dark");
  };

  const isDark = theme === "dark";
  const chart = {
    grid: isDark ? "rgba(255,255,255,0.07)" : "rgba(64,88,129,0.08)",
    axis: isDark ? "#8799b7" : "#7c8ca6",
    accent: isDark ? "#7da2e3" : "#223661",
    barMuted: isDark ? "rgba(159,171,192,0.22)" : "rgba(179,188,205,0.48)",
    positive: isDark ? "#34d399" : "#16a34a",
    danger: isDark ? "#fb7185" : "#e11d48",
    secondary: isDark ? "rgba(159,171,192,0.45)" : "rgba(64,88,129,0.38)",
    tooltipStyle: {
      backgroundColor: isDark ? "rgba(16,27,51,0.95)" : "rgba(255,255,255,0.96)",
      border: isDark ? "1px solid rgba(255,255,255,0.12)" : "1px solid rgba(255,255,255,0.9)",
      borderRadius: "16px",
      color: isDark ? "#f4f7fc" : "#1f2d4a",
      fontSize: "12px",
      boxShadow: isDark
        ? "0 14px 32px rgba(3,8,20,0.65)"
        : "0 12px 28px rgba(34,54,97,0.12)",
    },
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme: applyThemeTransition, toggleTheme, chart }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
