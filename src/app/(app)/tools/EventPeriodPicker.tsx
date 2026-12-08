"use client";

/**
 * 기간 고르기 — 퍼널과 GTM 체크리스트가 **같은 기간**을 본다.
 *
 * 두 화면이 각자 기간을 들면 운영자는 같은 이벤트의 다른 숫자를 두 군데서 보게 된다.
 * 그래서 상태는 위(TaxonomyTab)에서 한 벌만 들고 여기로 내려준다.
 *
 * 빠른 선택을 먼저 두고 직접 입력을 뒤에 둔다 — 실제로 쓰는 건 "최근 7·30일" 이 대부분이고,
 * 날짜를 직접 집는 건 행사 구간을 떼어 볼 때뿐이다(읽는 영역: 다음 결정에 집중, AGENTS §1).
 */
import { FIELD_CLS } from "@/components/ui/primitives";

export interface Period { from: string; to: string }

const KST_OFFSET = 9 * 60 * 60_000;

/** KST 달력일 — 앱의 다른 날짜 계산과 같은 기준(ga4.ts toGa4Date). */
export function kstDay(offsetDays = 0): string {
  return new Date(Date.now() + KST_OFFSET - offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export function defaultPeriod(): Period {
  return { from: kstDay(30), to: kstDay(0) };
}

const QUICK = [
  { label: "최근 7일", days: 7 },
  { label: "최근 30일", days: 30 },
  { label: "최근 90일", days: 90 },
] as const;

export default function EventPeriodPicker({ value, onChange }: { value: Period; onChange: (next: Period) => void }) {
  const activeDays = QUICK.find((q) => value.to === kstDay(0) && value.from === kstDay(q.days))?.days;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {QUICK.map((q) => (
        <button
          key={q.days}
          type="button"
          onClick={() => onChange({ from: kstDay(q.days), to: kstDay(0) })}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
            activeDays === q.days
              ? "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400"
              : "border-border text-muted-foreground hover:bg-secondary"
          }`}
        >
          {q.label}
        </button>
      ))}
      <input
        type="date"
        value={value.from}
        max={value.to}
        onChange={(e) => onChange({ ...value, from: e.target.value })}
        className={`${FIELD_CLS} h-8 w-[9.5rem] text-xs`}
        aria-label="시작일"
      />
      <span className="text-xs text-muted-foreground">–</span>
      <input
        type="date"
        value={value.to}
        min={value.from}
        max={kstDay(0)}
        onChange={(e) => onChange({ ...value, to: e.target.value })}
        className={`${FIELD_CLS} h-8 w-[9.5rem] text-xs`}
        aria-label="종료일"
      />
    </div>
  );
}
