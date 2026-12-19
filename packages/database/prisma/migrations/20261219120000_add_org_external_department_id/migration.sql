-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "externalDepartmentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Organization_externalDepartmentId_key" ON "Organization"("externalDepartmentId");
