import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";
export { encryptToken, decryptToken } from "./crypto";
// Cross-workspace, read-only aggregates for the admin page only. See the file header before using it.
export {
  ADMIN_RANGES,
  dailyRows,
  getAdminStats,
  jobErrorCode,
  lagosDay,
  maskEmail,
  type AdminRange,
  type AdminStats,
  type AdminStatsDb,
} from "./admin-stats";
export * from "./admin-lists";
// Who an admin email campaign may reach. Used by /admin/emails and the worker's campaign job.
export * from "./email-audience";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Shared Prisma client. Reused across hot reloads in dev. */
export const prisma: PrismaClient = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Models that carry workspaceId. Every query against these MUST be workspace-scoped. */
export const TENANT_MODELS = new Set([
  "OAuthState",
  "SocialAccount",
  "Video",
  "Post",
  "PostTarget",
  "Metric",
  "Subscription",
  "Notification",
]);

const FILTERED_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);
const CREATE_MANY_OPS = new Set(["createMany", "createManyAndReturn"]);

/**
 * The workspace rule for one query: returns the args with `workspaceId` forced in. Any operation
 * it doesn't know how to scope throws instead of running unscoped, so a new Prisma operation can't
 * quietly reach other workspaces' rows. Pure, so it is unit-tested without a database.
 */
export function scopeToWorkspace(model: string, operation: string, args: unknown, workspaceId: string): unknown {
  if (!TENANT_MODELS.has(model)) return args;
  if (!workspaceId) throw new Error("workspaceDb needs a workspaceId");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = { ...((args ?? {}) as any) };
  if (FILTERED_OPS.has(operation)) {
    a.where = { ...(a.where ?? {}), workspaceId };
  } else if (operation === "create") {
    a.data = { ...a.data, workspaceId };
  } else if (CREATE_MANY_OPS.has(operation)) {
    const rows = Array.isArray(a.data) ? a.data : [a.data];
    a.data = rows.map((r: object) => ({ ...r, workspaceId }));
  } else if (operation === "upsert") {
    a.where = { ...(a.where ?? {}), workspaceId };
    a.create = { ...a.create, workspaceId };
  } else {
    throw new Error(`workspaceDb can't scope ${model}.${operation}; add it to scopeToWorkspace first`);
  }
  return a;
}

/**
 * A Prisma client locked to one workspace. Use this in API routes and the worker instead of the
 * bare `prisma` client for any tenant model: it injects `workspaceId` into every where / create,
 * so a bug in a route can't read or write another workspace's rows.
 *
 * This is a safety net, NOT a replacement for the permission layer (role checks) or the
 * workspace-isolation tests. Raw SQL ($queryRaw) bypasses it.
 */
export function workspaceDb(workspaceId: string) {
  return prisma.$extends({
    name: "workspace-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          return query(scopeToWorkspace(model, operation, args, workspaceId) as typeof args);
        },
      },
    },
  });
}

export type WorkspaceDb = ReturnType<typeof workspaceDb>;
export { recordWaitlistInvite, undoWaitlistInvite } from "./waitlist-invites";
