/**
 * The three sign-in emails. Plain text first (it's what most clients preview), plus minimal HTML
 * with no colours or images, so they read the same in every client. Copy follows the design's voice:
 * short, says what to do and what happens if you ignore it.
 */
import type { EmailMessage } from "./email";

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function html(paragraphs: string[], link: { href: string; label: string }): string {
  const body = paragraphs.map((p) => `<p>${escape(p)}</p>`).join("\n");
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5">
${body}
<p><a href="${escape(link.href)}">${escape(link.label)}</a></p>
<p style="font-size:13px">Or copy this link into your browser:<br>${escape(link.href)}</p>
</body></html>`;
}

export function verifyEmailMessage(to: string, name: string | null, link: string): EmailMessage {
  const hi = name ? `Hi ${name},` : "Hi,";
  const lines = [
    hi,
    "Open the link below to verify your email and finish creating your Vywal account.",
    "It works once and expires in 24 hours. If you didn't sign up for Vywal, ignore this email.",
  ];
  return {
    to,
    link,
    subject: "Verify your email for Vywal",
    text: `${lines[0]}\n\n${lines[1]}\n\n${link}\n\n${lines[2]}\n`,
    html: html(lines, { href: link, label: "Verify my email" }),
  };
}

export function resetPasswordMessage(to: string, link: string): EmailMessage {
  const lines = [
    "Someone asked to reset the password for this email on Vywal. Open the link below to choose a new one.",
    "It works once and expires in 1 hour. If it wasn't you, ignore this email and your password stays the same.",
  ];
  return {
    to,
    link,
    subject: "Reset your Vywal password",
    text: `${lines[0]}\n\n${link}\n\n${lines[1]}\n`,
    html: html(lines, { href: link, label: "Choose a new password" }),
  };
}

/** Sent instead of a verify email when someone signs up with an email that already has an account. */
export function accountExistsMessage(to: string, loginLink: string, resetLink: string): EmailMessage {
  const lines = [
    "Someone tried to create a Vywal account with this email, but it already has one.",
    `To log in, go to ${loginLink}. Forgot your password, or signed up with Google and want one? Set a new password with the link below.`,
    "If this wasn't you, ignore this email. Nothing about your account has changed.",
  ];
  return {
    to,
    link: resetLink,
    subject: "You already have a Vywal account",
    text: `${lines[0]}\n\n${lines[1]}\n\n${resetLink}\n\n${lines[2]}\n`,
    html: html(lines, { href: resetLink, label: "Set a new password" }),
  };
}
