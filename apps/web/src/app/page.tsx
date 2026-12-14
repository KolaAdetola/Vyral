import Image from "next/image";
import Link from "next/link";
import { buttonClass } from "@/components/ui";

const POINTS = [
  { title: "Upload once", body: "One video, sent to TikTok and YouTube. Instagram is next." },
  { title: "Made for your phone", body: "Built for mobile and slow connections. Uploads pick up where they stopped." },
  { title: "See what works", body: "Every post's views and likes, from every platform, in one place." },
];

export default function Landing() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-4 py-10 sm:py-16">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          <Image src="/brand/vywal-icon.svg" alt="" width={36} height={36} priority />
          <span className="text-xl font-semibold tracking-tight">Vywal</span>
        </span>
        <Link href="/login" className={buttonClass("ghost")}>
          Sign in
        </Link>
      </header>
      <section className="flex flex-col gap-5">
        <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
          Post everywhere.
          <br />
          <span className="text-accent">Go vywal.</span>
        </h1>
        <p className="max-w-xl text-lg text-muted">
          Vywal is for creators and social media managers: upload a video once, publish it to every platform, and track
          how each post performs in one place.
        </p>
        <div>
          <Link href="/login" className={buttonClass("primary", "px-6")}>
            Get started
          </Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {POINTS.map((p) => (
          <div key={p.title} className="rounded-xl border border-border bg-surface p-4">
            <h2 className="font-semibold">{p.title}</h2>
            <p className="mt-1 text-sm text-muted">{p.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
