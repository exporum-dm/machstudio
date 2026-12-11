// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./[sessionId]/route";
import { POST } from "./route";

const fixtures = vi.hoisted(() => {
  const webinar = { id: "webinar", workspaceId: "workspace" };
  const existing = { id: "existing", number: 1, type: "moderator", title: "", startTime: "", endTime: "", webinar };
  const update = vi.fn();
  const create = vi.fn();
  const findFirst = vi.fn();
  const prisma = {
    webinar: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
    webinarSession: { create, findFirst },
    $transaction: async <T>(callback: (tx: { webinarSession: { update: typeof update } }) => Promise<T>) =>
      callback({ webinarSession: { update } }),
  };
  return { webinar, existing, prisma, create, update, findFirst };
});

vi.mock("@/generated/prisma", () => ({ Prisma: { DbNull: null } }));
vi.mock("@/lib/prisma", () => ({ prisma: fixtures.prisma }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "user" } } }) } }),
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));

function request(method: "POST" | "PATCH", body: object) {
  return new Request("https://example.test", { method, body: JSON.stringify(body) });
}

const createSession = (body: object) => POST(request("POST", body), {
  params: Promise.resolve({ id: fixtures.webinar.id }),
});
const editSession = (body: object) => PATCH(request("PATCH", body), {
  params: Promise.resolve({ id: fixtures.webinar.id, sessionId: fixtures.existing.id }),
});

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.prisma.webinar.findUnique.mockResolvedValue(fixtures.webinar);
  fixtures.prisma.workspaceMember.findUnique.mockResolvedValue({ role: "OWNER" });
  fixtures.findFirst.mockResolvedValue(fixtures.existing);
  fixtures.create.mockImplementation(async ({ data }) => ({ id: "new", ...data }));
  fixtures.update.mockImplementation(async ({ data }) => ({ ...fixtures.existing, ...data }));
});

describe("webinar session details", () => {
  it("creates a moderator with a profile and no title or times", async () => {
    const response = await createSession({ type: "moderator", number: 1, speaker: "Alex Kim" });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      session: { type: "moderator", speaker: "Alex Kim", title: "", startTime: "", endTime: "" },
    });
  });

  it("creates a timed closing without a title", async () => {
    const response = await createSession({ type: "closing", number: 2, startTime: "14:30", endTime: "14:35" });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ session: { type: "closing", title: "" } });
  });

  it("clears the title and times while changing an existing session to moderator", async () => {
    fixtures.findFirst.mockResolvedValue({ ...fixtures.existing, type: "session", title: "Opening", startTime: "14:00", endTime: "14:05" });
    const response = await editSession({ type: "moderator", title: "", startTime: "", endTime: "" });
    expect(response.status).toBe(200);
    expect(fixtures.update).toHaveBeenCalledWith({
      where: { id: fixtures.existing.id }, data: { type: "moderator", title: "", startTime: "", endTime: "" },
    });
  });

  it("requires details when changing an untimed moderator into a standard session", async () => {
    expect((await editSession({ type: "session" })).status).toBe(400);
    expect(fixtures.update).not.toHaveBeenCalled();
  });
});
