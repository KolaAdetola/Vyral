import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { Suspense } from "react";
import { workspaceDb, type SocialAccountStatus } from "@vywal/db";
import { getApiContext, getCurrentContext, hasRole } from "@/lib/context";
import { disconnectAccount } from "@/lib/tiktok-connect";
import { Alert, Badge, buttonClass, Card, EmptyState, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Accounts · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERRORS: Record<string, string> = {
  denied: "TikTok wasn't connected: the request was cancelled.",
  exchange: "TikTok didn't accept the connection. Try again.",
  config: "TikTok isn't set up on this server yet (missing TikTok app settings).",
  forbidden: "Only editors and admins can connect accounts.",
  expired: "The connect link expired. Try again.",
  used: "That connect link was already used. Try again.",
};

const STATUS: Record<SocialAccountStatus, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  ACTIVE: { label: "Connected", tone: "success" },
  EXPIRED: { label: "Needs reconnecting", tone: "warning" },
  REVOKED: { label: "Access removed", tone: "danger" },
  DISCONNECTED: { label: "Disconnected", tone: "neutral" },
};

async function disconnect(formData: FormData) {
  "use server";
  const ctx = await getApiContext();
  if (!ctx || !hasRole(ctx, "EDITOR")) return;
  await disconnectAccount(ctx, String(formData.get("accountId") ?? ""));
  revalidatePath("/app/accounts");
}

function Avatar({ src, name }: { src: string | null; name: string }) {
  if (!src) {
    return (
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface-2 text-lg font-semibold text-accent">
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- TikTok CDN avatars; no remote image config needed
  return <img src={src} alt="" width={48} height={48} className="size-12 shrink-0 rounded-full object-cover" />;
}

async function Notice({ searchParams }: { searchParams: SearchParams }) {
  const p = await searchParams;
  if (p.connected === "tiktok") return <Alert tone="success">TikTok connected.</Alert>;
  if (typeof p.error === "string") {
    return <Alert tone="danger">{ERRORS[p.error] ?? "The TikTok connection couldn't be checked. Try again."}</Alert>;
  }
  return null;
}

async function AccountList() {
  const ctx = await getCurrentContext();
  const canEdit = hasRole(ctx, "EDITOR");
  const accounts = await workspaceDb(ctx.workspaceId).socialAccount.findMany({
    where: { status: { not: "DISCONNECTED" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, platform: true, displayName: true, avatarUrl: true, status: true },
  });
  const tiktok = accounts.filter((a) => a.platform === "TIKTOK");
  const youtube = accounts.filter((a) => a.platform === "YOUTUBE");

  return (
    <>
      <section className="flex flex-col gap-3" aria-labelledby="tiktok-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="tiktok-heading" className="text-lg font-semibold">
            TikTok
          </h2>
          {canEdit && tiktok.length > 0 ? (
            <a href="/api/oauth/tiktok/start" className={buttonClass("secondary")}>
              Connect another
            </a>
          ) : null}
        </div>
        {tiktok.length === 0 ? (
          <EmptyState
            title="No TikTok account connected"
            action={
              canEdit ? (
                <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
                  Connect TikTok
                </a>
              ) : null
            }
          >
            Connect TikTok so Vywal can post your videos there.
          </EmptyState>
        ) : (
          tiktok.map((a) => {
            const s = STATUS[a.status];
            const needsReconnect = a.status === "EXPIRED" || a.status === "REVOKED";
            return (
              <Card key={a.id}>
                <div className="flex items-center gap-3">
                  <Avatar src={a.avatarUrl} name={a.displayName} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{a.displayName}</div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                </div>
                {canEdit ? (
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                    {needsReconnect ? (
                      <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
                        Reconnect
                      </a>
                    ) : null}
                    <form action={disconnect}>
                      <input type="hidden" name="accountId" value={a.id} />
                      <button type="submit" className={buttonClass("danger", "w-full sm:w-auto")}>
                        Disconnect
                      </button>
                    </form>
                  </div>
                ) : null}
              </Card>
            );
          })
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="youtube-heading">
        <h2 id="youtube-heading" className="text-lg font-semibold">
          YouTube
        </h2>
        <Card>
          {youtube.length > 0 ? (
            <ul className="mb-3 flex flex-col gap-2">
              {youtube.map((a) => (
                <li key={a.id} className="flex items-center gap-3">
                  <Avatar src={a.avatarUrl} name={a.displayName} />
                  <span className="min-w-0 flex-1 truncate font-medium">{a.displayName}</span>
                  <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-sm text-muted">Connecting YouTube from here is coming soon.</p>
          <button type="button" disabled className={buttonClass("secondary", "mt-3 w-full sm:w-auto")}>
            Connect YouTube
          </button>
        </Card>
      </section>
    </>
  );
}

export default function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <h1 className="text-2xl font-semibold">Accounts</h1>
      <Suspense fallback={null}>
        <Notice searchParams={searchParams} />
      </Suspense>
      <Suspense
        fallback={
          <div className="py-10">
            <Spinner label="Loading accounts" />
          </div>
        }
      >
        <AccountList />
      </Suspense>
    </>
  );
}
