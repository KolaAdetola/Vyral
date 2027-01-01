"use client";

/**
 * "Get early access" and "Join the waitlist" on the landing page: a plain #join link that, with
 * JavaScript, also puts the cursor in the waitlist's email field, so a phone opens its keyboard
 * straight away. Smooth scrolling only when the visitor hasn't asked for reduced motion.
 */
import type { ReactNode } from "react";
import { WAITLIST_EMAIL_ID } from "@/components/waitlist-form";

export function JoinLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <a
      href="#join"
      className={className}
      onClick={(e) => {
        const input = document.getElementById(WAITLIST_EMAIL_ID);
        const section = document.getElementById("join");
        // After joining, the form is replaced by the confirmation: the plain link is enough then.
        if (!input || !section) return;
        e.preventDefault();
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        section.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        input.focus({ preventScroll: true });
        history.replaceState(null, "", "#join");
      }}
    >
      {children}
    </a>
  );
}
