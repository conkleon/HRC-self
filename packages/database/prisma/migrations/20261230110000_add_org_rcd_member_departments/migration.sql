-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "rcdMemberDepartmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
