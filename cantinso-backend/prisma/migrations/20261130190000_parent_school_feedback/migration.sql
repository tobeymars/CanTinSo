CREATE TABLE "parent_school_feedbacks" (
 "id" UUID NOT NULL,
 "school_id" UUID NOT NULL,
 "parent_id" UUID NOT NULL,
 "kind" TEXT NOT NULL,
 "content" TEXT NOT NULL,
 "attachments" JSONB NOT NULL DEFAULT '[]',
 "status" TEXT NOT NULL DEFAULT 'RECEIVED',
 "reply" TEXT,
 "replied_by_id" UUID,
 "replied_at" TIMESTAMP(3),
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "parent_school_feedbacks_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "parent_school_feedbacks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "parent_school_feedbacks_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "parent_school_feedbacks_replied_by_id_fkey" FOREIGN KEY ("replied_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "parent_school_feedbacks_school_id_created_at_idx" ON "parent_school_feedbacks"("school_id", "created_at");
CREATE INDEX "parent_school_feedbacks_parent_id_created_at_idx" ON "parent_school_feedbacks"("parent_id", "created_at");
