CREATE TABLE "EducationEmsDelivery" (
  "registrationNo" TEXT PRIMARY KEY,
  "recordId" TEXT NOT NULL,
  "status" TEXT NOT NULL CHECK ("status" IN ('ACTIVE', 'CANCELED')),
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimUntil" TIMESTAMP(3),
  "claimToken" TEXT,
  "deliveredAt" TIMESTAMP(3),
  "errorKey" TEXT,
  "blocked" BOOLEAN NOT NULL DEFAULT false
);

ALTER TABLE "EducationEmsDelivery" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "EducationEmsDelivery" FROM anon, authenticated;

CREATE INDEX "EducationEmsDelivery_due" ON "EducationEmsDelivery" ("nextAttemptAt")
  WHERE "deliveredAt" IS NULL AND NOT "blocked";

CREATE FUNCTION queue_education_ems_delivery() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  registration TEXT;
  record_id TEXT;
  delivery_status TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."sourceId" <> 'cmw4oysah0000domy6xb1epwb' OR OLD."registrationNo" IS NULL THEN
      RETURN OLD;
    END IF;
    registration := OLD."registrationNo";
    record_id := OLD.id;
    delivery_status := 'CANCELED';
  ELSE
    IF NEW."sourceId" <> 'cmw4oysah0000domy6xb1epwb' OR NEW."registrationNo" IS NULL THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND
      (NEW."registrationNo", NEW."data", NEW."phoneE164") IS NOT DISTINCT FROM
      (OLD."registrationNo", OLD."data", OLD."phoneE164") THEN
      RETURN NEW;
    END IF;
    registration := NEW."registrationNo";
    record_id := NEW.id;
    delivery_status := 'ACTIVE';
  END IF;

  INSERT INTO "EducationEmsDelivery" ("registrationNo", "recordId", "status")
    VALUES (registration, record_id, delivery_status)
  ON CONFLICT ("registrationNo") DO UPDATE SET
    "recordId" = EXCLUDED."recordId",
    "status" = EXCLUDED."status",
    "changedAt" = CURRENT_TIMESTAMP,
    "revision" = "EducationEmsDelivery"."revision" + 1,
    "attempts" = 0,
    "nextAttemptAt" = CURRENT_TIMESTAMP,
    "deliveredAt" = NULL,
    "errorKey" = NULL,
    "blocked" = false;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER education_ems_delivery
  AFTER INSERT OR UPDATE OF "registrationNo", "data", "phoneE164" OR DELETE ON "CollectRecord"
  FOR EACH ROW EXECUTE FUNCTION queue_education_ems_delivery();

INSERT INTO "EducationEmsDelivery" ("registrationNo", "recordId", "status", "changedAt")
  SELECT "registrationNo", id, 'ACTIVE', "createdAt"
  FROM "CollectRecord"
  WHERE "sourceId" = 'cmw4oysah0000domy6xb1epwb' AND "registrationNo" IS NOT NULL
  ON CONFLICT ("registrationNo") DO NOTHING;
