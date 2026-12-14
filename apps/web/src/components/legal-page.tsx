import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand";
import { Badge, Kicker, cx } from "@/components/ui";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

const DOCS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

/**
 * design/source/legal.dc.html: sticky header, title block, "On this page" list and numbered
 * sections. The wording comes from the legal draft, not the design; Kola pastes the final text.
 */
export function LegalPage({
  current,
  title,
  updated,
  intro,
  sections,
}: {
  current: "/privacy" | "/terms";
  title: string;
  updated: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  const toc = (
    <ol className="py-2">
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
  );

  return (
    <div className="text-base leading-[1.55]">
      <header className="sticky top-0 z-10 border-b border-divider bg-background">
        <nav aria-label="Main" className="mx-auto flex h-16 max-w-[1184px] items-center gap-4 px-4 md:px-8">
          <Link href="/" aria-label="Vywal home" className="mr-auto text-foreground no-underline">
            <Wordmark />
          </Link>
          {DOCS.map((d) => (
            <Link
              key={d.href}
              href={d.href}
              aria-current={d.href === current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center text-[15px] no-underline",
                d.href === current ? "font-semibold text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {d.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex max-w-[1184px] flex-wrap items-start gap-x-16 gap-y-10 px-4 pt-8 pb-16 md:px-8 md:pt-14 md:pb-24">
        <div className="flex flex-[1_1_100%] flex-col gap-3">
          <Kicker className="tracking-[0.12em]">Legal</Kicker>
          <h1 className="text-[44px] leading-none md:text-[64px]">{title}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            <span>Last updated {updated}</span>
            <Badge>Draft for legal review</Badge>
          </div>
          <p className="max-w-[680px] text-lg text-pretty">{intro}</p>
        </div>

        <nav aria-label="On this page" className="w-full border border-divider md:sticky md:top-[88px] md:w-[260px] md:flex-none">
          <details className="group md:hidden">
            <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between px-4 font-heading text-lg font-semibold">
              On this page
              <span aria-hidden className="text-muted group-open:rotate-180">
                ▾
              </span>
            </summary>
            <div className="border-t border-divider">{toc}</div>
          </details>
          <div className="hidden md:block">{toc}</div>
        </nav>

        <article className="flex min-w-0 max-w-[700px] flex-[1_1_520px] flex-col gap-10 text-[17px] leading-[1.7]">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="flex scroll-mt-[88px] flex-col gap-3">
              <h2 className="flex items-baseline gap-3 text-[30px]">
                <span className="font-mono text-sm font-medium text-accent-700">{String(i + 1).padStart(2, "0")}</span>
                {s.title}
              </h2>
              <div className="flex flex-col gap-3 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-[22px]">
                {s.body}
              </div>
            </section>
          ))}
        </article>
      </main>
    </div>
  );
}
