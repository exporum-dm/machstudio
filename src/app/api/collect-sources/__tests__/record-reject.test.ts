// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH, POST } from "@/app/api/collect-sources/[id]/records/[recordId]/route";

const mocks = vi.hoisted(() => ({
  findRecord: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  reject: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: {
      findUnique: async () => ({ id: "source", workspaceId: "workspace", mode: "builder", name: "등록", formConfig: {} }),
    },
    workspaceMember: { findUnique: async () => ({ role: "ADMIN" }) },
    collectRecord: { findFirst: mocks.findRecord, updateMany: mocks.updateMany, update: mocks.update },
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "user" } } }) } }),
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));
vi.mock("@/lib/collect-send-confirmation", () => ({
  deliverCollectConfirmation: vi.fn(),
  deliverCollectRejection: mocks.reject,
}));

const params = { params: Promise.resolve({ id: "source", recordId: "record" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.update.mockResolvedValue({ id: "record" });
  mocks.reject.mockResolvedValue({ sent: true });
});

describe("바이어 승인 거절", () => {
  it("이메일과 전화 중복 키를 함께 비워 같은 사람이 다시 등록할 수 있게 한다", async () => {
    mocks.findRecord.mockResolvedValue({
      id: "record", emailStatus: "awaiting_approval", registrationNo: null,
      emailNormalized: "buyer@example.test", phoneE164: "+819012345678", data: { email: "buyer@example.test", phone: "09012345678" },
    });
    const response = await POST(new Request("https://example.test", {
      method: "POST", body: JSON.stringify({ action: "reject", reason: "자격 미달" }),
    }), params);
    expect(response.status).toBe(200);
    const { data } = mocks.updateMany.mock.calls[0][0];
    expect(data).toMatchObject({ emailStatus: "rejected", emailNormalized: null, phoneE164: null });
    expect(data.data).toMatchObject({ email: "buyer@example.test", phone: "09012345678" });
  });

  it("거절된 건을 고쳐도 중복 키를 되살리지 않는다", async () => {
    mocks.findRecord.mockResolvedValue({
      id: "record", emailStatus: "rejected", registrationNo: null, phoneE164: null,
      data: { email: "buyer@example.test", phone: "01012345678" },
    });
    const response = await PATCH(new Request("https://example.test", {
      method: "PATCH", body: JSON.stringify({ data: { email: "buyer@example.test", phone: "01012345678", memo: "수정" } }),
    }), params);
    expect(response.status).toBe(200);
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ emailNormalized: null, phoneE164: null });
  });
});
