import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    workEntry: { findMany: (...a: unknown[]) => findMany(...a) },
    workGroup: { findMany: vi.fn(async () => [{ id: "g1", name: "코리아 엑스포 도쿄" }]) },
    workspaceMember: { findUnique: vi.fn(async () => ({ divisionId: "d1" })) },
  },
}));

import { listMyWorkEntries } from "@/lib/worklog-read-api";

const ctx = { workspaceId: "ws", userId: "me" };
const row = (o: Record<string, unknown>) => ({
  id: "e", groupId: "g1", authorId: "me", date: new Date("2026-12-14T00:00:00Z"), common: false, category: "",
  content: "할 일", status: "planned", result: "", note: "", updatedAt: new Date("2026-12-14T00:00:00Z"), ...o,
});

describe("listMyWorkEntries", () => {
  beforeEach(() => findMany.mockReset());

  /** 공통은 내 본부의 공통만 — 업무일지는 본부끼리만 본다(2026-12-18). */
  it("only asks for the owner's column and the common column of the owner's division", async () => {
    findMany.mockResolvedValue([]);
    await listMyWorkEntries(ctx, { from: "2026-12-01", to: "2026-12-15" });
    const where = findMany.mock.calls[0][0].where;
    expect(where.workspaceId).toBe("ws");
    expect(where.AND[0]).toEqual({ OR: [{ authorId: "me" }, { common: true, divisionId: "d1" }] });
  });

  it("derives status like the journal screen and names the event group", async () => {
    findMany.mockResolvedValue([
      row({ id: "past" }),
      row({ id: "future", date: new Date("2026-12-20T00:00:00Z") }),
      row({ id: "done", status: "done" }),
      row({ id: "someday", date: null, common: true, groupId: null }),
    ]);
    const out = await listMyWorkEntries(ctx, { from: "2026-12-01", to: "2026-12-31", includeUndated: true, today: "2026-12-15" });
    if ("error" in out) throw new Error(out.error);
    const by = Object.fromEntries(out.entries.map((e) => [e.id, e]));
    expect(by.past.status).toBe("doing");
    expect(by.future.status).toBe("planned");
    expect(by.done.status).toBe("done");
    expect(by.someday).toMatchObject({ status: "planned", column: "common", group: null, date: null });
    expect(by.past.group).toBe("코리아 엑스포 도쿄");
  });

  it("rejects bad or too long ranges before querying", async () => {
    expect(await listMyWorkEntries(ctx, { from: "2026-1-1", to: "2026-12-15" })).toHaveProperty("error");
    expect(await listMyWorkEntries(ctx, { from: "2026-01-01", to: "2026-12-15" })).toHaveProperty("error");
    expect(findMany).not.toHaveBeenCalled();
  });
});
