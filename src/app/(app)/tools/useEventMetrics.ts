"use client";

/**
 * 이벤트 수치 가져오기 — 퍼널과 GTM 체크리스트가 **한 응답을 나눠 쓴다**.
 *
 * 두 화면이 각자 부르면 같은 기간에 GA4 를 두 번 때리고, 숫자가 어긋나 보일 수도 있다
 * (조회 시점이 다르면 그날 데이터가 갱신된다). 그래서 위에서 한 번 부르고 내려준다.
 */
import { useEffect, useState } from "react";
import type { Period } from "./EventPeriodPicker";

export interface EventMetrics {
  state: "ready" | "no_property" | "unavailable";
  metrics: Record<string, { sessions: number; eventCount: number }>;
  errorCodes: Array<{ value: string; eventCount: number }>;
  /** 같은 기간 등록 DB 에 저장된 건수 — GA4 대조용. */
  registered: number | null;
}

export function useEventMetrics(projectId: string, period: Period, extraEvents: string[]): EventMetrics | null {
  const [data, setData] = useState<EventMetrics | null>(null);
  // 배열을 그대로 의존성에 쓰면 매 렌더마다 새 참조라 무한 조회가 된다 — 정렬한 문자열로 비교한다.
  const extraKey = [...new Set(extraEvents)].sort().join(",");

  useEffect(() => {
    if (!projectId) { setData(null); return; }
    const controller = new AbortController();
    setData(null);
    const params = new URLSearchParams({ projectId, from: period.from, to: period.to });
    if (extraKey) params.set("events", extraKey);
    fetch(`/api/event-metrics?${params}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((d) => {
        if (controller.signal.aborted) return;
        setData({
          state: d.state ?? "unavailable",
          metrics: d.metrics ?? {},
          errorCodes: d.errorCodes ?? [],
          registered: typeof d.registered === "number" ? d.registered : null,
        });
      })
      .catch(() => { if (!controller.signal.aborted) setData({ state: "unavailable", metrics: {}, errorCodes: [], registered: null }); });
    return () => controller.abort();
  }, [projectId, period.from, period.to, extraKey]);

  return data;
}
