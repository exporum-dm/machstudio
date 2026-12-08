"use client";

/**
 * 사전등록 퍼널 — machstudio 가 자동으로 보내는 이벤트를 **흐름 순서로** 세우고 수치를 붙인다.
 *
 * 택소노미 표는 이벤트를 **사전처럼** 보여 준다(이름·시점·파라미터). 운영자가 실제로 묻는 건
 * "어디서 빠지나" 인데 사전은 그 질문에 답하지 않는다. 여기서는 같은 이벤트를 단계로 세우고,
 * 단계마다 전환율과 "많이 빠지면 무엇부터 볼지" 를 같이 둔다.
 *
 * 읽는 영역이다(AGENTS §1) — 단계와 전환율이 먼저, 해석 가이드는 작게, 진단은 아래로.
 */
import { AlertTriangle, ArrowDown, Loader2 } from "lucide-react";
import { REGISTRATION_FUNNEL, FUNNEL_DIAGNOSTICS } from "@/lib/registration-funnel";
import type { EventMetrics } from "./useEventMetrics";

const nf = (n: number) => n.toLocaleString();
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

/** 전환율이 낮을수록 눈에 띄게 — 색으로만 구분하지 않고 숫자가 늘 같이 있다. */
function rateTone(rate: number | null): string {
  if (rate === null) return "text-muted-foreground";
  if (rate < 25) return "text-red-600 dark:text-red-400";
  if (rate < 50) return "text-amber-600 dark:text-amber-400";
  return "text-emerald-600 dark:text-emerald-400";
}

export default function RegistrationFunnelSection({ data }: { data: EventMetrics | null }) {
  if (data === null) {
    return <div className="flex h-24 items-center justify-center rounded-xl border border-border"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;
  }

  if (data.state !== "ready") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <p className="text-muted-foreground">
          {data.state === "no_property"
            ? <>이 프로젝트에 <b className="font-medium text-foreground">GA4 속성</b>이 연결돼 있지 않아 수치를 못 가져와요. 등록 폼 설정에서 GA4 속성을 먼저 연결해 주세요.</>
            : <>GA4 에서 수치를 가져오지 못했어요. 잠시 뒤 다시 시도해 주세요 — 단계와 해석 가이드는 아래에 그대로 있어요.</>}
        </p>
      </div>
    );
  }

  const steps = REGISTRATION_FUNNEL.map((s) => ({ ...s, m: data.metrics[s.event] }));
  const first = steps[0]?.m?.sessions ?? 0;

  return (
    <div className="space-y-2">
      {steps.map((step, i) => {
        const sessions = step.m?.sessions ?? 0;
        const prev = i > 0 ? (steps[i - 1].m?.sessions ?? 0) : null;
        const stepRate = prev === null ? null : pct(sessions, prev);
        const overall = i === 0 ? null : pct(sessions, first);
        /** 수치가 아예 안 온 단계 = 태깅이 안 된 것일 수 있다. 0 과 구분해서 말한다. */
        const missing = step.m === undefined;
        return (
          <div key={step.event}>
            {i > 0 && (
              <div className="flex items-center gap-2 py-1 pl-4 text-xs">
                <ArrowDown className="h-3 w-3 text-muted-foreground/50" />
                <span className={`font-semibold tabular-nums ${rateTone(stepRate)}`}>
                  {stepRate === null ? "—" : `${stepRate.toFixed(1)}%`}
                </span>
                <span className="text-muted-foreground">
                  이어짐{prev !== null && prev > sessions && <> · {nf(prev - sessions)}세션 이탈</>}
                </span>
              </div>
            )}
            <div className="rounded-xl border border-border bg-background p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                  <span className="text-sm font-semibold">{step.label}</span>
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{step.event}</code>
                </div>
                <div className="flex items-baseline gap-3">
                  {missing ? (
                    <span className="text-xs text-amber-600 dark:text-amber-400">기간 내 기록 없음 — 태깅 확인 필요</span>
                  ) : (
                    <>
                      <span className="text-lg font-bold tabular-nums">{nf(sessions)}</span>
                      <span className="text-[11px] text-muted-foreground">세션</span>
                      {step.m!.eventCount !== sessions && (
                        <span className="text-[11px] text-muted-foreground">({nf(step.m!.eventCount)}회 발생)</span>
                      )}
                      {overall !== null && (
                        <span className="text-[11px] text-muted-foreground">첫 단계 대비 {overall.toFixed(1)}%</span>
                      )}
                    </>
                  )}
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">{step.when}</p>
              <p className="mt-1 text-xs text-muted-foreground">{step.hint}</p>
              {step.caveat && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">※ {step.caveat}</p>
              )}
            </div>
          </div>
        );
      })}

      {/* 진단 — 단계가 아니라 "왜 빠졌나" 다. 그래서 퍼널 밖에 둔다. */}
      <div className="grid gap-2 pt-1 sm:grid-cols-2">
        {FUNNEL_DIAGNOSTICS.map((d) => {
          const m = data.metrics[d.event];
          return (
            <div key={d.event} className="rounded-xl border border-border bg-secondary/20 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold">{d.label}</span>
                <span className="text-sm font-bold tabular-nums">{m ? nf(m.eventCount) : "0"}</span>
              </div>
              <code className="mt-0.5 block font-mono text-[11px] text-muted-foreground">{d.event}</code>
              <p className="mt-1 text-[11px] text-muted-foreground">{d.note}</p>
              {d.event === "ms_form_error" && data.errorCodes.length > 0 && (
                <ul className="mt-1.5 space-y-0.5">
                  {data.errorCodes.slice(0, 5).map((e) => (
                    <li key={e.value} className="flex items-baseline justify-between gap-2 text-[11px]">
                      <code className="font-mono text-muted-foreground">{e.value}</code>
                      <span className="tabular-nums">{nf(e.eventCount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {d.event === "ms_form_error" && data.errorCodes.length === 0 && m && m.eventCount > 0 && (
                <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                  error_code 를 GA4 맞춤 측정기준으로 등록하면 원인별로 쪼개 볼 수 있어요.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/*
        GA4 와 등록 DB 를 나란히 둔다 — 둘이 크게 벌어지면 그 자체가 신호다.
        GA4 가 적으면 태깅 누락이나 광고 차단기, 많으면 중복 집계를 의심한다.
      */}
      {data.registered !== null && (
        <div className="rounded-xl border border-border bg-background p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold">등록 DB 에 실제로 저장된 건수</span>
            <span className="text-lg font-bold tabular-nums">{nf(data.registered)}</span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            같은 기간, 이 프로젝트의 등록 폼에 저장된 수예요. 위 <b className="font-medium">실제 완료</b>와 크게 다르면
            태깅 누락(GA4 가 적음)이나 중복 집계(GA4 가 많음)를 의심해 보세요. 광고 차단기 때문에 GA4 가 조금 적은 건 정상이에요.
          </p>
        </div>
      )}
    </div>
  );
}
