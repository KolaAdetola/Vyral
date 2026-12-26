"use client";

/**
 * The phone menu: a button at the far right of the top bar that opens a drawer from the right edge
 * with the same nav as the desktop sidebar and, below it, `children` (the posts-left card).
 *
 * Built on the native <dialog>, like components/ui/dialog.tsx: focus moves in, the page behind is
 * inert, Escape closes it and focus returns to the button. It also closes on a tap outside and on
 * any link inside it (a new page, or the page already open). Hidden from 760px up.
 */
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { SideNav } from "@/components/app-nav";
import { HomeLink } from "@/components/brand";
import { cx } from "@/components/ui";

export function MobileDrawer({ children }: { children?: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      closeRef.current?.focus(); // not the logo, which comes first
    }
    if (!open && el.open) el.close();
    if (!open) return;
    // The page behind keeps still while the drawer is open.
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, [open]);

  // Back and forward buttons change the page without a tap inside the drawer.
  const path = usePathname();
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    setOpen(false);
  }, [path]);

  function closeOnLink(e: MouseEvent) {
    if ((e.target as Element).closest("a")) setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-label="Open menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(true)}
        className={cx(
          "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control border border-divider",
          "transition-colors duration-150 hover:border-foreground/45 hover:bg-foreground/4 active:bg-foreground/8 min-[760px]:hidden",
        )}
      >
        <Menu size={20} aria-hidden />
      </button>

      <dialog
        ref={ref}
        id={id}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === ref.current) setOpen(false); // a tap on the backdrop
        }}
        className={cx(
          "fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(300px,calc(100vw-56px))] max-w-none",
          "rounded-control border-l border-divider bg-background p-0 text-foreground shadow-lg backdrop:bg-neutral-100/55",
          // Slides in from the right edge; straight in and out with reduced motion.
          "translate-x-full open:translate-x-0 starting:open:translate-x-full",
          "transition-[translate,display,overlay] transition-discrete duration-200 ease-out motion-reduce:transition-none",
          "min-[760px]:hidden",
        )}
      >
        <div className="flex h-full flex-col">
          <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-divider pr-2 pl-4">
            <span onClick={closeOnLink}>
              <HomeLink />
            </span>
            <button
              ref={closeRef}
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              className="inline-flex size-11 cursor-pointer items-center justify-center rounded-control hover:bg-foreground/6 active:bg-foreground/10"
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          <div onClick={closeOnLink} className="flex flex-1 flex-col gap-4 overflow-y-auto px-3.5 py-4">
            <SideNav />
            <div className="flex-1" />
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}
