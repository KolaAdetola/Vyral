/**
 * How a post target's state reads on screen (design/source/app.dc.html "Posts" and post detail).
 * Pure, so the wording for every status and error type is unit-tested.
 */

export type TargetStatus = "QUEUED" | "POSTING" | "PUBLISHED" | "FAILED";

export interface TargetState {
  status: TargetStatus;
  platformStatus: string | null;
  errorType: string | null;
  attempts: number;
}

export type StatusTone = "neutral" | "accent" | "ok" | "err";

const NAMES: Record<string, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok", INSTAGRAM: "Instagram" };
/** "YouTube" for "YOUTUBE"; unknown values pass through. */
export const platformName = (platform: string) => NAMES[platform] ?? platform;

/** The status tag: Queued, Posting (Uploading / Processing while POSTING), Published, Failed. */
export function statusTag(t: TargetState): { label: string; tone: StatusTone } {
  switch (t.status) {
    case "PUBLISHED":
      return { label: "Published", tone: "ok" };
    case "FAILED":
      return { label: "Failed", tone: "err" };
    case "POSTING":
      if (t.platformStatus === "UPLOADING") return { label: "Uploading", tone: "accent" };
      if (t.platformStatus === "PROCESSING") return { label: "Processing", tone: "accent" };
      return { label: "Posting", tone: "accent" };
    default:
      return { label: t.attempts > 0 ? "Waiting to retry" : "Queued", tone: "neutral" };
  }
}

export interface Step {
  label: string;
  detail: string;
  state: "done" | "current" | "waiting" | "failed";
}

/** The three-step progress row: Queued, Posting, then Published or Failed. */
export function progressSteps(t: TargetState, platform = "TIKTOK"): Step[] {
  const reached = t.status === "QUEUED" ? 0 : t.status === "POSTING" ? 1 : 2;
  const failed = t.status === "FAILED";
  const posting =
    t.platformStatus === "UPLOADING" ? "Uploading" : t.platformStatus === "PROCESSING" ? `${platformName(platform)} is processing` : "Sending";
  const detail = ["In line", posting, failed ? "Stopped" : "Live"];
  return ["Queued", "Posting", failed ? "Failed" : "Published"].map((label, i) => ({
    label,
    detail: i < reached ? "Done" : i === reached ? detail[i]! : "Waiting",
    state: i < reached ? "done" : i === reached ? (failed && i === 2 ? "failed" : i === 2 ? "done" : "current") : "waiting",
  }));
}

/** What went wrong and what to do, by the adapter's normalized error type (CLAUDE.md rule 4). */
export function failureCopy(errorType: string | null, platform = "TIKTOK"): { title: string; todo: string; reconnect: boolean } {
  const name = platformName(platform);
  switch (errorType) {
    case "AUTH_EXPIRED":
      return {
        title: `Couldn't post: ${name} access expired`,
        todo: "Reconnect the account, then publish again. Your video is still in your library.",
        reconnect: true,
      };
    case "RATE_LIMITED":
      return { title: `Couldn't post: ${name} is limiting posts`, todo: "Wait a few minutes, then publish again.", reconnect: false };
    case "PLATFORM_DOWN":
      return {
        title: `Couldn't post: ${name} didn't respond`,
        todo: `This is usually temporary on ${name}'s side. Wait 10 minutes, then publish again.`,
        reconnect: false,
      };
    case "INVALID_MEDIA":
      return {
        title: `Couldn't post: ${name} didn't accept the video`,
        todo: `Check the video and the ${name} settings, then publish again.`,
        reconnect: false,
      };
    default:
      return { title: `Couldn't post to ${name}`, todo: "Try publishing again. If it keeps failing, contact us.", reconnect: false };
  }
}

/** The line under the title: "Published to 1 of 1", "Failed on 1 of 1", "Posting now…". */
export function postSummary(targets: TargetState[]): { text: string; tone: "ok" | "err" | "accent" } {
  const failed = targets.filter((t) => t.status === "FAILED").length;
  const published = targets.filter((t) => t.status === "PUBLISHED").length;
  if (failed > 0) return { text: `Failed on ${failed} of ${targets.length}`, tone: "err" };
  if (published === targets.length) return { text: `Published to ${published} of ${targets.length}`, tone: "ok" };
  return { text: "Posting now…", tone: "accent" };
}
