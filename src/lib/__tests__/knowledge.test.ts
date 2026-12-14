import { describe, expect, it } from "vitest";
import { entityKey, mergeAliases, mergeAttrs, nameKey, relationKind } from "@/lib/knowledge";
import { matchGroup } from "@/lib/worklog-suggest-api";

describe("knowledge keys", () => {
  it("띄어쓰기·법인 표기·대소문자가 달라도 같은 노트", () => {
    expect(nameKey("현대 그린푸드")).toBe(nameKey("현대그린푸드"));
    expect(nameKey("(주)BGF리테일")).toBe(nameKey("BGF 리테일"));
    expect(nameKey("Dejong Film, LLC")).toBe(nameKey("dejong film llc"));
    expect(nameKey("코리아 엑스포 도쿄 2027")).not.toBe(nameKey("코리아 엑스포 파리 2027"));
  });

  it("사람은 메일 주소가 key", () => {
    expect(entityKey("person", "이예진", { email: "Yejin6620@exporum.com " })).toBe("yejin6620@exporum.com");
    expect(entityKey("person", "이예진")).toBe(nameKey("이예진"));
    expect(entityKey("organization", "  ")).toBeNull();
  });

  it("별칭은 이름·중복을 빼고 합친다", () => {
    expect(mergeAliases("코리아 엑스포 도쿄 2027", ["코엑"], ["코리아엑스포도쿄2027", "Korea Expo Tokyo", "코엑", ""])).toEqual(["코엑", "Korea Expo Tokyo"]);
  });

  it("속성은 들어온 칸만 덮고 null 은 지운다", () => {
    expect(mergeAttrs({ email: "a@b.c", title: "PM" }, { title: "선임", phone: null })).toEqual({ email: "a@b.c", title: "선임" });
    expect(mergeAttrs(null, undefined)).toEqual({});
  });

  it("관계 이름은 snake", () => {
    expect(relationKind("Works At")).toBe("works_at");
    expect(relationKind("for-event!")).toBe("for_event");
  });
});

describe("worklog suggestion group matching", () => {
  const groups = [
    { id: "g1", name: "코리아 엑스포 도쿄", aliases: ["코엑"], archived: false },
    { id: "g2", name: "교육박람회", aliases: ["교박"], archived: false },
    { id: "g0", name: "코리아 엑스포 도쿄 2026", aliases: ["코엑"], archived: true },
  ];
  it("id · 이름 · 줄임말([코엑]) 로 찾고, 보관하지 않은 행사를 먼저", () => {
    expect(matchGroup(groups, "g2")?.id).toBe("g2");
    expect(matchGroup(groups, "[코엑]")?.id).toBe("g1");
    expect(matchGroup(groups, "교육 박람회")?.id).toBe("g2");
    expect(matchGroup(groups, "파리")).toBeNull();
  });
});
