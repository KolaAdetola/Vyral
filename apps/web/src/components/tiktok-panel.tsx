"use client";

/**
 * TikTok post settings, following TikTok's Content Sharing Guidelines (rules in lib/tiktok-form.ts).
 * creator_info is fetched fresh whenever the account changes; nothing is sent to TikTok or queued
 * until Publish is clicked.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { CreatorInfo } from "@vywal/shared";
import { newRequestId, postJson } from "@/lib/upload-client";
import { EMPTY_TIKTOK_FORM, updateTikTokForm, viewTikTokForm, type TikTokFormValues } from "@/lib/tiktok-form";
import { Alert, Button, Checkbox, Label, Select, Spinner, Switch, Textarea, buttonClass, cx } from "@/components/ui";

type Creator = CreatorInfo & { avatarUrl?: string; username?: string };
type CreatorState =
  | { kind: "loading" }
  | { kind: "ready"; info: Creator }
  | { kind: "error"; message: string; errorType?: string };

export function TikTokPanel({
  accountId,
  video,
  onPublished,
}: {
  accountId: string;
  video: { id: string; durationSec: number } | null;
  onPublished: (postId: string) => void;
}) {
  const ids = { caption: useId(), privacy: useId(), disclosure: useId(), consent: useId() };
  const [creator, setCreator] = useState<CreatorState>({ kind: "loading" });
  const [values, setValues] = useState<TikTokFormValues>(EMPTY_TIKTOK_FORM);
  const [caption, setCaption] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; errorType?: string } | null>(null);
  // One id per Publish click sequence: a double tap or a retried request returns the same post.
  const requestId = useRef(newRequestId());

  useEffect(() => {
    // The parent re-mounts this panel (key=accountId) when the account changes, so state starts
    // fresh: a different creator may allow different options.
    let cancelled = false;
    fetch(`/api/accounts/${accountId}/creator-info`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setCreator({ kind: "error", message: data.error ?? "Couldn't load your TikTok settings.", errorType: data.errorType });
        else setCreator({ kind: "ready", info: data as Creator });
      })
      .catch(() => !cancelled && setCreator({ kind: "error", message: "Couldn't reach Vywal. Check your connection and try again." }));
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  if (creator.kind === "loading") return <Spinner label="Loading your TikTok settings" />;
  if (creator.kind === "error") {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="danger">{creator.message}</Alert>
        {creator.errorType === "AUTH_EXPIRED" ? (
          <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
            Reconnect TikTok
          </a>
        ) : null}
      </div>
    );
  }

  const info = creator.info;
  const view = viewTikTokForm(values, info, caption, video?.durationSec ?? null);
  const set = (patch: Partial<TikTokFormValues>) => {
    setSubmitError(null);
    setValues((v) => updateTikTokForm(v, patch));
  };
  const blockedPrivate = view.privacyOptions.find((o) => o.disabled);

  async function publish() {
    if (!video || !view.canPublish || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { postId } = await postJson<{ postId: string }>("/api/posts", {
        requestId: requestId.current,
        videoId: video.id,
        sharedCaption: caption,
        targets: [{ socialAccountId: accountId, platform: "TIKTOK", platformOptions: values }],
      });
      onPublished(postId);
    } catch (e) {
      const err = e as Error & { errorType?: string };
      setSubmitError({ message: err.message, errorType: err.errorType });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* (a) Who this posts to */}
      <div className="flex items-center gap-3">
        {info.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- TikTok CDN avatar
          <img src={info.avatarUrl} alt="" width={44} height={44} className="size-11 rounded-full object-cover" />
        ) : (
          <span className="flex size-11 items-center justify-center rounded-full bg-surface-2 font-semibold text-accent">
            {info.nickname.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div className="text-xs text-muted">Posting to TikTok as</div>
          <div className="truncate font-semibold">{info.nickname}</div>
        </div>
      </div>

      {/* (b) Caption */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <Label htmlFor={ids.caption}>Caption</Label>
          <span className={cx("text-xs", view.captionTooLong ? "text-danger" : "text-muted")} aria-live="polite">
            {view.captionCount}
          </span>
        </div>
        <Textarea
          id={ids.caption}
          value={caption}
          onChange={(e) => {
            setSubmitError(null);
            setCaption(e.target.value);
          }}
          placeholder="Add a caption, #hashtags and @mentions"
          aria-invalid={view.captionTooLong}
        />
      </div>

      {/* (c) Privacy: no default */}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.privacy}>Who can view this video</Label>
        <Select id={ids.privacy} value={values.privacyLevel} onChange={(e) => set({ privacyLevel: e.target.value })} required>
          <option value="" disabled>
            Choose who can see this
          </option>
          {view.privacyOptions.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled} title={o.reason}>
              {o.label}
              {o.disabled ? " (not available for branded content)" : ""}
            </option>
          ))}
        </Select>
        {blockedPrivate?.reason ? <p className="text-xs text-muted">{blockedPrivate.reason}</p> : null}
      </div>

      {/* (d) Interactions: unchecked by default, greyed out when the creator disabled them */}
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-medium">Allow users to</legend>
        {view.interactions.map((i) => (
          <Checkbox
            key={i.key}
            id={`${ids.privacy}-${i.key}`}
            label={i.label}
            hint={i.disabled ? "Turned off in this account's TikTok settings" : undefined}
            checked={values[i.key] && !i.disabled}
            disabled={i.disabled}
            onChange={(checked) => set({ [i.key]: checked })}
          />
        ))}
      </fieldset>

      {/* (e) Content disclosure: off by default */}
      <div className="flex flex-col gap-1 rounded-xl border border-border p-3">
        <Switch id={ids.disclosure} label="Disclose video content" checked={values.commercialContent} onChange={(on) => set({ commercialContent: on })} />
        <p className={cx("text-xs", view.needsDisclosureChoice ? "text-warning" : "text-muted")}>{view.disclosureHint}</p>
        {values.commercialContent ? (
          <div className="mt-1 flex flex-col">
            <Checkbox
              id={`${ids.disclosure}-brand`}
              label="Your brand"
              hint="You are promoting yourself or your own business. This video will be classified as Brand Organic."
              checked={values.yourBrand}
              onChange={(checked) => set({ yourBrand: checked })}
            />
            <Checkbox
              id={`${ids.disclosure}-branded`}
              label="Branded content"
              hint="You are promoting another brand or a third party. This video will be classified as Branded Content."
              checked={values.brandedContent}
              onChange={(checked) => set({ brandedContent: checked })}
            />
            {view.declaration ? <p className="mt-1 text-sm text-accent">{view.declaration}</p> : null}
          </div>
        ) : null}
      </div>

      {view.errors.map((e) => (
        <Alert key={e} tone="warning">
          {e}
        </Alert>
      ))}
      {submitError ? (
        <div className="flex flex-col gap-2">
          <Alert tone="danger">{submitError.message}</Alert>
          {submitError.errorType === "AUTH_EXPIRED" ? (
            <a href="/api/oauth/tiktok/start" className={buttonClass("secondary")}>
              Reconnect TikTok
            </a>
          ) : null}
        </div>
      ) : null}

      {/* (f) Consent, directly above Publish */}
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <Checkbox
          id={ids.consent}
          checked={values.userConsented}
          onChange={(checked) => set({ userConsented: checked })}
          label={
            <>
              {view.consent.text}{" "}
              {view.consent.links.map((l, i) => (
                <span key={l.href}>
                  {i > 0 ? " · " : ""}
                  <a href={l.href} target="_blank" rel="noreferrer" className="text-accent underline">
                    {l.label}
                  </a>
                </span>
              ))}
            </>
          }
        />
        <Button type="button" onClick={publish} disabled={!view.canPublish || !video || submitting} className="w-full">
          {submitting ? "Publishing…" : "Publish to TikTok"}
        </Button>
        {!video ? <p className="text-center text-xs text-muted">Choose or upload a video first.</p> : null}
      </div>
    </div>
  );
}
