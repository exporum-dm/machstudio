import { randomUUID } from "node:crypto";
import { recordAttendance } from "@/lib/collect-record-attendance";
import { NextResponse, after } from "next/server";
import type { CollectSource } from "@/generated/prisma";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { COLLECT_AWAITING_APPROVAL, canonicalBranchValue, collectFormLocales, normalizeCollectForm } from "@/lib/collect-form-config";
import { EDUCATION_KOREA_2027_SOURCE } from "@/lib/collect-education-interest";
import { scheduleEducationEms } from "@/lib/education-ems-schedule";
import { isBuilderSource } from "@/lib/collect-columns";
import { normalizeEmail, primaryFieldKey } from "@/lib/collect-submit";
import { countryOfE164, toE164 } from "@/lib/collect-phone";
import { generateRegistrationNo } from "@/lib/collect-registration-no";
import { nextDomesticRegistrationNo } from "@/lib/collect-registration-counter";
import { deliverCollectConfirmation, deliverCollectRejection } from "@/lib/collect-send-confirmation";
import { COLLECT_REJECTED } from "@/lib/collect-form-config";

async function authorize(id: string, requireAdmin = false): Promise<{ error: NextResponse } | { source: CollectSource; userId: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "인증 필요" }, { status: 401 }) };

  const source = await prisma.collectSource.findUnique({ where: { id } });
  if (!source) return { error: NextResponse.json({ error: "소스를 찾을 수 없어요" }, { status: 404 }) };

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: source.workspaceId } },
  });
  if (!membership) return { error: NextResponse.json({ error: "접근 권한 없음" }, { status: 403 }) };
  if (requireAdmin && membership.role === "MEMBER") {
    return { error: NextResponse.json({ error: "권한 없음 (ADMIN 이상)" }, { status: 403 }) };
  }

  return { source, userId: user.id };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; recordId: string }> }) {
  const { id, recordId } = await params;
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;

  const record = await prisma.collectRecord.findFirst({
    where: { id: recordId, sourceId: id },
  });
  if (!record) return NextResponse.json({ error: "레코드를 찾을 수 없어요" }, { status: 404 });

  // 현장 체크인 기록 — 상세에서는 스캔 시각을 전부 보여 준다(최근 순, 최대 50).
  const [checkIns, aggregate, days] = await Promise.all([
    prisma.collectCheckIn.findMany({
      where: { sourceId: id, recordId },
      orderBy: { scannedAt: "desc" },
      take: 50,
      select: { scannedAt: true, eventDate: true, method: true, staffLabel: true },
    }),
    prisma.collectCheckIn.aggregate({ where: { sourceId: id, recordId }, _min: { scannedAt: true }, _max: { scannedAt: true }, _count: { _all: true } }),
    prisma.collectCheckIn.groupBy({ by: ["eventDate"], where: { sourceId: id, recordId }, orderBy: { eventDate: "asc" } }),
  ]);

  const scan = aggregate._count._all ? { firstAt: aggregate._min.scannedAt, lastAt: aggregate._max.scannedAt, count: aggregate._count._all, days: days.map(d => d.eventDate) } : undefined;
  const form = normalizeCollectForm(auth.source.formConfig);
  const attendance = recordAttendance(record.data, form.eventInfo.eventDates, scan);

  /**
   * 이 폼이 **실제로 번역돼 있는 언어들**. 상세 화면이 '작성 언어' 줄을 띄울지 판정한다 —
   * 한 언어짜리 폼에서는 모든 레코드가 같은 값이라 그 줄이 잡음이다.
   * 레코드에 저장된 `locale` 하나만으로는 "언어가 여럿인가" 를 알 수 없어 여기서 함께 준다.
   */
  const formLocales = collectFormLocales(form);

  return NextResponse.json({
    record: { ...record, attendance, checkIns, checkinTimezone: auth.source.checkinTimezone ?? "Asia/Seoul" },
    formLocales,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string; recordId: string }> }) {
  const { id, recordId } = await params;
  const auth = await authorize(id, true);
  if ("error" in auth) return auth.error;
  if (auth.source.deletedAt || !isBuilderSource(auth.source)) return NextResponse.json({ error: "승인할 등록을 찾을 수 없어요." }, { status: 404 });
  const record = await prisma.collectRecord.findFirst({ where: { id: recordId, sourceId: id } });
  if (!record) return NextResponse.json({ error: "승인할 등록을 찾을 수 없어요." }, { status: 404 });

  const body = await request.json().catch(() => null);
  const action = body?.action;
  const retry = action === "retryConfirmation";

  /**
   * ── 거절 ────────────────────────────────────────────────────────────
   * 바이어로 신청했지만 자격이 안 맞는 사람을 **일반으로 다시 받기** 위한 길이다.
   * 그래서 기록을 지우지 않는다 — 누가 왜 거절됐는지가 남아야 같은 사람이 또 올라왔을 때
   * 다시 판단할 수 있다(정말 지우려면 기존 삭제 기능이 따로 있다).
   *
   * 대신 `emailNormalized`·`phoneE164` 를 비운다. 이메일 중복은 (sourceId, emailNormalized)
   * **부분** 유니크 인덱스(WHERE emailNormalized IS NOT NULL)가, 전화 중복은 제출 시
   * phoneE164 조회가 막으므로, 둘 다 비워야 같은 사람이 다시 등록할 수 있다 — 거절해 놓고
   * 재등록을 막으면 안내문이 거짓말이 된다(이메일만 비웠을 땐 "이미 등록된 휴대폰 번호예요" 로 막혔다).
   * 원래 주소·번호는 data 에 그대로 남아 있어 명단에서는 계속 보인다.
   */
  if (action === "reject") {
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
    if (!reason) return NextResponse.json({ error: "거절 사유를 적어 주세요. 신청자에게 그대로 전달돼요." }, { status: 400 });
    if (record.emailStatus !== COLLECT_AWAITING_APPROVAL || record.registrationNo) {
      return NextResponse.json({ error: "이미 처리됐거나 이 상태에서는 거절할 수 없어요." }, { status: 409 });
    }
    const email = record.emailNormalized;
    const config = normalizeCollectForm(auth.source.formConfig);
    const data = { ...((record.data ?? {}) as Record<string, unknown>), __rejection: { reason, at: new Date().toISOString() } };
    const moved = await prisma.collectRecord.updateMany({
      where: { id: recordId, sourceId: id, emailStatus: COLLECT_AWAITING_APPROVAL, registrationNo: null },
      data: { emailStatus: COLLECT_REJECTED, emailNormalized: null, phoneE164: null, emailError: null, data },
    });
    if (!moved.count) return NextResponse.json({ error: "다른 운영자가 먼저 처리했어요. 새로고침해 주세요." }, { status: 409 });

    // 메일은 상태를 넘긴 **뒤에** 보낸다. 먼저 보내고 상태 변경이 실패하면 "거절 메일은
    // 갔는데 화면에는 승인 대기" 가 되고, 그 상태가 제일 설명하기 어렵다.
    let mail: { sent: boolean; error?: string } = { sent: false, error: "신청자 이메일이 없어요." };
    if (email) {
      mail = await deliverCollectRejection({
        email, workspaceId: auth.source.workspaceId, config, sourceName: auth.source.name,
        locale: record.locale ?? config.defaultLocale, reason, recordId,
      }).catch((error) => ({ sent: false, error: error instanceof Error ? error.message : "보내지 못했어요." }));
    }
    await logActivity({
      workspaceId: auth.source.workspaceId, sourceId: id, userId: auth.userId,
      action: "record.rejected", meta: { recordId, mailSent: mail.sent },
    });
    return NextResponse.json({ emailStatus: COLLECT_REJECTED, mailSent: mail.sent, mailError: mail.error });
  }

  if (action !== "approve" && !retry) return NextResponse.json({ error: "요청을 확인해 주세요." }, { status: 400 });
  const expected = retry ? ["sent", "failed", "skipped"] : [COLLECT_AWAITING_APPROVAL];
  if (!record.emailStatus || !expected.includes(record.emailStatus) || Boolean(record.registrationNo) !== retry) {
    return NextResponse.json({ error: "이미 처리됐거나 이 상태에서는 처리할 수 없어요." }, { status: 409 });
  }
  if (!record.emailNormalized) return NextResponse.json({ error: "신청자 이메일을 먼저 확인해 주세요." }, { status: 400 });

  const config = normalizeCollectForm(auth.source.formConfig);
  const where = {
    id: recordId, sourceId: id, registrationNo: record.registrationNo,
    emailStatus: record.emailStatus, emailNormalized: record.emailNormalized,
    ...(retry && { emailSentAt: record.emailSentAt }),
  };
  let registrationNo = record.registrationNo;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      registrationNo = await prisma.$transaction(async (tx) => {
        const number = record.registrationNo ?? (config.builderVariant === "domestic"
          ? await nextDomesticRegistrationNo(tx, config.registrationPrefix) : generateRegistrationNo());
        const updated = await tx.collectRecord.updateMany({ where, data: { registrationNo: number, emailStatus: "pending", emailError: null } });
        if (!updated.count) throw new Error("approval-conflict");
        return number;
      });
      break;
    } catch (error) {
      if (error instanceof Error && error.message === "approval-conflict") {
        return NextResponse.json({ error: "다른 운영자가 먼저 처리했어요. 새로고침해 주세요." }, { status: 409 });
      }
      if (typeof error === "object" && error && "code" in error && error.code === "P2002" && attempt < 4) continue;
      return NextResponse.json({ error: "승인을 처리하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 503 });
    }
  }
  if (!registrationNo) return NextResponse.json({ error: "등록번호를 발급하지 못했어요." }, { status: 503 });
  const number = registrationNo;
  if (!retry) scheduleEducationEms(id, number);
  const email = record.emailNormalized;
  // A deliberate resend needs its own provider key, shared across its transport retries.
  const resendId = retry ? randomUUID() : undefined;
  after(async () => {
    await Promise.allSettled([
      deliverCollectConfirmation({
        recordId, resendId, email, workspaceId: auth.source.workspaceId, config, sourceName: auth.source.name,
        locale: record.locale ?? config.defaultLocale, registrationNo: number, data: (record.data ?? {}) as Record<string, unknown>,
      }),
      logActivity({
        workspaceId: auth.source.workspaceId, sourceId: id, userId: auth.userId,
        action: retry ? "record.confirmation_retry" : "record.approved", meta: { recordId },
      }),
    ]);
  });
  return NextResponse.json({ registrationNo: number, emailStatus: "pending" });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; recordId: string }> }) {
  const { id, recordId } = await params;
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;

  const body = await request.json().catch(() => ({}));
  const { data, utmSource, utmMedium, utmCampaign, utmTerm, utmContent, referrer } = body as {
    data?: Record<string, string>;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
    utmTerm?: string | null;
    utmContent?: string | null;
    referrer?: string | null;
  };

  const updateData: Record<string, unknown> = {};
  if (data !== undefined && typeof data === "object" && data !== null) {
    updateData.data = data;
  }
  if (utmSource !== undefined) updateData.utmSource = utmSource || null;
  if (utmMedium !== undefined) updateData.utmMedium = utmMedium || null;
  if (utmCampaign !== undefined) updateData.utmCampaign = utmCampaign || null;
  if (utmTerm !== undefined) updateData.utmTerm = utmTerm || null;
  if (utmContent !== undefined) updateData.utmContent = utmContent || null;
  if (referrer !== undefined) updateData.referrer = referrer || null;

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: "수정할 항목이 없어요" }, { status: 400 });
  }

  // sourceId 로 반드시 함께 스코프한다. authorize(id) 는 "이 소스의 워크스페이스 멤버인가"만 보므로,
  // recordId 만으로 update 하면 자기 소스 id + 남의 레코드 id 조합으로 다른 워크스페이스의
  // 레코드를 수정할 수 있다(활동 로그는 공격자 워크스페이스에 남아 피해자는 알지도 못한다).
  // GET 은 이미 findFirst({ id, sourceId }) 로 걸러 왔는데 PATCH/DELETE 만 빠져 있었다.
  const target = await prisma.collectRecord.findFirst({
    where: { id: recordId, sourceId: id },
    select: { id: true, data: true, phoneE164: true, registrationNo: true, emailStatus: true },
  });
  if (!target) return NextResponse.json({ error: "레코드를 찾을 수 없어요" }, { status: 404 });

  /**
   * **정규화 키를 같이 다시 계산한다.**
   *
   * emailNormalized·phoneE164 는 data 에서 파생된 값이고, 중복 차단(§6.2)과 등록
   * 확인 조회(§10.1)가 그 둘만 본다. data 만 고치면 두 값이 옛 주소를 계속 가리켜서
   * ① 같은 사람이 고친 주소로 다시 등록해도 중복에 안 걸리고
   * ② 아무도 쓰지 않는 옛 주소가 그 전시에서 영구 차단되고
   * ③ 등록자는 고친 주소로 자기 QR 을 못 찾는다.
   * 셋 다 조용히 어긋나는 종류라, 오타 하나 고쳐 준 것이 원인이라고는 아무도 못 찾는다.
   *
   * 빌더형만 해당한다 — 연동형은 이 컬럼들을 쓰지 않고(항상 null), 그쪽 화면은
   * 레코드 52,000건이 그대로 돌아가야 한다.
   */
  // 거절된 건은 재등록을 위해 정규화 키를 비워 둔 상태다(위 POST reject). 운영자가 메모나
  // 오타를 고쳤다고 키를 되살리면 그 사람의 재등록이 다시 막힌다.
  if (data && typeof data === "object" && isBuilderSource(auth.source) && target.emailStatus === COLLECT_REJECTED) {
    updateData.emailNormalized = null;
    updateData.phoneE164 = null;
  } else if (data && typeof data === "object" && isBuilderSource(auth.source)) {
    const config = normalizeCollectForm(auth.source.formConfig);
    const emailKey = primaryFieldKey(config, data, "email");
    const phoneKey = primaryFieldKey(config, data, "tel");
    const phoneRaw = phoneKey ? String(data[phoneKey] ?? "").trim() : "";
    const previousData = (target.data ?? {}) as Record<string, unknown>;
    if (id === EDUCATION_KOREA_2027_SOURCE && target.registrationNo &&
        canonicalBranchValue(config, String(previousData.guestType ?? "")) !==
        canonicalBranchValue(config, String(data.guestType ?? ""))) {
      return NextResponse.json({ error: "등록번호가 발급된 교육박람회 응답은 등록 유형을 바꿀 수 없어요." }, { status: 400 });
    }
    const previousPhoneKey = primaryFieldKey(config, previousData, "tel");
    const previousPhoneRaw = previousPhoneKey ? String(previousData[previousPhoneKey] ?? "").trim() : "";
    updateData.emailNormalized = emailKey ? normalizeEmail(data[emailKey]) : null;

    // Keep the registrant's chosen country when an operator edits another field.
    if (!target.phoneE164 || !phoneRaw || phoneKey !== previousPhoneKey || phoneRaw !== previousPhoneRaw) {
      const previousCountry = countryOfE164(target.phoneE164);
      updateData.phoneE164 = toE164(phoneRaw, config.validation.defaultCountry)
        ?? (previousCountry ? toE164(phoneRaw, previousCountry) : null);
    }
  }

  /**
   * 이메일을 **이미 등록된 주소로** 고치면 부분 유니크 인덱스에 부딪힌다(§6.2).
   * 잡지 않으면 500 이 나가고 운영자는 "저장이 안 된다" 만 본다 — 무엇이 문제인지,
   * 어느 레코드와 겹치는지 알 수 없다.
   */
  let record;
  try {
    record = await prisma.collectRecord.update({
      where: { id: target.id },
      data: updateData,
    });
  } catch (e) {
    if (typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002") {
      return NextResponse.json(
        { error: "그 이메일로 등록된 사람이 이미 있어요. 중복이면 한쪽을 지우고 고쳐 주세요." },
        { status: 409 },
      );
    }
    throw e;
  }

  await logActivity({
    workspaceId: auth.source.workspaceId,
    sourceId: id,
    userId: auth.userId,
    action: "record.updated",
    meta: { recordId, fields: Object.keys(updateData) },
  });

  if (record.registrationNo) scheduleEducationEms(id, record.registrationNo);
  return NextResponse.json({ record });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; recordId: string }> }) {
  const { id, recordId } = await params;
  const auth = await authorize(id, true);
  if ("error" in auth) return auth.error;

  // PATCH 와 같은 이유로 sourceId 를 함께 걸어 확인한다 — 스코프 없이 지우면 남의 워크스페이스
  // 레코드를 삭제할 수 있고, 삭제는 되돌릴 수 없다.
  const target = await prisma.collectRecord.findFirst({
    where: { id: recordId, sourceId: id },
    select: { id: true, registrationNo: true },
  });
  if (!target) return NextResponse.json({ error: "레코드를 찾을 수 없어요" }, { status: 404 });

  await prisma.collectRecord.delete({ where: { id: target.id } });
  if (target.registrationNo) scheduleEducationEms(id, target.registrationNo);

  await logActivity({
    workspaceId: auth.source.workspaceId,
    sourceId: id,
    userId: auth.userId,
    action: "record.deleted",
    meta: { recordId },
  });

  return NextResponse.json({ ok: true });
}
