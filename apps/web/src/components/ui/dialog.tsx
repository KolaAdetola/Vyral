"use client";

/**
 * The design's dialog: a square panel on a dimmed backdrop. Built on the native <dialog> element,
 * so focus moves into it, Escape closes it and the rest of the page is inert while it is open.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dialog({
  open,
  onClose,
  title,
  children,
  closeLabel = "Close",
  showClose = true,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  closeLabel?: string;
  showClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // a tap on the backdrop
      }}
      className="m-auto w-[calc(100%-32px)] max-w-[480px] border border-divider bg-background p-0 text-foreground shadow-lg backdrop:bg-neutral-100/55"
    >
      <div className="flex max-h-[85dvh] flex-col gap-4 overflow-auto p-5">
        <div className="flex items-center justify-between gap-2">
          <h3>{title}</h3>
          {showClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="-mr-2 inline-flex size-11 cursor-pointer items-center justify-center hover:bg-accent/10"
            >
              <X size={20} aria-hidden />
            </button>
          ) : null}
        </div>
        {children}
      </div>
    </dialog>
  );
}
