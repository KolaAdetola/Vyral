import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { mockModeInfo } from "@vywal/shared/server";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Vywal",
  description: "Upload a video once, publish it everywhere, and track every post in one place.",
};

/** On every page, including /login: TikTok's review checks the privacy and terms links. */
function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-sm text-muted">
        <span>© Vywal</span>
        <nav aria-label="Legal" className="flex gap-1">
          <Link href="/privacy" className="flex min-h-11 items-center px-2 hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="flex min-h-11 items-center px-2 hover:text-foreground">
            Terms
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
      className="sticky top-0 z-50 bg-accent px-4 py-1.5 text-center text-sm font-semibold text-background"
    >
      MOCK MODE: storage={mode.storage}, platforms={mode.platforms}.
      {mode.platforms === "mock" ? " Nothing is published for real." : ""}
    </div>
  );
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <MockModeBanner />
        <div className="flex flex-1 flex-col">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
