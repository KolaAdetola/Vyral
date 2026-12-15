-- The file name as picked on the device, shown in the library. Nullable: older videos have none.

-- AlterTable
ALTER TABLE "videos" ADD COLUMN "file_name" TEXT;
