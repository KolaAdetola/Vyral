/**
 * The Overview's "Needs attention" list: only what is wrong right now, each with the page to fix it
 * on. An empty list shows "All clear". Pure, so the rules are unit-tested.
 */
import type { AdminStats } from "@vywal/db";

export const HEARTBEAT_STALE_MS = 15 * 60_000;

export interface AttentionItem {
  key: string;
  tone: "danger" | "warning";
  title: string;
  detail: string;
  href: string;
  linkLabel: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function age(iso: string, now: string): string {
  const mins = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60_000));
  if (mins < 120) return `${mins} min`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

/** True when the worker hasn't checked in for over 15 minutes (or ever). */
export function heartbeatStale(s: Pick<AdminStats, "health" | "generatedAt">): boolean {
  const beat = s.health.lastHeartbeat;
  return !beat || Date.parse(s.generatedAt) - Date.parse(beat) > HEARTBEAT_STALE_MS;
}

/** "OK" unless the queue can't be read, the worker is silent, or jobs are stuck. */
export function queueStatus(s: Pick<AdminStats, "health" | "generatedAt">): "ok" | "attention" {
  const h = s.health;
  return h.available && !h.stalled && !heartbeatStale(s) ? "ok" : "attention";
}

export function attentionItems(s: AdminStats, withRange: (href: string) => string = (h) => h): AttentionItem[] {
  const out: AttentionItem[] = [];
  const h = s.health;
  const health = withRange("/admin/health");

  if (!h.available) {
    out.push({
      key: "queue",
      tone: "warning",
      title: "Queue not found",
      detail: "The worker has never started against this database, so no jobs can run.",
      href: health,
      linkLabel: "Health",
    });
  } else {
    if (heartbeatStale(s)) {
      out.push({
        key: "heartbeat",
        tone: "danger",
        title: h.lastHeartbeat ? `Worker silent for ${age(h.lastHeartbeat, s.generatedAt)}` : "Worker has no heartbeat",
        detail: "It hasn't checked in for over 15 minutes. Check the worker on Render and its /health ping.",
        href: health,
        linkLabel: "Health",
      });
    }
    if (h.queued > 0 && (h.stalled || heartbeatStale(s))) {
      out.push({
        key: "queued",
        tone: "danger",
        title: `${plural(h.queued, "job")} waiting`,
        detail: h.stalled ? "Jobs have waited over 15 minutes and none has finished in that time." : "They'll run when the worker is back.",
        href: health,
        linkLabel: "Health",
      });
    }
    if (h.failed > 0) {
      out.push({
        key: "failed-jobs",
        tone: "warning",
        title: `${plural(h.failed, "failed job")}`,
        detail: "Jobs that ran out of retries. Their error codes are on Health.",
        href: health,
        linkLabel: "Health",
      });
    }
  }

  if (s.posts.failed > 0) {
    const top = s.posts.topErrors[0];
    out.push({
      key: "failed-targets",
      tone: "danger",
      title: `${plural(s.posts.failed, "failed post")} in this range`,
      detail: top ? `Most common error: ${top.code} (${top.count.toLocaleString("en-GB")}).` : "See Posts for the error codes.",
      href: withRange("/admin/posts"),
      linkLabel: "Posts",
    });
  }
  if (s.accounts.disconnectedOrExpired > 0) {
    out.push({
      key: "accounts",
      tone: "warning",
      title: `${plural(s.accounts.disconnectedOrExpired, "account")} disconnected or expired`,
      detail: "Their owners need to reconnect before they can publish.",
      href: withRange("/admin/usage"),
      linkLabel: "Usage",
    });
  }
  if (s.users.unverified > 0) {
    out.push({
      key: "unverified",
      tone: "warning",
      title: `${plural(s.users.unverified, "user")} not verified`,
      detail: "Signed up with email in this range and haven't opened the verification link.",
      href: withRange("/admin/users"),
      linkLabel: "Users",
    });
  }
  return out;
}
