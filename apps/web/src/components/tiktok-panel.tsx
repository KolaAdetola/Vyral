"use client";

/**
 * The TikTok tab of the composer's "Per platform" section (design/source/app.dc.html), with
 * TikTok's Content Sharing Guidelines applied where they differ from the design
 * (design/README.md): privacy has no default, Comment/Duet/Stitch start unchecked, disclosure
 * starts off, and the creator's nickname and avatar are shown. The rules live in
 * lib/tiktok-form.ts; this only renders them.
 */
import { useId } from "react";
import { Info } from "lucide-react";
import type { CreatorInfo } from "@vywal/shared";
import { PRIVATE_ONLY_REASON, type TikTokFormValues, type TikTokFormView } from "@/lib/tiktok-form";
import { Alert, Avatar, Checkbox, Label, Select, Switch, cx } from "@/components/ui";

export type Creator = CreatorInfo & { avatarUrl?: string; username?: string };

export function TikTokSettings({
  info,
  view,
  values,
  set,
  privateOnly = false,
}: {
  info: Creator;
  view: TikTokFormView;
  values: TikTokFormValues;
  set: (patch: Partial<TikTokFormValues>) => void;
  /** Before TikTok's audit only "Only me" can be picked; say why under the dropdown. */
  privateOnly?: boolean;
}) {
  const ids = { privacy: useId(), disclosure: useId(), interactions: useId() };
  // One reason under the dropdown: branded content's, else the audit's.
  const reasons = [...new Set(view.privacyOptions.map((o) => o.reason).filter(Boolean))] as string[];
  const reason = reasons.find((r) => r !== PRIVATE_ONLY_REASON) ?? (privateOnly ? reasons[0] : undefined);

  return (
    <div className="flex flex-col gap-4">
      {/* (a) Who this posts to */}
      <div className="flex items-center gap-3">
        <Avatar src={info.avatarUrl} name={info.nickname} size={36} platform="TIKTOK" />
        <span className="flex min-w-0 flex-col leading-snug">
          <span className="text-[13px] text-muted">Posting to TikTok as</span>
          <span className="truncate font-semibold">{info.nickname}</span>
        </span>
      </div>

      {/* (c) Privacy: a dropdown with no default (TikTok rule; the design's default is not used) */}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.privacy}>Who can view</Label>
        <Select
          id={ids.privacy}
          value={values.privacyLevel}
          onChange={(e) => set({ privacyLevel: e.target.value })}
          required
          aria-describedby={reason ? `${ids.privacy}-why` : undefined}
        >
          {/* No default (TikTok rule): it reads "Choose" until the creator picks */}
          <option value="" disabled>
            Choose
          </option>
          {view.privacyOptions.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
              {o.disabled ? (o.reason === PRIVATE_ONLY_REASON ? " (after TikTok's review)" : " (not for branded content)") : ""}
            </option>
          ))}
        </Select>
        {reason ? (
          <p id={`${ids.privacy}-why`} className="text-[13px] text-muted">
            {reason}
          </p>
        ) : null}
      </div>

      {/* (d) Interactions: unchecked by default, greyed out when the creator turned them off */}
      <fieldset className="flex flex-col">
        <legend className="mb-0.5 text-xs text-foreground/70">Let viewers</legend>
        {view.interactions.map((i) => (
          <Checkbox
            key={i.key}
            id={`${ids.interactions}-${i.key}`}
            label={i.label}
            hint={i.disabled ? "Turned off in this account's TikTok settings" : undefined}
            checked={values[i.key] && !i.disabled}
            disabled={i.disabled}
            onChange={(checked) => set({ [i.key]: checked })}
          />
        ))}
      </fieldset>

      {/* (e) Content disclosure: off by default */}
      <div className="flex flex-col gap-1 border border-divider p-3">
        <Switch
          id={ids.disclosure}
          label="Disclose video content"
          checked={values.commercialContent}
          onChange={(on) => set({ commercialContent: on })}
        />
        <p className={cx("text-[13px]", view.needsDisclosureChoice ? "text-warn" : "text-muted")}>{view.disclosureHint}</p>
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
            {view.declaration ? <p className="mt-1 text-sm text-accent-700">{view.declaration}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="flex gap-2.5 bg-accent-100 px-3 py-2.5 text-[13px] text-accent-900">
        <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
        <span className="text-pretty">Posts may be restricted to private until TikTok approves Vywal.</span>
      </div>

      {view.errors.map((e) => (
        <Alert key={e} tone="danger">
          {e}
        </Alert>
      ))}
    </div>
  );
}
