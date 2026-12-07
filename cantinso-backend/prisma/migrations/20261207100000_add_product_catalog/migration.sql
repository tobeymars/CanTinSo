-- Additive product/SKU catalog. Existing ingredient recipes and inventory records are preserved.
CREATE TABLE "products" (
  "id" UUID NOT NULL,
  "kitchen_id" UUID NOT NULL,
  "ingredient_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "brand" TEXT,
  "specification" TEXT,
  "barcode" TEXT,
  "packaging_quantity" DECIMAL(12,3),
  "packaging_unit" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "products_kitchen_id_code_key" ON "products"("kitchen_id", "code");
CREATE INDEX "products_kitchen_id_ingredient_id_idx" ON "products"("kitchen_id", "ingredient_id");

ALTER TABLE "products" ADD CONSTRAINT "products_kitchen_id_fkey"
  FOREIGN KEY ("kitchen_id") REFERENCES "kitchens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_ingredient_id_fkey"
  FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_lots" ADD COLUMN "product_id" UUID;
CREATE INDEX "inventory_lots_product_id_idx" ON "inventory_lots"("product_id");
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
