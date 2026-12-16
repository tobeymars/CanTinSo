CREATE TABLE "kitchen_recipe_templates" (
  "id" UUID NOT NULL,
  "kitchen_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "meal_type" TEXT NOT NULL,
  "age_band" TEXT NOT NULL,
  "ingredients" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "kitchen_recipe_templates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "kitchen_recipe_templates_kitchen_id_updated_at_idx"
  ON "kitchen_recipe_templates"("kitchen_id", "updated_at");
ALTER TABLE "kitchen_recipe_templates"
  ADD CONSTRAINT "kitchen_recipe_templates_kitchen_id_fkey"
  FOREIGN KEY ("kitchen_id") REFERENCES "kitchens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
