import type { Metadata } from "next";
import type { ReactNode } from "react";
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
  description: "Upload once, publish everywhere.",
};

/** Visible whenever a mock driver is on, so nobody mistakes mock mode for the real thing. */
function MockModeBanner() {
  const mode = mockModeInfo();
  if (!mode.active) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 bg-[#82a8cd] px-4 py-1.5 text-center text-sm font-semibold text-[#131517]"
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
        {children}
      </body>
    </html>
  );
}
