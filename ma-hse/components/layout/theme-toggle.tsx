"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { THEME_COOKIE_MAX_AGE, THEME_STORAGE_KEY, type ThemeMode } from "@/lib/theme";

export type ThemeToggleLabels = { themeToNormal: string; themeToSaver: string; themeNormalOn: string; themeSaverOn: string };

function writeTheme(theme: ThemeMode) {
  document.documentElement.setAttribute("data-theme", theme);
  document.cookie = `${THEME_STORAGE_KEY}=${theme}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`;
  window.localStorage.setItem(THEME_STORAGE_KEY, theme);
}

export function ThemeToggle({ initialTheme, labels }: { initialTheme: ThemeMode; labels: ThemeToggleLabels }) {
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);

  useEffect(() => {
    writeTheme(theme);
  }, [theme]);

  function applyTheme(nextTheme: ThemeMode) {
    setTheme(nextTheme);
    writeTheme(nextTheme);
  }

  const isBlack = theme === "black";

  return (
    <button
      type="button"
      onClick={() => applyTheme(isBlack ? "normal" : "black")}
      aria-label={isBlack ? labels.themeToNormal : labels.themeToSaver}
      title={isBlack ? labels.themeToNormal : labels.themeToSaver}
      className="relative inline-flex h-10 w-[5.5rem] items-center rounded-full border border-slate-200 bg-white/80 px-1 shadow-sm backdrop-blur transition"
    >
      <span
        className={`absolute top-1 h-8 w-10 rounded-full bg-[var(--primary)] transition ${isBlack ? "translate-x-10" : "translate-x-0"}`}
      />
      <span className="relative z-10 flex w-full items-center justify-between px-1.5">
        <Sun className={`h-4 w-4 ${isBlack ? "text-slate-500" : "text-[var(--primary-foreground)]"}`} aria-hidden="true" />
        <Moon className={`h-4 w-4 ${isBlack ? "text-[var(--primary-foreground)]" : "text-slate-500"}`} aria-hidden="true" />
      </span>
      <span className="sr-only">{isBlack ? labels.themeSaverOn : labels.themeNormalOn}</span>
    </button>
  );
}
