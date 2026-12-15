import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { randomBytes } from "node:crypto";
import { isProduction, MOCK_CODE_PREFIX, platformDriver, TIKTOK_CALLBACK_PATH } from "@vywal/shared/server";
import { buttonClass, Card, Corners, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Mock TikTok consent · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const SCOPE_TEXT: Record<string, string> = {
  "user.info.basic": "Read your profile info (avatar, display name)",
  "video.publish": "Post content to TikTok on your behalf",
  "video.list": "Read your public videos on TikTok",
};

/**
 * Dev-only stand-in for TikTok's consent screen (PLATFORM_DRIVER=mock). "Authorize" returns a fake
 * code to the SAME callback the real flow uses; "Cancel" returns error=access_denied.
 */
async function Consent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  if (platformDriver() !== "mock" || isProduction()) notFound();
  const p = await searchParams;
  const state = typeof p.state === "string" ? p.state : "";
  // Only ever back to our own callback, so this page can't be used as an open redirect.
  if (p.redirect_uri !== TIKTOK_CALLBACK_PATH || !state) notFound();
  const scopes = typeof p.scope === "string" ? p.scope.split(",") : [];

  const approve = new URLSearchParams({ code: `${MOCK_CODE_PREFIX}${randomBytes(9).toString("base64url")}`, scopes: scopes.join(","), state });
  const cancel = new URLSearchParams({ error: "access_denied", error_description: "The user cancelled.", state });

  return (
    <Card>
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/brand/vywal-mark.svg" alt="" width={48} height={48} />
        <h1 className="text-[28px]">Vywal would like to access your TikTok account</h1>
        <p className="text-sm text-muted">Signed in as mock_creator</p>
      </div>
      <ul className="mt-5 flex flex-col gap-2 text-sm">
        {scopes.map((s) => (
          <li key={s} className="bg-surface px-3 py-2">
            {SCOPE_TEXT[s] ?? s}
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-col gap-2">
        <a href={`${TIKTOK_CALLBACK_PATH}?${approve}`} className={buttonClass("primary")}>
          <Corners />
          Authorize
        </a>
        <a href={`${TIKTOK_CALLBACK_PATH}?${cancel}`} className={buttonClass("ghost")}>
          Cancel
        </a>
      </div>
    </Card>
  );
}

export default function MockTikTokAuthorize({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-4 py-10">
      <p className="border border-dashed border-accent p-2 text-center text-xs font-semibold tracking-[0.1em] text-accent uppercase">
        Mock TikTok · not the real consent screen
      </p>
      <Suspense fallback={<Spinner label="Loading" />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
