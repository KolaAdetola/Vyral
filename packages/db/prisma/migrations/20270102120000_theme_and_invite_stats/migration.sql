-- A user's theme choice (null = dark, the default), and when an invited person joined the waitlist,
-- kept on the invite so waitlist conversions can still be counted after the entry is deleted.
-- Columns and a type only: no new tables, so no new row-level security is needed.

-- CreateEnum
CREATE TYPE "ThemePreference" AS ENUM ('SYSTEM', 'LIGHT', 'DARK');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "theme" "ThemePreference";

-- AlterTable
ALTER TABLE "invites" ADD COLUMN     "waitlist_joined_at" TIMESTAMP(3);

