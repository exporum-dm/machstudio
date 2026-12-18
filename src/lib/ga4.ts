/**
 * GA4 Data API 조회 — 사전등록 폼엔 자체 방문 추적이 없어서(collect-script.ts는 제출만 잡음),
 * 이미 설치된 GA4/GTM에서 방문자 수를 직접 끌어온다. 서비스 계정 인증, 크리덴셜/조회 실패는
 * 항상 null 로 흡수한다 — GA4 미설정 프로젝트에서도 대시보드 나머지는 정상 동작해야 하기 때문.
 */
import { BetaAnalyticsDataClient } from "@google-analytics/data";

const KST_OFFSET = 9 * 60 * 60_000;

let cachedClient: BetaAnalyticsDataClient | null | undefined;

function getClient(): BetaAnalyticsDataClient | null {
  if (cachedClient !== undefined) return cachedClient;

  const raw = process.env.GA4_SERVICE_ACCOUNT_KEY;
  if (!raw) {
    cachedClient = null;
    return cachedClient;
  }
  try {
    const credentials = JSON.parse(raw);
    cachedClient = new BetaAnalyticsDataClient({ credentials });
  } catch (error) {
    console.error("[ga4] GA4_SERVICE_ACCOUNT_KEY 파싱 실패", error);
    cachedClient = null;
  }
  return cachedClient;
}

/** GA4 API는 YYYY-MM-DD (속성 기준 타임존)를 기대함 — 이 앱의 다른 곳과 동일하게 KST 달력일로 맞춘다. */
function toGa4Date(date: Date) {
  const kst = new Date(date.getTime() + KST_OFFSET);
  return kst.toISOString().slice(0, 10);
}

export async function getGa4SessionsByCampaignId(options: {
  propertyId: string;
  campaignIds: string[];
  from: Date;
  to: Date;
}): Promise<Record<string, number> | null> {
  if (!options.campaignIds.length) return {};
  const client = getClient();
  if (!client) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      dimensions: [{ name: "sessionCampaignId" }],
      metrics: [{ name: "sessions" }],
      dimensionFilter: { filter: {
        fieldName: "sessionCampaignId",
        inListFilter: { values: options.campaignIds, caseSensitive: true },
      } },
      limit: options.campaignIds.length,
    }, { timeout: 12000 });
    return Object.fromEntries((response.rows ?? []).flatMap((row) => {
      const id = row.dimensionValues?.[0]?.value;
      return id ? [[id, Number(row.metricValues?.[0]?.value) || 0]] : [];
    }));
  } catch (error) {
    console.error("[ga4] creator campaign sessions unavailable", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

export async function getGa4ActiveUsers(options: {
  propertyId: string;
  pagePathPrefix?: string | null;
  from: Date;
  to: Date;
}): Promise<number | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      metrics: [{ name: "activeUsers" }],
      ...(options.pagePathPrefix
        ? {
            dimensionFilter: {
              filter: {
                fieldName: "pagePath",
                stringFilter: { matchType: "BEGINS_WITH", value: options.pagePathPrefix },
              },
            },
          }
        : {}),
    });
    const value = response.rows?.[0]?.metricValues?.[0]?.value;
    return value !== undefined ? Number(value) || 0 : 0;
  } catch (error) {
    console.error("[ga4] runReport 실패", options.propertyId, error);
    return null;
  }
}

/**
 * 요약 카드의 미니 추이선(Sparkline)용 — 홈페이지/사전등록 페이지 방문자를 날짜별로 쪼개서 받는다.
 * GA4는 그 날 방문이 0이면 행 자체를 안 주므로, 빈 날짜를 채우는 건 호출부(날짜 범위를 아는 쪽) 몫이다.
 * date는 GA4 표준 형식 그대로("YYYYMMDD", 8자리, 하이픈 없음) 돌려준다.
 */
export async function getGa4ActiveUsersByDay(options: {
  propertyId: string;
  pagePathPrefix?: string | null;
  from: Date;
  to: Date;
}): Promise<Array<{ date: string; count: number }> | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      dimensions: [{ name: "date" }],
      metrics: [{ name: "activeUsers" }],
      ...(options.pagePathPrefix
        ? {
            dimensionFilter: {
              filter: {
                fieldName: "pagePath",
                stringFilter: { matchType: "BEGINS_WITH", value: options.pagePathPrefix },
              },
            },
          }
        : {}),
    });
    return (response.rows ?? []).map((row) => ({
      date: row.dimensionValues?.[0]?.value ?? "",
      count: Number(row.metricValues?.[0]?.value) || 0,
    }));
  } catch (error) {
    console.error("[ga4] runReport(일별) 실패", options.propertyId, error);
    return null;
  }
}

/** 우리가 보내는 "등록 폼이 보였다" 이벤트 — 등록 페이지 방문을 경로가 아니라 이것으로 센다. */
export const GA4_FORM_VIEW_EVENT = "ms_form_view";

function eventFilter(eventName: string) {
  return { filter: { fieldName: "eventName", stringFilter: { matchType: "EXACT" as const, value: eventName } } };
}

/**
 * 우리 이벤트를 찍은 **사람 수**. 홈페이지 방문자와 같은 metric(activeUsers)을 쓰므로
 * 둘 사이 전환율을 그대로 나눠도 말이 된다.
 *
 * 행이 아예 없으면 null — 0 과 "아직 안 잡힘"(GTM 태그·스니펫 미설치)은 다른 말이고,
 * 설치가 안 된 걸 0 으로 그리면 "방문이 없었다" 로 읽힌다. 빈 칸이 틀린 숫자보다 낫다.
 * 그래서 호출부는 null 을 받으면 경로 기준으로 되돌아갈 수 있다.
 */
export async function getGa4EventUsers(options: {
  propertyId: string;
  eventName: string;
  from: Date;
  to: Date;
}): Promise<number | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      metrics: [{ name: "activeUsers" }],
      dimensionFilter: eventFilter(options.eventName),
    });
    const value = response.rows?.[0]?.metricValues?.[0]?.value;
    return value === undefined ? null : Number(value) || 0;
  } catch (error) {
    console.error("[ga4] runReport(이벤트 사용자) 실패", options.propertyId, options.eventName, error);
    return null;
  }
}

/** 위와 같은 수치를 날짜별로. 빈 날짜 채우기는 날짜 범위를 아는 호출부 몫이다. */
export async function getGa4EventUsersByDay(options: {
  propertyId: string;
  eventName: string;
  from: Date;
  to: Date;
}): Promise<Array<{ date: string; count: number }> | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      dimensions: [{ name: "date" }],
      metrics: [{ name: "activeUsers" }],
      dimensionFilter: eventFilter(options.eventName),
    });
    if (!response.rows?.length) return null;
    return response.rows.map((row) => ({
      date: row.dimensionValues?.[0]?.value ?? "",
      count: Number(row.metricValues?.[0]?.value) || 0,
    }));
  } catch (error) {
    console.error("[ga4] runReport(이벤트 사용자, 일별) 실패", options.propertyId, options.eventName, error);
    return null;
  }
}

/**
 * 이벤트 이름별 **세션 수와 발생 건수** — 사전등록 퍼널을 단계별로 보려고 쓴다.
 *
 * ── 왜 세션과 건수를 같이 주나 ────────────────────────────────────────
 * `ms_form_view` 는 **유형 탭(일반·바이어)을 바꿀 때마다 다시 찍힌다.** 건수로 비교하면
 * 탭을 두 번 누른 사람이 두 명처럼 보여서 첫 단계가 부풀고, 그 뒤 전환율이 전부 낮게
 * 나온다. 그래서 단계 비교는 **세션**으로 하고, 건수는 "한 사람이 몇 번 했나" 를 볼 때만
 * 참고로 둔다 — 둘의 차이 자체가 신호다.
 *
 * 없는 이벤트는 키가 아예 안 돌아온다. 0 과 "아직 설치 안 됨" 은 다른 말이라 여기서
 * 0 으로 메우지 않는다 — 그 판단은 호출부가 한다.
 */
export async function getGa4EventMetrics(options: {
  propertyId: string;
  eventNames: string[];
  from: Date;
  to: Date;
}): Promise<Record<string, { sessions: number; eventCount: number }> | null> {
  const client = getClient();
  if (!client || options.eventNames.length === 0) return null;

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "sessions" }, { name: "eventCount" }],
      dimensionFilter: {
        filter: {
          fieldName: "eventName",
          inListFilter: { values: options.eventNames.slice(0, 50) },
        },
      },
      limit: 50,
    });
    const out: Record<string, { sessions: number; eventCount: number }> = {};
    for (const row of response.rows ?? []) {
      const name = row.dimensionValues?.[0]?.value;
      if (!name) continue;
      out[name] = {
        sessions: Number(row.metricValues?.[0]?.value) || 0,
        eventCount: Number(row.metricValues?.[1]?.value) || 0,
      };
    }
    return out;
  } catch (error) {
    console.error("[ga4] runReport(이벤트별) 실패", options.propertyId, error);
    return null;
  }
}

/**
 * 한 이벤트의 **파라미터 값별 건수** — ms_form_error 의 error_code 처럼 "왜 막혔나" 를
 * 쪼개 볼 때 쓴다.
 *
 * 맞춤 측정기준으로 등록돼 있지 않으면 GA4 가 오류를 준다. 그건 설정 안 한 것이지 고장이
 * 아니므로 빈 배열로 흡수한다 — 퍼널 전체를 막을 이유가 없다.
 */
export async function getGa4EventBreakdown(options: {
  propertyId: string;
  eventName: string;
  parameterName: string;
  from: Date;
  to: Date;
}): Promise<Array<{ value: string; eventCount: number }>> {
  const client = getClient();
  if (!client) return [];

  try {
    const [response] = await client.runReport({
      property: `properties/${options.propertyId}`,
      dateRanges: [{ startDate: toGa4Date(options.from), endDate: toGa4Date(options.to) }],
      dimensions: [{ name: "customEvent:" + options.parameterName }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: {
        filter: { fieldName: "eventName", stringFilter: { matchType: "EXACT", value: options.eventName } },
      },
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
      limit: 10,
    });
    return (response.rows ?? [])
      .map((row) => ({
        value: row.dimensionValues?.[0]?.value ?? "",
        eventCount: Number(row.metricValues?.[0]?.value) || 0,
      }))
      .filter((r) => r.value && r.value !== "(not set)");
  } catch {
    return [];
  }
}
