-- Preserve existing manual lock records. NULL denotes an automatic system lock.
ALTER TABLE "meal_serving_locks" ALTER COLUMN "locked_by_id" DROP NOT NULL;
