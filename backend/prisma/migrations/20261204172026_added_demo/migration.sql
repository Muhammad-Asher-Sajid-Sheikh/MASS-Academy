-- CreateEnum
CREATE TYPE "DemoStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'SUCCESS');

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "voucher" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "demos" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "demo_date" TIMESTAMP(3) NOT NULL,
    "status" "DemoStatus" NOT NULL DEFAULT 'SCHEDULED',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "demos_student_id_idx" ON "demos"("student_id");

-- CreateIndex
CREATE INDEX "demos_course_id_idx" ON "demos"("course_id");

-- CreateIndex
CREATE INDEX "demos_demo_date_idx" ON "demos"("demo_date");

-- CreateIndex
CREATE INDEX "demos_status_idx" ON "demos"("status");

-- AddForeignKey
ALTER TABLE "demos" ADD CONSTRAINT "demos_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demos" ADD CONSTRAINT "demos_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
