-- Vehicle profile + append-only odometer / engine-hour reading history.
--
-- `VehicleReading` mirrors `ConsumptionLog`'s append-only pattern. The
-- `custodyId` and `bookingAssetId` snapshot columns carry raw FKs with
-- ON DELETE SET NULL (Prisma declares no relation accessors for them) so
-- deleting a custody or booking-asset row never deletes the reading history —
-- the reading survives and only loses the per-row link.

-- CreateEnum
CREATE TYPE "VehicleReadingKind" AS ENUM ('CHECKOUT', 'CHECKIN');

-- CreateEnum
CREATE TYPE "VehicleReadingSource" AS ENUM ('CUSTODY', 'SELF_CUSTODY', 'BOOKING');

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "plate" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'km',
    "currentOdometer" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleReading" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "kind" "VehicleReadingKind" NOT NULL,
    "source" "VehicleReadingSource" NOT NULL,
    "value" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'km',
    "note" TEXT,
    "custodyId" TEXT,
    "bookingId" TEXT,
    "bookingAssetId" TEXT,
    "performedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleReading_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_assetId_key" ON "Vehicle"("assetId");

-- CreateIndex
CREATE INDEX "VehicleReading_assetId_createdAt_idx" ON "VehicleReading"("assetId", "createdAt");

-- CreateIndex
CREATE INDEX "VehicleReading_assetId_kind_createdAt_idx" ON "VehicleReading"("assetId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "VehicleReading_custodyId_idx" ON "VehicleReading"("custodyId");

-- CreateIndex
CREATE INDEX "VehicleReading_bookingId_idx" ON "VehicleReading"("bookingId");

-- CreateIndex
CREATE INDEX "VehicleReading_bookingAssetId_idx" ON "VehicleReading"("bookingAssetId");

-- CreateIndex
CREATE INDEX "VehicleReading_performedById_idx" ON "VehicleReading"("performedById");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_assetId_asset_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_assetId_vehicle_fkey" FOREIGN KEY ("assetId") REFERENCES "Vehicle"("assetId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (raw: snapshot column, no Prisma relation accessor)
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_custodyId_fkey" FOREIGN KEY ("custodyId") REFERENCES "Custody"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (raw: snapshot column, no Prisma relation accessor)
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_bookingAssetId_fkey" FOREIGN KEY ("bookingAssetId") REFERENCES "BookingAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleReading" ADD CONSTRAINT "VehicleReading_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
