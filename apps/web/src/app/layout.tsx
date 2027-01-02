import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { mockModeInfo } from "@vywal/shared/server";
import { SERVER_THEME, THEME_SCRIPT } from "@/lib/theme";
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
    // Dark unless the theme cookie says otherwise: the script in <head> sets data-theme before the
    // first paint (src/lib/theme.ts), so there's no flash. It changes <html>'s attributes, hence
    // suppressHydrationWarning.
    <html
      lang="en"
      data-theme={SERVER_THEME}
      suppressHydrationWarning
      className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <MockModeBanner />
        <div className="flex flex-1 flex-col">{children}</div>
      </body>
    </html>
  );
}
