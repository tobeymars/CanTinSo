CREATE TABLE "student_guardian_links" (
 "id" UUID NOT NULL,
 "student_id" UUID NOT NULL,
 "guardian_id" UUID NOT NULL,
 "verified_by_id" UUID NOT NULL,
 "verified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "student_guardian_links_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "student_guardian_links_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "student_guardian_links_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "student_guardian_links_student_id_guardian_id_key" ON "student_guardian_links"("student_id","guardian_id");
CREATE INDEX "student_guardian_links_guardian_id_idx" ON "student_guardian_links"("guardian_id");
CREATE TABLE "parent_activation_tokens" (
 "id" UUID NOT NULL,
 "user_id" UUID NOT NULL,
 "token_hash" TEXT NOT NULL,
 "expires_at" TIMESTAMP(3) NOT NULL,
 "used_at" TIMESTAMP(3),
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "parent_activation_tokens_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "parent_activation_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "parent_activation_tokens_token_hash_key" ON "parent_activation_tokens"("token_hash");
CREATE INDEX "parent_activation_tokens_user_id_expires_at_idx" ON "parent_activation_tokens"("user_id","expires_at");
