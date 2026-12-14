"use client";

/**
 * The connect and disconnect dialogs from design/source/app.dc.html. Connecting explains what
 * Vywal can and can never do before sending the user to the platform's own sign-in page.
 */
import { useState, useTransition } from "react";
import { Check, ChevronRight, ExternalLink, Plus, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button, ButtonLink, PlatformMark, buttonClass } from "@/components/ui";

type ConnectPlatform = "YOUTUBE" | "TIKTOK";

const START: Record<ConnectPlatform, string> = {
  YOUTUBE: "/api/oauth/youtube/start",
  TIKTOK: "/api/oauth/tiktok/start",
};
const NAME: Record<ConnectPlatform, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok" };

const CAN: Record<ConnectPlatform, string[]> = {
  YOUTUBE: [
    "Upload videos to your channel",
    "See your channel name and picture",
    "Read views, likes and comments on videos posted with Vywal",
  ],
  TIKTOK: [
    "Post videos to your TikTok account",
    "See your username and profile picture",
    "Read views, likes, comments and shares on videos posted with Vywal",
  ],
};
const never = (platform: ConnectPlatform) => [
  "Delete or edit your existing videos",
  `See your ${platform === "YOUTUBE" ? "Google" : "TikTok"} password`,
  "Post anything unless you tap Publish",
];

/** "Connect account" (step 1: choose a platform) or "Reconnect" (straight to step 2 for `platform`). */
export function ConnectButton({
  variant = "primary",
  label = "Connect account",
  reconnectHandle,
  platform: reconnectPlatform,
  icon = true,
  className,
}: {
  variant?: "primary" | "secondary";
  label?: string;
  reconnectHandle?: string;
  /** Required with reconnectHandle. */
  platform?: ConnectPlatform;
  icon?: boolean;
  className?: string;
}) {
  const initial = reconnectHandle && reconnectPlatform ? reconnectPlatform : null;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<ConnectPlatform | null>(initial);
  const close = () => {
    setOpen(false);
    setPicked(initial);
  };
  const title = reconnectHandle ? `Reconnect ${reconnectHandle}` : picked ? `Connect ${NAME[picked]}` : "Connect account";

  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)} className={className}>
        {icon && !reconnectHandle ? <Plus size={18} aria-hidden /> : null}
        {label}
      </Button>
      <Dialog open={open} onClose={close} title={title}>
        {!picked ? (
          <>
            <p className="text-muted">Where do you want to post?</p>
            <PlatformChoice platform="YOUTUBE" sub="Channels and Shorts" onPick={() => setPicked("YOUTUBE")} />
            <PlatformChoice platform="TIKTOK" sub="Personal or business accounts" onPick={() => setPicked("TIKTOK")} />
            <div className="flex items-center gap-3 border border-dashed border-divider p-3 text-muted">
              <PlatformMark platform="INSTAGRAM" size={28} className="opacity-50" />
              Instagram · coming soon
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <PlatformMark platform={picked} size={40} />
              <p className="text-sm">You&apos;ll sign in on {NAME[picked]}&apos;s own page. Vywal never sees your password.</p>
            </div>
            <PermissionList title="Vywal will be able to" items={CAN[picked]} ok />
            <PermissionList title="Vywal will never" items={never(picked)} />
            <p className="text-[13px] text-muted">
              Remove access any time from this page or from your {picked === "YOUTUBE" ? "Google account" : "TikTok"} settings.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {!reconnectHandle ? (
                <Button type="button" variant="secondary" onClick={() => setPicked(null)}>
                  Back
                </Button>
              ) : null}
              <ButtonLink href={START[picked]}>
                Continue to {NAME[picked]}
                <ExternalLink size={16} aria-hidden />
              </ButtonLink>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}

function PlatformChoice({
  platform,
  sub,
  onPick,
}: {
  platform: ConnectPlatform;
  sub: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 border border-divider p-3 text-left hover:bg-foreground/4"
    >
      <PlatformMark platform={platform} size={28} />
      <span className="flex flex-1 flex-col leading-snug">
        <span className="font-semibold">{NAME[platform]}</span>
        <span className="text-[13px] text-muted">{sub}</span>
      </span>
      <ChevronRight size={18} aria-hidden />
    </button>
  );
}

function PermissionList({ title, items, ok }: { title: string; items: string[]; ok?: boolean }) {
  const Icon = ok ? Check : X;
  return (
    <div>
      <div className="mb-1.5 text-xs uppercase tracking-[0.08em] text-muted">{title}</div>
      <ul>
        {items.map((item) => (
          <li key={item} className="flex gap-2 py-[5px] text-sm">
            <Icon size={18} aria-hidden className={ok ? "shrink-0 text-ok" : "shrink-0 text-err"} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Disconnect" with the design's confirmation. `action` is the page's server action. */
export function DisconnectButton({
  accountId,
  handle,
  platformName,
  action,
}: {
  accountId: string;
  handle: string;
  platformName: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("ghost", "min-h-10 text-muted")}>
        Disconnect
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Disconnect ${handle}?`} showClose={false}>
        <p className="text-sm">
          Vywal will stop posting to this {platformName} account. Posts already published stay live. Anything queued for
          it will fail.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Keep connected
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const fd = new FormData();
                fd.set("accountId", accountId);
                await action(fd);
                setOpen(false);
              })
            }
          >
            {pending ? "Disconnecting…" : "Disconnect"}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

