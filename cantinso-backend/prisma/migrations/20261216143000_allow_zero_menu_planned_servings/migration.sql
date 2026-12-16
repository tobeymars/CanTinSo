-- New kitchen-published menus do not require a forecast of portions.
-- Keep historical positive planned_servings values unchanged, and use 0 only
-- as a legacy-schema compatibility sentinel for "not collected".
-- Parent selections are counted separately in parent_meal_choices.
ALTER TABLE "meal_plan_revision_age_groups"
  DROP CONSTRAINT IF EXISTS "meal_plan_revision_age_groups_planned_servings_positive_check";

ALTER TABLE "meal_plan_revision_age_groups"
  ADD CONSTRAINT "meal_plan_revision_age_groups_planned_servings_nonnegative_check"
  CHECK ("planned_servings" >= 0);
