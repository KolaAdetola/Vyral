import Link from "next/link";
import {
  Briefcase,
  CalendarClock,
  ChartLine,
  KeyRound,
  LayoutGrid,
  Lock,
  MapPin,
  PenLine,
  Plus,
  RefreshCw,
  Scissors,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { VIDEO_LIMITS } from "@vywal/shared";
import { HomeLink } from "@/components/brand";
import { JoinLink } from "@/components/join-link";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Corners, Kicker, PlatformMark, buttonClass } from "@/components/ui";
import { WaitlistForm } from "@/components/waitlist-form";

/*
 * design/source/landing.dc.html. Every "Get early access" goes to the waitlist form in #join;
 * "Log in" stays for people who already have an account. Left out until they exist: the pricing
 * table (billing is Phase 2) and the live product preview.
 */

/** Public by design, read at build time. Empty in local development: the form then skips the check. */
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || undefined;

const MAX_MB = Math.round(VIDEO_LIMITS.maxSizeBytes / (1024 * 1024));

const BEFORE: { icon: LucideIcon; text: string; n: string }[] = [
  { icon: Upload, text: "Upload the same file to each app", n: "×2" },
  { icon: PenLine, text: "Write the caption again for each", n: "×2" },
  { icon: LayoutGrid, text: "Open each app to check results", n: "×2" },
];
const AFTER: typeof BEFORE = [
  { icon: Upload, text: "Upload once", n: "×1" },
  { icon: PenLine, text: "One caption, adjusted per platform", n: "×1" },
  { icon: ChartLine, text: "All results on one screen", n: "×1" },
];
const STEPS = [
  {
    n: "01",
    icon: Upload,
    title: "Upload your video once",
    text: "Add an MP4 or MOV from your phone or computer. If the connection drops, you can retry without starting over.",
  },
  {
    n: "02",
    icon: PenLine,
    title: "Customise the caption",
    text: "Use one caption everywhere, or tweak it for YouTube and TikTok. Limits are checked as you type.",
  },
  {
    n: "03",
    icon: Send,
    title: "Publish and track",
    text: "Send to every account at once, watch each post go live, then compare results side by side.",
  },
];
const FEATURES = [
  { icon: PenLine, title: "Captions per platform", text: "Write once, then adjust the caption for YouTube or TikTok without starting over." },
  { icon: Send, title: "Several accounts at once", text: "Pick every channel and account the video should go to and publish in one go." },
  {
    icon: Briefcase,
    title: "Workspaces for clients",
    text: "Keep each client's accounts, videos and team separate, with Admin, Editor and Viewer roles.",
  },
  { icon: RefreshCw, title: "Clear status, easy retries", text: "See queued, posting, published or failed for every account. Retry only what failed." },
  { icon: ChartLine, title: "Stats in one place", text: "Views, likes, comments and shares from each platform, side by side." },
  { icon: Smartphone, title: "Made for phones and slow data", text: "Light pages, uploads built for slow connections, and clear errors when something goes wrong." },
];
const AUDIENCE = [
  { icon: User, title: "Creators", text: "Post to all your channels in minutes and spend the time on your next video." },
  { icon: Scissors, title: "Clippers", text: "Send clips to every account you run without uploading each one again." },
  { icon: Users, title: "Managers and agencies", text: "Run every client from one login, with roles for your team." },
];
const TRUST = [
  {
    icon: ShieldCheck,
    title: "Official permissions",
    text: "Vywal connects through YouTube's and TikTok's own sign-in and asks only for what it needs to post and read stats.",
  },
  {
    icon: KeyRound,
    title: "We never see your platform passwords",
    text: "You approve access on YouTube's or TikTok's own site. Your YouTube and TikTok passwords stay with them.",
  },
  { icon: Lock, title: "Encrypted tokens", text: "The keys that let Vywal post for you are encrypted at rest and never shown in the app." },
  { icon: Trash2, title: "Leave any time", text: "Disconnect an account whenever you want, and ask us to delete your data." },
];
const FAQS = [
  ["Which platforms does Vywal support?", "YouTube, including Shorts, and TikTok. Instagram is next, and more platforms are planned."],
  [
    "What videos can I upload?",
    `MP4 or MOV files, up to ${VIDEO_LIMITS.maxDurationSec} seconds long and up to ${MAX_MB} MB. Vywal checks this before the upload starts, so you know straight away.`,
  ],
  [
    "Do I need to give Vywal my YouTube or TikTok password?",
    "No. You sign in on YouTube's or TikTok's own page and approve access there. Vywal never sees or stores your YouTube or TikTok password.",
  ],
  ["Can I manage several clients?", "Yes. Each client gets a workspace with its own accounts, videos and team members."],
  [
    "What happens if a post fails?",
    "You see which account failed, why, and what to do about it. The other accounts aren't affected.",
  ],
  ["Can I delete my data?", "Yes. Disconnect any account at any time, and ask us to delete your workspace or your whole Vywal account."],
  ["When is Instagram coming?", "We're building it now."],
] as const;

const SECTION = "mx-auto max-w-[1184px] px-4 py-16 md:px-8 md:py-[104px]";
const H2 = "text-[36px] md:text-[52px]";

function SectionHead({ kicker, id, title }: { kicker: string; id: string; title: string }) {
  return (
    <div className="flex max-w-[760px] flex-col gap-3">
      <Kicker className="tracking-[0.12em]">{kicker}</Kicker>
      <h2 id={id} className={H2}>
        {title}
      </h2>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="text-base leading-[1.55]">
      <header className="sticky top-0 z-20 border-b border-divider bg-background">
        <nav aria-label="Main" className="mx-auto flex h-[60px] max-w-[1184px] items-center gap-2 px-4 md:h-[72px] md:gap-5 md:px-8">
          <HomeLink className="mr-auto" />
          {[
            ["How it works", "#how"],
            ["Features", "#features"],
            ["FAQ", "#faq"],
          ].map(([label, href]) => (
            <a key={href} href={href} className="hidden text-[15px] text-foreground no-underline hover:text-accent md:inline">
              {label}
            </a>
          ))}
          <Link href="/login" className={buttonClass("ghost", "min-w-11")}>
            Log in
          </Link>
          <JoinLink className={buttonClass("primary")}>
            <Corners />
            <span className="md:hidden">Early access</span>
            <span className="hidden md:inline">Get early access</span>
          </JoinLink>
        </nav>
      </header>

      <main id="top">
        <section aria-labelledby="hero-h" className="mx-auto flex max-w-[1184px] flex-col gap-6 px-4 pt-10 pb-14 md:px-8 md:pt-[72px] md:pb-24">
          <JoinLink className="self-start no-underline">
            <Badge tone="accent" icon={Sparkles} className="px-2.5 py-[5px] text-[13px] transition-colors duration-150 hover:text-foreground">
              Join the waitlist
            </Badge>
          </JoinLink>
          <h1 id="hero-h" className="text-[52px] leading-[0.95] tracking-[-0.025em] md:text-[84px]">
            Upload once.
            <br />
            Post everywhere.
          </h1>
          <p className="max-w-[560px] text-lg text-pretty md:text-xl">
            Publish one video to YouTube and TikTok with a caption made for each, then track every post from one place.
          </p>
          <div className="flex flex-wrap gap-3">
            <JoinLink className={buttonClass("primary", "min-h-12 px-5")}>
              <Corners />
              Get early access
            </JoinLink>
            <a href="#how" className={buttonClass("secondary", "min-h-12 px-5")}>
              See how it works
            </a>
          </div>
          <p className="flex items-center gap-2 text-sm text-muted">
            <MapPin size={16} aria-hidden />
            Built for creators and managers in Nigeria and beyond.
          </p>
        </section>

        <section aria-label="Supported platforms" className="border-y border-divider">
          <div className="mx-auto flex max-w-[1184px] flex-wrap items-center gap-x-7 gap-y-3 px-4 py-5 md:px-8">
            <span className="text-xs tracking-[0.1em] text-muted uppercase">Publish to</span>
            <span className="inline-flex items-center gap-2.5 font-medium">
              <PlatformMark platform="YOUTUBE" size={24} />
              YouTube
            </span>
            <span className="inline-flex items-center gap-2.5 font-medium">
              <PlatformMark platform="TIKTOK" size={24} />
              TikTok
            </span>
            <span className="inline-flex items-center gap-2.5 font-medium text-muted">
              <PlatformMark platform="INSTAGRAM" size={24} className="opacity-55" />
              Instagram
              <Badge tone="outline">Coming soon</Badge>
            </span>
            <span className="text-sm text-muted">More platforms are planned.</span>
          </div>
        </section>

        <section aria-labelledby="problem-h" className={`${SECTION} flex flex-col gap-9`}>
          <div className="flex max-w-[760px] flex-col gap-3">
            <Kicker className="tracking-[0.12em]">The problem</Kicker>
            <h2 id="problem-h" className={H2}>
              One video shouldn&apos;t mean three rounds of work.
            </h2>
            <p className="text-lg text-pretty text-muted">
              Today you upload the same file to every app, rewrite the caption each time, then open each app again to see
              what worked. With a few clients, that&apos;s most of your day.
            </p>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {[
              { title: "Before", tag: "Every video, every app", rows: BEFORE, tone: "neutral" as const },
              { title: "With Vywal", tag: "Once, from one screen", rows: AFTER, tone: "accent" as const },
            ].map((col) => (
              <div key={col.title} className="blueprint flex flex-col gap-3 p-5 md:p-8">
                <Corners />
                <div className="flex items-center justify-between gap-2">
                  <h3>{col.title}</h3>
                  <Badge tone={col.tone}>{col.tag}</Badge>
                </div>
                {col.rows.map((r) => (
                  <div key={r.text} className="flex items-center gap-3 border-b border-hairline py-2.5 last:border-b-0">
                    <r.icon size={20} aria-hidden className={col.tone === "accent" ? "text-accent-700" : "text-muted"} />
                    <span className="flex-1">{r.text}</span>
                    <span className="font-heading text-xl font-semibold tabular-nums">{r.n}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        <section id="how" aria-labelledby="how-h" className="border-y border-divider bg-surface">
          <div className={`${SECTION} flex flex-col gap-10`}>
            <SectionHead kicker="How it works" id="how-h" title="Three steps, one screen." />
            <ol className="grid gap-8 md:grid-cols-3">
              {STEPS.map((s) => (
                <li key={s.n} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between border-b border-divider pb-3">
                    <span className="font-mono text-sm text-accent-700">{s.n}</span>
                    <s.icon size={28} aria-hidden className="text-accent-700" />
                  </div>
                  <h3>{s.title}</h3>
                  <p className="text-pretty text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="features" aria-labelledby="features-h" className={`${SECTION} flex flex-col gap-10`}>
          <SectionHead kicker="Features" id="features-h" title="Everything between “upload” and “it's live”." />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5">
            {FEATURES.map((f) => (
              <div key={f.title} className="blueprint flex flex-col gap-2 p-5">
                <Corners />
                <f.icon size={26} aria-hidden className="text-accent-700" />
                <div className="font-heading text-[19px] leading-tight font-semibold">{f.title}</div>
                <p className="text-sm text-pretty opacity-80">{f.text}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-muted">
            <span className="text-xs tracking-[0.1em] uppercase">Coming soon</span>
            <span className="inline-flex items-center gap-2">
              <CalendarClock size={18} aria-hidden />
              Scheduling
            </span>
            <span className="inline-flex items-center gap-2">
              <Scissors size={18} aria-hidden />
              Trim and crop
            </span>
            <span className="inline-flex items-center gap-2">
              <PlatformMark platform="INSTAGRAM" size={18} className="opacity-55" />
              Instagram
            </span>
          </div>
        </section>

        <section aria-labelledby="who-h" className="border-y border-divider bg-surface">
          <div className={`${SECTION} flex flex-col gap-10`}>
            <SectionHead kicker="Who it's for" id="who-h" title="For anyone posting video for a living." />
            <div className="grid gap-5 md:grid-cols-3">
              {AUDIENCE.map((a) => (
                <div key={a.title} className="blueprint flex flex-col gap-3 bg-background p-5 md:p-8">
                  <Corners />
                  <a.icon size={28} aria-hidden className="text-accent-700" />
                  <h3>{a.title}</h3>
                  <p className="text-pretty text-muted">{a.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="trust-h" className={`${SECTION} flex flex-col gap-10`}>
          <SectionHead kicker="Trust and safety" id="trust-h" title="Your accounts stay yours." />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-8">
            {TRUST.map((t) => (
              <div key={t.title} className="flex flex-col gap-2">
                <t.icon size={26} aria-hidden className="text-accent-700" />
                <h3 className="text-[22px]">{t.title}</h3>
                <p className="text-pretty text-muted">{t.text}</p>
              </div>
            ))}
          </div>
          <p className="max-w-[760px] text-sm text-pretty text-muted">
            Vywal uses YouTube API Services. By connecting YouTube you agree to the YouTube Terms of Service and the Google
            Privacy Policy. Read our{" "}
            <Link href="/privacy" className="text-accent-700">
              Privacy policy
            </Link>{" "}
            and{" "}
            <Link href="/terms" className="text-accent-700">
              Terms of service
            </Link>
            .
          </p>
        </section>

        <section id="faq" aria-labelledby="faq-h" className="border-t border-divider">
          <div className={`${SECTION} grid gap-10 md:grid-cols-[1fr_2fr]`}>
            <SectionHead kicker="FAQ" id="faq-h" title="Questions, answered." />
            <div className="border-t border-divider">
              {FAQS.map(([q, a], i) => (
                <details key={q} open={i === 0} className="group border-b border-divider">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-heading text-xl font-semibold">
                    {q}
                    <Plus size={20} aria-hidden className="shrink-0 transition-transform group-open:rotate-45" />
                  </summary>
                  <p className="pb-4 text-pretty text-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="join" aria-labelledby="join-h" className="scroll-mt-[60px] border-t border-divider bg-field md:scroll-mt-[72px]">
          <div className={`${SECTION} grid items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]`}>
            <div className="flex flex-col gap-4">
              <h2 id="join-h" className="text-[48px] leading-[0.95] md:text-[72px]">
                Upload once.
                <br />
                Post everywhere.
              </h2>
              <p className="max-w-[480px] text-lg text-pretty">
                Join the early-access list. We&apos;ll email you when your invite is ready.
              </p>
              <p className="text-muted">Free during the beta. No card needed.</p>
              <p className="text-sm text-muted">
                Already invited?{" "}
                <Link href="/login" className="text-accent-700 hover:text-accent">
                  Log in or create your account
                </Link>
                .
              </p>
            </div>
            <WaitlistForm siteKey={TURNSTILE_SITE_KEY} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
