import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const { tx, mail, after } = vi.hoisted(() => ({
  tx: {
    $queryRaw: vi.fn(),
    collectGroupRegistration: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
  mail: vi.fn(),
  after: vi.fn(),
}));
vi.mock("next/server", async (importOriginal) => ({ ...await importOriginal<object>(), after }));
vi.mock("@/lib/collect-group-mail", () => ({ sendGroupConfirmation: mail }));
vi.mock("@/lib/ratelimit", () => ({ getClientIp: () => "test", rateLimitAsync: async () => ({ allowed: true }) }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  collectSource: { findFirst: async () => ({
    id: "form", projectId: "project", workspaceId: "workspace", name: "전시", allowedOrigins: [],
    formConfig: { groupRegistration: { enabled: true, minimum: 2 } },
  }) },
  $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} }));

const person = { lastName: "홍", firstName: "길동", country: "KR", phoneCountry: "KR", email: "lead@example.test", phone: "01011112222" };
const member = { ...person, email: "member@example.test", phone: "01033334444" };
const body = { submissionKey: "12345678-1234-4123-a123-123456789012", name: "단체",
  representative: person, members: [member], consent: { privacy: true, members: true } };

function submit(input: object = body) {
  return POST(new Request("https://example.test/api/collect/form/group", {
    method: "POST", body: JSON.stringify(input),
  }), { params: Promise.resolve({ id: "form" }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  tx.collectGroupRegistration.create.mockResolvedValue({ id: "group", emailStatus: "pending", emails: [person.email, member.email] });
});

it("stores one group and queues confirmation only after a successful submission", async () => {
  const response = await submit();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ ok: true, count: 2 });
  expect(tx.collectGroupRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ sourceId: "form", name: "단체", phones: ["+821011112222", "+821033334444"] }),
  }));
  await after.mock.calls[0][0]();
  expect(mail).toHaveBeenCalledWith("group");
});

it("rejects a phone already registered in the same project and points to the specific roster field", async () => {
  tx.collectGroupRegistration.findFirst.mockResolvedValue({ normalizedName: "다른 단체", emails: [], phones: ["+821033334444"] });
  const response = await submit();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ issues: [{ key: "members.0.phone", message: "이미 단체로 등록된 휴대폰 번호예요." }] });
  expect(tx.collectGroupRegistration.create).not.toHaveBeenCalled();
  expect(after).not.toHaveBeenCalled();
});

it("returns the same count when a stored submission is retried", async () => {
  tx.collectGroupRegistration.findUnique.mockResolvedValue({ id: "group", emailStatus: "sent", emails: [person.email, member.email] });
  const response = await submit();
  expect(await response.json()).toEqual({ ok: true, count: 2 });
  expect(tx.collectGroupRegistration.create).not.toHaveBeenCalled();
  expect(after).not.toHaveBeenCalled();
});
