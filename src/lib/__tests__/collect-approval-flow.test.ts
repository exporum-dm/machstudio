import { afterEach, beforeEach, expect, it, vi } from "vitest";

const test = vi.hoisted(() => ({
  after: [] as Array<() => Promise<void>>,
  source: { findUnique: vi.fn() },
  records: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  member: { findUnique: vi.fn() },
  send: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (real) => ({ ...await real<typeof import("next/server")>(), after: (fn: () => Promise<void>) => test.after.push(fn) }));
vi.mock("@/lib/ratelimit", () => ({ getClientIp: () => "local", rateLimitAsync: async () => ({ allowed: true }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: test.source, collectRecord: test.records, workspaceMember: test.member,
    $transaction: (fn: (tx: { collectRecord: typeof test.records }) => unknown) => fn({ collectRecord: test.records }),
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) } }),
}));
vi.mock("@/lib/email", () => ({ sendEmail: test.send }));
vi.mock("@/lib/activity", () => ({ logActivity: async () => {} }));

import { POST as submit } from "@/app/api/collect/[id]/submit/route";
import { POST as review } from "@/app/api/collect-sources/[id]/records/[recordId]/route";

afterEach(() => vi.unstubAllEnvs());

const source = {
  id: "registration", projectId: "project", workspaceId: "workspace", name: "Education",
  isActive: true, mode: "builder", deletedAt: null, allowedOrigins: [],
  formConfig: {
    defaultLocale: "ko",
    fields: [{ key: "email", type: "email", required: true }, { key: "type", type: "select", options: ["일반", "바이어", "스태프"], required: true }],
    branch: { enabled: true, fieldKey: "type", groups: [{ value: "바이어", fields: [] }] },
    confirmationEmail: { enabled: true, showQr: false, timingByType: [
      { value: "일반", timing: "immediate" }, { value: "바이어", timing: "approval" }, { value: "스태프", timing: "disabled" },
    ] },
  },
};
const request = (body: unknown) => new Request("https://local.test/", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  test.after.length = 0;
  test.source.findUnique.mockResolvedValue(source);
  test.member.findUnique.mockResolvedValue({ role: "ADMIN" });
  test.send.mockResolvedValue({ sent: true });
  test.records.updateMany.mockResolvedValue({ count: 1 });
});

it("holds buyer tickets and confirmation until a scoped approval atomically releases them", async () => {
  vi.stubEnv("COLLECT_EMAIL_SENDER_DOMAINS", JSON.stringify({ workspace: ["educationkorea.example.com"] }));
  test.source.findUnique.mockResolvedValue({ ...source, formConfig: {
    ...source.formConfig, confirmationEmail: { ...source.formConfig.confirmationEmail, sender: "registration@educationkorea.example.com" },
  } });
  test.records.create.mockResolvedValue({ id: "buyer", registrationNo: null });
  const response = await submit(request({ values: { email: "buyer@example.com", type: "바이어" }, consent: { privacy: true } }), {
    params: Promise.resolve({ id: source.id }),
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ ok: true, approvalPending: true, rid: "buyer" });
  expect(test.records.create).toHaveBeenCalledWith({ data: expect.objectContaining({ emailStatus: "awaiting_approval", registrationNo: null }) });
  await test.after.shift()?.();
  expect(test.send).not.toHaveBeenCalled();

  const action = () => review(request({ action: "approve" }), { params: Promise.resolve({ id: source.id, recordId: "buyer" }) });
  test.records.findFirst.mockResolvedValue({ id: "buyer", registrationNo: null, emailStatus: "awaiting_approval", emailNormalized: "buyer@example.com", data: {} });
  const approved = await action();
  expect(approved.status).toBe(200);
  expect((await approved.json()).registrationNo).toBeTruthy();
  expect(test.records.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({ id: "buyer", sourceId: source.id, registrationNo: null, emailStatus: "awaiting_approval" }),
    data: expect.objectContaining({ registrationNo: expect.any(String), emailStatus: "pending" }),
  });
  await test.after.shift()?.();
  expect(test.send).toHaveBeenCalledTimes(1);
  expect(test.send).toHaveBeenCalledWith(expect.objectContaining({ to: "buyer@example.com", from: "registration@educationkorea.example.com", idempotencyKey: "collect-confirmation/buyer" }));
  test.records.updateMany.mockResolvedValue({ count: 0 });
  expect((await action()).status).toBe(409);
  expect(test.send).toHaveBeenCalledTimes(1);
});

it("continues to send a confirmation immediately for a general registration", async () => {
  test.records.create.mockResolvedValue({ id: "general", registrationNo: "123456789" });
  const response = await submit(request({ values: { email: "general@example.com", type: "일반" }, consent: { privacy: true } }), {
    params: Promise.resolve({ id: source.id }),
  });
  expect(response.status).toBe(201);
  expect((await response.json()).registrationNo).toBe("123456789");
  await test.after.shift()?.();
  expect(test.send).toHaveBeenCalledWith(expect.objectContaining({ to: "general@example.com" }));
});

it("issues a registration number without mailing for a disabled type", async () => {
  test.records.create.mockResolvedValue({ id: "staff", registrationNo: "123456789" });
  const response = await submit(request({ values: { email: "staff@example.com", type: "스태프" }, consent: { privacy: true } }), {
    params: Promise.resolve({ id: source.id }),
  });
  expect(response.status).toBe(201);
  expect((await response.json()).registrationNo).toBe("123456789");
  expect(test.records.create).toHaveBeenCalledWith({ data: expect.objectContaining({ emailStatus: null }) });
  await test.after.shift()?.();
  expect(test.send).not.toHaveBeenCalled();
});
