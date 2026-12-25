-- The platform's error code for a failed post target (e.g. TikTok's scope_not_authorized).
ALTER TABLE "post_targets" ADD COLUMN "error_code" TEXT;
