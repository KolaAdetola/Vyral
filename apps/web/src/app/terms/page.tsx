import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { LEGAL_CONTACT_EMAIL, LEGAL_OPERATOR } from "@/lib/site";

export const metadata: Metadata = { title: "Terms of service · Vywal" };

const YOUTUBE_TERMS = "https://www.youtube.com/t/terms";
const TIKTOK_TERMS = "https://www.tiktok.com/legal/terms-of-service";
const linkClass = "text-accent-700 hover:text-accent";

/** Matches how Vywal works today. */
export default function TermsPage() {
  return (
    <LegalPage
      current="/terms"
      title="Terms of service"
      updated="26 December 2026"
      intro="By using Vywal you agree to these terms. Please read them with our privacy policy."
      sections={[
        {
          id: "account",
          title: "Your account",
          body: (
            <p>
              You need to be at least 13, and old enough to use YouTube and TikTok where you live. You can sign in with
              Google or with an email address and password. Keep your sign-in safe; you&apos;re responsible for what
              happens in your workspace. You can delete your account at any time from Settings.
            </p>
          ),
        },
        {
          id: "security",
          title: "Accounts and security",
          body: (
            <p>
              You are responsible for your password and for what happens in your account. Tell us at once if you think
              someone else has accessed it. We can suspend or close an account that breaks these terms or the rules of
              YouTube or TikTok.
            </p>
          ),
        },
        {
          id: "content",
          title: "Your content",
          body: (
            <p>
              You own the videos you upload. You confirm you have the rights to publish them, including any music, and
              you give Vywal permission to store them and send them to the platforms you choose, only so we can publish
              them for you.
            </p>
          ),
        },
        {
          id: "platforms",
          title: "YouTube and TikTok",
          body: (
            <>
              <p>
                Vywal uses YouTube API Services. By connecting a YouTube channel you agree to the{" "}
                <a href={YOUTUBE_TERMS} target="_blank" rel="noreferrer" className={linkClass}>
                  YouTube Terms of Service
                </a>
                . By connecting a TikTok account you agree to the{" "}
                <a href={TIKTOK_TERMS} target="_blank" rel="noreferrer" className={linkClass}>
                  TikTok Terms of Service
                </a>
                .
              </p>
              <p>
                Posts must follow each platform&apos;s own rules and community guidelines. Vywal posts only when you press
                Publish, and you choose who can see each post.
              </p>
            </>
          ),
        },
        {
          id: "use",
          title: "Fair use",
          body: (
            <p>
              Don&apos;t use Vywal to post content that is illegal or that you don&apos;t have the rights to, to spam, or
              to get around a platform&apos;s limits. We can suspend accounts that do.
            </p>
          ),
        },
        {
          id: "service",
          title: "The service",
          body: (
            <p>
              Vywal is provided as is. Platforms can change, limit or reject posts, and we can&apos;t guarantee a post
              will be accepted or stay up. We&apos;ll tell you before we make important changes to these terms.
            </p>
          ),
        },
        {
          id: "paid",
          title: "Paid plans",
          body: (
            <p>
              Vywal is free during the beta. If we add paid plans, we will show the price and what is included before you
              pay, and you will not be charged without agreeing first.
            </p>
          ),
        },
        {
          id: "liability",
          title: "Our liability",
          body: (
            <p>
              Vywal is provided &quot;as is&quot;. To the fullest extent the law allows, we are not liable for lost views,
              lost income, removed or rejected posts, or other indirect losses, and our total liability to you for any claim
              is limited to the amount you paid us in the 12 months before the claim, or ₦10,000 if you paid nothing.
            </p>
          ),
        },
        {
          id: "ending",
          title: "Ending your use",
          body: (
            <p>
              You can stop using Vywal and delete your account whenever you like. We may end or change the service at any
              time. If we end it, we will tell you by email first where we can.
            </p>
          ),
        },
        {
          id: "changes",
          title: "Changes",
          body: (
            <p>
              We may update these terms. If a change is important, we will notify you by email or in the app before it
              applies. Using Vywal after that means you accept the new terms.
            </p>
          ),
        },
        {
          id: "privacy",
          title: "Privacy",
          body: (
            <p>
              How we handle your data is explained in the{" "}
              <Link href="/privacy" className={linkClass}>
                privacy policy
              </Link>
              .
            </p>
          ),
        },
        {
          id: "law",
          title: "Governing law",
          body: (
            <p>
              These terms are governed by the laws of the Federal Republic of Nigeria.
            </p>
          ),
        },
        {
          id: "contact",
          title: "Contact",
          body: (
            <p>
              Questions about these terms: {LEGAL_OPERATOR},{" "}
              <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className={linkClass}>
                {LEGAL_CONTACT_EMAIL}
              </a>
              .
            </p>
          ),
        },
      ]}
    />
  );
}
