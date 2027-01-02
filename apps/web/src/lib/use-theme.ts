"use client";

/**
 * The theme choice in the browser: read from the cookie, shared by every control on the page
 * (profile menu, Settings), and changed in one place. A change sets the cookie, repaints straight
 * away (colours only, so nothing moves) and saves it to the account in the background.
 */
import { useEffect, useSyncExternalStore } from "react";
import { saveThemeAction } from "@/app/theme-actions";
import { applyTheme, DEFAULT_THEME, THEME_COOKIE, themeCookie, themeFromCookie, type ThemeChoice } from "./theme";

const EVENT = "vywal-theme";
const SYNCED = "vywal_theme_synced";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

function write(choice: ThemeChoice) {
  document.cookie = themeCookie(choice, location.protocol === "https:");
  applyTheme(choice);
  try {
    sessionStorage.setItem(SYNCED, "1");
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export function setThemeChoice(choice: ThemeChoice) {
  write(choice);
  saveThemeAction(choice).catch(() => {});
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(
    subscribe,
    () => themeFromCookie(document.cookie),
    () => DEFAULT_THEME,
  );
}

/**
 * Brings the account's saved theme to this browser: once per tab, when it differs from the cookie
 * (a new device, or a change made on another one). A change made here in this tab always wins.
 */
export function ThemeSync({ saved }: { saved: ThemeChoice | null }) {
  useEffect(() => {
    if (!saved) return;
    try {
      if (sessionStorage.getItem(SYNCED)) return;
      sessionStorage.setItem(SYNCED, "1");
    } catch {}
    const hasCookie = new RegExp(`(?:^|;\\s*)${THEME_COOKIE}=`).test(document.cookie);
    if (!hasCookie || themeFromCookie(document.cookie) !== saved) write(saved);
  }, [saved]);
  return null;
}
