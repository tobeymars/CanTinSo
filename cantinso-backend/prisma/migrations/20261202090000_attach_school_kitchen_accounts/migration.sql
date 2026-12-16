-- One-time repair for school-kitchen accounts created by BGH before the
-- user->kitchen link was implemented. Schools served by a central kitchen
-- retain their distinct receiving-staff workflow.
-- Only schools having an unlinked SCHOOL_KITCHEN user are considered.
INSERT INTO "kitchens" (
  "id", "code", "name", "type", "school_id", "ward_id", "address", "updated_at"
)
SELECT
  gen_random_uuid(),
  'SCHOOL-' || s."id"::text,
  'Bếp tại trường ' || s."name",
  'SCHOOL'::"KitchenType",
  s."id", s."ward_id", s."address", CURRENT_TIMESTAMP
FROM "schools" s
WHERE EXISTS (
  SELECT 1 FROM "users" u
  WHERE u."school_id" = s."id"
    AND u."role" = 'SCHOOL_KITCHEN'
    AND u."kitchen_id" IS NULL
)
AND NOT EXISTS (
  SELECT 1 FROM "kitchens" k WHERE k."school_id" = s."id"
)
AND NOT EXISTS (
  SELECT 1
  FROM "kitchen_school_assignments" a
  JOIN "kitchens" k ON k."id" = a."kitchen_id"
  WHERE a."school_id" = s."id"
    AND a."is_active" = true AND a."ends_at" IS NULL
    AND k."type" = 'CENTRAL' AND k."is_active" = true
);

-- Link existing on-site kitchen staff to their school's own active kitchen.
-- Do not link accounts used as central-kitchen receiving staff.
UPDATE "users" u
SET "kitchen_id" = k."id", "updated_at" = CURRENT_TIMESTAMP
FROM "kitchens" k
WHERE u."role" = 'SCHOOL_KITCHEN'
  AND u."kitchen_id" IS NULL
  AND u."school_id" = k."school_id"
  AND k."type" = 'SCHOOL'
  AND k."is_active" = true
  AND NOT EXISTS (
    SELECT 1
    FROM "kitchen_school_assignments" a
    JOIN "kitchens" ck ON ck."id" = a."kitchen_id"
    WHERE a."school_id" = u."school_id"
      AND a."is_active" = true AND a."ends_at" IS NULL
      AND ck."type" = 'CENTRAL' AND ck."is_active" = true
  );
