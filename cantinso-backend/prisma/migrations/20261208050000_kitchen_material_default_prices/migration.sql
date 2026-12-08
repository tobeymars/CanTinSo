-- Per-kitchen default purchase price, independent from actual receipt prices.
CREATE TABLE "kitchen_material_prices" (
  "kitchen_id" UUID NOT NULL,
  "ingredient_id" UUID NOT NULL,
  "unit_price" DECIMAL(18,6) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kitchen_material_prices_pkey" PRIMARY KEY ("kitchen_id","ingredient_id"),
  CONSTRAINT "kitchen_material_prices_unit_price_check" CHECK ("unit_price" > 0),
  CONSTRAINT "kitchen_material_prices_kitchen_id_fkey" FOREIGN KEY ("kitchen_id") REFERENCES "kitchens"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kitchen_material_prices_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
