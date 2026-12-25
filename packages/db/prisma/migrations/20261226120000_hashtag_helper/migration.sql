-- Hashtag helper: saved hashtag sets and the recent hashtags of each workspace.

-- CreateTable
CREATE TABLE "hashtag_sets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tags" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hashtag_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recent_hashtags" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "tag_key" TEXT NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recent_hashtags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hashtag_sets_workspace_id_name_key" ON "hashtag_sets"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "recent_hashtags_workspace_id_used_at_idx" ON "recent_hashtags"("workspace_id", "used_at");

-- CreateIndex
CREATE UNIQUE INDEX "recent_hashtags_workspace_id_tag_key_key" ON "recent_hashtags"("workspace_id", "tag_key");

-- AddForeignKey
ALTER TABLE "hashtag_sets" ADD CONSTRAINT "hashtag_sets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recent_hashtags" ADD CONSTRAINT "recent_hashtags_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New tables in public are hidden from the Supabase Data API, like the rest (20261214200000_enable_rls).
ALTER TABLE "hashtag_sets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recent_hashtags" ENABLE ROW LEVEL SECURITY;
