/**
 * 이벤트 수치 — 택소노미 퍼널과 GTM 체크리스트가 같이 쓴다.
 *
 * ── 왜 한 라우트인가 ──────────────────────────────────────────────────
 * 두 화면이 묻는 건 같다: "이 프로젝트에서, 이 기간에, 이 이벤트가 몇 번 찍혔나."
 * 라우트를 둘로 나누면 기간 해석·권한·GA4 미설정 처리가 두 벌이 되고, 한쪽만 고치는 일이
 * 반드시 생긴다.
 *
 * ── 수치가 없을 수 있다 ───────────────────────────────────────────────
 * GA4 속성 미설정·서비스 계정 미설정·조회 실패는 **전부 다른 이유**인데 화면에서는 똑같이
 * "숫자가 없다" 로 보인다. 그래서 `state` 로 가른다 — 운영자가 무엇을 해야 할지 알아야 한다.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { getGa4EventMetrics, getGa4EventBreakdown } from "@/lib/ga4";
import { FUNNEL_EVENT_NAMES } from "@/lib/registration-funnel";

/** 기간을 안 주면 최근 30일. 행사 전 사전등록은 대개 몇 주 단위로 본다. */
const DEFAULT_DAYS = 30;
const MAX_DAYS = 400;

function parseRange(url: URL): { from: Date; to: Date } {
  const to = url.searchParams.get("to") ? new Date(url.searchParams.get("to") + "T23:59:59+09:00") : new Date();
  const fromRaw = url.searchParams.get("from");
  const from = fromRaw
    ? new Date(fromRaw + "T00:00:00+09:00")
    : new Date(to.getTime() - DEFAULT_DAYS * 86_400_000);
  const safeFrom = Number.isNaN(from.getTime()) ? new Date(to.getTime() - DEFAULT_DAYS * 86_400_000) : from;
  const safeTo = Number.isNaN(to.getTime()) ? new Date() : to;
  // 거꾸로 들어오거나 지나치게 긴 구간은 GA4 가 느려진다 — 조용히 가둔다.
  if (safeFrom > safeTo) return { from: new Date(safeTo.getTime() - DEFAULT_DAYS * 86_400_000), to: safeTo };
  const span = (safeTo.getTime() - safeFrom.getTime()) / 86_400_000;
  if (span > MAX_DAYS) return { from: new Date(safeTo.getTime() - MAX_DAYS * 86_400_000), to: safeTo };
  return { from: safeFrom, to: safeTo };
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId");
  if (!projectId) return NextResponse.json({ error: "projectId 가 필요해요." }, { status: 400 });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, workspaceId: true, ga4PropertyId: true },
  });
  if (!project) return NextResponse.json({ error: "프로젝트를 찾을 수 없어요." }, { status: 404 });
  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: project.workspaceId } },
  });
  if (!membership) return NextResponse.json({ error: "접근 권한 없음" }, { status: 403 });

  const { from, to } = parseRange(url);
  const range = { from: from.toISOString(), to: to.toISOString() };

  if (!project.ga4PropertyId) {
    return NextResponse.json({ state: "no_property", range, metrics: {}, errorCodes: [], registered: null });
  }

  /** 호출부가 추가로 보고 싶은 이벤트(체크리스트 행에서 뽑은 이름). 퍼널 이벤트와 합쳐 한 번에 묻는다. */
  const extra = (url.searchParams.get("events") ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter((v) => /^[a-z][a-z0-9_]{0,39}$/.test(v));
  const eventNames = [...new Set([...FUNNEL_EVENT_NAMES, ...extra])];

  const [metrics, errorCodes, registered] = await Promise.all([
    getGa4EventMetrics({ propertyId: project.ga4PropertyId, eventNames, from, to }),
    getGa4EventBreakdown({ propertyId: project.ga4PropertyId, eventName: "ms_form_error", parameterName: "error_code", from, to }),
    /**
     * 등록 DB 에 실제로 저장된 건수 — GA4 수치와 **대조용**이다.
     * 둘이 크게 벌어지면 태깅이 빠졌거나(GA4 가 적다) 중복 집계다(GA4 가 많다).
     * 광고 차단기 때문에 GA4 가 조금 적은 건 정상이다.
     */
    prisma.collectRecord.count({
      where: { source: { projectId, deletedAt: null }, createdAt: { gte: from, lte: to } },
    }),
  ]);

  if (metrics === null) {
    return NextResponse.json({ state: "unavailable", range, metrics: {}, errorCodes: [], registered });
  }
  return NextResponse.json({ state: "ready", range, metrics, errorCodes, registered });
}
