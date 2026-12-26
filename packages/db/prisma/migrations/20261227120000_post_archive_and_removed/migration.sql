-- "Remove from Vywal" (soft delete, kept for audit), posts removed on the platform, and when stats
-- were last checked. Columns only: no new tables, so no new row-level security is needed.

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "archived_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "post_targets" ADD COLUMN     "archived_at" TIMESTAMP(3),
ADD COLUMN     "removed_on_platform_at" TIMESTAMP(3),
ADD COLUMN     "stats_checked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "posts_workspace_id_archived_at_idx" ON "posts"("workspace_id", "archived_at");

