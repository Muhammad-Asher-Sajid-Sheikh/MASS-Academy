-- CreateEnum
CREATE TYPE "FormSubmissionStatus" AS ENUM ('LEAD', 'CONFIRMED_LEAD', 'OPPORTUNITY');

-- CreateTable
CREATE TABLE "form_submissions" (
    "id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "form_type" TEXT NOT NULL DEFAULT 'COURSE_REGISTRATION',
    "message" TEXT,
    "notes" TEXT,
    "status" "FormSubmissionStatus" NOT NULL DEFAULT 'LEAD',
    "course_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "form_submissions_course_id_idx" ON "form_submissions"("course_id");

-- CreateIndex
CREATE INDEX "form_submissions_status_idx" ON "form_submissions"("status");

-- AddForeignKey
ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
