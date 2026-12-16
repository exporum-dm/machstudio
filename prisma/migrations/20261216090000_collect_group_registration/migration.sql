CREATE TABLE "CollectGroupRegistration" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "submissionKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "visitDates" TEXT[] NOT NULL,
    "roster" JSONB NOT NULL,
    "emails" TEXT[] NOT NULL,
    "phones" TEXT[] NOT NULL,
    "consent" JSONB NOT NULL,
    "emailStatus" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CollectGroupRegistration_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CollectGroupRegistration_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "CollectSource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CollectGroupRegistration_sourceId_submissionKey_key" ON "CollectGroupRegistration"("sourceId", "submissionKey");
CREATE INDEX "CollectGroupRegistration_sourceId_createdAt_idx" ON "CollectGroupRegistration"("sourceId", "createdAt" DESC);

ALTER TABLE "CollectGroupRegistration" ENABLE ROW LEVEL SECURITY;
