// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NAV_GROUPS, isNavActive, matchScore, navItems } from "@/components/layout/nav-items";

describe("명령 팔레트 검색(matchScore)", () => {
  it("빈 검색어는 모두 통과한다", () => {
    expect(matchScore("", "웨비나")).toBeGreaterThan(0);
    expect(matchScore("   ", "웨비나")).toBeGreaterThan(0);
  });

  it("이름 일부·검색어로 찾고, 띄어쓰기·대소문자는 무시한다", () => {
    expect(matchScore("웨비", "웨비나")).toBeGreaterThan(0);
    expect(matchScore("광고성과", "광고 성과")).toBeGreaterThan(0);
    expect(matchScore("UTM", "도구", ["utm", "미디어"])).toBeGreaterThan(0);
    expect(matchScore("홈페이지", "웹사이트", ["상세페이지", "홈페이지"])).toBeGreaterThan(0);
  });

  it("낱말이 모두 맞아야 한다", () => {
    expect(matchScore("korea tokyo", "Korea Expo Tokyo")).toBeGreaterThan(0);
    expect(matchScore("korea paris", "Korea Expo Tokyo")).toBe(0);
  });

  it("이름 앞부분이 맞는 쪽을 위로 올린다", () => {
    expect(matchScore("대시", "대시보드")).toBeGreaterThan(matchScore("대시", "요약 대시보드"));
    expect(matchScore("대시", "요약 대시보드")).toBeGreaterThan(matchScore("대시", "도구", ["대시"]));
  });
});

describe("메뉴 정의", () => {
  it("모든 메뉴가 사이드바 묶음 중 하나에 속한다", () => {
    const groups = new Set(NAV_GROUPS.map((g) => g.id));
    for (const item of navItems) expect(groups.has(item.group ?? "work")).toBe(true);
  });

  it("주소가 겹치지 않는다", () => {
    const all = navItems.flatMap((i) => [i.href, ...(i.aliases ?? [])]);
    expect(new Set(all).size).toBe(all.length);
  });

  it("하위 주소와 예전 주소에서도 그 메뉴가 켜지고, 이름만 비슷한 주소에서는 꺼진다", () => {
    const tools = navItems.find((i) => i.href === "/tools")!;
    expect(isNavActive(tools, "/tools")).toBe(true);
    expect(isNavActive(tools, "/utm-builder")).toBe(true);
    expect(isNavActive(tools, "/media/abc")).toBe(true);
    expect(isNavActive(tools, "/toolsmith")).toBe(false);
    const dashboard = navItems.find((i) => i.href === "/dashboard")!;
    expect(isNavActive(dashboard, "/summary-dashboard")).toBe(false);
  });
});
