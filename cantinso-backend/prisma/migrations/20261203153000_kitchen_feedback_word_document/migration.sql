ALTER TABLE "kitchen_feedback_explanations"
 ADD COLUMN "file_name" TEXT,
 ADD COLUMN "file_mime" TEXT,
 ADD COLUMN "file_data" BYTEA,
 ADD COLUMN "file_size" INTEGER;
