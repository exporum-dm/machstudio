import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { collectColumnsFor, formatCollectValue, isBuilderSource } from "@/lib/collect-columns";
import { collectFormLocales, normalizeCollectForm } from "@/lib/collect-form-config";
import { formLocaleLabel } from "@/lib/form-locale";
import { formatKstDateTime, kstDateString } from "@/lib/datetime";
import { logActivity } from "@/lib/activity";
import { attendanceCsvHeaders, attendanceCsvValues, recordAttendance } from "@/lib/collect-record-attendance";
import { educationEmsValues, EDUCATION_EMS_FIELD_KEYS } from "@/lib/collect-education-ems";
import { EDUCATION_KOREA_2027_SOURCE } from "@/lib/collect-education-interest";

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ems = new URL(request.url).searchParams.get("format") === "ems";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const source = await prisma.collectSource.findUnique({
    where: { id },
    include: { fieldMappings: { orderBy: { sortOrder: "asc" } } },
  });
  if (!source || (ems && (source.id !== EDUCATION_KOREA_2027_SOURCE || source.mode !== "builder" || source.deletedAt))) {
    return NextResponse.json({ error: "소스를 찾을 수 없어요" }, { status: 404 });
  }

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: source.workspaceId } },
  });
  if (!membership) return NextResponse.json({ error: "접근 권한 없음" }, { status: 403 });

  const records = await prisma.collectRecord.findMany({
    where: { sourceId: id },
    orderBy: { createdAt: "desc" },
  });
  if (ems) {
    const config = normalizeCollectForm(source.formConfig);
    const rows = [];
    for (const record of records) {
      const { values, unmappedKeys } = educationEmsValues(config, (record.data ?? {}) as Record<string, unknown>, record.phoneE164);
      if (unmappedKeys.length) {
        const number = record.registrationNo ?? record.id;
        return NextResponse.json({ error: `등록 ${number}의 EMS 코드를 확인해 주세요 (${unmappedKeys.join(", ")})` }, { status: 422 });
      }
      rows.push(EDUCATION_EMS_FIELD_KEYS.map((key) => {
        if (key === "registrationNo") return record.registrationNo ?? "";
        const value = values[key];
        return Array.isArray(value) ? JSON.stringify(value) : value ?? "";
      }));
    }
    const xlsx = await import("xlsx");
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([[...EDUCATION_EMS_FIELD_KEYS], ...rows]), "EDU27SEL");
    const body = new Uint8Array(xlsx.write(book, { bookType: "xlsx", type: "buffer" }));
    await logActivity({
      workspaceId: source.workspaceId,
      sourceId: source.id,
      userId: user.id,
      action: "collect.records.exported",
      meta: { sourceId: source.id, format: "ems", recordCount: records.length },
    });
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="EDU27SEL_EMS_${kstDateString()}.xlsx"`,
      },
    });
  }

  // 빌더형은 열을 formConfig 에서 파생한다 — 표와 **같은 함수**를 써야 화면과 CSV 가 갈리지 않는다.
  const columns = collectColumnsFor(source);

  /**
   * 등록번호는 **빌더형에만** 있고, 있으면 맨 앞이어야 한다 — 현장에서 스캔한 번호로
   * 명단을 대조하는 것이 이 CSV 의 주 용도가 된다(§12 현장 운영). 연동형 CSV 는 열이
   * 하나도 바뀌지 않는다.
   */
  const builder = isBuilderSource(source);

  // 모든 등록 방식의 실제 방문 날짜와 스캔 시각을 행사 현지 시간으로 내보낸다.
  const checkIns = await prisma.collectCheckIn.groupBy({ by: ["recordId"], where: { sourceId: id }, _min: { scannedAt: true }, _max: { scannedAt: true }, _count: { _all: true } });
  const checkInDays = await prisma.collectCheckIn.groupBy({ by: ["recordId", "eventDate"], where: { sourceId: id }, orderBy: { eventDate: "asc" } });
  const daysById = new Map<string, string[]>();
  for (const d of checkInDays) daysById.set(d.recordId, [...(daysById.get(d.recordId) ?? []), d.eventDate]);
  const ciById = new Map(checkIns.map((c) => [c.recordId, { firstAt: c._min.scannedAt, lastAt: c._max.scannedAt, count: c._count._all, days: daysById.get(c.recordId) ?? [] }]));

  /**
   * 언어 열은 **번역이 둘 이상 있을 때만** 붙인다.
   *
   * 한 언어짜리 폼에서는 모든 행이 같은 값이라 열 하나가 통째로 잡음이고, 무엇보다
   * 기존 CSV 의 열 구성이 말없이 바뀌면 그걸 받아 쓰는 엑셀 양식·업로드 서식이 깨진다.
   * 다국어 폼에서는 반대로 **반드시 있어야 한다** — 국문 페이지와 영문 페이지의 등록이
   * 한 테이블에 섞여 들어오므로, 어느 쪽에서 왔는지가 여기밖에 안 남는다.
   */
  const formLocales = builder ? collectFormLocales(normalizeCollectForm(source.formConfig)) : [];
  const multilingual = formLocales.length > 1;

  // 입장 시각은 체크인 시간대(행사 현지) — KST 로 찍으면 LA 오후 입장이 다음 날로 보인다.
  const eventDates = normalizeCollectForm(source.formConfig).eventInfo.eventDates;
  const attendanceById = new Map(records.map(r => [r.id, recordAttendance(r.data, eventDates, ciById.get(r.id))]));
  const showAttendance = builder || source.checkinEnabled || [...attendanceById.values()].some(Boolean);
  // 지인 초대 — 켠 적이 있는 폼만(코드가 하나라도 있으면). 추천인은 같은 폼 안의 등록자다.
  const showReferral = records.some((r) => r.shareCode || r.referredById);
  const codeById = new Map(records.map((r) => [r.id, r.shareCode ?? ""]));
  const headers = [
    "시간 (KST)",
    ...(builder ? ["등록번호"] : []),
    ...(showAttendance ? attendanceCsvHeaders(source.checkinTimezone) : []),
    ...columns.map((f) => f.label || f.key),
    ...(multilingual ? ["작성 언어"] : []),
    "UTM 소스 (last)", "UTM 매체 (last)", "UTM 캠페인 (last)", "UTM 키워드 (last)", "UTM 콘텐츠 (last)",
    "First UTM 소스", "First UTM 매체", "First UTM 캠페인", "First UTM 키워드", "First UTM 콘텐츠",
    "First Referrer", "First Seen (KST)",
    "Referrer",
    ...(showReferral ? ["추천 코드", "추천인 코드"] : []),
  ];

  const rows = records.map((r) => {
    const data = (r.data ?? {}) as Record<string, unknown>;
    return [
      formatKstDateTime(r.createdAt),
      ...(builder ? [r.registrationNo ?? ""] : []),
      ...(showAttendance ? attendanceCsvValues(attendanceById.get(r.id), source.checkinTimezone) : []),
      ...columns.map((f) => formatCollectValue(data[f.key])),
      ...(multilingual ? [formLocaleLabel(r.locale || formLocales[0])] : []),
      r.utmSource ?? "",
      r.utmMedium ?? "",
      r.utmCampaign ?? "",
      r.utmTerm ?? "",
      r.utmContent ?? "",
      r.firstUtmSource   ?? "",
      r.firstUtmMedium   ?? "",
      r.firstUtmCampaign ?? "",
      r.firstUtmTerm     ?? "",
      r.firstUtmContent  ?? "",
      r.firstReferrer    ?? "",
      r.firstSeenAt ? formatKstDateTime(r.firstSeenAt) : "",
      r.referrer ?? "",
      ...(showReferral ? [r.shareCode ?? "", r.referredById ? codeById.get(r.referredById) ?? "" : ""] : []),
    ];
  });

  const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
  // UTF-8 BOM 추가 (엑셀 한글 깨짐 방지)
  const body = "﻿" + csv;

  const safeName = (source.name || "collect").replace(/[^a-zA-Z0-9가-힣_-]+/g, "_");
  const filename = `${safeName}_${kstDateString()}.csv`;

  await logActivity({
    workspaceId: source.workspaceId,
    sourceId: source.id,
    userId: user.id,
    action: "collect.records.exported",
    meta: { sourceId: source.id, format: "csv", recordCount: records.length },
  });

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
