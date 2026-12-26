"use server";

import { signOut } from "@/lib/auth";

/** The profile menu's "Log out": ends the Auth.js session and goes to the log-in page. */
export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}
