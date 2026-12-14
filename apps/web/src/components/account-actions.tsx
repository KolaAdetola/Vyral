"use client";

/**
 * The connect and disconnect dialogs from design/source/app.dc.html. Connecting explains what
 * Vywal can and can never do before sending the user to the platform's own sign-in page.
 */
import { useState, useTransition } from "react";
import { Check, ChevronRight, ExternalLink, Plus, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Button, ButtonLink, PlatformMark, buttonClass, type PlatformKey } from "@/components/ui";

const TIKTOK_START = "/api/oauth/tiktok/start";

const CAN: Record<"TIKTOK", string[]> = {
  TIKTOK: [
    "Post videos to your TikTok account",
    "See your username and profile picture",
    "Read views, likes, comments and shares on videos posted with Vywal",
  ],
};
const NEVER = ["Delete or edit your existing videos", "See your TikTok password", "Post anything unless you tap Publish"];

/** "Connect account" (step 1: choose a platform) or "Reconnect" (straight to step 2). */
export function ConnectButton({
  variant = "primary",
  label = "Connect account",
  reconnectHandle,
  icon = true,
  className,
}: {
  variant?: "primary" | "secondary";
  label?: string;
  reconnectHandle?: string;
  icon?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(reconnectHandle ? 2 : 1);
  const close = () => {
    setOpen(false);
    setStep(reconnectHandle ? 2 : 1);
  };

  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)} className={className}>
        {icon && !reconnectHandle ? <Plus size={18} aria-hidden /> : null}
        {label}
      </Button>
      <Dialog open={open} onClose={close} title={reconnectHandle ? `Reconnect ${reconnectHandle}` : step === 1 ? "Connect account" : "Connect TikTok"}>
        {step === 1 ? (
          <>
            <p className="text-muted">Where do you want to post?</p>
            <PlatformChoice
              platform="TIKTOK"
              sub="Personal or business accounts"
              onPick={() => setStep(2)}
            />
            <PlatformChoice platform="YOUTUBE" sub="Channels and Shorts" soon />
            <div className="flex items-center gap-3 border border-dashed border-divider p-3 text-muted">
              <PlatformMark platform="INSTAGRAM" size={28} className="opacity-50" />
              Instagram · coming soon
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <PlatformMark platform="TIKTOK" size={40} />
              <p className="text-sm">You&apos;ll sign in on TikTok&apos;s own page. Vywal never sees your password.</p>
            </div>
            <PermissionList title="Vywal will be able to" items={CAN.TIKTOK} ok />
            <PermissionList title="Vywal will never" items={NEVER} />
            <p className="text-[13px] text-muted">Remove access any time from this page or from your TikTok settings.</p>
            <div className="flex flex-wrap justify-end gap-2">
              {!reconnectHandle ? (
                <Button type="button" variant="secondary" onClick={() => setStep(1)}>
                  Back
                </Button>
              ) : null}
              <ButtonLink href={TIKTOK_START}>
                Continue to TikTok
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
  soon,
}: {
  platform: PlatformKey;
  sub: string;
  onPick?: () => void;
  soon?: boolean;
}) {
  const name = platform === "TIKTOK" ? "TikTok" : "YouTube";
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={soon}
      className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 border border-divider p-3 text-left hover:bg-foreground/4 disabled:cursor-not-allowed disabled:opacity-55"
    >
      <PlatformMark platform={platform} size={28} />
      <span className="flex flex-1 flex-col leading-snug">
        <span className="font-semibold">{name}</span>
        <span className="text-[13px] text-muted">{sub}</span>
      </span>
      {soon ? <Badge>Coming soon</Badge> : <ChevronRight size={18} aria-hidden />}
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

