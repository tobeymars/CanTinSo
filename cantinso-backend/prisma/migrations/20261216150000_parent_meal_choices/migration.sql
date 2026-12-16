CREATE TABLE "parent_meal_choices" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "meal_plan_id" UUID NOT NULL,
  "revision_item_id" UUID NOT NULL,
  "recorded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "parent_meal_choices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "parent_meal_choices_student_id_meal_plan_id_key" ON "parent_meal_choices"("student_id","meal_plan_id");
CREATE INDEX "parent_meal_choices_meal_plan_id_revision_item_id_idx" ON "parent_meal_choices"("meal_plan_id","revision_item_id");
ALTER TABLE "parent_meal_choices" ADD CONSTRAINT "parent_meal_choices_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "parent_meal_choices" ADD CONSTRAINT "parent_meal_choices_meal_plan_id_fkey" FOREIGN KEY ("meal_plan_id") REFERENCES "meal_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "parent_meal_choices" ADD CONSTRAINT "parent_meal_choices_revision_item_id_fkey" FOREIGN KEY ("revision_item_id") REFERENCES "meal_plan_revision_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "parent_meal_choices" ADD CONSTRAINT "parent_meal_choices_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
