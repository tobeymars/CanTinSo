CREATE TABLE "inventory_disposal_attachments" (
  "id" UUID NOT NULL,
  "disposal_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  "uploaded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_disposal_attachments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_disposal_attachments_disposal_id_idx" ON "inventory_disposal_attachments"("disposal_id");
ALTER TABLE "inventory_disposal_attachments"
  ADD CONSTRAINT "inventory_disposal_attachments_disposal_id_fkey"
  FOREIGN KEY ("disposal_id") REFERENCES "inventory_disposals"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
