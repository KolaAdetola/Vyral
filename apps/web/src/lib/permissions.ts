/**
 * Pure permission rules, no Next or Auth.js imports so they are unit-tested directly.
 * src/lib/context.ts wires them to the session and the database.
 */
import type { Role } from "@vywal/db";

export interface WorkspaceContext {
  userId: string;
  workspaceId: string;
  role: Role;
}

export interface MembershipLookup {
  findMemberships(userId: string): Promise<{ workspaceId: string; role: Role }[]>;
}

/** A user can only ever get a workspace they are a member of. */
export async function resolveContext(
  userId: string | undefined,
  lookup: MembershipLookup,
  requestedWorkspaceId?: string,
): Promise<WorkspaceContext | null> {
  if (!userId) return null;
  const memberships = await lookup.findMemberships(userId);
  const m = requestedWorkspaceId
    ? memberships.find((x) => x.workspaceId === requestedWorkspaceId)
    : memberships[0];
  return m ? { userId, workspaceId: m.workspaceId, role: m.role } : null;
}

const ROLE_RANK: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };
export function hasRole(ctx: WorkspaceContext, min: Role): boolean {
  return ROLE_RANK[ctx.role] >= ROLE_RANK[min];
}

/**
 * Where a page sends someone it can't serve: no session goes to /login, signed in with no
 * workspace yet goes to /welcome (the first-run screen). null means they can stay.
 */
export function landingFor(
  userId: string | undefined,
  ctx: WorkspaceContext | null,
): "/login" | "/welcome" | null {
  if (!userId) return "/login";
  if (!ctx) return "/welcome";
  return null;
}
