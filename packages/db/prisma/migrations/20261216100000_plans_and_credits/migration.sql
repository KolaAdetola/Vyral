-- Pricing plans (packages/shared/src/plans.ts). No new table, so no RLS change.

-- CreateEnum
CREATE TYPE "Plan" AS ENUM ('FREE', 'CREATOR', 'MANAGER');

-- Workspace.plan was free text ("free"); every existing workspace maps to its enum value, anything unknown to FREE.
ALTER TABLE "workspaces" ALTER COLUMN "plan" DROP DEFAULT;
ALTER TABLE "workspaces" ALTER COLUMN "plan" TYPE "Plan" USING (
  CASE upper("plan") WHEN 'CREATOR' THEN 'CREATOR' WHEN 'MANAGER' THEN 'MANAGER' ELSE 'FREE' END
)::"Plan";
ALTER TABLE "workspaces" ALTER COLUMN "plan" SET DEFAULT 'FREE';

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "credit_balance" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "posts" ADD COLUMN "paid_with_credit" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "posts_workspace_id_created_at_idx" ON "posts"("workspace_id", "created_at");
