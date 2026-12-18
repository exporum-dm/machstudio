import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  membership: vi.fn(),
  findDivision: vi.fn(),
  moveMembers: vi.fn(),
  countProjects: vi.fn(),
  addProjects: vi.fn(),
  removeProjects: vi.fn(),
  read: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "manager" } } }) } }),
}));
vi.mock("@/lib/prisma", () => {
  const client = {
    workspaceDivision: { findFirst: mocks.findDivision, findMany: mocks.read },
    workspaceMember: { findFirst: mocks.membership, findMany: mocks.read, updateMany: mocks.moveMembers },
    project: { findMany: mocks.read, count: mocks.countProjects },
    projectDivision: { createMany: mocks.addProjects, deleteMany: mocks.removeProjects },
  };
  return {
    prisma: {
      ...client,
      $transaction: (operation: Promise<unknown>[] | ((tx: typeof client) => Promise<unknown>)) =>
        Array.isArray(operation) ? Promise.all(operation) : operation(client),
    },
  };
});

import { POST } from "./route";

const context = { params: Promise.resolve({ id: "workspace" }) };
function assign(kind: string, divisionId: string | null, ids: string[]) {
  return POST(new Request("https://example.test", {
    method: "POST",
    body: JSON.stringify({ action: "assign", kind, divisionId, ids }),
  }), context);
}

function assignProjects(divisionId: string, ids: string[], assigned = true) {
  return POST(new Request("https://example.test", {
    method: "POST",
    body: JSON.stringify({ action: "project-assignment", divisionId, ids, assigned }),
  }), context);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.membership.mockResolvedValue({ id: "membership" });
  mocks.findDivision.mockResolvedValue({ id: "division" });
  mocks.moveMembers.mockResolvedValue({ count: 1 });
  mocks.countProjects.mockResolvedValue(1);
  mocks.read.mockResolvedValue([]);
});

it("requires an owner or admin of the active workspace", async () => {
  mocks.membership.mockResolvedValue(null);
  expect((await assign("members", "division", ["member"])).status).toBe(403);
  expect(mocks.membership).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: "manager", workspaceId: "workspace", workspace: { deletedAt: null }, role: { in: ["OWNER", "ADMIN"] } },
  }));
  expect(mocks.moveMembers).not.toHaveBeenCalled();
});

it("rejects a division outside the active workspace before moving any projects", async () => {
  mocks.findDivision.mockResolvedValue(null);
  expect((await assignProjects("other-division", ["project"])).status).toBe(404);
  expect(mocks.findDivision).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "other-division", workspaceId: "workspace" },
  }));
  expect(mocks.addProjects).not.toHaveBeenCalled();
});

it("scopes project assignments to active projects in the workspace", async () => {
  expect((await assignProjects("division", ["project", "project"])).status).toBe(200);
  expect(mocks.countProjects).toHaveBeenCalledWith({
    where: { workspaceId: "workspace", deletedAt: null, id: { in: ["project"] } },
  });
  expect(mocks.addProjects).toHaveBeenCalledWith({
    data: [{ projectId: "project", divisionId: "division" }], skipDuplicates: true,
  });
  expect(mocks.removeProjects).not.toHaveBeenCalled();
});

it("removes only the selected division from a shared project", async () => {
  expect((await assignProjects("division", ["project"], false)).status).toBe(200);
  expect(mocks.removeProjects).toHaveBeenCalledWith({ where: { divisionId: "division", projectId: { in: ["project"] } } });
});

it("rejects project batches containing an inaccessible project", async () => {
  expect((await assignProjects("division", ["project", "other-project"])).status).toBe(404);
  expect(mocks.addProjects).not.toHaveBeenCalled();
});

it("clears a division without removing the workspace member", async () => {
  expect((await assign("members", null, ["member"])).status).toBe(200);
  expect(mocks.moveMembers).toHaveBeenCalledWith({
    where: { workspaceId: "workspace", id: { in: ["member"] } },
    data: { divisionId: null },
  });
});

it("rejects a selection containing an unavailable item", async () => {
  expect((await assign("members", "division", ["member", "other-member"])).status).toBe(404);
  expect(mocks.read).not.toHaveBeenCalled();
});
