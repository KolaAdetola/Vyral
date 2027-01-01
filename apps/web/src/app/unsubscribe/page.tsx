import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CircleCheck } from "lucide-react";
import { HomeLink } from "@/components/brand";
import { SiteFooter } from "@/components/site-footer";
import { Alert, Button, Skeleton } from "@/components/ui";
import { LEGAL_CONTACT_EMAIL } from "@/lib/site";
import { prismaWaitlistStore, unsubscribe, unsubscribeLinkIsValid, unsubscribeSecret } from "@/lib/waitlist";

export const metadata: Metadata = { title: "Unsubscribe · Vywal", robots: { index: false, follow: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const deps = () => ({ store: prismaWaitlistStore, secret: () => unsubscribeSecret(), now: () => new Date() });
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * The link in every waitlist and invite email. Opening it changes nothing, because mail scanners
 * open links too: the person presses a button. "Delete my details" removes the entry altogether.
 */
async function unsubscribeAction(form: FormData) {
  "use server";
  const id = String(form.get("id") ?? "");
  const t = String(form.get("t") ?? "");
  const remove = form.get("remove") === "1";
  const r = await unsubscribe(deps(), id, t, { remove });
  redirect(r.ok ? `/unsubscribe?done=${remove ? "deleted" : "1"}` : "/unsubscribe?invalid=1");
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const done = one(params.done);
  if (done) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <CircleCheck size={28} aria-hidden className="text-ok" />
        <h1 className="text-[34px]">{done === "deleted" ? "Your details are deleted" : "You're unsubscribed"}</h1>
        <p className="text-pretty text-muted">
          {done === "deleted"
            ? "We've removed your email and answers from the Vywal waitlist. We won't email you again."
            : "We won't send you any more waitlist or invite emails. If you were already invited, your invite link still works."}
        </p>
        <Link href="/" className="self-start text-accent-700 hover:text-accent">
          Back to Vywal
        </Link>
      </div>
    );
  }

  const id = one(params.id);
  const t = one(params.t);
  if (params.invalid || !unsubscribeLinkIsValid(deps(), id, t)) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-[34px]">This link isn&apos;t valid</h1>
        <Alert tone="danger">
          The unsubscribe link is incomplete or was changed. Use the link in the email again, or write to{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="text-accent-700 hover:text-accent">
            {LEGAL_CONTACT_EMAIL}
          </a>{" "}
          and we&apos;ll remove you by hand.
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-[34px]">Unsubscribe from Vywal emails</h1>
        <p className="text-pretty text-muted">
          You&apos;ll stop getting waitlist and invite emails. You can also delete your email and answers from the waitlist
          altogether.
        </p>
      </div>
      <form action={unsubscribeAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="t" value={t} />
        <Button type="submit" className="w-full">
          Unsubscribe
        </Button>
        <Button type="submit" name="remove" value="1" variant="secondary" className="w-full">
          Unsubscribe and delete my details
        </Button>
      </form>
    </div>
  );
}

export default function UnsubscribePage(props: { searchParams: SearchParams }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex flex-1 flex-col px-5 py-6">
        <HomeLink className="self-start" />
        <main className="my-auto flex w-full max-w-[420px] flex-col self-center py-10">
          <Suspense fallback={<Skeleton className="h-[260px]" />}>
            <Content searchParams={props.searchParams} />
          </Suspense>
        </main>
      </div>
      <SiteFooter />
    </div>
  );
}
