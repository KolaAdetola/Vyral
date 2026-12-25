"use client";

import { useId, useState } from "react";
import { cx } from "@/components/ui";

/**
 * The legal pages' "On this page" list, rendered once: always shown on desktop, behind an
 * "On this page" toggle on phones. (Two copies, one hidden per breakpoint, showed up twice in
 * reader mode, copied text and crawlers.)
 */
export function LegalToc({ sections }: { sections: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <nav aria-label="On this page" className="w-full border border-divider md:sticky md:top-[88px] md:w-[260px] md:flex-none">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[52px] w-full cursor-pointer items-center justify-between px-4 text-left font-heading text-lg font-semibold md:hidden"
      >
        On this page
        <span aria-hidden className={cx("text-muted", open && "rotate-180")}>
          ▾
        </span>
      </button>
      <ol id={listId} className={cx("py-2 md:block", open ? "block border-t border-divider md:border-t-0" : "hidden")}>
        {sections.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className="flex min-h-10 items-center gap-2.5 px-4 py-1 text-[15px] text-foreground no-underline hover:text-accent"
            >
              <span className="w-5 font-mono text-xs text-muted">{String(i + 1).padStart(2, "0")}</span>
              {s.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
