import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ member: vi.fn(), divisions: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/workspace-access", () => ({ requireWorkspaceMember: mocks.member }));
vi.mock("@/lib/prisma", () => ({ prisma: { workspaceDivision: { findMany: mocks.divisions } } }));
import { requireWorklogRowAccess, requireWorklogScope } from "@/lib/worklog-scope";

const DIVS = [{ id: "dm", name: "디지털혁신본부" }, { id: "g", name: "글로벌사업본부" }];
beforeEach(() => { vi.clearAllMocks(); mocks.divisions.mockResolvedValue(DIVS); });

it("멤버는 요청과 상관없이 자기 본부만", async () => {
  mocks.member.mockResolvedValue({ userId: "u", role: "ADMIN", isAdmin: true, divisionId: "g" });
  const scope = await requireWorklogScope("ws", "dm");
  expect(scope).toMatchObject({ divisionId: "g", canSwitchDivision: false, divisions: [{ id: "g" }] });
});

it("본부가 없는 멤버는 막는다 — 미배정이 전부 보기가 되지 않게", async () => {
  mocks.member.mockResolvedValue({ userId: "u", role: "ADMIN", isAdmin: true, divisionId: null });
  expect(await requireWorklogScope("ws")).toMatchObject({ status: 403 });
});

it("소유자는 고른 본부를, 안 고르면 자기 본부를 본다", async () => {
  mocks.member.mockResolvedValue({ userId: "o", role: "OWNER", isAdmin: true, divisionId: "dm" });
  expect(await requireWorklogScope("ws", "g")).toMatchObject({ divisionId: "g", canSwitchDivision: true, divisions: DIVS });
  expect(await requireWorklogScope("ws")).toMatchObject({ divisionId: "dm" });
  expect(await requireWorklogScope("ws", "남의-워크스페이스-본부")).toMatchObject({ divisionId: "dm" });
});

it("다른 본부의 줄은 소유자만 고친다", async () => {
  mocks.member.mockResolvedValue({ userId: "u", role: "ADMIN", isAdmin: true, divisionId: "g" });
  expect(await requireWorklogRowAccess({ workspaceId: "ws", divisionId: "dm" })).toMatchObject({ status: 403 });
  expect(await requireWorklogRowAccess({ workspaceId: "ws", divisionId: "g" })).toMatchObject({ userId: "u" });
  mocks.member.mockResolvedValue({ userId: "o", role: "OWNER", isAdmin: true, divisionId: "dm" });
  expect(await requireWorklogRowAccess({ workspaceId: "ws", divisionId: "g" })).toMatchObject({ userId: "o" });
});
