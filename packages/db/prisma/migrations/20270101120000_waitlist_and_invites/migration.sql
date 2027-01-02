-- Waitlist entries from the landing page and invites for invite-only sign-up (INVITE_ONLY).
-- Neither is a tenant table: nobody on the waitlist has a workspace yet.

-- CreateEnum
CREATE TYPE "WaitlistRole" AS ENUM ('CREATOR', 'MANAGER', 'AGENCY', 'OTHER');

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "WaitlistRole",
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "consent_at" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'landing',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invited_at" TIMESTAMP(3),
    "unsubscribed_at" TIMESTAMP(3),

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invites" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "code_hash" TEXT NOT NULL,
    "waitlist_entry_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMP(3),
    "used_by_user_id" TEXT,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_email_key" ON "waitlist_entries"("email");

-- CreateIndex
CREATE INDEX "waitlist_entries_created_at_idx" ON "waitlist_entries"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "invites_code_hash_key" ON "invites"("code_hash");

-- CreateIndex
CREATE INDEX "invites_email_idx" ON "invites"("email");

-- CreateIndex
CREATE INDEX "invites_waitlist_entry_id_idx" ON "invites"("waitlist_entry_id");

-- CreateIndex
CREATE INDEX "invites_used_by_user_id_idx" ON "invites"("used_by_user_id");

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_waitlist_entry_id_fkey" FOREIGN KEY ("waitlist_entry_id") REFERENCES "waitlist_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_used_by_user_id_fkey" FOREIGN KEY ("used_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New tables in public are hidden from the Supabase Data API, like the rest (20261214200000_enable_rls).
ALTER TABLE "waitlist_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invites" ENABLE ROW LEVEL SECURITY;
