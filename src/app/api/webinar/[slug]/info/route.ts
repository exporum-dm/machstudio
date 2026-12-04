import { NextResponse } from "next/server";
import { surveyOpenState } from "@/lib/webinar-survey";
import { createClient } from "@/lib/supabase/server";
import { normalizeWebinarSourceEnglish } from "@/lib/webinar-source-i18n";
import { prisma } from "@/lib/prisma";
import { resolveWebinarStatus } from "@/lib/webinar-status";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const webinar = await prisma.webinar.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      liveStartAt: true,
      liveEndAt: true,
      signupDeadline: true,
      statusOverride: true,
      workspaceId: true, // 미공개 랜딩을 소유자에게만 열어주는 멤버십 검사용
      components: true,
      theme: true,
      config: true,
      sessions: { orderBy: { number: "asc" } },
      // _count(등록자 수)는 공개 엔드포인트라 제거 — 라이브 페이지가 사용하지 않음
      project: { select: { deletedAt: true } }, // 삭제 유예(30일) 중인 프로젝트 판정용
    },
  });

  // project.deletedAt 이 있으면 그 프로젝트가 삭제 유예 중 — 랜딩·라이브 페이지가 "찾을 수 없어요" 를
  // 보게 지금 없는 웨비나와 동일하게 응답한다.
  if (!webinar || webinar.project.deletedAt !== null) {
    return NextResponse.json({ error: "없는 웨비나예요" }, { status: 404 });
  }

  // 상태머신 단일 판정 — 라이브 페이지가 운영 콘솔의 statusOverride·입장오픈 윈도를 반영하도록.
  const statusInfo = resolveWebinarStatus(webinar);

  /**
   * 종료 화면에 연결된 자체 설문 — 있으면 외부 surveyUrl 보다 우선한다(공개 값은 id/제목/설명뿐).
   * **여러 개** 걸 수 있다: 만족도 설문 + 다음 행사 사전조사처럼.
   *
   * 시간 조건으로 걸러 **내보내지 않는다** — 두 가지가 깨졌다.
   * (1) 지금 안 보내면 화면은 그 설문이 "없다" 고 판단해 옛 외부 URL 로 폴백하거나
   *     자료 게이트를 "닫혔다" 고 단정한다(둘 다 거짓).
   * (2) 판정을 fetch 시점에 굳히면 예약 시각이 지나도 새로고침 전까지 안 열린다.
   * 대신 **응답 기간 원본**을 실어 보내고 화면이 자기 시계로 판정한다. 운영자가 껐거나(off)
   * 이미 마감된(closed) 설문만 서버에서 뺀다 — 그건 화면에 할 말이 없다.
   */
  const linkedEndedSurveys = await prisma.webinarSurvey.findMany({
    where: { webinarId: webinar.id, showOnEnded: true },
    // 만든 순서대로 — 종료 화면 카드 순서가 관리자 목록 순서와 같아야 어느 카드를 고칠지 알 수 있다
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, description: true, ctaLabel: true, isOpen: true, opensAt: true, closesAt: true },
  });
  const endedSurveys = linkedEndedSurveys
    .filter((s) => {
      const st = surveyOpenState(s);
      return st === "open" || st === "before";
    })
    .map((s) => ({
      id: s.id, title: s.title, description: s.description, ctaLabel: s.ctaLabel,
      isOpen: s.isOpen,
      opensAt: s.opensAt ? s.opensAt.toISOString() : null,
      closesAt: s.closesAt ? s.closesAt.toISOString() : null,
    }));
  // 배타적 폴백은 **존재 여부**로 판정한다(응답 기간과 무관) — endedSurveyLinks 주석 참고.
  const hasInternalEndedSurvey = linkedEndedSurveys.length > 0;

  // config 는 뷰어가 실제로 쓰는 키만 allowlist 로 노출 — youtubeId(입장 verify 시 전달) 및
  // 향후 추가될 수 있는 민감 키(토큰·내부 URL 등)가 실수로 공개되지 않도록 blocklist 대신 allowlist.
  const rawConfig = (webinar.config ?? {}) as Record<string, unknown>;
  const config: Record<string, unknown> = {
    calendarUrl: rawConfig.calendarUrl,
    surveyUrl: rawConfig.surveyUrl,
    livePage: rawConfig.livePage,
    registrationForm: rawConfig.registrationForm,
    sourceEnglish: normalizeWebinarSourceEnglish(rawConfig.sourceEnglish, webinar.sessions.map((session) => session.id)),
  };

  // 미공개 랜딩은 **서버에서** 콘텐츠를 제거한다. 예전엔 landingPage 를 무조건 실어 보내고
  // 브라우저의 게이트에만 의존했다 → curl·view-source 로 미공개 히어로·연사 약력·FAQ 가 다 읽혔고,
  // ?preview 쿼리만 붙이면 비로그인 방문자에게도 그대로 렌더됐다.
  // 소유자(워크스페이스 멤버)에게만 전체를 주고, 그 외에는 enabled:false 만 남긴다.
  const landingRaw = rawConfig.landingPage;
  const landingEnabled =
    landingRaw && typeof landingRaw === "object" && !Array.isArray(landingRaw)
      ? (landingRaw as Record<string, unknown>).enabled === true
      : false;
  // ?preview 를 존중할지는 **서버가** 정한다. 예전엔 쿼리스트링만 보고 렌더러가 게이트를 열어,
  // 비로그인 방문자가 ?preview 를 붙이면 미공개 웨비나가 (기본값으로 채워진) 랜딩처럼 그려졌다.
  let landingPreviewAllowed = false;
  if (landingEnabled) {
    config.landingPage = landingRaw;
  } else {
    let isOwner = false;
    try {
      const supabase = await createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const membership = await prisma.workspaceMember.findUnique({
          where: { userId_workspaceId: { userId: user.id, workspaceId: webinar.workspaceId } },
        });
        isOwner = Boolean(membership);
      }
    } catch {
      isOwner = false; // 인증 조회 실패는 비소유자로 취급(공개 경로를 막지 않는다)
    }
    // 비소유자에게는 "비공개" 사실만 알린다 — 렌더러가 안내 문구를 그린다.
    config.landingPage = isOwner ? landingRaw : { enabled: false };
    landingPreviewAllowed = isOwner;
  }

  // workspaceId·project 는 위 멤버십/삭제유예 검사에만 쓰는 내부 필드다 — 공개 응답에서 뺀다.
  const { workspaceId: _workspaceId, project: _project, ...publicWebinar } = webinar;

  /* 등록자별 설문 완료 목록 — registrationId 가 이 웨비나 등록 건일 때만 센다(타 웨비나·위조 id 차단). */
  const reqRegistrationId = new URL(request.url).searchParams.get("registrationId");
  let completedSurveyIds: string[] = [];
  if (reqRegistrationId) {
    const owned = await prisma.webinarRegistration.findFirst({
      where: { id: reqRegistrationId, webinarId: webinar.id },
      select: { id: true },
    });
    if (owned) {
      const done = await prisma.webinarSurveyResponse.findMany({
        where: { webinarId: webinar.id, registrationId: owned.id },
        select: { surveyId: true },
      });
      completedSurveyIds = done.map((d) => d.surveyId);
    }
  }

  return NextResponse.json(
    {
      webinar: { ...publicWebinar, config },
      landingPreviewAllowed,
      endedSurveys,
      /* 자체 설문이 하나라도 연결돼 있는가 — 외부 surveyUrl 배타 폴백 판정용.
         endedSurveys 는 지금 보여줄 것만 담기므로 길이로 판정하면 예약 창에서 옛 URL 이 되살아난다. */
      hasInternalEndedSurvey,
      /**
       * 이 등록자가 이미 낸 설문 id 들. ?registrationId= 를 준 요청에만 실린다.
       * 자료 게이팅(LiveResource.surveyId)이 이 목록을 보고 자물쇠를 푼다.
       *
       * 남의 registrationId 를 넣어 남이 낸 설문을 알아내는 건 막을 수 없지만, 알아낼 수 있는
       * 것은 **불리언 하나**(냈는지)뿐이고 응답 내용은 실리지 않는다. 자료 URL 은 어차피 공개
       * config 에 있으므로 이 값으로 새는 정보가 늘지 않는다.
       */
      completedSurveyIds,
      /* 한 배포 동안 남기는 단일 키 — 이 응답은 캐시될 수 있어서, 새 클라이언트가 옛 payload 를
         받는 창이 있다. 그 창에서 설문 카드가 사라지지 않게 첫 번째를 그대로 실어 보낸다.
         다음 배포에서 제거. */
      endedSurvey: endedSurveys[0] ?? null,
      status: statusInfo.status,
      entryOpen: statusInfo.entryOpen,
      canRegister: statusInfo.canRegister,
      serverNow: new Date().toISOString(),
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET",
    },
  });
}
