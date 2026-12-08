-- Revert the experimental Product/SKU catalog introduced in 20261207100000_add_product_catalog.
-- Preserve receipt, ingredient, and inventory data; do NOT delete any actual Product
-- records silently if this experiment was used in a deployed database.
DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "products") THEN
      RAISE EXCEPTION 'Cannot remove products catalog: Product records exist. Export or migrate these records explicitly before applying this migration.';
    END IF;
  END IF;
END
$$;

ALTER TABLE "inventory_lots" DROP CONSTRAINT IF EXISTS "inventory_lots_product_id_fkey";
DROP INDEX IF EXISTS "inventory_lots_product_id_idx";
ALTER TABLE "inventory_lots" DROP COLUMN IF EXISTS "product_id";
DROP TABLE IF EXISTS "products";
