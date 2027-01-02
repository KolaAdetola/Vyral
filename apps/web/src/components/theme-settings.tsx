"use client";

/**
 * Settings > Appearance: System, Light or Dark, as a native radio group. It shares its state with
 * the profile menu's theme choice; a change repaints at once and is saved to the account.
 */
import { cx } from "@/components/ui";
import { THEME_OPTIONS } from "@/components/profile-menu";
import { setThemeChoice, useThemeChoice } from "@/lib/use-theme";

const HINT = { system: "Follows your device", light: "Light backgrounds", dark: "The default" } as const;

export function ThemeSettings() {
  const theme = useThemeChoice();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm text-muted">Theme</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {THEME_OPTIONS.map(({ value, label, Icon }) => {
          const on = theme === value;
          return (
            <label
              key={value}
              className={cx(
                "flex min-h-14 cursor-pointer items-center gap-3 border px-3.5 py-3",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                on ? "border-accent bg-accent/8" : "border-divider hover:bg-foreground/7",
              )}
            >
              <input type="radio" name="theme" value={value} checked={on} onChange={() => setThemeChoice(value)} className="sr-only" />
              <span
                aria-hidden
                className={cx(
                  "size-[18px] shrink-0 rounded-full border-[1.5px] shadow-[inset_0_0_0_4px_var(--color-background)]",
                  on ? "border-accent bg-accent" : "border-control",
                )}
              />
              <Icon size={18} aria-hidden className="shrink-0 text-muted" />
              <span className="flex flex-col">
                <span className="font-medium">{label}</span>
                <span className="text-[13px] text-muted">{HINT[value]}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
