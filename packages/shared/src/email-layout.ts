/**
 * The one layout every Vywal email uses: the app's dark theme, the wordmark, one card with a heading,
 * short paragraphs and a single button, then a quiet footer. Each email also gets a plain-text
 * version built from the same content, which spam filters and text-only clients both expect.
 *
 * Email clients can't read CSS variables, and Gmail ignores most <style>, so everything is inline
 * and table-based. The colours below copy the @theme tokens in apps/web/src/app/globals.css: keep them in step.
 * Barlow loads where the client allows it (Apple Mail, iOS); elsewhere the stacks fall back to Arial.
 * The layout uses one hosted image, the mark. Without it (images blocked) the email still reads in full.
 */

const C = {
  background: "#131517", // --color-background
  surface: "#1c1f22", // --color-surface
  foreground: "#e7e9eb", // --color-foreground
  muted: "#a7aaad", // --color-muted
  border: "#2b2e31", // --color-hairline, flattened over surface (clients can't mix colours)
  divider: "#3e4144", // --color-divider, flattened over surface
  accent: "#82a8cd", // --color-accent
} as const;

const HEADING_FONT = "'Barlow Condensed','Arial Narrow','Helvetica Neue',Arial,sans-serif";
const BODY_FONT = "Barlow,'Helvetica Neue',Arial,sans-serif";

/** A run of text, or a link inside a paragraph. */
export type Inline = string | { href: string; label: string };
export type Paragraph = string | Inline[];

export interface EmailContent {
  /** Origin of the site (https://vywal.xyz): the wordmark links there and the mark is served from it. */
  baseUrl: string;
  /** Shown after the subject in the inbox list. Never visible in the email itself. */
  preheader: string;
  heading: string;
  /** Opening line under the heading, e.g. "Hi Ada,". */
  greeting?: string;
  paragraphs: Paragraph[];
  /** The one call to action. Left out for notices that need none (the waitlist confirmation). */
  button?: { href: string; label: string };
  /** Small print under the button: how long the link lasts, what to do if it wasn't you. */
  note?: string;
  /** Waitlist and invite emails: a one-click unsubscribe link in the footer. Sign-in emails have none. */
  unsubscribe?: string;
  /** Why this person got the email, e.g. "You joined the Vywal waitlist." Replaces the default line. */
  reason?: string;
  /** Who sent it, for marketing and announcement emails: "Kolawole Adetola (Vywal), Nigeria". */
  sender?: string;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function inlineHtml(p: Paragraph): string {
  const parts = typeof p === "string" ? [p] : p;
  return parts
    .map((part) =>
      typeof part === "string"
        ? escape(part)
        : `<a href="${escape(part.href)}" style="color:${C.accent};text-decoration:underline">${escape(part.label)}</a>`,
    )
    .join("");
}

function inlineText(p: Paragraph): string {
  const parts = typeof p === "string" ? [p] : p;
  return parts.map((part) => (typeof part === "string" ? part : `${part.label} (${part.href})`)).join("");
}

const para = (html: string, extra = "") =>
  `<p style="margin:0 0 16px;font-family:${BODY_FONT};font-size:16px;line-height:1.55;color:${C.foreground};${extra}">${html}</p>`;

export function renderEmail(content: EmailContent): { html: string; text: string } {
  const base = content.baseUrl.replace(/\/+$/, "");
  const host = base.replace(/^https?:\/\//, "");
  const { button, unsubscribe } = content;
  const footerReason =
    content.reason ??
    (unsubscribe
      ? "You're getting this because you joined the Vywal waitlist."
      : "You're getting this because this email address was used on Vywal.");

  const body = [
    content.greeting ? para(escape(content.greeting)) : "",
    ...content.paragraphs.map((p) => para(inlineHtml(p))),
  ].join("\n");

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escape(content.heading)}</title>
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;600&family=Barlow+Condensed:wght@600&display=swap" rel="stylesheet">
<style>
  :root { color-scheme: dark; supported-color-schemes: dark; }
  body { margin:0; padding:0; background:${C.background}; }
  a { color:${C.accent}; }
  @media (max-width: 520px) {
    .card { padding: 28px 20px !important; }
    .heading { font-size: 28px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.background};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${escape(content.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.background}" style="background:${C.background}">
<tr><td align="center" style="padding:40px 16px 48px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
    <tr><td style="padding:0 0 24px">
      <a href="${escape(base)}" style="text-decoration:none;color:${C.foreground}">
        <img src="${escape(base)}/brand/vywal-mark-email.png" width="28" height="28" alt="" style="display:inline-block;vertical-align:middle;border:0;outline:none">
        <span style="display:inline-block;vertical-align:middle;padding-left:8px;font-family:${HEADING_FONT};font-size:20px;font-weight:600;letter-spacing:0.02em;line-height:28px;color:${C.foreground}">VYWAL</span>
      </a>
    </td></tr>
    <tr><td class="card" bgcolor="${C.surface}" style="background:${C.surface};border:1px solid ${C.border};padding:36px 32px">
      <h1 class="heading" style="margin:0 0 20px;font-family:${HEADING_FONT};font-size:32px;font-weight:600;line-height:1.1;color:${C.foreground}">${escape(content.heading)}</h1>
      ${body}
      ${
        button
          ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px">
        <tr><td bgcolor="${C.accent}" style="background:${C.accent}">
          <a href="${escape(button.href)}" style="display:inline-block;padding:14px 26px;font-family:${BODY_FONT};font-size:16px;font-weight:600;line-height:20px;color:${C.background};text-decoration:none">${escape(button.label)}</a>
        </td></tr>
      </table>`
          : ""
      }
      ${content.note ? para(escape(content.note), `font-size:14px;color:${C.muted};margin:0`) : ""}
      ${
        button
          ? `<div style="height:1px;line-height:1px;font-size:1px;background:${C.divider};margin:28px 0 20px">&nbsp;</div>
      <p style="margin:0 0 6px;font-family:${BODY_FONT};font-size:13px;line-height:1.5;color:${C.muted}">Button not working? Copy this link into your browser:</p>
      <p style="margin:0;font-family:${BODY_FONT};font-size:13px;line-height:1.5;word-break:break-all"><a href="${escape(button.href)}" style="color:${C.accent};text-decoration:underline">${escape(button.href)}</a></p>`
          : ""
      }
    </td></tr>
    <tr><td style="padding:24px 4px 0;font-family:${BODY_FONT};font-size:13px;line-height:1.55;color:${C.muted}">
      ${escape(footerReason)}${
        unsubscribe ? ` <a href="${escape(unsubscribe)}" style="color:${C.muted};text-decoration:underline">Unsubscribe</a>` : ""
      }<br>
      ${content.sender ? `${escape(content.sender)}<br>\n      ` : ""}&copy; 2026 Vywal &middot; <a href="${escape(base)}" style="color:${C.muted};text-decoration:underline">${escape(host)}</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    content.heading,
    content.greeting,
    ...content.paragraphs.map(inlineText),
    button ? `${button.label}:\n${button.href}` : undefined,
    content.note,
    `--\n${footerReason}${unsubscribe ? `\nUnsubscribe: ${unsubscribe}` : ""}${content.sender ? `\n${content.sender}` : ""}\n© 2026 Vywal · ${host}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { html, text: `${text}\n` };
}
