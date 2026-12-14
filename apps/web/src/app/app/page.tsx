import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";

export default function AppHome() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Welcome to Vywal</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="font-semibold">1. Connect an account</h2>
          <p className="mt-1 text-sm text-muted">Link your TikTok so Vywal can post for you.</p>
          <Link href="/app/accounts" className={buttonClass("secondary", "mt-4 w-full")}>
            Go to accounts
          </Link>
        </Card>
        <Card>
          <h2 className="font-semibold">2. Create a post</h2>
          <p className="mt-1 text-sm text-muted">Upload a video once and publish it.</p>
          <Link href="/app/posts/new" className={buttonClass("primary", "mt-4 w-full")}>
            New post
          </Link>
        </Card>
      </div>
    </>
  );
}
