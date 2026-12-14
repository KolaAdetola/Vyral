import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { mockModeInfo } from "@vywal/shared/server";
import "./globals.css";

// Barlow for body text, Barlow Condensed 600 for headings and buttons (design/README.md).
const barlow = Barlow({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-barlow-condensed",
  subsets: ["latin"],
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  title: "Vywal · Upload once. Post everywhere.",
  description:
    "Publish one video to YouTube and TikTok with a caption made for each, then track every post in one place. Built for creators and social media managers.",
};

/** On every page, including /login: TikTok's review checks the privacy and terms links. */
function Footer() {
  return (
    <footer className="border-t border-divider">
      <div className="mx-auto flex w-full max-w-[1184px] flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-4 pb-6 text-[13px] text-muted md:px-8">
        <span>© 2026 [Company name] Ltd, Lagos, Nigeria.</span>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6">
          <Link href="/" className="inline-flex min-h-11 items-center text-accent-700 hover:text-accent">
            Home
          </Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center text-accent-700 hover:text-accent">
            Privacy policy
          </Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center text-accent-700 hover:text-accent">
            Terms of service
          </Link>
        </nav>
      </div>
    </footer>
  );
}

/** Visible whenever a mock driver is on, so nobody mistakes mock mode for the real thing. */
function MockModeBanner() {
  const mode = mockModeInfo();
  if (!mode.active) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 bg-accent px-4 py-1.5 text-center font-heading text-sm font-semibold tracking-[0.04em] text-background"
    >
      MOCK MODE: storage={mode.storage}, platforms={mode.platforms}.
      {mode.platforms === "mock" ? " Nothing is published for real." : ""}
    </div>
  );
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <MockModeBanner />
        <div className="flex flex-1 flex-col">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
