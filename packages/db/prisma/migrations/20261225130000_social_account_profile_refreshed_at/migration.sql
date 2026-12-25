-- When a connected account's name and avatar were last read from the platform. TikTok's avatar
-- URLs are signed and expire, so the web app re-reads them when this is over 24 hours old.
ALTER TABLE "social_accounts" ADD COLUMN "profile_refreshed_at" TIMESTAMP(3);
