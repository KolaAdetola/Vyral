/**
 * The three sign-in emails, all in the shared Vywal layout (email-layout.ts), each with a
 * plain-text version. Copy follows the design's voice: short, says what to do and what happens if
 * you ignore it. The site's address comes from the link itself, which email.ts builds from APP_URL.
 */
import type { EmailMessage } from "./email";
import { renderEmail } from "./email-layout";

const originOf = (link: string) => new URL(link).origin;

export function verifyEmailMessage(to: string, name: string | null, link: string): EmailMessage {
  const { html, text } = renderEmail({
    baseUrl: originOf(link),
    preheader: "Confirm it's you to finish creating your Vywal account.",
    heading: "Verify your email",
    greeting: name ? `Hi ${name},` : "Hi,",
    paragraphs: ["Confirm this is your email address to finish creating your Vywal account."],
    button: { href: link, label: "Verify my email" },
    note: "The link works once and expires in 24 hours. If you didn't sign up for Vywal, ignore this email.",
  });
  return { to, link, subject: "Verify your email for Vywal", text, html };
}

export function resetPasswordMessage(to: string, link: string): EmailMessage {
  const { html, text } = renderEmail({
    baseUrl: originOf(link),
    preheader: "Choose a new password for your Vywal account.",
    heading: "Reset your password",
    paragraphs: ["Someone asked to reset the password for this email on Vywal. Choose a new one with the button below."],
    button: { href: link, label: "Choose a new password" },
    note: "The link works once and expires in 1 hour. If it wasn't you, ignore this email and your password stays the same.",
  });
  return { to, link, subject: "Reset your Vywal password", text, html };
}

/** Sent instead of a verify email when someone signs up with an email that already has an account. */
export function accountExistsMessage(to: string, loginLink: string, resetLink: string): EmailMessage {
  const { html, text } = renderEmail({
    baseUrl: originOf(resetLink),
    preheader: "Log in, or set a new password if you've forgotten it.",
    heading: "You already have an account",
    paragraphs: [
      "Someone tried to create a Vywal account with this email, but it already has one.",
      [
        "You can ",
        { href: loginLink, label: "log in" },
        " as usual. Forgot your password, or signed up with Google and want one? Set a new password with the button below.",
      ],
    ],
    button: { href: resetLink, label: "Set a new password" },
    note: "If this wasn't you, ignore this email. Nothing about your account has changed.",
  });
  return { to, link: resetLink, subject: "You already have a Vywal account", text, html };
}
