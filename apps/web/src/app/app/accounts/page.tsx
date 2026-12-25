import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { ArrowRight, CircleCheck, Link as LinkIcon, Unlink } from "lucide-react";
import { workspaceDb, type SocialAccountStatus } from "@vywal/db";
import { getApiContext, getCurrentContext, hasRole } from "@/lib/context";
import { disconnectAccount } from "@/lib/accounts";
import { fmtDate } from "@/lib/format";
import { refreshStaleTikTokProfilesWithin } from "@/lib/tiktok-profile";
import { ConnectButton, DisconnectButton } from "@/components/account-actions";
import { Alert, Avatar, Badge, ButtonLink, Corners, EmptyState, Kicker, PageHeader, PLATFORM, PlatformMark, Skeleton, type PlatformKey, type Tone } from "@/components/ui";
import type { LucideIcon } from "lucide-react";

export const metadata: Metadata = { title: "Connected accounts · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Messages for /app/accounts?error=<code>&platform=<youtube|tiktok> (TikTok when absent). */
function errorMessage(code: string, platform: string): string {
  const name = platform === "youtube" ? "YouTube" : "TikTok";
  const messages: Record<string, string> = {
    denied: `${name} wasn't connected: the request was cancelled.`,
    exchange: `${name} didn't accept the connection. Try again.`,
    config: `${name} isn't set up on this server yet (missing ${name} app settings).`,
    forbidden: "Only editors and admins can connect accounts.",
    unverified: "Verify your email before you connect accounts. Check your inbox for the link, then try again.",
    expired: "The connect link expired. Try again.",
    used: "That connect link was already used. Try again.",
    no_channel: "That Google account has no YouTube channel. Create one on YouTube, then connect again.",
    scope:
      "Vywal needs permission to manage your YouTube videos to post for you. Connect again and leave that box ticked.",
  };
  return messages[code] ?? `The ${name} connection couldn't be checked. Try again.`;
}

const STATUS: Record<SocialAccountStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  ACTIVE: { label: "Connected", tone: "ok", icon: CircleCheck },
  EXPIRED: { label: "Needs reconnect", tone: "err", icon: Unlink },
  REVOKED: { label: "Needs reconnect", tone: "err", icon: Unlink },
  DISCONNECTED: { label: "Disconnected", tone: "neutral", icon: Unlink },
};

async function disconnect(formData: FormData) {
  "use server";
  const ctx = await getApiContext();
  if (!ctx || !hasRole(ctx, "EDITOR")) return;
  await disconnectAccount(ctx, String(formData.get("accountId") ?? ""));
  revalidatePath("/app/accounts");
  revalidatePath("/app", "layout");
}

async function Notice({ searchParams }: { searchParams: SearchParams }) {
  const p = await searchParams;
  if (p.connected === "tiktok") return <Alert tone="success">TikTok connected. You can post to it from New post.</Alert>;
  if (p.connected === "youtube") return <Alert tone="success">YouTube channel connected.</Alert>;
  if (typeof p.error === "string") {
    return <Alert tone="danger">{errorMessage(p.error, typeof p.platform === "string" ? p.platform : "tiktok")}</Alert>;
  }
  return null;
}

/** First run: an account is connected, so step 2 is done; point at the first upload. */
function OnboardingNext() {
  return (
    <div className="blueprint flex flex-wrap items-center gap-3.5 p-4">
      <Corners />
      <CircleCheck size={24} aria-hidden className="shrink-0 text-ok" />
      <div className="flex-[1_1_200px]">
        <div className="font-semibold">Step 2 done. Next: upload your first video.</div>
        <div className="text-sm text-muted">You can connect more accounts now or later.</div>
      </div>
      <ButtonLink href="/app/posts/new">
        Upload a video
        <ArrowRight size={18} aria-hidden />
      </ButtonLink>
    </div>
  );
}

const TITLE = "Connected accounts";
const DESCRIPTION = "Accounts this workspace can post to.";

async function AccountList({ notice }: { notice: ReactNode }) {
  const ctx = await getCurrentContext();
  const canEdit = hasRole(ctx, "EDITOR");
  const db = workspaceDb(ctx.workspaceId);
  // TikTok avatar URLs expire: re-read stale names and avatars first (capped at 3 s, never throws).
  await refreshStaleTikTokProfilesWithin(ctx);
  const [accounts, everUploaded] = await Promise.all([
    db.socialAccount.findMany({
      where: { status: { not: "DISCONNECTED" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, platform: true, displayName: true, avatarUrl: true, status: true, createdAt: true },
    }),
    db.video.count({ take: 1 }),
  ]);
  // First run (step 2 of 3) lasts until the workspace's first upload; the data drives it, so it
  // survives the TikTok OAuth round trip.
  const firstRun = everUploaded === 0;

  if (accounts.length === 0) {
    return (
      <>
        {firstRun ? <Kicker>Step 2 of 3 · Connect where you&apos;ll post</Kicker> : null}
        <PageHeader title={TITLE} description={DESCRIPTION} />
        {notice}
        <EmptyState icon={LinkIcon} title="No accounts connected" action={canEdit ? <ConnectButton icon={false} /> : null}>
          Connect a YouTube channel or TikTok account. You&apos;ll approve access on their site, and can remove it any
          time.
        </EmptyState>
      </>
    );
  }

  const groups = (["YOUTUBE", "TIKTOK"] as const)
    .map((platform) => ({ platform, list: accounts.filter((a) => a.platform === platform) }))
    .filter((g) => g.list.length > 0);

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        action={canEdit ? <ConnectButton variant="secondary" /> : null}
      />
      {notice}
      {firstRun ? <OnboardingNext /> : null}
      {groups.map((g) => (
        <section key={g.platform} aria-labelledby={`group-${g.platform}`} className="flex flex-col">
          <h2
            id={`group-${g.platform}`}
            className="flex items-center gap-2 border-b border-divider pb-2.5 text-lg leading-none"
          >
            <PlatformMark platform={g.platform} size={20} />
            {PLATFORM[g.platform].name}
          </h2>
          <ul>
            {g.list.map((a) => {
              const s = STATUS[a.status];
              const broken = a.status === "EXPIRED" || a.status === "REVOKED";
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-3 border-b border-hairline py-3">
                  <Avatar src={a.avatarUrl} name={a.displayName} size={40} />
                  <span className="flex min-w-0 flex-[1_1_140px] flex-col leading-snug">
                    <span className="truncate font-semibold">{a.displayName}</span>
                    <span className="text-[13px] text-muted">Connected {fmtDate(a.createdAt)}</span>
                  </span>
                  <Badge tone={s.tone} icon={s.icon}>
                    {s.label}
                  </Badge>
                  {canEdit && broken ? (
                    <ConnectButton
                      label="Reconnect"
                      reconnectHandle={a.displayName}
                      platform={g.platform}
                      className="min-h-10"
                    />
                  ) : null}
                  {canEdit && !broken ? (
                    <DisconnectButton
                      accountId={a.id}
                      handle={a.displayName}
                      platformName={PLATFORM[g.platform as PlatformKey].name}
                      action={disconnect}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex items-center gap-2.5 text-sm text-muted">
        <PlatformMark platform="INSTAGRAM" size={20} className="opacity-50" />
        Instagram · coming soon
      </div>
    </>
  );
}

export default function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  const notice = (
    <Suspense fallback={null}>
      <Notice searchParams={searchParams} />
    </Suspense>
  );
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title={TITLE} description={DESCRIPTION} />
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading accounts">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        </>
      }
    >
      <AccountList notice={notice} />
    </Suspense>
  );
}
