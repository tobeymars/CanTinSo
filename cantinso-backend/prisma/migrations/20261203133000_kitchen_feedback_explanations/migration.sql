CREATE TABLE "kitchen_feedback_explanations" (
  "id" UUID NOT NULL,
  "feedback_id" UUID NOT NULL,
  "kitchen_id" UUID NOT NULL,
  "school_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "content" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kitchen_feedback_explanations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "kitchen_feedback_explanations_feedback_id_kitchen_id_key"
 ON "kitchen_feedback_explanations"("feedback_id","kitchen_id");
CREATE INDEX "kitchen_feedback_explanations_school_id_created_at_idx"
 ON "kitchen_feedback_explanations"("school_id","created_at");
ALTER TABLE "kitchen_feedback_explanations"
 ADD CONSTRAINT "kitchen_feedback_explanations_feedback_id_fkey"
 FOREIGN KEY ("feedback_id") REFERENCES "parent_school_feedbacks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_feedback_explanations"
 ADD CONSTRAINT "kitchen_feedback_explanations_kitchen_id_fkey"
 FOREIGN KEY ("kitchen_id") REFERENCES "kitchens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_feedback_explanations"
 ADD CONSTRAINT "kitchen_feedback_explanations_school_id_fkey"
 FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_feedback_explanations"
 ADD CONSTRAINT "kitchen_feedback_explanations_author_id_fkey"
 FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
