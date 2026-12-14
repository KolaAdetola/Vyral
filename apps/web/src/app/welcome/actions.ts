"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@vywal/db";
import { createWorkspaceSchema } from "@vywal/shared";
import { auth } from "@/lib/auth";
import { createFirstWorkspace } from "@/lib/workspaces";

export interface CreateWorkspaceState {
  error?: string;
}

/**
 * The /welcome form. The user comes from the session, never the form; the form only carries the
 * name and purpose, validated again here with the shared schema (CLAUDE.md rule 7).
 */
export async function createWorkspace(_prev: CreateWorkspaceState, formData: FormData): Promise<CreateWorkspaceState> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login?next=/welcome");

  const parsed = createWorkspaceSchema.safeParse({ name: formData.get("name"), purpose: formData.get("purpose") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the workspace details." };

  try {
    await createFirstWorkspace(prisma, userId, parsed.data);
  } catch (err) {
    console.error("[welcome] workspace creation failed:", err instanceof Error ? err.name : "unknown error");
    return { error: "We couldn't create the workspace. Try again in a moment." };
  }
  revalidatePath("/app", "layout");
  redirect("/app/accounts");
}
