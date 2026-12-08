/**
 * 사전등록 퍼널 — machstudio 가 자동으로 보내는 이벤트를 **흐름 순서대로** 묶은 것.
 *
 * ── 왜 택소노미 표만으로는 부족한가 ──────────────────────────────────
 * 택소노미는 이벤트를 **사전처럼** 보여 준다(이름·시점·파라미터). 그런데 운영자가 실제로
 * 묻는 건 "어디서 빠지나" 다. 사전은 그 질문에 답하지 않는다 — 순서도 없고 수치도 없다.
 * 여기서는 같은 이벤트를 **단계로 세우고**, 단계마다 "많이 빠지면 무엇을 보라" 를 붙인다.
 *
 * ── 왜 세션인가 ──────────────────────────────────────────────────────
 * `ms_form_view` 는 유형 탭(일반·바이어)을 바꿀 때마다 다시 찍힌다. 건수로 비교하면 첫
 * 단계가 부풀어 그 뒤 전환율이 전부 낮게 나온다. 단계 비교는 **세션 기준**이다.
 */

/** 퍼널 한 단계. `hint` 는 그 단계에서 많이 빠질 때 무엇부터 볼지. */
export interface FunnelStep {
  event: string;
  label: string;
  /** 언제 찍히는지 — 수치를 오해하지 않게 같이 보여 준다. */
  when: string;
  /** 이 단계에서 많이 빠지면 무엇을 보라. */
  hint: string;
  /** 수치를 읽을 때 반드시 알아야 할 단서(없을 수 있다). */
  caveat?: string;
}

export const REGISTRATION_FUNNEL: FunnelStep[] = [
  {
    event: "ms_form_view",
    label: "폼을 봄",
    when: "등록 폼이 화면에 보였을 때",
    hint: "광고에서 기대한 내용이 첫 화면에 보이는지, 참가 대상·혜택·등록 버튼이 바로 이해되는지 보세요.",
    caveat: "일반·바이어 탭을 바꿔도 다시 찍혀요. 그래서 건수가 아니라 세션으로 비교합니다.",
  },
  {
    event: "ms_form_start",
    label: "입력 시작",
    when: "첫 칸에 입력을 시작했을 때",
    hint: "필수 항목 수, 모바일 입력 편의성, 바이어 질문 난이도를 먼저 보세요.",
  },
  {
    event: "ms_form_submit",
    label: "제출 시도",
    when: "제출 버튼을 눌렀을 때(검증 전)",
    hint: "아래 오류·중복 건수를 나눠 보세요. 형식 오류가 많으면 안내와 유효성 검사를, 중복이 많으면 등록 확인 링크를 더 잘 보이게.",
    caveat: "버튼 클릭이지 등록 성공이 아닙니다.",
  },
  {
    event: "generate_lead",
    label: "실제 완료",
    when: "서버 저장 성공(HTTP 201) 직후",
    hint: "여기까지 왔으면 폼은 제 몫을 한 겁니다.",
    caveat: "바이어는 승인 대기 접수도 완료에 포함돼요. 승인율은 등록 DB에서 따로 봐야 합니다.",
  },
];

/** 퍼널 단계는 아니지만 "왜 빠졌나" 를 설명하는 이벤트들. */
export const FUNNEL_DIAGNOSTICS: Array<{ event: string; label: string; note: string }> = [
  { event: "ms_form_error", label: "입력 오류·서버 거절", note: "error_code 로 쪼개 보면 무엇을 고칠지 보입니다." },
  { event: "ms_form_duplicate", label: "이미 등록된 사람", note: "많으면 등록 확인(내 QR 찾기) 링크를 더 잘 보이게 하세요." },
];

export const FUNNEL_EVENT_NAMES = [
  ...REGISTRATION_FUNNEL.map((s) => s.event),
  ...FUNNEL_DIAGNOSTICS.map((d) => d.event),
];

/**
 * 체크리스트 한 줄에서 **GA4 이벤트 이름**을 뽑는다.
 *
 * 운영자는 트리거 조건을 자유롭게 적는다 — `event = ms_form_view`, `event=generate_lead AND
 * Page Path…`, 때로는 이름 칸에만 적기도 한다. 그래서 `event` 뒤에 오는 토큰을 먼저 찾고,
 * 없으면 GA4 이벤트 이름 모양(소문자·밑줄·숫자)을 가진 토큰을 집는다.
 *
 * 못 찾으면 빈 문자열 — 수치 칸을 비워 두는 게 엉뚱한 이벤트 수치를 보여 주는 것보다 낫다.
 */
export function eventNameFromChecklistRow(row: { triggerCondition?: string; name?: string; content?: string }): string {
  const haystack = [row.triggerCondition, row.name, row.content].filter(Boolean).join(" ");
  const explicit = /\bevent\s*=\s*([a-z][a-z0-9_]{2,39})/i.exec(haystack);
  if (explicit) return explicit[1].toLowerCase();
  // `event` 표기가 없어도 ms_ · generate_lead 처럼 생긴 토큰이면 그걸로 본다.
  const guess = /\b(ms_[a-z0-9_]{2,36}|generate_lead|registration_submit[a-z0-9_]*|sign_up)\b/i.exec(haystack);
  return guess ? guess[1].toLowerCase() : "";
}
