import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type EducationEmsDelivery } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { normalizeCollectForm } from "@/lib/collect-form-config";
import { EDUCATION_KOREA_2027_SOURCE } from "@/lib/collect-education-interest";
import { educationEmsCancellation, educationEmsRegistration } from "@/lib/education-ems-payload";

const endpoint = "https://ems.exporum.com/api/v1/admin/external/machstudio/registrations";

type Outcome = { ok: true } | { ok: false; errorKey: string; blocked: boolean };

async function deliver(row: EducationEmsDelivery, key: string): Promise<Outcome> {
  let payload;
  if (row.status === "CANCELED") {
    payload = educationEmsCancellation(row.registrationNo, row.changedAt);
  } else {
    const record = await prisma.collectRecord.findFirst({
      where: { id: row.recordId, sourceId: EDUCATION_KOREA_2027_SOURCE, registrationNo: row.registrationNo },
      select: { createdAt: true, data: true, phoneE164: true, source: { select: { formConfig: true } } },
    });
    if (!record) return { ok: false, errorKey: "record_missing", blocked: true };
    const result = educationEmsRegistration(normalizeCollectForm(record.source.formConfig), {
      registrationNo: row.registrationNo, data: (record.data ?? {}) as Record<string, unknown>,
      createdAt: record.createdAt, phoneE164: record.phoneE164,
    }, row.changedAt);
    const issues = [
      ...result.validationIssues,
      ...[...new Set(result.unmappedKeys)].map((field) => `${field}.unmapped`),
    ];
    if (issues.length) {
      return { ok: false, errorKey: `validation:${issues.join(",")}`, blocked: true };
    }
    payload = result.payload;
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": key },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json().catch(() => null);
    if (response.status === 200 && body?.statusCode === 200 && (
      row.status === "CANCELED" ? body.data?.result === "CANCELED" : ["CREATED", "UPDATED"].includes(body.data?.result)
    )) return { ok: true };

    const detail = body?.data?.errorKey;
    const errorKey = typeof detail === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(detail)
      ? detail : `http_${response.status}`;
    return { ok: false, errorKey, blocked: [400, 404, 409].includes(response.status) };
  } catch {
    return { ok: false, errorKey: "network_error", blocked: false };
  }
}

/** Claim a small batch atomically. Revisions keep edits and cancellations queued during a send. */
export async function flushEducationEms(options: { registrationNo?: string; limit?: number } = {}) {
  const key = process.env.EDUCATION_EMS_API_KEY;
  if (!key || process.env.VERCEL_ENV !== "production") return { enabled: false, sent: 0, failed: 0 };
  const token = randomUUID();
  const registration = options.registrationNo ? Prisma.sql`AND "registrationNo" = ${options.registrationNo}` : Prisma.empty;
  const limit = Math.max(1, Math.min(5, options.limit ?? 5));
  const rows = await prisma.$queryRaw<EducationEmsDelivery[]>(Prisma.sql`
    WITH due AS (
      SELECT "registrationNo" FROM "EducationEmsDelivery"
      WHERE "deliveredAt" IS NULL AND NOT "blocked"
        AND "nextAttemptAt" <= CURRENT_TIMESTAMP
        AND ("claimUntil" IS NULL OR "claimUntil" <= CURRENT_TIMESTAMP)
        ${registration}
      ORDER BY "nextAttemptAt", "registrationNo"
      LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    UPDATE "EducationEmsDelivery" AS task
    SET "claimToken" = ${token}, "claimUntil" = CURRENT_TIMESTAMP + INTERVAL '2 minutes'
    FROM due WHERE task."registrationNo" = due."registrationNo"
    RETURNING task.*
  `);

  const results = await Promise.all(rows.map(async (row) => {
    const outcome = await deliver(row, key).catch((): Outcome => ({ ok: false, errorKey: "delivery_error", blocked: false }));
    const where = { registrationNo: row.registrationNo, claimToken: token };
    const release = { claimToken: null, claimUntil: null };
    const retryDelay = Math.min(3600, 30 * (2 ** Math.min(row.attempts, 7)));
    await prisma.educationEmsDelivery.updateMany({
      where: { ...where, revision: row.revision },
      data: outcome.ok ? { ...release, deliveredAt: new Date(), errorKey: null } : {
        ...release, attempts: { increment: 1 }, errorKey: outcome.errorKey, blocked: outcome.blocked,
        nextAttemptAt: new Date(Date.now() + retryDelay * 1000),
      },
    });
    await prisma.educationEmsDelivery.updateMany({ where, data: release });
    return outcome.ok;
  }));
  const sent = results.filter(Boolean).length;
  return { enabled: true, sent, failed: results.length - sent };
}
