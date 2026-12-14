// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/collect-sources/[id]/records/[recordId]/route";

const mocks = vi.hoisted(() => ({
  findRecord: vi.fn(),
  updateMany: vi.fn(),
  deliver: vi.fn(),
  after: vi.fn<(work: () => Promise<void>) => void>(),
}));

vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(),
  after: mocks.after,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: { findUnique: async () => ({ id: "source", workspaceId: "workspace", mode: "builder", name: "등록" }) },
    workspaceMember: { findUnique: async () => ({ role: "ADMIN" }) },
    collectRecord: { findFirst: mocks.findRecord },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work({ collectRecord: { updateMany: mocks.updateMany } }),
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "user" } } }) } }),
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));
vi.mock("@/lib/collect-send-confirmation", () => ({ deliverCollectConfirmation: mocks.deliver }));

const emailSentAt = new Date("2026-12-11T02:00:00Z");
const sentRecord = { registrationNo: "90000001", emailStatus: "sent", emailNormalized: "visitor@example.test", emailSentAt };

const resend = () => POST(new Request("https://example.test", {
  method: "POST", body: JSON.stringify({ action: "retryConfirmation" }),
}), { params: Promise.resolve({ id: "source", recordId: "record" }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findRecord.mockResolvedValue(sentRecord);
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("등록 확정 메일 재발송", () => {
  it("이미 발송했어도 기존 등록번호를 사용하고 발송 시도마다 새 키를 전달한다", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await resend();
      expect(await response.json()).toEqual({ registrationNo: "90000001", emailStatus: "pending" });
      await mocks.after.mock.calls[attempt][0]();
    }
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sourceId: "source", emailStatus: "sent", emailSentAt }),
    }));
    expect(mocks.deliver).toHaveBeenCalledWith(expect.objectContaining({
      email: "visitor@example.test", registrationNo: "90000001", resendId: expect.any(String),
    }));
    expect(mocks.deliver.mock.calls[0][0].resendId).not.toBe(mocks.deliver.mock.calls[1][0].resendId);
  });

  it("이미 다른 요청이 발송을 시작했으면 추가 발송을 예약하지 않는다", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect((await resend()).status).toBe(409);
    expect(mocks.after).not.toHaveBeenCalled();
  });
});
