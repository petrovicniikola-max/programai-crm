-- AlterTable
ALTER TABLE "Company" ADD COLUMN "tableDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Device" ADD COLUMN "tableDate" TIMESTAMP(3);

-- Backfill devices: prefer earliest licence validFrom, else createdAt
UPDATE "Device" d
SET "tableDate" = COALESCE(
  (
    SELECT MIN(l."validFrom")
    FROM "Licence" l
    WHERE l."deviceId" = d."id"
      AND l."validFrom" IS NOT NULL
  ),
  d."createdAt"
);

-- Backfill companies: prefer earliest device tableDate, else createdAt
UPDATE "Company" c
SET "tableDate" = COALESCE(
  (
    SELECT MIN(d."tableDate")
    FROM "Device" d
    WHERE d."companyId" = c."id"
      AND d."tableDate" IS NOT NULL
  ),
  c."createdAt"
);

-- CreateIndex
CREATE INDEX "Company_tenantId_tableDate_idx" ON "Company"("tenantId", "tableDate");

-- CreateIndex
CREATE INDEX "Device_tenantId_tableDate_idx" ON "Device"("tenantId", "tableDate");
