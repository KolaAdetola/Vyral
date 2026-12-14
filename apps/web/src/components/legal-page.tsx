import Link from "next/link";
import type { ReactNode } from "react";

/** Shared frame for /privacy and /terms. Kola pastes the final text into the pages. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">
        ← Vywal
      </Link>
      <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated: {updated}</p>
      <div className="mt-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
        Placeholder text. The final version will replace it before launch.
      </div>
      <div className="legal mt-8 flex flex-col gap-4 text-[15px] leading-relaxed text-foreground/90">{children}</div>
    </main>
  );
}
