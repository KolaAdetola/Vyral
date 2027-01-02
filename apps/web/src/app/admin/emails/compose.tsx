"use client";

/**
 * Emails > Compose. Pick who gets it (with the exact count), a template, then write the subject,
 * preview text, body and an optional button. The preview on the right is the real email, built by
 * the same code the worker sends with, at desktop or phone width. "Send test to me" emails only
 * the signed-in admin; "Send" opens the confirm dialog and then queues the campaign.
 */
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Monitor, Send, Smartphone } from "lucide-react";
import {
  WAITLIST_AUDIENCES,
  buildCampaignEmail,
  campaignReason,
  emailCampaignSchema,
  type EmailAudienceKey,
  type EmailTemplateKey,
} from "@vywal/shared";
import { ConfirmSend } from "@/components/admin/confirm-send";
import { quotaText } from "./labels";
import { Alert, Button, cx, Input, Label, Textarea } from "@/components/ui";
import type { FieldErrors } from "@/lib/email-campaigns";
import { countAction, sendAction, testAction } from "./actions";
import { AUDIENCE_LABEL } from "./labels";

type ListAudience = Exclude<EmailAudienceKey, "SINGLE" | "SELECTED_WAITLIST">;

const AUDIENCE_HINT: Record<Exclude<EmailAudienceKey, "SELECTED_WAITLIST">, string> = {
  WAITLIST_NOT_INVITED: "On the waitlist, never invited, not unsubscribed.",
  WAITLIST_ALL: "Everyone on the waitlist who hasn't unsubscribed.",
  PRODUCT_UPDATES: "Turned on product updates in Settings.",
  SINGLE: "Someone on the waitlist, an opted-in user, or an admin. Nobody else.",
};

const TEMPLATES: { value: EmailTemplateKey; label: string; hint: string }[] = [
  { value: "BETA_INVITE", label: "Beta invite", hint: "Adds a single-use invite link for each person." },
  { value: "ANNOUNCEMENT", label: "Announcement", hint: "Your message, with an optional button." },
  { value: "PLAIN", label: "Plain message", hint: "Just your words." },
];

const LIST_AUDIENCES: ListAudience[] = ["WAITLIST_NOT_INVITED", "WAITLIST_ALL", "PRODUCT_UPDATES"];

function Choice({
  name,
  checked,
  disabled,
  onChange,
  label,
  hint,
  aside,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
  hint: string;
  aside?: ReactNode;
}) {
  return (
    <label
      className={cx(
        "flex min-h-14 items-center gap-3 border px-3.5 py-2.5",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
        disabled ? "cursor-not-allowed border-divider opacity-55" : "cursor-pointer",
        !disabled && (checked ? "border-accent bg-accent/8" : "border-divider hover:bg-foreground/7"),
      )}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      <span
        aria-hidden
        className={cx(
          "size-[18px] shrink-0 rounded-full border-[1.5px] shadow-[inset_0_0_0_4px_var(--color-background)]",
          checked ? "border-accent bg-accent" : "border-control",
        )}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{label}</span>
        <span className="text-[13px] text-muted">{hint}</span>
      </span>
      {aside}
    </label>
  );
}

const Err = ({ id, children }: { id: string; children?: string }) =>
  children ? (
    <p id={id} className="text-[13px] text-err">
      {children}
    </p>
  ) : null;

export function Compose({
  counts,
  adminEmail,
  baseUrl,
  quota,
}: {
  counts: Record<ListAudience, number>;
  adminEmail: string;
  baseUrl: string;
  quota: { sent: number; cap: number };
}) {
  const router = useRouter();
  const [audience, setAudience] = useState<Exclude<EmailAudienceKey, "SELECTED_WAITLIST">>("WAITLIST_NOT_INVITED");
  const [singleEmail, setSingleEmail] = useState("");
  const [singleCount, setSingleCount] = useState<number | null>(null);
  const [template, setTemplate] = useState<EmailTemplateKey>("ANNOUNCEMENT");
  const [subject, setSubject] = useState("");
  const [preheader, setPreheader] = useState("");
  const [body, setBody] = useState("");
  const [buttonLabel, setButtonLabel] = useState("");
  const [buttonUrl, setButtonUrl] = useState("");
  const [replyTo, setReplyTo] = useState(adminEmail);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [confirmCount, setConfirmCount] = useState<number | null>(null);
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop");
  const [pending, start] = useTransition();

  const inviteAllowed = WAITLIST_AUDIENCES.has(audience) || audience === "SINGLE";
  const effectiveTemplate = template === "BETA_INVITE" && !inviteAllowed ? "ANNOUNCEMENT" : template;

  const input = {
    audience,
    template: effectiveTemplate,
    subject,
    preheader,
    body,
    buttonLabel: effectiveTemplate === "PLAIN" ? "" : buttonLabel,
    buttonUrl: effectiveTemplate === "ANNOUNCEMENT" ? buttonUrl : "",
    replyTo,
    singleEmail: audience === "SINGLE" ? singleEmail : "",
  };

  const preview = useMemo(() => {
    const kind = WAITLIST_AUDIENCES.has(audience) || effectiveTemplate === "BETA_INVITE" ? "WAITLIST" : "USER";
    return buildCampaignEmail(
      {
        template: effectiveTemplate,
        subject: subject || "Your subject",
        preheader,
        body: body || "Your message shows here.\n\nLeave a blank line between paragraphs.",
        buttonLabel: effectiveTemplate === "PLAIN" ? null : buttonLabel || null,
        buttonUrl: effectiveTemplate === "ANNOUNCEMENT" ? buttonUrl || null : null,
      },
      { baseUrl, unsubscribe: `${baseUrl}/unsubscribe`, reason: campaignReason(kind), inviteLink: `${baseUrl}/login?mode=signup` },
    ).html;
  }, [audience, effectiveTemplate, subject, preheader, body, buttonLabel, buttonUrl, baseUrl]);

  const validate = (): boolean => {
    const r = emailCampaignSchema.safeParse(input);
    if (r.success) {
      setErrors({});
      return true;
    }
    const next: FieldErrors = {};
    for (const i of r.error.issues) next[String(i.path[0] ?? "form") as keyof FieldErrors] ??= i.message;
    setErrors(next);
    return false;
  };

  const audienceCount = audience === "SINGLE" ? singleCount : counts[audience];

  const checkSingle = () =>
    start(async () => {
      setNotice(null);
      const r = await countAction({ audience: "SINGLE", singleEmail });
      if (r.errors) {
        setSingleCount(null);
        setErrors((e) => ({ ...e, singleEmail: Object.values(r.errors!)[0] }));
      } else {
        setSingleCount(r.count ?? 0);
        setErrors((e) => ({ ...e, singleEmail: undefined }));
      }
    });

  const test = () => {
    setNotice(null);
    const r = emailCampaignSchema.safeParse({ ...input, audience: audience === "SINGLE" ? "WAITLIST_ALL" : audience, singleEmail: "" });
    if (!r.success) return validate();
    start(async () => {
      const res = await testAction(input);
      if (res.errors) {
        setErrors(res.errors);
        setNotice({ tone: "danger", text: res.errors.form ?? "Fix the highlighted fields, then try again." });
      } else setNotice({ tone: "success", text: `Test sent to ${res.to}. It says [Test] in the subject.` });
    });
  };

  const send = () => {
    setNotice(null);
    if (!validate()) return;
    start(async () => {
      const r = await countAction({ audience, singleEmail: input.singleEmail });
      if (r.errors) {
        setErrors(r.errors);
        return;
      }
      if (!r.count) {
        setNotice({ tone: "danger", text: "Nobody is in this audience right now, so there's nothing to send." });
        return;
      }
      setConfirmCount(r.count);
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex min-w-0 flex-col gap-5"
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base font-semibold">Who gets it</legend>
          {LIST_AUDIENCES.map((a) => (
            <Choice
              key={a}
              name="audience"
              checked={audience === a}
              onChange={() => setAudience(a)}
              label={AUDIENCE_LABEL[a]}
              hint={a === "PRODUCT_UPDATES" && counts[a] === 0 ? "Nobody has turned on product updates yet." : AUDIENCE_HINT[a]}
              aside={<span className="shrink-0 text-sm font-semibold tabular-nums">{counts[a].toLocaleString("en-GB")}</span>}
            />
          ))}
          <Choice
            name="audience"
            checked={audience === "SINGLE"}
            onChange={() => setAudience("SINGLE")}
            label={AUDIENCE_LABEL.SINGLE}
            hint={AUDIENCE_HINT.SINGLE}
          />
          {audience === "SINGLE" ? (
            <div className="flex flex-col gap-1.5 pl-1">
              <Label htmlFor="single-email">Email address</Label>
              <div className="flex gap-2">
                <Input
                  id="single-email"
                  type="email"
                  autoComplete="off"
                  value={singleEmail}
                  onChange={(e) => {
                    setSingleEmail(e.target.value);
                    setSingleCount(null);
                  }}
                  aria-invalid={Boolean(errors.singleEmail)}
                  aria-describedby={errors.singleEmail ? "single-email-error" : undefined}
                />
                <Button type="button" variant="secondary" onClick={checkSingle} disabled={pending || !singleEmail}>
                  Check
                </Button>
              </div>
              <Err id="single-email-error">{errors.singleEmail}</Err>
              {singleCount === 1 ? <p className="text-[13px] text-ok">Allowed: they can get this email.</p> : null}
            </div>
          ) : null}
          <Err id="audience-error">{errors.audience}</Err>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base font-semibold">Template</legend>
          {TEMPLATES.map((t) => (
            <Choice
              key={t.value}
              name="template"
              checked={effectiveTemplate === t.value}
              disabled={t.value === "BETA_INVITE" && !inviteAllowed}
              onChange={() => setTemplate(t.value)}
              label={t.label}
              hint={t.value === "BETA_INVITE" && !inviteAllowed ? "Only for waitlist audiences." : t.hint}
            />
          ))}
          <Err id="template-error">{errors.template}</Err>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="subject">Subject</Label>
          <Input
            id="subject"
            value={subject}
            maxLength={120}
            onChange={(e) => setSubject(e.target.value)}
            aria-invalid={Boolean(errors.subject)}
            aria-describedby="subject-error"
          />
          <Err id="subject-error">{errors.subject}</Err>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="preheader">Preview text (optional)</Label>
          <Input
            id="preheader"
            value={preheader}
            maxLength={150}
            onChange={(e) => setPreheader(e.target.value)}
            aria-describedby="preheader-hint"
          />
          <p id="preheader-hint" className="text-[13px] text-muted">
            Shown after the subject in the inbox. Left empty, the first line of the message is used.
          </p>
          <Err id="preheader-error">{errors.preheader}</Err>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="body">Message</Label>
          <Textarea
            id="body"
            rows={8}
            value={body}
            maxLength={5000}
            onChange={(e) => setBody(e.target.value)}
            aria-invalid={Boolean(errors.body)}
            aria-describedby="body-hint body-error"
          />
          <p id="body-hint" className="text-[13px] text-muted">
            Plain text. Leave a blank line between paragraphs.
          </p>
          <Err id="body-error">{errors.body}</Err>
        </div>

        {effectiveTemplate !== "PLAIN" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="button-label">Button label (optional)</Label>
              <Input
                id="button-label"
                value={buttonLabel}
                maxLength={40}
                placeholder={effectiveTemplate === "BETA_INVITE" ? "Create my account" : ""}
                onChange={(e) => setButtonLabel(e.target.value)}
                aria-describedby="button-label-error"
              />
              <Err id="button-label-error">{errors.buttonLabel}</Err>
            </div>
            {effectiveTemplate === "ANNOUNCEMENT" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="button-url">Button link</Label>
                <Input
                  id="button-url"
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  value={buttonUrl}
                  onChange={(e) => setButtonUrl(e.target.value)}
                  aria-invalid={Boolean(errors.buttonUrl)}
                  aria-describedby="button-url-error"
                />
                <Err id="button-url-error">{errors.buttonUrl}</Err>
              </div>
            ) : (
              <p className="self-end text-[13px] text-muted">The button opens each person&apos;s own invite link.</p>
            )}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reply-to">Replies go to</Label>
          <Input
            id="reply-to"
            type="email"
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
            aria-describedby="reply-to-error"
          />
          <Err id="reply-to-error">{errors.replyTo}</Err>
        </div>

        <p className="text-[13px] text-pretty text-muted">
          Every email has your name, Nigeria, why they got it and a one-click unsubscribe in the footer. Unsubscribed and bounced addresses
          are always left out. {quotaText(quota)}
        </p>

        {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
        {errors.form && !notice ? <Alert tone="danger">{errors.form}</Alert> : null}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            <Send size={16} aria-hidden />
            Send{audienceCount !== null && audienceCount !== undefined ? ` to ${audienceCount.toLocaleString("en-GB")}` : ""}
          </Button>
          <Button type="button" variant="secondary" onClick={test} disabled={pending}>
            Send test to me
          </Button>
        </div>
      </form>

      <section aria-labelledby="preview-title" className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-6 xl:self-start">
        <div className="flex items-center justify-between gap-3">
          <h2 id="preview-title" className="text-base font-semibold">
            Preview
          </h2>
          <div role="group" aria-label="Preview width" className="flex border border-divider">
            {(
              [
                ["desktop", "Desktop", Monitor],
                ["mobile", "Mobile", Smartphone],
              ] as const
            ).map(([w, label, Icon]) => (
              <button
                key={w}
                type="button"
                aria-pressed={width === w}
                onClick={() => setWidth(w)}
                className={cx(
                  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3 text-sm",
                  width === w ? "bg-accent-100 font-semibold text-accent-900" : "text-muted hover:bg-foreground/4 hover:text-foreground",
                )}
              >
                <Icon size={16} aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto border border-divider bg-surface">
          <iframe
            title={`Email preview at ${width === "desktop" ? "desktop" : "phone"} width`}
            sandbox=""
            srcDoc={preview}
            className="mx-auto block h-[640px] border-0"
            style={{ width: width === "desktop" ? 600 : 375, maxWidth: width === "desktop" ? "100%" : 375 }}
          />
        </div>
        <p className="text-[13px] text-muted">
          The real email, at {width === "desktop" ? "600" : "375"}px. Links in the preview don&apos;t open.
        </p>
      </section>

      <ConfirmSend
        open={confirmCount !== null}
        onClose={() => setConfirmCount(null)}
        count={confirmCount ?? 0}
        rows={[
          { label: "Audience", value: audience === "SINGLE" ? `${AUDIENCE_LABEL.SINGLE}: ${singleEmail}` : AUDIENCE_LABEL[audience] },
          { label: "Template", value: TEMPLATES.find((t) => t.value === effectiveTemplate)?.label },
          { label: "Subject", value: subject },
        ]}
        onConfirm={async () => {
          const r = await sendAction(input, confirmCount);
          if (r.errors) {
            if (r.count !== undefined && r.count > 0) setConfirmCount(r.count);
            return Object.values(r.errors)[0] ?? "Check the form and try again.";
          }
          router.push(`/admin/emails/${r.id}`);
        }}
      />
    </div>
  );
}
