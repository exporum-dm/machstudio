import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { collectColumnsFor } from "@/lib/collect-columns";
import { logActivity } from "@/lib/activity";
import { COLLECT_EMAIL_TIMINGS, collectEmailTypes, isFormLocale, mergeFormConfigUpdate, normalizeCollectForm, visibleFields, type CollectEmailDelivery } from "@/lib/collect-form-config";
import { collectSenderDomains, isCollectAccountWorkspace } from "@/lib/collect-sender-domains";
import { collectSenderAllowed } from "@/lib/collect-send-confirmation";
import { backfillEmailNormalized } from "@/lib/collect-email-backfill";

/**
 * 화면에 돌려주는 소스 한 벌.
 *
 * **GET 과 PATCH 가 반드시 같은 모양이어야 한다** — 화면은 저장 성공 시 응답으로 상태를
 * 통째로 갈아끼운다. 두 곳에서 따로 조립하면 저장 직후에만 화면이 달라지는, 재현하기
 * 어려운 종류의 어긋남이 생긴다.
 */
function sourcePayload<T extends Parameters<typeof collectColumnsFor>[0]>(source: T) {
  // 체크인 PIN 해시는 화면으로 내보내지 않는다 — 설정됐는지만 알면 된다(체크인 탭은 자기 API 로 읽는다).
  const { checkinPinHash, ...rest } = source as T & { checkinPinHash?: string | null };
  return { ...rest, checkinPinSet: Boolean(checkinPinHash), fieldMappings: collectColumnsFor(source) };
}

function normalizeOriginInput(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

async function getSourceWithAuth(id: string, userId: string, requireAdmin = false) {
  const source = await prisma.collectSource.findUnique({ where: { id } });
  if (!source) return { error: "소스를 찾을 수 없어요", status: 404 };

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId, workspaceId: source.workspaceId } },
  });
  if (!membership) return { error: "접근 권한 없음", status: 403 };
  if (requireAdmin && membership.role === "MEMBER") return { error: "권한 없음", status: 403 };

  return { source, membership };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const senderDomains = new URL(request.url).searchParams.has("senderDomains");
  const result = await getSourceWithAuth(id, user.id, senderDomains);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  if (senderDomains) {
    if (result.source.deletedAt || result.source.mode !== "builder") {
      return NextResponse.json({ error: "등록 폼을 찾을 수 없어요." }, { status: 404 });
    }
    return NextResponse.json(await collectSenderDomains(result.source.workspaceId), { headers: { "Cache-Control": "private, no-store" } });
  }

  const source = await prisma.collectSource.findUnique({
    where: { id },
    include: {
      fieldMappings: { orderBy: { sortOrder: "asc" } },
      _count: { select: { records: true } },
    },
  });
  if (!source) return NextResponse.json({ error: "소스를 찾을 수 없어요" }, { status: 404 });

  /**
   * **빌더형은 열을 formConfig 에서 파생해 실어 보낸다.**
   *
   * 표 헤더·셀·CSV·상세 패널이 전부 `source.fieldMappings` 를 읽는데, 그 테이블은 연동형
   * 전용이다(운영자가 '필드' 탭에서 채우는데 빌더형에는 그 탭이 없다). 그대로 두면 빌더형
   * 소스는 등록이 아무리 쌓여도 표에 '시간'과 UTM 열만 보인다.
   *
   * 파생값을 같은 자리에 실으면 **소비처를 한 곳도 안 고치고** 동작한다. 연동형은 저장된
   * 값을 그대로 통과시키므로 기존 화면(레코드 52,000건)은 한 글자도 바뀌지 않는다.
   */
  return NextResponse.json({ source: sourcePayload(source) });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const result = await getSourceWithAuth(id, user.id, true);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

  const body = await request.json();
  const {
    name, description, siteUrl, successTrigger, redirectUrl, isActive,
    webhookUrl, notifyOnSubmit, allowedOrigins, formPagePatterns, dedupKeyFields, fieldGroupSelector,
  } = body;

  // 이름·설명·사이트 주소(목록·상세의 "정보 수정") — 이름은 비울 수 없고, 사이트 주소는 http(s) 만.
  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    return NextResponse.json({ error: "이름을 적어 주세요" }, { status: 400 });
  }
  if (typeof siteUrl === "string" && siteUrl.trim()) {
    let ok = false;
    try { const u = new URL(siteUrl.trim()); ok = u.protocol === "http:" || u.protocol === "https:"; } catch { ok = false; }
    if (!ok) return NextResponse.json({ error: "사이트 주소는 https:// 로 시작해야 해요" }, { status: 400 });
  }

  /**
   * "기본 정보" 탭(일자·장소·관람시간·키컬러·하이라이트 영상·포스터) — venueConfig 는
   * 원래 "개최일·게이트·배지 등 현장 운영 설정"용으로 만들어 둔 자유 JSON 이라 스키마
   * 마이그레이션 없이 여기 담는다. 알려진 키만 골라 트림/길이 제한한다 — 운영자가 콘솔에서
   * 임의 JSON 을 넣어도 레코드 조회 API 응답이 커지거나 이상한 키가 영구히 남지 않게.
   */
  let normalizedVenueConfig: Record<string, string> | undefined;
  if (body.venueConfig !== undefined) {
    const v = (body.venueConfig ?? {}) as Record<string, unknown>;
    const pick = (key: string, max = 300) => {
      const raw = v[key];
      if (typeof raw !== "string") return undefined;
      const trimmed = raw.trim().slice(0, max);
      return trimmed || undefined;
    };
    normalizedVenueConfig = {
      ...(pick("eventStart", 10) && { eventStart: pick("eventStart", 10)! }),
      ...(pick("eventEnd", 10) && { eventEnd: pick("eventEnd", 10)! }),
      ...(pick("venue") && { venue: pick("venue")! }),
      ...(pick("visitingHours") && { visitingHours: pick("visitingHours")! }),
      ...(pick("accentColor", 20) && { accentColor: pick("accentColor", 20)! }),
      ...(pick("highlightVideoUrl", 500) && { highlightVideoUrl: pick("highlightVideoUrl", 500)! }),
      ...(pick("posterUrl", 500) && { posterUrl: pick("posterUrl", 500)! }),
    };
  }

  // 필드 감지 선택자 — 비거나 형식이 아니면 기본값(아임웹 관례)으로 되돌린다. 조용히 빈 채로
  // 저장하면 연동형 스크립트가 아무 필드도 못 찾는 채로 조용히 배포된다.
  const normalizedFieldGroupSelector: string | undefined =
    fieldGroupSelector !== undefined
      ? (typeof fieldGroupSelector === "string" && fieldGroupSelector.trim() ? fieldGroupSelector.trim().slice(0, 200) : ".form-group")
      : undefined;

  let normalizedAllowed: string[] | undefined;
  if (Array.isArray(allowedOrigins)) {
    normalizedAllowed = allowedOrigins
      .map((o) => normalizeOriginInput(o))
      .filter((o): o is string => !!o);
    // 중복 제거
    normalizedAllowed = Array.from(new Set(normalizedAllowed));
  }

  // formPagePatterns: 빈 배열도 valid (= "모든 페이지" 의미).
  // 각 항목은 trim + 200자 제한, 최대 20개.
  let normalizedFormPagePatterns: string[] | undefined;
  if (Array.isArray(formPagePatterns)) {
    normalizedFormPagePatterns = formPagePatterns
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 200);
    normalizedFormPagePatterns = Array.from(new Set(normalizedFormPagePatterns)).slice(0, 20);
  }

  // dedupKeyFields: 가져오기 중복 판정용 우선순위 필드 key 목록. 빈 배열 = 전체 시그니처 fallback.
  // trim + 빈값 제거 + 중복 제거, 최대 10개.
  let normalizedDedupKeyFields: string[] | undefined;
  if (Array.isArray(dedupKeyFields)) {
    normalizedDedupKeyFields = dedupKeyFields
      .filter((k): k is string => typeof k === "string")
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    normalizedDedupKeyFields = Array.from(new Set(normalizedDedupKeyFields)).slice(0, 10);
  }

  /**
   * 방식 전환은 **레코드가 0건일 때만** 허용한다(설계 §3.1).
   *
   * 연동형은 외부 폼의 필드명을, 빌더형은 빌더에서 정한 key 를 저장한다. 데이터가 쌓인 뒤
   * 바꾸면 한 소스 안에 두 체계의 레코드가 섞여 표·CSV·분석이 전부 어긋난다. 되돌릴 방법도 없다.
   * 막는 대신 새 소스를 만들도록 안내한다.
   */
  let nextMode: string | undefined;
  if (body.mode !== undefined) {
    /**
     * 아는 값이 아니면 **400 으로 거절**한다. 예전엔 `=== "builder" ? … : "capture"` 로 뭉갰는데,
     * 그러면 설정 폼이 상태를 통째로 되돌려 보내며 넣은 `mode: null` 같은 값이 "capture 로
     * 바꿔 달라" 는 요청이 돼 버린다 — 레코드가 없으면 빌더 소스가 조용히 강등되고(폼 정의가
     * 고아가 된다), 있으면 아래 409 가 나면서 **같은 PATCH 의 이름·오리진 수정까지 통째로
     * 버려진다.** 웨비나 statusOverride 도 같은 이유로 값을 검사하고 400 을 낸다.
     */
    if (body.mode !== "builder" && body.mode !== "capture") {
      return NextResponse.json({ error: "알 수 없는 수집 방식이에요" }, { status: 400 });
    }
    const requested = body.mode;
    if (requested !== result.source.mode) {
      const recordCount = await prisma.collectRecord.count({ where: { sourceId: id } });
      if (recordCount > 0) {
        return NextResponse.json(
          { error: `이미 ${recordCount.toLocaleString()}건이 수집돼 방식을 바꿀 수 없어요. 새 수집 소스를 만들어 주세요` },
          { status: 409 },
        );
      }
      nextMode = requested;
    }
  }

  /**
   * 등록 시간(사전등록·현장등록, formConfig.schedule)은 **"기본 정보" 탭이 혼자 소유한다.**
   *
   * - `registrationSchedule` 이 오면 DB 의 폼 정의에 일정만 갈아 끼운다.
   * - 폼 빌더 자동저장(`formConfig` 통째)은 DB 의 일정을 그대로 둔다 — 빌더가 열릴 때 들고 온 낡은
   *   일정이 방금 기본 정보에서 고친 값을 되돌리지 않게.
   */
  if ((body.registrationSchedule !== undefined || body.formLocale !== undefined) && result.source.mode !== "builder") {
    return NextResponse.json({ error: "등록 시간·폼 언어는 빌더형 등록에서만 쓸 수 있어요" }, { status: 400 });
  }
  // 폼 언어(formConfig.defaultLocale)도 같은 규칙 — "기본 정보" 탭이 `formLocale` 로만 바꾼다.
  if (body.formLocale !== undefined && !isFormLocale(body.formLocale)) {
    return NextResponse.json({ error: "지원하지 않는 언어예요" }, { status: 400 });
  }
  if (body.formConfig && typeof body.formConfig === "object") {
    const incoming = body.formConfig as Record<string, unknown>;
    if (incoming.registrationPrefix !== undefined && (typeof incoming.registrationPrefix !== "string" || !/^[0-9]{2}$/.test(incoming.registrationPrefix))) {
      return NextResponse.json({error:"등록번호 접두번호는 숫자 2자리로 입력하세요"},{status:400});
    }
    if (incoming.builderVariant !== undefined && incoming.builderVariant !== normalizeCollectForm(result.source.formConfig).builderVariant) {
      return NextResponse.json({error:"빌더 유형은 새 등록 폼을 만들 때 선택하세요"},{status:400});
    }
  }
  let delivery: CollectEmailDelivery | undefined;
  if (body.emailDelivery !== undefined) {
    const value = body.emailDelivery as Partial<CollectEmailDelivery> | null;
    if (result.source.mode !== "builder" || !value || typeof value.enabled !== "boolean" ||
      (value.approval !== "off" && value.approval !== "all" && value.approval !== "types") ||
      typeof value.sender !== "string" || !Array.isArray(value.approvalTypes) ||
      value.approvalTypes.length > 100 || value.approvalTypes.some((type) => typeof type !== "string")) {
      return NextResponse.json({ error: "발송 설정을 확인해 주세요." }, { status: 400 });
    }
    const config = normalizeCollectForm(result.source.formConfig);
    const rules = value.timingByType;
    if (rules !== undefined) {
      const types = collectEmailTypes(config).map(({ value }) => value);
      if (!Array.isArray(rules) || rules.length !== types.length ||
          new Set(rules.map((rule) => rule?.value)).size !== types.length ||
          rules.some((rule) => !rule || !types.includes(rule.value) || !COLLECT_EMAIL_TIMINGS.includes(rule.timing))) {
        return NextResponse.json({ error: "등록 유형마다 발송 시점을 선택해 주세요." }, { status: 400 });
      }
    }
    const sender = value.sender.trim().toLowerCase();
    if (sender && !collectSenderAllowed(sender, result.source.workspaceId)) {
      return NextResponse.json({ error: "이 워크스페이스에 등록된 발신 도메인의 주소를 입력해 주세요." }, { status: 400 });
    }
    if (sender && sender !== config.confirmationEmail.sender && isCollectAccountWorkspace(result.source.workspaceId)) {
      const verified = await collectSenderDomains(result.source.workspaceId);
      if (verified.state !== "ready" || !verified.domains.includes(sender.split("@")[1])) {
        return NextResponse.json({ error: "Resend에서 발송이 인증된 도메인을 선택해 주세요." }, { status: 400 });
      }
    }
    if (!rules?.length && value.enabled && value.approval === "types" && (!config.branch.enabled || !value.approvalTypes.length ||
      value.approvalTypes.some((type) => !config.branch.groups.some(({ value }) => value === type)))) {
      return NextResponse.json({ error: "승인이 필요한 등록 유형을 선택해 주세요." }, { status: 400 });
    }
    const fields = [...config.fields, ...(config.branch.enabled ? config.branch.groups.flatMap(({ fields }) => fields) : [])];
    const approvalTypes = rules?.length ? rules.filter(({ timing }) => timing === "approval").map(({ value }) => value) : [...new Set(value.approvalTypes)];
    const approval = rules?.length ? (approvalTypes.length ? "types" : "off") : value.approval;
    const enabled = rules?.length ? rules.some(({ timing }) => timing !== "disabled") : value.enabled;
    const missingApprovalEmail = rules?.length
      ? approvalTypes.some((value) => !visibleFields(config, { [config.branch.fieldKey]: value }).some(({ type }) => type === "email"))
      : !fields.some(({ enabled, type }) => enabled && type === "email");
    if (enabled && approval !== "off" && missingApprovalEmail) {
      return NextResponse.json({ error: "승인 후 메일을 보내려면 등록 폼에 이메일 항목을 추가해 주세요." }, { status: 400 });
    }
    delivery = { enabled, approval, approvalTypes, sender, ...(rules !== undefined && { timingByType: rules }) };
  }
  const nextFormConfig = mergeFormConfigUpdate(result.source.formConfig, body.formConfig, body.registrationSchedule, body.formLocale, body.referral, delivery);

  const source = await prisma.collectSource.update({
    where: { id },
    data: {
      ...(nextMode !== undefined && {
        mode: nextMode,
        // 빌더형이 되는데 토큰이 없으면 지금 발급한다(연동형으로 만들어진 소스를 전환한 경우).
        ...(nextMode === "builder" && !result.source.previewToken && { previewToken: randomBytes(24).toString("base64url") }),
        // 연동형으로 돌아가면 미리보기 링크를 **끊는다.** 남겨 두면 빌더가 아닌 소스의 /p/{token}
        // 이 계속 살아 있고, 나중에 다시 빌더로 바꿔도 옛 토큰이 재사용돼 "재발급으로 링크를
        // 끊는다"(§16.1)는 토큰의 존재 이유가 무너진다.
        ...(nextMode === "capture" && { previewToken: null }),
      }),
      ...(name !== undefined && { name: String(name).trim().slice(0, 200) }),
      ...(description !== undefined && { description: typeof description === "string" && description.trim() ? description.trim().slice(0, 2000) : null }),
      ...(siteUrl !== undefined && { siteUrl: typeof siteUrl === "string" && siteUrl.trim() ? siteUrl.trim() : null }),
      ...(successTrigger !== undefined && { successTrigger }),
      ...(redirectUrl !== undefined && { redirectUrl: redirectUrl || null }),
      ...(isActive !== undefined && { isActive }),
      ...(webhookUrl !== undefined && { webhookUrl: webhookUrl || null }),
      ...(notifyOnSubmit !== undefined && { notifyOnSubmit: !!notifyOnSubmit }),
      ...(normalizedAllowed !== undefined && { allowedOrigins: normalizedAllowed }),
      ...(normalizedFormPagePatterns !== undefined && { formPagePatterns: normalizedFormPagePatterns }),
      ...(normalizedDedupKeyFields !== undefined && { dedupKeyFields: normalizedDedupKeyFields }),
      ...(normalizedVenueConfig !== undefined && { venueConfig: normalizedVenueConfig as unknown as object }),
      ...(normalizedFieldGroupSelector !== undefined && { fieldGroupSelector: normalizedFieldGroupSelector }),
      /**
       * 폼 정의는 **정규화해서 저장한다.**
       *
       * 읽는 쪽도 정규화하지만(JSONB 라 어떤 값이든 들어올 수 있다), 쓸 때 한 번 걸러 두면
       * 저장된 것 자체가 항상 같은 모양이 된다 — 빌더 자동저장의 중간 상태나 손으로 고친 값이
       * DB 에 그대로 남지 않는다. 공개 폼은 매 요청 이걸 읽으므로 읽기 비용도 줄어든다.
       */
      ...(nextFormConfig !== undefined && { formConfig: nextFormConfig as unknown as object }),
    },
    include: { fieldMappings: { orderBy: { sortOrder: "asc" } } },
  });

  await logActivity({
    workspaceId: source.workspaceId,
    sourceId: source.id,
    userId: user.id,
    action: "source.updated",
    meta: { fields: Object.keys(body) },
  });

  // 폼 정의가 바뀌면 이메일 칸이 '텍스트 → 이메일' 로 고쳐졌을 수 있다 — 그 전에 들어온 등록에도
  // 중복 판정용 이메일을 채워야 같은 이메일 재등록이 막힌다(collect-email-backfill.ts 머리말).
  let emailBackfill: { filled: number; duplicates: number } | null = null;
  if (body.formConfig !== undefined && source.mode === "builder") {
    emailBackfill = await backfillEmailNormalized(source.id, normalizeCollectForm(source.formConfig)).catch(() => null);
  }

  /**
   * **GET 과 같은 계약으로 돌려준다.** 화면은 저장 성공 시 상태를 통째로 교체하는데
   * (collect/[id]/page.tsx 의 setSource), 원본 매핑을 그대로 주면 빌더형은 그 값이
   * 항상 [] 라 방금까지 보이던 문항 열이 화면에서 사라진다 — 새로고침해야 돌아온다.
   * 운영자에게는 "저장했더니 데이터가 날아갔다" 로 보인다.
   */
  return NextResponse.json({ source: sourcePayload(source), ...(emailBackfill && (emailBackfill.filled || emailBackfill.duplicates) ? { emailBackfill } : {}) });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const result = await getSourceWithAuth(id, user.id, true);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

  const wsId = result.source.workspaceId;
  const srcName = result.source.name;
  // Soft delete: 30일 동안 복구 가능, 그 후 cron 으로 영구 제거
  await prisma.collectSource.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false },
  });

  await logActivity({
    workspaceId: wsId,
    sourceId: null,
    userId: user.id,
    action: "source.deleted",
    meta: { name: srcName, sourceId: id, softDelete: true },
  });

  return NextResponse.json({ ok: true, softDeleted: true });
}
