import Link from "next/link";
import { Alert } from "@/components/ui";

/** What a visitor without an invite sees when they try to create an account while INVITE_ONLY is on. */
export const INVITE_ONLY_MESSAGE = "Vywal is invite-only right now.";

export function InviteOnlyNotice({ tone = "danger" }: { tone?: "danger" | "info" }) {
  return (
    <Alert tone={tone}>
      {INVITE_ONLY_MESSAGE}{" "}
      <Link href="/#join" className="font-medium text-accent-700 underline underline-offset-3 hover:text-accent">
        Join the waitlist
      </Link>
      . Already have an account?{" "}
      <Link href="/login" className="font-medium text-accent-700 underline underline-offset-3 hover:text-accent">
        Log in
      </Link>
      .
    </Alert>
  );
}
