-- Admin email campaigns (/admin/emails), their per-recipient send records, and the admin audit log,
-- plus the product-updates opt-in on users. Platform-level tables, not tenant data: no workspace_id.
-- No table here stores a recipient's address: sends keep a keyed hash and a masked copy.

-- CreateEnum
CREATE TYPE "EmailTemplate" AS ENUM ('BETA_INVITE', 'ANNOUNCEMENT', 'PLAIN');

-- CreateEnum
CREATE TYPE "EmailAudience" AS ENUM ('WAITLIST_NOT_INVITED', 'WAITLIST_ALL', 'PRODUCT_UPDATES', 'SINGLE', 'SELECTED_WAITLIST');

-- CreateEnum
CREATE TYPE "EmailCampaignStatus" AS ENUM ('QUEUED', 'SENDING', 'PAUSED_CAP', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "EmailRecipientKind" AS ENUM ('WAITLIST', 'USER');

-- CreateEnum
CREATE TYPE "EmailSendStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED', 'BOUNCED', 'COMPLAINED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "product_updates" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "email_campaigns" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "preheader" TEXT NOT NULL,
    "template" "EmailTemplate" NOT NULL,
    "audience" "EmailAudience" NOT NULL,
    "body" TEXT NOT NULL,
    "button_label" TEXT,
    "button_url" TEXT,
    "reply_to" TEXT,
    "status" "EmailCampaignStatus" NOT NULL DEFAULT 'QUEUED',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    "resume_at" TIMESTAMP(3),
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "email_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_sends" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "recipient_kind" "EmailRecipientKind" NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "email_hash" TEXT NOT NULL,
    "masked_email" TEXT NOT NULL,
    "status" "EmailSendStatus" NOT NULL DEFAULT 'PENDING',
    "error_code" TEXT,
    "claimed_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_sends_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_events" (
    "id" TEXT NOT NULL,
    "admin" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "meta" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_campaigns_created_at_idx" ON "email_campaigns"("created_at");

-- CreateIndex
CREATE INDEX "email_sends_campaign_id_status_idx" ON "email_sends"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "email_sends_status_sent_at_idx" ON "email_sends"("status", "sent_at");

-- CreateIndex
CREATE INDEX "email_sends_email_hash_idx" ON "email_sends"("email_hash");

-- CreateIndex
CREATE UNIQUE INDEX "email_sends_campaign_id_email_hash_key" ON "email_sends"("campaign_id", "email_hash");

-- CreateIndex
CREATE INDEX "admin_audit_events_created_at_idx" ON "admin_audit_events"("created_at");

-- CreateIndex
CREATE INDEX "admin_audit_events_action_created_at_idx" ON "admin_audit_events"("action", "created_at");

-- AddForeignKey
ALTER TABLE "email_sends" ADD CONSTRAINT "email_sends_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-level security on, with no policies: the Data API (publishable key) can't read these tables;
-- Prisma connects as the owner and is unaffected (see 20261214200000_enable_rls).
ALTER TABLE "email_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_sends" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_audit_events" ENABLE ROW LEVEL SECURITY;
