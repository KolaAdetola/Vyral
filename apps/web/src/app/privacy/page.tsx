import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy · Vywal" };

/** Placeholder text: Kola replaces it with the final legal draft before launch. */
export default function PrivacyPage() {
  return (
    <LegalPage
      current="/privacy"
      title="Privacy policy"
      updated="(not yet published)"
      intro="Vywal lets creators upload a video once, publish it to platforms such as TikTok and YouTube, and see how each post performs. This page explains what we collect and why."
      sections={[
        {
          id: "collect",
          title: "What we collect",
          body: (
            <ul>
              <li>Your account details: name, email address and profile picture from Google sign-in.</li>
              <li>The videos, captions and settings you upload or choose for a post.</li>
              <li>
                For each platform you connect: your public profile (such as your TikTok nickname and avatar), access
                tokens that let us post on your behalf, and the performance numbers of posts made through Vywal.
              </li>
            </ul>
          ),
        },
        {
          id: "use",
          title: "How we use it",
          body: (
            <p>
              Only to publish the posts you ask us to publish and to show you their results. We do not sell your data.
              Access tokens are stored encrypted and are deleted when you disconnect an account.
            </p>
          ),
        },
        {
          id: "choices",
          title: "Your choices",
          body: (
            <p>
              You can disconnect any platform at any time from the Connected accounts page, and ask us to delete your
              account and videos.
            </p>
          ),
        },
        { id: "contact", title: "Contact", body: <p>Contact details will be added here.</p> },
      ]}
    />
  );
}
