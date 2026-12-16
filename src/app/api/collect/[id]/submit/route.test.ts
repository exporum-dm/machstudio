import { expect, it, vi } from "vitest";
import { POST } from "./route";

const { lock, lookup, create } = vi.hoisted(() => ({
  lock: vi.fn(),
  lookup: vi.fn(),
  create: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: {
      findUnique: async () => ({
        id: "form-a",
        isActive: true,
        mode: "builder",
        allowedOrigins: [],
        formConfig: {
          fields: [
            { key: "mobile", type: "tel", enabled: true, required: true },
            { key: "email", type: "email", enabled: true },
          ],
          validation: { defaultCountry: "KR", onDuplicate: "allow" },
          consent: { privacy: { enabled: false } },
        },
      }),
    },
    collectRecord: { create },
    $transaction: (run: (tx: unknown) => Promise<unknown>) =>
      run({ $queryRaw: lock, collectRecord: { findFirst: lookup, create } }),
  },
}));
vi.mock("@/lib/ratelimit", () => ({
  getClientIp: () => "unknown",
  rateLimitAsync: async () => ({ allowed: true }),
}));

it("rejects a duplicate phone with a different email even for a legacy allow configuration", async () => {
  lookup.mockResolvedValue({ id: "existing-record" });
  const response = await POST(new Request("https://example.test/api/collect/form-a/submit", {
    method: "POST",
    body: JSON.stringify({ values: { mobile: "010-1234-5678", email: "different@example.test" }, consent: { privacy: true } }),
  }), { params: Promise.resolve({ id: "form-a" }) });

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ duplicateField: "phone", duplicateKey: "mobile" });
  expect(lock.mock.calls[0][1]).toBe("collect-phone:form-a:+821012345678");
  expect(lookup).toHaveBeenCalledWith({
    where: { sourceId: "form-a", phoneE164: "+821012345678" },
    select: { id: true },
  });
  expect(lock.mock.invocationCallOrder[0]).toBeLessThan(lookup.mock.invocationCallOrder[0]);
  expect(create).not.toHaveBeenCalled();
});
