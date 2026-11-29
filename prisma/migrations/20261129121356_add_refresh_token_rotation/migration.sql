-- CreateTable
CREATE TABLE "RefreshTokenRotation" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshTokenRotation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshTokenRotation_familyId_key" ON "RefreshTokenRotation"("familyId");

-- CreateIndex
CREATE INDEX "RefreshTokenRotation_expiresAt_idx" ON "RefreshTokenRotation"("expiresAt");
