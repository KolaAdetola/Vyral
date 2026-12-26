"use client";

/**
 * Shared close rules for the top bar's popovers (profile menu, workspace menu): a click or tap
 * outside `rootRef` calls onOutside, and moving to another page (a link, or the browser's back
 * button) calls onNavigate. Each popover handles its own keys.
 */
import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";

export function useDismiss(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  { onOutside, onNavigate }: { onOutside: () => void; onNavigate: () => void },
) {
  // The latest handlers, so the listeners below needn't re-attach on every render.
  const handlers = useRef({ onOutside, onNavigate });
  useEffect(() => {
    handlers.current = { onOutside, onNavigate };
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) handlers.current.onOutside();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, rootRef]);

  const path = usePathname();
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    handlers.current.onNavigate();
  }, [path]);
}
