import { after, NextResponse } from "next/server";
import { normalizeCollectForm, localize } from "@/lib/collect-form-config";
import { isGroupRegistrationOpen, validateGroupRegistration } from "@/lib/collect-group";
import { sendGroupConfirmation } from "@/lib/collect-group-mail";
import { prisma } from "@/lib/prisma";
import { getClientIp, rateLimitAsync } from "@/lib/ratelimit";

const cors = {
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin", "Cache-Control": "no-store",
};
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

async function context(request: Request, id: string) {
  const limit = await rateLimitAsync(`collect-group:${getClientIp(request)}`, { limit: 20, windowMs: 60_000 });
  if (!limit.allowed) return { error: NextResponse.json({ error: "잠시 후 다시 시도해주세요." }, { status: 429, headers: cors }) };
  const source = await prisma.collectSource.findFirst({
    where: { id, mode: "builder", deletedAt: null, isActive: true },
    select: { id: true, projectId: true, workspaceId: true, name: true, allowedOrigins: true, formConfig: true },
  });
  const config = normalizeCollectForm(source?.formConfig);
  if (!source || !config.groupRegistration.enabled) {
    return { error: NextResponse.json({ error: "단체 참관등록을 받을 수 없어요." }, { status: 404, headers: cors }) };
  }
  const origin = request.headers.get("origin");
  const allow = !source.allowedOrigins.length || origin === new URL(request.url).origin || (origin && source.allowedOrigins.includes(origin));
  const headers = { ...cors, "Access-Control-Allow-Origin": allow ? (origin ?? "*") : "null" };
  if (!allow) return { error: NextResponse.json({ error: "허용되지 않은 출처예요." }, { status: 403, headers }) };
  return { source, config, headers };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await context(request, (await params).id);
  if (ctx.error) return ctx.error;
  const { groupRosterTemplate } = await import("@/lib/collect-group-workbook");
  return new NextResponse(new Uint8Array(groupRosterTemplate()), { headers: {
    ...ctx.headers,
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent("단체원_명단_템플릿.xlsx"),
  } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await context(request, (await params).id);
  if (ctx.error) return ctx.error;
  const { config, source, headers } = ctx;
  if (!isGroupRegistrationOpen(config)) {
    return NextResponse.json({ error: "지금은 단체 참관등록을 받지 않아요." }, { status: 403, headers });
  }

  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    try {
      if (Number(request.headers.get("content-length")) > 1_100_000) throw new Error("1MB 이하의 .xlsx 파일을 올려주세요.");
      const file = (await request.formData()).get("roster");
      if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size > 1_048_576) {
        throw new Error("1MB 이하의 .xlsx 파일을 올려주세요.");
      }
      const { parseGroupWorkbook } = await import("@/lib/collect-group-workbook");
      const members = parseGroupWorkbook(await file.arrayBuffer());
      return NextResponse.json({ members }, { headers });
    } catch (error) {
      const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : "엑셀 양식과 파일 내용을 확인해주세요.";
      return NextResponse.json({ error: message }, { status: 400, headers });
    }
  }

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 150_000) return NextResponse.json({ error: "입력 내용이 너무 길어요." }, { status: 413, headers });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "입력을 확인해주세요." }, { status: 400, headers });
  }
  if (typeof body?._hp === "string" && body._hp.trim()) return NextResponse.json({ ok: true }, { headers });
  const scope = { workspaceId: source.workspaceId, projectId: source.projectId, deletedAt: null };
  if (typeof body?.checkName === "string") {
    const candidate = body.checkName.trim().replace(/\s+/g, " ");
    if (!candidate || candidate.length > 120) return NextResponse.json({ exists: false }, { headers });
    const match = await prisma.collectGroupRegistration.findFirst({
      where: { source: scope, normalizedName: candidate.normalize("NFKC").toLowerCase() },
      select: { id: true },
    });
    return NextResponse.json({ exists: Boolean(match) }, { headers });
  }
  const group = validateGroupRegistration(config, body);
  if (group.issues.length) return NextResponse.json({ issues: group.issues }, { status: 400, headers });

  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`collect-group:${source.projectId}`}, 0)) IS NULL AS "locked"`;
    const repeated = await tx.collectGroupRegistration.findUnique({
      where: { sourceId_submissionKey: { sourceId: source.id, submissionKey: group.submissionKey } },
      select: { id: true, emailStatus: true, emails: true },
    });
    if (repeated) return { saved: repeated };
    const duplicate = await tx.collectGroupRegistration.findFirst({
      where: {
        source: scope,
        OR: [{ normalizedName: group.normalizedName }, { emails: { hasSome: group.emails } }, { phones: { hasSome: group.phones } }],
      },
      select: { normalizedName: true, emails: true, phones: true },
    });
    if (duplicate) {
      const issues = duplicate.normalizedName === group.normalizedName
        ? [{ key: "name", message: "이미 등록된 단체명이에요." }]
        : [group.roster.representative, ...group.roster.members].flatMap((person, index) => {
            const key = index ? `members.${index - 1}` : "representative";
            return [
              ...(duplicate.emails.includes(person.email) ? [{ key: `${key}.email`, message: "이미 단체로 등록된 이메일이에요." }] : []),
              ...(duplicate.phones.includes(person.phone) ? [{ key: `${key}.phone`, message: "이미 단체로 등록된 휴대폰 번호예요." }] : []),
            ];
          });
      return { issues };
    }
    const saved = await tx.collectGroupRegistration.create({
      data: {
        sourceId: source.id, submissionKey: group.submissionKey, name: group.name, normalizedName: group.normalizedName,
        eventName: localize(config.legal.eventName, config.defaultLocale) || source.name,
        visitDates: group.dates, roster: group.roster, emails: group.emails, phones: group.phones, consent: group.consent,
      },
      select: { id: true, emailStatus: true, emails: true },
    });
    return { saved };
  });
  if (!result.saved) return NextResponse.json({ issues: result.issues }, { status: 409, headers });
  const { id, emailStatus, emails } = result.saved;
  if (emailStatus !== "sent") after(() => sendGroupConfirmation(id));
  return NextResponse.json({ ok: true, count: emails.length }, { status: 201, headers });
}
