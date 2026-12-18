import { expect, it } from "vitest";
import { visibleProjectsWhere } from "@/lib/project-visibility";

it("본부가 있으면 그 본부 배정 프로젝트와 초대받은 프로젝트만", () => {
  expect(visibleProjectsWhere({ userId: "u1", divisionId: "d1", isSuperAdmin: false })).toEqual({
    deletedAt: null,
    OR: [
      { divisionAssignments: { some: { divisionId: "d1" } } },
      { projectMembers: { some: { userId: "u1" } } },
    ],
  });
});

it("본부가 없으면 초대받은 프로젝트만 — 미배정이 전부 보기가 되지 않는다", () => {
  expect(visibleProjectsWhere({ userId: "u1", divisionId: null, isSuperAdmin: false })).toEqual({
    deletedAt: null,
    OR: [{ projectMembers: { some: { userId: "u1" } } }],
  });
});

it("최고 관리자는 전부", () => {
  expect(visibleProjectsWhere({ userId: "u1", divisionId: null, isSuperAdmin: true })).toEqual({ deletedAt: null });
});
