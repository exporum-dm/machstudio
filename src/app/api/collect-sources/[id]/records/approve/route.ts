/**
 * 승인 대기 건 **일괄 승인** — 바이어처럼 유형별 승인을 쓰는 폼에서 한 번에 처리한다.
 *
 * ── 왜 한 건씩 도는가 ─────────────────────────────────────────────────
 * 국내형 등록번호는 **연속 번호**라(nextDomesticRegistrationNo) 한 번에 여러 개를 뽑을 수
 * 없다. 번호 발급은 트랜잭션 안에서 한 건씩 돌고, 그래서 이 라우트도 순차다.
 *
 * ── 왜 메일을 응답 뒤로 미루지 않는가 ────────────────────────────────
 * 한 건짜리 승인(records/[recordId])은 `after()` 로 미룬다 — 운영자가 버튼 하나 누르고
 * 끝이라 결과를 기다릴 이유가 없다. 여기서는 **몇 건이 실제로 나갔는지**가 곧 운영자가
 * 알아야 할 답이다. 200명을 승인했는데 30명에게만 갔다면 그걸 지금 알아야 한다.
 *
 * ── 한도 ──────────────────────────────────────────────────────────────
 * 한 번에 MAX_BATCH 건. Resend 는 초당 2건이 기본이라(email.ts 가 429 를 받아 재시도한다)
 * 200건이면 넉넉잡아 2분, 함수 상한(300초) 안쪽이다. 더 많으면 화면이 나눠 보낸다.
 */
import { NextResponse } from "next/server";
import { scheduleEducationEms } from "@/lib/education-ems-schedule";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { COLLECT_AWAITING_APPROVAL, normalizeCollectForm } from "@/lib/collect-form-config";
import { isBuilderSource } from "@/lib/collect-columns";
import { generateRegistrationNo } from "@/lib/collect-registration-no";
import { nextDomesticRegistrationNo } from "@/lib/collect-registration-counter";
import { deliverCollectConfirmation } from "@/lib/collect-send-confirmation";

/** 한 요청이 처리하는 최대 건수 — 화면이 이 크기로 잘라 보낸다. */
export const MAX_BATCH = 200;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const source = await prisma.collectSource.findUnique({ where: { id } });
  if (!source) return NextResponse.json({ error: "소스를 찾을 수 없어요" }, { status: 404 });
  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: source.workspaceId } },
  });
  if (!membership) return NextResponse.json({ error: "접근 권한 없음" }, { status: 403 });
  if (membership.role === "MEMBER") return NextResponse.json({ error: "권한 없음 (ADMIN 이상)" }, { status: 403 });
  if (source.deletedAt || !isBuilderSource(source)) return NextResponse.json({ error: "승인할 등록을 찾을 수 없어요." }, { status: 404 });

  const ids: unknown = (await request.json().catch(() => ({})))?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((v) => typeof v === "string")) {
    return NextResponse.json({ error: "승인할 레코드 ID 배열이 필요해요." }, { status: 400 });
  }
  if (ids.length > MAX_BATCH) {
    return NextResponse.json({ error: `한 번에 ${MAX_BATCH}건까지 승인할 수 있어요.` }, { status: 400 });
  }

  /**
   * **승인 대기 건만** 고른다. 화면이 보낸 목록에 이미 승인된 건이나 거절된 건이 섞여 있어도
   * 조용히 건너뛴다 — 필터로 고른 묶음에는 섞이기 마련이고, 그걸 오류로 돌려보내면
   * 운영자는 하나씩 빼 가며 다시 눌러야 한다.
   */
  const targets = await prisma.collectRecord.findMany({
    where: { sourceId: id, id: { in: ids as string[] }, emailStatus: COLLECT_AWAITING_APPROVAL, registrationNo: null },
    select: { id: true, data: true, locale: true, emailNormalized: true },
    orderBy: { createdAt: "asc" },
  });

  const config = normalizeCollectForm(source.formConfig);
  const domestic = config.builderVariant === "domestic";
  let approved = 0;
  let mailed = 0;
  const skipped: Array<{ recordId: string; reason: string }> = [];

  for (const record of targets) {
    if (!record.emailNormalized) {
      skipped.push({ recordId: record.id, reason: "이메일 없음" });
      continue;
    }
    // 번호 발급 — 전역 유니크 충돌은 다시 뽑아 재시도한다(단건 승인과 같은 규칙).
    let number: string | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        number = await prisma.$transaction(async (tx) => {
          const next = domestic ? await nextDomesticRegistrationNo(tx, config.registrationPrefix) : generateRegistrationNo();
          const updated = await tx.collectRecord.updateMany({
            where: { id: record.id, sourceId: id, emailStatus: COLLECT_AWAITING_APPROVAL, registrationNo: null },
            data: { registrationNo: next, emailStatus: "pending", emailError: null },
          });
          if (!updated.count) throw new Error("approval-conflict");
          return next;
        });
        break;
      } catch (error) {
        // 다른 운영자가 먼저 처리했으면 이 건만 건너뛴다 — 묶음 전체를 멈출 이유가 없다.
        if (error instanceof Error && error.message === "approval-conflict") { number = null; break; }
        if (typeof error === "object" && error && "code" in error && error.code === "P2002" && attempt < 4) continue;
        number = null;
        break;
      }
    }
    if (!number) {
      skipped.push({ recordId: record.id, reason: "이미 처리됨" });
      continue;
    }
    approved++;
    scheduleEducationEms(id, number);
    // 발송은 한 건이 실패해도 멈추지 않는다 — 실패는 레코드에 남고(emailStatus) 화면이 센다.
    await deliverCollectConfirmation({
      recordId: record.id, email: record.emailNormalized, workspaceId: source.workspaceId,
      config, sourceName: source.name, locale: record.locale ?? config.defaultLocale,
      registrationNo: number, data: (record.data ?? {}) as Record<string, unknown>,
    }).catch(() => undefined);
  }

  // 실제로 나갔는지는 레코드가 안다 — deliver 가 상태를 적는다.
  if (approved > 0) {
    mailed = await prisma.collectRecord.count({
      where: { sourceId: id, id: { in: targets.map((t) => t.id) }, emailStatus: "sent" },
    });
  }

  await logActivity({
    workspaceId: source.workspaceId, sourceId: id, userId: user.id,
    action: "records.bulk_approved", meta: { requested: ids.length, approved, mailed },
  });

  return NextResponse.json({ requested: ids.length, approved, mailed, skipped: skipped.length });
}
