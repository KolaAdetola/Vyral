/**
 * WCAG AA in both themes, read from the real tokens in globals.css: 4.5:1 for text, 3:1 for the
 * borders that identify a control and for focus rings. If a token changes and a pair drops below
 * its floor, this fails and names the pair.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");

function block(startPattern: RegExp): string {
  const start = css.search(startPattern);
  expect(start, `no block matching ${startPattern}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error("unclosed block");
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const dark = tokens(block(/@theme\s*\{/));
const light = { ...dark, ...tokens(block(/:root\[data-theme="light"\]\s*\{/)) };
const THEMES = { dark, light };

function rgb(value: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) throw new Error(`expected a solid #rrggbb colour, got "${value}"`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as [number, number, number];
}
const channel = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground token, background token, what it is]. */
const TEXT: [string, string, string][] = [
  ["foreground", "background", "body text"],
  ["foreground", "surface", "text on cards and menus"],
  ["foreground", "field", "text typed into a field"],
  ["muted", "background", "secondary text"],
  ["muted", "surface", "secondary text on cards"],
  ["muted", "field", "placeholders"],
  ["accent", "background", "links and ghost buttons"],
  ["accent", "surface", "links on cards"],
  ["accent-700", "background", "inline links"],
  ["accent-700", "surface", "inline links on cards"],
  ["accent-800", "accent-100", "accent badges"],
  ["accent-900", "accent-100", "info alerts, the selected range and theme"],
  ["neutral-800", "neutral-100", "neutral badges"],
  ["background", "accent", "primary button label"],
  ["background", "accent-600", "primary button label, hovered"],
  ["background", "accent-700", "primary button label, pressed"],
  ["background", "err", "danger button label"],
  ["ok", "ok-bg", "success notices"],
  ["warn", "warn-bg", "warnings"],
  ["err", "err-bg", "error notices"],
  ["err", "background", "inline field errors"],
  ["err", "surface", "Log out, errors on cards"],
  ["ok", "surface", "success icons and text on cards"],
  ["on-panel", "panel", "the login and waitlist panels"],
];

const NON_TEXT: [string, string, string][] = [
  ["control", "field", "input and checkbox borders"],
  ["control", "background", "checkbox and radio borders on the page"],
  ["control", "surface", "checkbox and radio borders on cards"],
  ["accent", "background", "focus ring and checked controls"],
  ["accent", "surface", "focus ring in menus and cards"],
  ["accent", "field", "focused field border"],
  ["mark", "background", "the Vywal V"],
  ["mark", "surface", "the Vywal V on cards"],
];

describe.each(Object.entries(THEMES))("the %s theme", (_name, t) => {
  it.each(TEXT)("text: %s on %s (%s) is at least 4.5:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(NON_TEXT)("non-text: %s on %s (%s) is at least 3:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(3);
  });
});

describe("the light theme", () => {
  it("overrides every colour that differs by theme", () => {
    for (const name of ["background", "surface", "foreground", "muted", "divider", "field", "control", "panel", "on-panel", "mark", "accent", "err", "ok", "warn"]) {
      expect(light[name], name).not.toBe(dark[name]);
    }
  });

  it("uses the brief's light palette", () => {
    expect(light).toMatchObject({ background: "#f6f7f8", surface: "#ffffff", divider: "#dfe3e6", foreground: "#14181b", muted: "#5b646b", accent: "#2d5f8f" });
    expect(dark.accent).toBe("#82a8cd");
  });

  it("would fail with the dark accent, which is why it has its own", () => {
    expect(contrast(dark.accent, light.surface)).toBeLessThan(3);
  });
});
