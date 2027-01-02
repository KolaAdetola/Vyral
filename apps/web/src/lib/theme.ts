/**
 * Light and dark themes. Dark is the default for everyone; a user can choose System, Light or Dark
 * (the profile menu and Settings). The choice lives in two places:
 *  - the `vywal_theme` cookie, which THEME_SCRIPT reads in <head> before the first paint, so the
 *    page never flashes the wrong theme;
 *  - User.theme in the database, so a new device picks it up (ThemeSync writes it to the cookie).
 * The root layout renders <html data-theme="dark">; the script swaps it to "light" when needed.
 * "System" follows prefers-color-scheme, live, and only when chosen.
 */
export const THEME_COOKIE = "vywal_theme";
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type ResolvedTheme = "light" | "dark";
export const DEFAULT_THEME: ThemeChoice = "dark";
/** What the server renders on <html> before the script runs. */
export const SERVER_THEME: ResolvedTheme = "dark";
const ONE_YEAR = 60 * 60 * 24 * 365;

export function parseTheme(value: unknown): ThemeChoice {
  return typeof value === "string" && (THEME_CHOICES as readonly string[]).includes(value) ? (value as ThemeChoice) : DEFAULT_THEME;
}

export function resolveTheme(choice: ThemeChoice, prefersLight: boolean): ResolvedTheme {
  return choice === "light" || (choice === "system" && prefersLight) ? "light" : "dark";
}

/** The choice from a Cookie header or document.cookie. */
export function themeFromCookie(cookie: string | null | undefined): ThemeChoice {
  const m = /(?:^|;\s*)vywal_theme=([a-z]+)/.exec(cookie ?? "");
  return parseTheme(m?.[1]);
}

/** A document.cookie assignment for the choice: a year, the whole site, first-party only. */
export function themeCookie(choice: ThemeChoice, secure: boolean): string {
  return `${THEME_COOKIE}=${choice}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** DB enum <-> choice. */
export const toDbTheme = (c: ThemeChoice) => c.toUpperCase() as "SYSTEM" | "LIGHT" | "DARK";
export const fromDbTheme = (t: string | null | undefined): ThemeChoice | null => (t ? parseTheme(t.toLowerCase()) : null);

/**
 * Runs in <head> before anything paints. Plain ES5, no imports: it reads the cookie, resolves
 * System against the OS setting, sets data-theme and color-scheme on <html>, and keeps following
 * the OS while System is chosen. Anything unexpected leaves the server's dark theme in place.
 */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement;var q=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)");function c(){var m=/(?:^|;\\s*)${THEME_COOKIE}=(system|light|dark)(?:;|$)/.exec(document.cookie);return m?m[1]:"${DEFAULT_THEME}"}function a(){var v=c();var t=v==="light"||(v==="system"&&q&&q.matches)?"light":"dark";d.setAttribute("data-theme",t);d.style.colorScheme=t}a();if(q&&q.addEventListener)q.addEventListener("change",function(){if(c()==="system")a()})}catch(e){}})();`;

/** Applies a choice to the open page straight away (client only). */
export function applyTheme(choice: ThemeChoice): ResolvedTheme {
  const prefersLight = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches === true;
  const theme = resolveTheme(choice, prefersLight);
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
  return theme;
}
