import { describe, expect, it } from "vitest";
import {
  REGISTRATION_FUNNEL,
  FUNNEL_DIAGNOSTICS,
  FUNNEL_EVENT_NAMES,
  eventNameFromChecklistRow,
} from "@/lib/registration-funnel";
import { BUILTIN_EVENTS, EVENT_NAME_RE } from "@/lib/event-taxonomy";

/**
 * 퍼널은 **택소노미가 실제로 보내는 이벤트** 위에 서 있다. 둘이 어긋나면 화면은 영원히
 * "기록 없음" 을 보여 주는데, 그건 태깅이 빠진 게 아니라 우리가 틀린 이름을 묻는 것이다.
 */
describe("사전등록 퍼널 정의", () => {
  it("퍼널·진단 이벤트가 전부 machstudio 가 실제로 보내는 이벤트다", () => {
    const sent = new Set(BUILTIN_EVENTS.map((e) => e.name));
    for (const name of FUNNEL_EVENT_NAMES) {
      expect(sent.has(name), `${name} 은 BUILTIN_EVENTS 에 없다 — 보내지 않는 이벤트를 묻고 있다`).toBe(true);
    }
  });

  it("단계 순서가 흐름 그대로다 — 봄 → 시작 → 시도 → 완료", () => {
    expect(REGISTRATION_FUNNEL.map((s) => s.event)).toEqual([
      "ms_form_view", "ms_form_start", "ms_form_submit", "generate_lead",
    ]);
  });

  /** 수치를 오해하게 만드는 두 자리에는 **반드시** 단서가 붙어 있어야 한다. */
  it("탭 재집계와 '제출≠완료' 는 단서가 달려 있다", () => {
    const view = REGISTRATION_FUNNEL.find((s) => s.event === "ms_form_view")!;
    expect(view.caveat).toMatch(/탭/);
    const submit = REGISTRATION_FUNNEL.find((s) => s.event === "ms_form_submit")!;
    expect(submit.caveat).toMatch(/등록 성공이 아/);
    const lead = REGISTRATION_FUNNEL.find((s) => s.event === "generate_lead")!;
    expect(lead.caveat).toMatch(/승인/);
  });

  it("모든 단계에 '많이 빠지면 무엇을 볼지' 가 있다", () => {
    for (const step of [...REGISTRATION_FUNNEL]) {
      expect(step.hint.trim().length, `${step.event} 의 hint 가 비었다`).toBeGreaterThan(10);
      expect(step.when.trim().length).toBeGreaterThan(5);
    }
    for (const d of FUNNEL_DIAGNOSTICS) expect(d.note.trim().length).toBeGreaterThan(10);
  });
});

/**
 * 체크리스트 트리거 조건은 **운영자가 자유롭게 적는 글**이다. 거기서 이벤트 이름을 잘못
 * 집으면 엉뚱한 수치가 그 행에 붙는다 — 틀린 숫자는 빈 칸보다 나쁘다.
 */
describe("체크리스트 행에서 이벤트 이름 뽑기", () => {
  it.each([
    ["event = ms_form_view", "ms_form_view"],
    ["event=generate_lead", "generate_lead"],
    ["event = generate_lead AND Page Path matches /pre-registration", "generate_lead"],
    ["Event  =  ms_visitor_type_selected", "ms_visitor_type_selected"],
  ])("%s → %s", (condition, expected) => {
    expect(eventNameFromChecklistRow({ triggerCondition: condition })).toBe(expected);
  });

  it("event 표기가 없어도 이벤트처럼 생긴 토큰은 집는다", () => {
    expect(eventNameFromChecklistRow({ name: "2027 사전등록 완료 · registration_submit_27" }))
      .toBe("registration_submit_27");
    expect(eventNameFromChecklistRow({ triggerCondition: "ms_form_error 발생 시" })).toBe("ms_form_error");
  });

  /** 못 찾으면 빈 문자열 — 아무 토큰이나 집어 엉뚱한 수치를 붙이지 않는다. */
  it.each([
    ["Initialization - All Pages"],
    ["모든 요소 · Click Text"],
    ["https://www.educationkorea.kr/"],
    [""],
  ])("이벤트가 없으면 빈 값: %s", (condition) => {
    expect(eventNameFromChecklistRow({ triggerCondition: condition })).toBe("");
  });

  it("뽑은 이름은 GA4 이벤트 이름 규칙을 만족한다", () => {
    const rows = [
      { triggerCondition: "event = ms_form_view" },
      { name: "registration_submit_27" },
      { triggerCondition: "Event = GENERATE_LEAD" },
    ];
    for (const row of rows) {
      const name = eventNameFromChecklistRow(row);
      expect(name).not.toBe("");
      expect(EVENT_NAME_RE.test(name), `${name} 이 GA4 규칙에 안 맞는다`).toBe(true);
    }
  });

  it("트리거 조건이 먼저다 — 이름 칸의 다른 이벤트에 끌려가지 않는다", () => {
    expect(eventNameFromChecklistRow({
      name: "generate_lead 설치",
      triggerCondition: "event = ms_form_submit",
    })).toBe("ms_form_submit");
  });
});
