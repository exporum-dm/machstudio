import { describe, expect, it } from "vitest";
import { parseWorkText, plainWorkText, workLinkHost, workTextLinks } from "@/lib/worklog-links";

const linked = (text: string) => parseWorkText(text).filter((s) => s.url);

describe("업무일지 줄 안의 링크", () => {
  it("설명과 주소를 함께 적으면 설명이 보이고 주소로 간다", () => {
    const segments = parseWorkText("[사전등록 폼 수정](https://machstudio.vercel.app/collect/abc) 완료");
    expect(segments).toEqual([
      { text: "사전등록 폼 수정", url: "https://machstudio.vercel.app/collect/abc" },
      { text: " 완료" },
    ]);
  });

  it("그냥 붙여 넣은 주소도 눌린다 — 가장 흔한 동작이다", () => {
    expect(linked("교박 배너 교체 https://www.educationkorea.kr/pre-registration"))
      .toEqual([{ text: "https://www.educationkorea.kr/pre-registration", url: "https://www.educationkorea.kr/pre-registration" }]);
  });

  /** 주소 끝에 붙은 마침표까지 주소로 보면 링크가 깨진다. */
  it("문장 부호는 주소 밖으로 남긴다", () => {
    const segments = parseWorkText("확인 https://example.test/a.");
    expect(segments).toEqual([
      { text: "확인 " },
      { text: "https://example.test/a", url: "https://example.test/a" },
      { text: "." },
    ]);
  });

  it("한 줄에 여러 개도 순서대로 쪼갠다", () => {
    expect(linked("[폼](https://a.test/f) 과 [시트](https://b.test/s)").map((s) => s.url))
      .toEqual(["https://a.test/f", "https://b.test/s"]);
  });

  /**
   * 설명 안의 주소를 따로 집으면 `[설명](주소)` 가 두 번 링크된 이상한 모양이 된다.
   * 그래서 설명 문법이 먼저다.
   */
  it("설명 문법이 맨 주소보다 먼저다 — 한 번만 링크된다", () => {
    expect(linked("[등록 폼](https://a.test/form)")).toHaveLength(1);
  });

  /** 틀린 링크보다 글자 그대로가 낫다 — 눌러서 엉뚱한 데로 가면 안 된다. */
  it.each([
    ["javascript:alert(1) 금지", "javascript:"],
    ["[클릭](javascript:alert(1))", "javascript: 설명 문법"],
    ["[클릭](mailto:a@b.test)", "mailto:"],
    ["[클릭](/relative/path)", "상대 경로"],
  ])("%s 는 링크가 아니다 (%s)", (text) => {
    expect(linked(text)).toEqual([]);
  });

  it("링크로 못 쓰는 주소는 적은 글자가 그대로 남는다", () => {
    expect(plainWorkText("[클릭](javascript:alert(1))")).toBe("[클릭](javascript:alert(1))");
  });

  it("링크가 없으면 글자 하나로 돌려준다", () => {
    expect(parseWorkText("배너 교체")).toEqual([{ text: "배너 교체" }]);
    expect(parseWorkText("")).toEqual([]);
  });
});

describe("줄에 달린 링크 모으기", () => {
  it("내용·결과·비고를 한 줄의 링크로 모으고 같은 주소는 한 번만 센다", () => {
    const links = workTextLinks(
      "[폼 수정](https://a.test/form)",
      "https://a.test/form",
      "비고 [시트](https://b.test/sheet)",
      null,
    );
    expect(links).toEqual([
      { label: "폼 수정", url: "https://a.test/form" },
      { label: "시트", url: "https://b.test/sheet" },
    ]);
  });

  /** 맨 주소는 칩에 다 적을 수 없으니 도메인만 — 긴 주소가 칩을 밀어내면 안 된다. */
  it("설명이 없는 주소는 도메인을 이름으로 쓴다", () => {
    expect(workTextLinks("https://www.educationkorea.kr/pre-registration?a=1"))
      .toEqual([{ label: "educationkorea.kr", url: "https://www.educationkorea.kr/pre-registration?a=1" }]);
    expect(workLinkHost("not a url")).toBe("not a url");
  });
});

/**
 * 주간 보고와 엑셀은 **회사로 나가는 글**이다. 거기에 `[설명](주소)` 가 그대로 찍히면
 * 보고서가 아니라 원고로 읽힌다.
 */
describe("보고서로 나갈 때", () => {
  it("설명만 남기고 링크 문법을 걷어낸다", () => {
    expect(plainWorkText("[사전등록 폼 수정](https://a.test/f) 완료")).toBe("사전등록 폼 수정 완료");
  });

  it("맨 주소는 손대지 않는다 — 산출물 주소가 그 줄의 내용일 때가 많다", () => {
    expect(plainWorkText("산출물 https://a.test/deck")).toBe("산출물 https://a.test/deck");
  });
});
