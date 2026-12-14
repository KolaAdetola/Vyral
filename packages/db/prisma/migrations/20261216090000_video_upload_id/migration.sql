-- The open multipart upload for a video, so resume, abort and complete never trust the client.
ALTER TABLE "videos" ADD COLUMN "upload_id" TEXT;
