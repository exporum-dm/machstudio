import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const { findSource, findRecord } = vi.hoisted(() => ({
  findSource: vi.fn(),
  findRecord: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: { findUnique: findSource },
    collectRecord: { findFirst: findRecord },
  },
}));
vi.mock("@/lib/ratelimit", () => ({
  getClientIp: () => "test",
  rateLimitAsync: async () => ({ allowed: true }),
}));

function check(body: object) {
  return POST(new Request("https://example.test/api/collect/form-a/check", {
    method: "POST",
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: "form-a" }) });
}

describe("collect contact duplicate check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSource.mockResolvedValue({ id: "form-a", isActive: true, mode: "builder", deletedAt: null, allowedOrigins: [] });
    findRecord.mockResolvedValue({ id: "record-a" });
  });

  it.each(["010-1234-5678", "+82 10 1234 5678"])("checks %s against the same normalized number in the form", async (phone) => {
    expect(await (await check({ phone, country: "KR" })).json()).toEqual({ exists: true });
    expect(findRecord).toHaveBeenCalledWith({
      where: { sourceId: "form-a", phoneE164: "+821012345678" },
      select: { id: true },
    });
  });

  it("does not look up invalid phone numbers", async () => {
    expect(await (await check({ phone: "010", country: "KR" })).json()).toEqual({ exists: false });
    expect(findSource).not.toHaveBeenCalled();
    expect(findRecord).not.toHaveBeenCalled();
  });

  it("keeps email checks case insensitive", async () => {
    expect(await (await check({ email: " A@EXAMPLE.TEST " })).json()).toEqual({ exists: true });
    expect(findRecord).toHaveBeenCalledWith({
      where: { sourceId: "form-a", emailNormalized: "a@example.test" },
      select: { id: true },
    });
  });
});
