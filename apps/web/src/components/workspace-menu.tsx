"use client";

/**
 * The workspace tile at the left of the top bar. Tapping it shows the full workspace name and the
 * user's role. It lists no other workspaces: switching comes after the MVP (docs/PHASES.md), and
 * the server always works in the user's first workspace (lib/context.ts).
 *
 * Closes on a second tap, Escape (focus returns to the tile), a tap outside, focus leaving it, or
 * a page change. Phones show the square tile, plus the name when it fits.
 */
import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Avatar, cx } from "@/components/ui";
import { useDismiss } from "@/components/use-dismiss";

export function WorkspaceMenu({ name, role }: { name: string; role: string }) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const tileRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useDismiss(open, rootRef, { onOutside: () => setOpen(false), onNavigate: () => setOpen(false) });

  return (
    // On phones the panel hangs from the top bar's left edge, so it always fits the screen.
    <div
      ref={rootRef}
      className="relative min-w-0 max-[759px]:static"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          setOpen(false);
          tileRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (open && !rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={tileRef}
        type="button"
        aria-label={`Workspace: ${name}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex min-h-11 max-w-full min-w-11 cursor-pointer items-center gap-2.5 rounded-control border p-1 text-left transition-colors duration-150",
          "min-[380px]:pr-2.5 hover:border-foreground/45 hover:bg-foreground/4",
          open ? "border-accent bg-foreground/4" : "border-divider",
        )}
      >
        <Avatar name={name} size={34} />
        {/* Under 380px wide only the tile fits beside the right-hand buttons. */}
        <span className="flex min-w-0 flex-col leading-tight max-[379px]:hidden">
          <span className="truncate text-sm font-semibold min-[760px]:max-w-[170px]">{name}</span>
          <span className="text-xs text-muted">{role}</span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cx(
            "shrink-0 text-muted transition-transform duration-200 ease-out motion-reduce:transition-none max-[759px]:hidden",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          id={panelId}
          className={cx(
            "absolute top-full left-0 z-50 mt-2 w-[270px] max-w-[calc(100vw-2rem)] max-[759px]:left-4",
            "flex items-center gap-3 rounded-control border border-divider bg-surface p-3 shadow-lg",
          )}
        >
          <Avatar name={name} size={40} />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="font-semibold break-words">{name}</span>
            <span className="text-sm text-muted">{role}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
