-- A durable counter per kitchen, updated in the same transaction as the stock receipt.
-- Existing data is untouched; seed from any previously issued NK-000001 style codes.
CREATE TABLE "receipt_number_sequences" (
  "kitchen_id" UUID NOT NULL,
  "last_number" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "receipt_number_sequences_pkey" PRIMARY KEY ("kitchen_id")
);

ALTER TABLE "receipt_number_sequences"
  ADD CONSTRAINT "receipt_number_sequences_kitchen_id_fkey"
  FOREIGN KEY ("kitchen_id") REFERENCES "kitchens"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "receipt_number_sequences" ("kitchen_id", "last_number")
SELECT "kitchen_id",
  COALESCE(MAX(CASE WHEN "number" ~ '^NK-[0-9]{6,9}$'
    THEN SUBSTRING("number" FROM 4)::INTEGER ELSE 0 END),0)
FROM "purchase_receipts"
GROUP BY "kitchen_id";
