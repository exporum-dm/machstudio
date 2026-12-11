import { describe, expect, it } from "vitest";
import { applyWorkLink, parseWorkText, plainWorkText, workLinkEditAt, workLinkHost, workTextLinks } from "@/lib/worklog-links";

const linked = (text: string) => parseWorkText(text).filter((s) => s.url);

describe("업무일지 줄 안의 링크", () => {
  it("설명과 주소를 함께 적으면 설명이 보이고 주소로 간다", () => {
    const raw = "[사전등록 폼 수정](https://machstudio.vercel.app/collect/abc) 완료";
    const segments = parseWorkText(raw);
    expect(segments).toEqual([
      { text: "사전등록 폼 수정", url: "https://machstudio.vercel.app/collect/abc", start: 0, end: raw.indexOf(" 완료") },
      { text: " 완료", start: raw.indexOf(" 완료"), end: raw.length },
    ]);
    // 원문 자리는 화면에서 눌린 글자를 원문으로 되짚는 근거다 — 어긋나면 커서가 엉뚱한 데 선다.
    for (const segment of segments) expect(raw.slice(segment.start, segment.end)).toContain(segment.url ? "](" : segment.text);
  });

  it("그냥 붙여 넣은 주소도 눌린다 — 가장 흔한 동작이다", () => {
    expect(linked("교박 배너 교체 https://www.educationkorea.kr/pre-registration"))
      .toMatchObject([{ text: "https://www.educationkorea.kr/pre-registration", url: "https://www.educationkorea.kr/pre-registration" }]);
  });

  /** 주소 끝에 붙은 마침표까지 주소로 보면 링크가 깨진다. */
  it("문장 부호는 주소 밖으로 남긴다", () => {
    const segments = parseWorkText("확인 https://example.test/a.");
    expect(segments).toMatchObject([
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
    expect(parseWorkText("배너 교체")).toEqual([{ text: "배너 교체", start: 0, end: 5 }]);
    expect(parseWorkText("")).toEqual([]);
  });
});

/**
 * 구글 독스처럼 **글자를 골라 Ctrl+K**. 고른 글자가 그대로 설명이 되고 주소만 넣으면 끝난다.
 * 이게 틀리면 사용자가 `[설명](주소)` 의 괄호를 손으로 맞춰 적어야 한다.
 */
describe("고른 글자에 링크 걸기", () => {
  const link = (text: string, start: number, end: number, url: string) => {
    const edit = workLinkEditAt(text, start, end);
    return applyWorkLink(text, edit, url);
  };

  it("고른 글자가 설명이 된다", () => {
    const text = "교박 배너 교체 완료";
    const { text: next, caret } = link(text, 3, 8, "https://a.test/b");
    expect(next).toBe("교박 [배너 교체](https://a.test/b) 완료");
    // 커서는 링크 바로 뒤 — 이어서 계속 적을 수 있어야 한다.
    expect(next.slice(caret)).toBe(" 완료");
  });

  /** "A B C" 에서 " B " 를 골랐을 때 양쪽 띄어쓰기가 링크 안으로 빨려 들어가면 글이 깨진다. */
  it("고른 영역의 앞뒤 공백은 링크 밖에 남는다", () => {
    expect(link("교박 배너 교체", 2, 6, "https://a.test").text).toBe("교박 [배너](https://a.test) 교체");
  });

  it("아무 것도 안 골랐으면 주소를 그대로 적는다 — 맨 주소도 눌린다", () => {
    expect(link("메모 ", 4, 4, "https://a.test/x").text).toBe("메모 https://a.test/x");
  });

  /** 이미 링크인 자리에서 Ctrl+K 를 누르면 괄호를 손으로 고르지 않아도 주소를 고칠 수 있어야 한다. */
  it("링크 안에 커서를 두고 누르면 그 링크 전체를 집는다", () => {
    const text = "앞 [배너](https://old.test) 뒤";
    const edit = workLinkEditAt(text, 6, 6);
    expect(edit).toMatchObject({ label: "배너", url: "https://old.test" });
    expect(applyWorkLink(text, edit, "https://new.test").text).toBe("앞 [배너](https://new.test) 뒤");
  });

  it("주소를 비우면 링크를 뗀다 — 잘못 걸었을 때 되돌릴 길", () => {
    const text = "앞 [배너](https://old.test) 뒤";
    expect(link(text, 6, 6, "").text).toBe("앞 배너 뒤");
  });

  /** 빈 주소로 확인을 눌렀다고 고른 글자가 사라지면 안 된다. */
  it("고른 것도 주소도 없으면 글을 건드리지 않는다", () => {
    expect(link("메모", 2, 2, "").text).toBe("메모");
  });

  it("쓸 수 없는 주소는 링크로 만들지 않고 설명만 남긴다", () => {
    expect(link("교박 배너", 3, 5, "javascript:alert(1)").text).toBe("교박 배너");
  });

  it("설명에 대괄호가 섞여 있으면 걷어낸다 — 문법이 깨지면 안 된다", () => {
    expect(link("[LA] 배너", 0, 7, "https://a.test").text).toBe("[LA 배너](https://a.test)");
  });

  it("고른 영역이 글 끝을 넘어가도 터지지 않는다", () => {
    expect(link("메모", 0, 999, "https://a.test").text).toBe("[메모](https://a.test)");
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
