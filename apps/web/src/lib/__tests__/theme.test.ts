/**
 * Theme choice: dark by default with no flash, the cookie wins on this device, System follows the OS
 * only when chosen, and a signed-in user's choice is saved to their account.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id?: string } } }));
const update = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("../auth", () => ({ auth: async () => session.current }));
vi.mock("@vywal/db", () => ({ prisma: { user: { update } } }));
vi.mock("next/font/google", () => ({ Barlow: () => ({ variable: "f-barlow" }), Barlow_Condensed: () => ({ variable: "f-cond" }) }));
vi.mock("@vywal/shared/server", () => ({ mockModeInfo: () => ({ active: false }) }));

const theme = await import("../theme");
const { saveThemeAction } = await import("../../app/theme-actions");
const { default: RootLayout } = await import("../../app/layout");

/** Runs THEME_SCRIPT against a stand-in <html> and returns what it set. */
function runScript(cookie: string, prefersLight = false) {
  const attrs: Record<string, string> = {};
  const listeners: (() => void)[] = [];
  const query = { matches: prefersLight, addEventListener: (_: string, fn: () => void) => listeners.push(fn) };
  const doc = {
    cookie,
    documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v), style: { colorScheme: "" } },
  };
  new Function("document", "window", theme.THEME_SCRIPT)(doc, { matchMedia: () => query });
  return {
    theme: attrs["data-theme"],
    colorScheme: doc.documentElement.style.colorScheme,
    osChanges: (light: boolean) => {
      query.matches = light;
      listeners.forEach((fn) => fn());
      return attrs["data-theme"];
    },
  };
}

describe("before the first paint", () => {
  it("is dark with no cookie, whatever the OS prefers", () => {
    expect(runScript("").theme).toBe("dark");
    expect(runScript("", true).theme).toBe("dark");
    expect(runScript("", true).colorScheme).toBe("dark");
  });

  it("follows the cookie", () => {
    expect(runScript("a=1; vywal_theme=light; b=2").theme).toBe("light");
    expect(runScript("vywal_theme=dark", true).theme).toBe("dark");
  });

  it("follows the OS only when System is chosen, and keeps following it", () => {
    const page = runScript("vywal_theme=system", true);
    expect(page.theme).toBe("light");
    expect(page.osChanges(false)).toBe("dark");
    expect(runScript("vywal_theme=light").osChanges(false)).toBe("light");
  });

  it("ignores a cookie it doesn't know", () => {
    expect(runScript("vywal_theme=purple", true).theme).toBe("dark");
    expect(runScript("xvywal_theme=light").theme).toBe("dark");
  });

  it("is rendered dark by the server, with the script in <head>", () => {
    const html = renderToStaticMarkup(RootLayout({ children: null }));
    expect(theme.SERVER_THEME).toBe("dark");
    expect(theme.DEFAULT_THEME).toBe("dark");
    expect(html).toMatch(/<html[^>]*data-theme="dark"/);
    expect(html).toMatch(/<head><script>\(function\(\)\{try\{var d=document\.documentElement/);
  });
});

describe("the choice", () => {
  it("parses and resolves", () => {
    expect(theme.parseTheme("light")).toBe("light");
    expect(theme.parseTheme("LIGHT")).toBe("dark");
    expect(theme.parseTheme(undefined)).toBe("dark");
    expect(theme.resolveTheme("system", true)).toBe("light");
    expect(theme.resolveTheme("system", false)).toBe("dark");
    expect(theme.themeFromCookie("vywal_theme=system")).toBe("system");
    expect(theme.fromDbTheme("LIGHT")).toBe("light");
    expect(theme.fromDbTheme(null)).toBeNull();
    expect(theme.toDbTheme("system")).toBe("SYSTEM");
  });

  it("is kept in a year-long, site-wide cookie", () => {
    expect(theme.themeCookie("light", true)).toBe("vywal_theme=light; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
    expect(theme.themeCookie("dark", false)).not.toContain("Secure");
  });
});

describe("saving it to the account", () => {
  beforeEach(() => {
    update.mockClear();
    session.current = null;
  });

  it("saves a signed-in user's choice to their own row", async () => {
    session.current = { user: { id: "u1" } };
    expect(await saveThemeAction("light")).toEqual({ ok: true });
    expect(update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { theme: "LIGHT" } });
  });

  it("does nothing when signed out or for an unknown value", async () => {
    expect(await saveThemeAction("light")).toEqual({ ok: false });
    session.current = { user: { id: "u1" } };
    expect(await saveThemeAction("purple" as never)).toEqual({ ok: false });
    expect(update).not.toHaveBeenCalled();
  });
});
