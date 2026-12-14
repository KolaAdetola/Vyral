/**
 * The first-run workspace (the /welcome screen). Sign-in creates only the user; this creates their
 * first workspace and makes them its ADMIN.
 *
 * Workspace and Membership are not tenant tables, so the bare client is correct here. The user id
 * always comes from the session, never the form, and the only membership written is the caller's
 * own (CLAUDE.md rule 1). MVP is one workspace per user: if they already have one (double submit,
 * back button, a second tab), that one is returned and nothing new is created.
 */
import type { PrismaClient } from "@vywal/db";
import { createWorkspaceSchema, type CreateWorkspaceInput } from "@vywal/shared";

type Db = Pick<PrismaClient, "$transaction">;

export interface CreatedWorkspace {
  workspaceId: string;
  created: boolean;
}

/** Two concurrent submits: Postgres aborts one Serializable transaction with this code. */
const isSerializationConflict = (err: unknown) =>
  typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2034";

export async function createFirstWorkspace(
  db: Db,
  userId: string,
  input: CreateWorkspaceInput,
): Promise<CreatedWorkspace> {
  const { name, purpose } = createWorkspaceSchema.parse(input);
  const run = () =>
    db.$transaction(
      async (tx) => {
        const existing = await tx.membership.findFirst({
          where: { userId },
          orderBy: { createdAt: "asc" },
          select: { workspaceId: true },
        });
        if (existing) return { workspaceId: existing.workspaceId, created: false };
        const ws = await tx.workspace.create({
          data: { name, purpose, memberships: { create: { userId, role: "ADMIN" } } },
          select: { id: true },
        });
        return { workspaceId: ws.id, created: true };
      },
      { isolationLevel: "Serializable" },
    );
  try {
    return await run();
  } catch (err) {
    // The other submit won; this run now finds its workspace and creates nothing.
    if (isSerializationConflict(err)) return run();
    throw err;
  }
}
