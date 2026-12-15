import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { contactEmail } from "@/lib/site";

export const metadata: Metadata = { title: "Terms of service · Vywal" };

const YOUTUBE_TERMS = "https://www.youtube.com/t/terms";
const TIKTOK_TERMS = "https://www.tiktok.com/legal/terms-of-service";
const linkClass = "text-accent-700 hover:text-accent";

/** A draft that matches how Vywal works today. Have it checked before launch. */
export default function TermsPage() {
  const email = contactEmail();
  return (
    <LegalPage
      current="/terms"
      title="Terms of service"
      updated="(not yet published)"
      intro="By using Vywal you agree to these terms. Please read them with our privacy policy."
      sections={[
        {
          id: "account",
          title: "Your account",
          body: (
            <p>
              You need to be at least 13, and old enough to use YouTube and TikTok where you live. Keep your sign-in
              safe; you&apos;re responsible for what happens in your workspace. You can delete your account at any time
              from Settings.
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
          id: "contact",
          title: "Contact",
          body: email ? (
            <p>
              Questions:{" "}
              <a href={`mailto:${email}`} className={linkClass}>
                {email}
              </a>
              .
            </p>
          ) : (
            <p>Contact details will be added here.</p>
          ),
        },
      ]}
    />
  );
}
