import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of Service · Vywal" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="placeholder">
      <p>By using Vywal you agree to these terms.</p>
      <h2 className="text-xl font-semibold">Your content</h2>
      <p>
        You own the videos you upload. You confirm you have the rights to publish them, including any music, and you
        give Vywal permission to store them and send them to the platforms you choose.
      </p>
      <h2 className="text-xl font-semibold">Platform rules</h2>
      <p>
        Posts published through Vywal must follow each platform&apos;s own terms and community guidelines, including
        TikTok&apos;s and YouTube&apos;s.
      </p>
      <h2 className="text-xl font-semibold">Service</h2>
      <p>
        Vywal is provided as is. Platforms can change or reject posts, and we can&apos;t guarantee a post will be
        accepted.
      </p>
      <h2 className="text-xl font-semibold">Contact</h2>
      <p>Contact details will be added here.</p>
    </LegalPage>
  );
}
