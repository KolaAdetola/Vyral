/**
 * The permission layer (PHASES.md step 2): resolves who is asking and which workspace they act in,
 * on every request. Routes and pages get the workspace from HERE, never from the request body, and
 * then query through workspaceDb(ctx.workspaceId) (CLAUDE.md rule 1).
 *
 * MVP: one workspace per user, so the first membership is the current workspace. A workspace
 * switcher (Phase 2) passes a requested workspace id, which must be one of the user's memberships.
 */
import { redirect } from "next/navigation";
import { prisma } from "@vywal/db";
import { auth } from "./auth";
import { landingFor, resolveContext, type MembershipLookup, type WorkspaceContext } from "./permissions";

export { hasRole, type WorkspaceContext } from "./permissions";

export const prismaMemberships: MembershipLookup = {
  findMemberships: (userId) =>
    prisma.membership.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { workspaceId: true, role: true },
    }),
};

/** For API routes: null means 401. */
export async function getApiContext(): Promise<WorkspaceContext | null> {
  const session = await auth();
  return resolveContext(session?.user?.id, prismaMemberships);
}

/** For pages: redirects to /login without a session, and to /welcome before the first workspace. */
export async function getCurrentContext(): Promise<WorkspaceContext> {
  const session = await auth();
  const userId = session?.user?.id;
  const ctx = await resolveContext(userId, prismaMemberships);
  const to = landingFor(userId, ctx);
  if (to || !ctx) redirect(to ?? "/login");
  return ctx;
}

export const unauthorized = () => Response.json({ error: "Sign in to continue" }, { status: 401 });
export const forbidden = () =>
  Response.json({ error: "You don't have permission to do that" }, { status: 403 });
