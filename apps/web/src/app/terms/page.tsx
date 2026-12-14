import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of service · Vywal" };

/** Placeholder text: Kola replaces it with the final legal draft before launch. */
export default function TermsPage() {
  return (
    <LegalPage
      current="/terms"
      title="Terms of service"
      updated="(not yet published)"
      intro="By using Vywal you agree to these terms."
      sections={[
        {
          id: "content",
          title: "Your content",
          body: (
            <p>
              You own the videos you upload. You confirm you have the rights to publish them, including any music, and
              you give Vywal permission to store them and send them to the platforms you choose.
            </p>
          ),
        },
        {
          id: "platforms",
          title: "Platform rules",
          body: (
            <p>
              Posts published through Vywal must follow each platform&apos;s own terms and community guidelines,
              including TikTok&apos;s and YouTube&apos;s.
            </p>
          ),
        },
        {
          id: "service",
          title: "Service",
          body: (
            <p>
              Vywal is provided as is. Platforms can change or reject posts, and we can&apos;t guarantee a post will be
              accepted.
            </p>
          ),
        },
        { id: "contact", title: "Contact", body: <p>Contact details will be added here.</p> },
      ]}
    />
  );
}
