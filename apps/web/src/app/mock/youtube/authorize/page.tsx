import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { randomBytes } from "node:crypto";
import {
  isProduction,
  MOCK_YOUTUBE_CHANNEL,
  MOCK_YOUTUBE_CODE_PREFIX,
  MOCK_YOUTUBE_NO_CHANNEL_CODE,
  MOCK_YOUTUBE_NO_UPLOAD_CODE,
  platformDriver,
  YOUTUBE_CALLBACK_PATH,
} from "@vywal/shared/server";
import { buttonClass, Card, Corners, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Mock Google consent · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const SCOPE_TEXT: Record<string, string> = {
  "https://www.googleapis.com/auth/youtube.upload": "Manage your YouTube videos",
  "https://www.googleapis.com/auth/youtube.readonly": "View your YouTube account",
};

/**
 * Dev-only stand-in for Google's consent screen (PLATFORM_DRIVER=mock). "Allow" returns a fake code
 * to the SAME callback the real flow uses; the other links exercise the failure paths.
 */
async function Consent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  if (platformDriver() !== "mock" || isProduction()) notFound();
  const p = await searchParams;
  const state = typeof p.state === "string" ? p.state : "";
  // Only ever back to our own callback, so this page can't be used as an open redirect.
  if (p.redirect_uri !== YOUTUBE_CALLBACK_PATH || !state) notFound();
  const scopes = typeof p.scope === "string" ? p.scope.split(" ") : [];

  const back = (q: Record<string, string>) => `${YOUTUBE_CALLBACK_PATH}?${new URLSearchParams({ ...q, state })}`;
  const allow = back({ code: `${MOCK_YOUTUBE_CODE_PREFIX}${randomBytes(9).toString("base64url")}`, scope: scopes.join(" ") });

  return (
    <Card>
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/brand/vywal-mark.svg" alt="" width={48} height={48} />
        <h1 className="text-[28px]">Vywal wants to access your Google Account</h1>
        <p className="text-sm text-muted">Channel: {MOCK_YOUTUBE_CHANNEL.title}</p>
      </div>
      <ul className="mt-5 flex flex-col gap-2 text-sm">
        {scopes.map((s) => (
          <li key={s} className="bg-surface px-3 py-2">
            {SCOPE_TEXT[s] ?? s}
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-col gap-2">
        <a href={allow} className={buttonClass("primary")}>
          <Corners />
          Allow
        </a>
        <a href={back({ error: "access_denied" })} className={buttonClass("ghost")}>
          Cancel
        </a>
      </div>
      <details className="mt-4 text-sm text-muted">
        <summary className="cursor-pointer">Test other outcomes</summary>
        <div className="mt-2 flex flex-col gap-1">
          <a className="underline" href={back({ code: MOCK_YOUTUBE_NO_UPLOAD_CODE })}>
            Allow, but untick &quot;Manage your YouTube videos&quot;
          </a>
          <a className="underline" href={back({ code: MOCK_YOUTUBE_NO_CHANNEL_CODE })}>
            Allow with a Google account that has no channel
          </a>
        </div>
      </details>
    </Card>
  );
}

export default function MockYouTubeAuthorize({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-4 py-10">
      <p className="border border-dashed border-accent p-2 text-center text-xs font-semibold tracking-[0.1em] text-accent uppercase">
        Mock Google · not the real consent screen
      </p>
      <Suspense fallback={<Spinner label="Loading" />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
