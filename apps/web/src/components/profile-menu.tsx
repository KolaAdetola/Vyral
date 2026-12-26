"use client";

/**
 * The profile tile at the right of the top bar and its menu: who is signed in, Plan & billing,
 * Settings and Log out. Keyboard and close rules live in lib/profile-menu-state.ts.
 */
import Link from "next/link";
import { useEffect, useId, useReducer, useRef, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, CreditCard, LogOut, Settings } from "lucide-react";
import { CLOSED, menuReducer, type MenuAction, type MenuState } from "@/lib/profile-menu-state";
import { Avatar, cx } from "@/components/ui";
import { useDismiss } from "@/components/use-dismiss";

const ITEMS = 3;

const itemClass = cx(
  "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-control px-2.5 text-left text-[15px] no-underline",
  "hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:outline-offset-0",
);

export function ProfileMenu({
  name,
  email,
  image,
  planName,
  signOutAction,
  mobileExtra,
}: {
  name: string;
  email: string;
  image?: string | null;
  /** The workspace's plan ("Free"), or null to hide the tag. */
  planName: string | null;
  signOutAction: () => Promise<void>;
  /** Shown in the menu on phones only, which have no sidebar (the posts-left card). */
  mobileExtra?: ReactNode;
}) {
  const ids = { menu: useId(), tile: useId() };
  const rootRef = useRef<HTMLDivElement>(null);
  const tileRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(
    (s: MenuState, a: MenuAction) => menuReducer(s, a, ITEMS),
    CLOSED,
  );
  const firstName = name.trim().split(/\s+/)[0] || name;

  // Move focus after each step, as the state asks.
  useEffect(() => {
    if (state.focus === "item" && state.open) {
      menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]")[state.active]?.focus();
    }
    else if (state.focus === "tile") tileRef.current?.focus();
  }, [state]);

  // A click or tap elsewhere closes it, leaving focus where the user put it; so does a page change.
  useDismiss(state.open, rootRef, {
    onOutside: () => dispatch({ type: "outside" }),
    onNavigate: () => dispatch({ type: "navigated" }),
  });

  function onItemKey(e: KeyboardEvent) {
    if (["ArrowDown", "ArrowUp", "Home", "End", "Escape"].includes(e.key)) e.preventDefault();
    if (e.key === "Tab") e.preventDefault();
    dispatch({ type: "itemKey", key: e.key, shift: e.shiftKey });
  }

  const common = (i: number) => ({
    role: "menuitem" as const,
    tabIndex: state.active === i ? 0 : -1,
    onKeyDown: onItemKey,
    onPointerMove: () => state.active !== i && dispatch({ type: "hover", index: i }),
  });

  return (
    // On phones the menu hangs from the top bar's right edge, so it always fits the screen.
    <div ref={rootRef} className="relative max-[759px]:static">
      <button
        ref={tileRef}
        id={ids.tile}
        type="button"
        aria-haspopup="menu"
        aria-expanded={state.open}
        aria-controls={state.open ? ids.menu : undefined}
        aria-label={`Account menu for ${name}`}
        onClick={() => dispatch({ type: "tileClick" })}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            dispatch({ type: "tileKey", key: e.key });
          } else if (e.key === "Escape") dispatch({ type: "tileKey", key: e.key });
        }}
        className={cx(
          "flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-control border p-1 transition-colors duration-150 min-[760px]:pr-2",
          "hover:border-foreground/45 hover:bg-foreground/4",
          state.open ? "border-accent bg-foreground/4" : "border-divider",
        )}
      >
        <Avatar name={name} src={image} size={34} />
        {/* Phones show the avatar alone. */}
        <span className="max-w-[9rem] truncate text-sm font-semibold max-[759px]:hidden">{firstName}</span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cx(
            "shrink-0 text-muted transition-transform duration-200 ease-out motion-reduce:transition-none max-[759px]:hidden",
            state.open && "rotate-180",
          )}
        />
      </button>

      {state.open ? (
        <div
          ref={menuRef}
          id={ids.menu}
          role="menu"
          aria-labelledby={ids.tile}
          className={cx(
            "absolute top-full right-0 z-50 mt-2 w-[270px] max-w-[calc(100vw-2rem)] max-[759px]:right-4",
            "rounded-control border border-divider bg-surface p-2 shadow-lg",
          )}
        >
          <div role="none" className="flex items-center gap-3 px-2 pt-1.5 pb-3">
            <Avatar name={name} src={image} size={40} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-semibold">{name}</span>
              {email ? <span className="truncate text-sm text-muted">{email}</span> : null}
            </span>
          </div>
          {mobileExtra ? (
            <div role="none" className="px-1 pb-2 min-[760px]:hidden">
              {mobileExtra}
            </div>
          ) : null}
          <hr role="none" className="-mx-2 border-divider" />
          <div role="none" className="flex flex-col gap-0.5 py-1.5">
            <Link
              href="/app/billing"
              {...common(0)}
              onClick={() => dispatch({ type: "select" })}
              className={cx(itemClass, "text-foreground")}
            >
              <CreditCard size={18} aria-hidden className="text-muted" />
              <span className="flex-1">Plan &amp; billing</span>
              {planName ? (
                <span className="rounded-control border border-divider px-1.5 py-0.5 text-xs text-muted">{planName}</span>
              ) : null}
            </Link>
            <Link
              href="/app/settings"
              {...common(1)}
              onClick={() => dispatch({ type: "select" })}
              className={cx(itemClass, "text-foreground")}
            >
              <Settings size={18} aria-hidden className="text-muted" />
              Settings
            </Link>
          </div>
          <hr role="none" className="-mx-2 border-divider" />
          <form role="none" action={signOutAction} className="pt-1.5">
            <button type="submit" {...common(2)} className={cx(itemClass, "text-err")}>
              <LogOut size={18} aria-hidden />
              Log out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
