-- "Who is it for?" from the first-run workspace screen. Adds a column and a type only: no new
-- table, so row-level security (20261214200000_enable_rls) is unchanged.
CREATE TYPE "WorkspacePurpose" AS ENUM ('OWN', 'CLIENT', 'TEAM');

ALTER TABLE "workspaces" ADD COLUMN "purpose" "WorkspacePurpose";
