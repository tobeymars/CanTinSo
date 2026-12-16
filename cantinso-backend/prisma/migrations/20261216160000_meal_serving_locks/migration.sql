CREATE TABLE "meal_serving_locks" (
  "id" UUID NOT NULL,
  "meal_plan_id" UUID NOT NULL,
  "locked_by_id" UUID NOT NULL,
  "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "meal_serving_locks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "meal_serving_locks_meal_plan_id_key" ON "meal_serving_locks"("meal_plan_id");
CREATE INDEX "meal_serving_locks_locked_at_idx" ON "meal_serving_locks"("locked_at");
ALTER TABLE "meal_serving_locks" ADD CONSTRAINT "meal_serving_locks_meal_plan_id_fkey"
  FOREIGN KEY ("meal_plan_id") REFERENCES "meal_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meal_serving_locks" ADD CONSTRAINT "meal_serving_locks_locked_by_id_fkey"
  FOREIGN KEY ("locked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
