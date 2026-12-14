import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy Policy · Vywal" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="placeholder">
      <p>
        Vywal lets creators upload a video once, publish it to platforms such as TikTok and YouTube, and see how each
        post performs. This page explains what we collect and why.
      </p>
      <h2 className="text-xl font-semibold">What we collect</h2>
      <ul className="list-disc pl-5">
        <li>Your account details: name, email address and profile picture from Google sign-in.</li>
        <li>The videos, captions and settings you upload or choose for a post.</li>
        <li>
          For each platform you connect: your public profile (such as your TikTok nickname and avatar), access tokens
          that let us post on your behalf, and the performance numbers of posts made through Vywal.
        </li>
      </ul>
      <h2 className="text-xl font-semibold">How we use it</h2>
      <p>
        Only to publish the posts you ask us to publish and to show you their results. We do not sell your data. Access
        tokens are stored encrypted and are deleted when you disconnect an account.
      </p>
      <h2 className="text-xl font-semibold">Your choices</h2>
      <p>
        You can disconnect any platform at any time from the Accounts page, and ask us to delete your account and
        videos.
      </p>
      <h2 className="text-xl font-semibold">Contact</h2>
      <p>Contact details will be added here.</p>
    </LegalPage>
  );
}
