import { describe, expect, it } from "vitest";
import { normalizeCollectForm } from "@/lib/collect-form-config";
import { buildCollectRejectionEmail } from "@/lib/collect-rejection-email";

/**
 * 거절 안내 — 바이어로 신청했지만 자격이 안 맞는 사람을 **일반으로 다시 받기** 위한 길이다.
 * 그래서 이 메일의 성패는 "거절했다" 가 아니라 **다시 등록할 수 있는가**에 달려 있다.
 */
const config = (overrides: Record<string, unknown> = {}) => normalizeCollectForm({
  defaultLocale: "ko",
  legal: { eventName: { ko: "2027 대한민국 교육박람회", en: "Education Korea 2027" } },
  rejection: {
    registerUrl: {
      ko: "https://www.educationkorea.kr/pre-registration",
      en: "https://en.educationkorea.kr/pre-registration",
    },
  },
  ...overrides,
});

describe("거절 안내 메일", () => {
  it("국문은 한국어 제목·문구와 국문 등록 주소", () => {
    const mail = buildCollectRejectionEmail({
      config: config(), sourceName: "등록", locale: "ko", reason: "바이어 자격 확인이 어려웠습니다.",
    });
    expect(mail.subject).toBe("2027 대한민국 교육박람회 등록 안내");
    expect(mail.html).toContain("이번 등록은 승인되지 않았어요");
    expect(mail.html).toContain("바이어 자격 확인이 어려웠습니다.");
    expect(mail.html).toContain("https://www.educationkorea.kr/pre-registration");
    expect(mail.html).toContain("다시 등록하기");
    expect(mail.html).not.toContain("en.educationkorea.kr");
  });

  it("영문은 영어 문구와 **영문** 등록 주소", () => {
    const mail = buildCollectRejectionEmail({
      config: config(), sourceName: "등록", locale: "en", reason: "We could not verify your buyer credentials.",
    });
    expect(mail.subject).toBe("About your registration for Education Korea 2027");
    expect(mail.html).toContain("We couldn&#39;t approve this registration");
    expect(mail.html).toContain("https://en.educationkorea.kr/pre-registration");
    expect(mail.html).toContain("Register again");
    expect(/[가-힣]/.test(mail.html.replace(/<[^>]+>/g, " "))).toBe(false);
  });

  /** 주소가 없으면 **버튼을 내보내지 않는다** — 눌러도 아무 데도 안 가는 버튼은 거절 통보보다 나쁘다. */
  it("등록 주소가 없으면 버튼도 안내 문구도 없이 사유만 간다", () => {
    const mail = buildCollectRejectionEmail({
      config: config({ rejection: {} }), sourceName: "등록", locale: "ko", reason: "자격 미달입니다.",
    });
    expect(mail.html).toContain("자격 미달입니다.");
    expect(mail.html).not.toContain("다시 등록하기");
    expect(mail.html).not.toContain("<a href");
  });

  it("사유의 줄바꿈이 메일에서도 줄바꿈으로 보인다", () => {
    const mail = buildCollectRejectionEmail({
      config: config(), sourceName: "등록", locale: "ko", reason: "첫 줄\n둘째 줄",
    });
    expect(mail.html).toContain("첫 줄<br>둘째 줄");
  });

  it("사유에 든 HTML 은 글자로만 보인다 — 메일 서식을 깨거나 주입하지 못한다", () => {
    const mail = buildCollectRejectionEmail({
      config: config(), sourceName: "등록", locale: "ko", reason: '<script>alert("x")</script>',
    });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });
});

describe("거절 설정 정규화", () => {
  it("http(s) 아닌 주소는 그 언어만 버린다 — 나머지 언어는 살아 있다", () => {
    const normalized = normalizeCollectForm({
      defaultLocale: "ko",
      rejection: { registerUrl: { ko: "javascript:alert(1)", en: "https://en.educationkorea.kr/pre-registration" } },
    });
    expect(normalized.rejection.registerUrl.ko).toBeUndefined();
    expect(normalized.rejection.registerUrl.en).toBe("https://en.educationkorea.kr/pre-registration");
  });

  it("설정이 아예 없던 예전 폼도 빈 값으로 읽힌다", () => {
    expect(normalizeCollectForm({ defaultLocale: "ko" }).rejection).toEqual({ registerUrl: {}, buttonLabel: {} });
  });
});
