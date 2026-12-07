import { beforeEach, describe, expect, it, vi } from "vitest";

const findUniqueSource = vi.fn();
const findUniqueMembership = vi.fn();
const findManyRecords = vi.fn();
const countRecords = vi.fn();
const updateMany = vi.fn();
const transaction = vi.fn();
const deliver = vi.fn();
const nextDomestic = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } } })) },
  })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    collectSource: { findUnique: (...a: unknown[]) => findUniqueSource(...a) },
    workspaceMember: { findUnique: (...a: unknown[]) => findUniqueMembership(...a) },
    collectRecord: {
      findMany: (...a: unknown[]) => findManyRecords(...a),
      count: (...a: unknown[]) => countRecords(...a),
    },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn(async () => undefined) }));
vi.mock("@/lib/collect-send-confirmation", () => ({ deliverCollectConfirmation: (...a: unknown[]) => deliver(...a) }));
vi.mock("@/lib/collect-registration-counter", () => ({ nextDomesticRegistrationNo: (...a: unknown[]) => nextDomestic(...a) }));

const { POST } = await import("./route");

const waiting = (id: string, email: string | null = `${id}@example.com`) => ({
  id, data: { guestType: "바이어" }, locale: "ko", emailNormalized: email,
});

const call = (ids: unknown) =>
  POST(new Request("http://x", { method: "POST", body: JSON.stringify({ ids }) }),
    { params: Promise.resolve({ id: "source-1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  findUniqueSource.mockResolvedValue({
    id: "source-1", workspaceId: "workspace-1", name: "등록", mode: "builder",
    deletedAt: null, formConfig: { builderVariant: "domestic", registrationPrefix: "90" },
  });
  findUniqueMembership.mockResolvedValue({ role: "ADMIN" });
  countRecords.mockResolvedValue(0);
  deliver.mockResolvedValue(undefined);
  nextDomestic.mockImplementation(async () => "90000001");
  updateMany.mockResolvedValue({ count: 1 });
  // 번호 발급 트랜잭션 — 실제 구현과 같은 모양으로 콜백을 돌려준다.
  transaction.mockImplementation(async (fn: (tx: unknown) => Promise<string>) =>
    fn({ collectRecord: { updateMany: (...a: unknown[]) => updateMany(...a) } }));
});

/**
 * 일괄 승인 — 필터로 추린 묶음을 한 번에 처리한다. 묶음에는 **이미 처리된 건이 섞이기
 * 마련**이라, 거기서 멈추지 않고 넘어가는 것이 이 엔드포인트의 핵심 계약이다.
 */
describe("일괄 승인", () => {
  it("승인 대기 건만 골라 번호를 발급하고 확정 메일을 보낸다", async () => {
    findManyRecords.mockResolvedValue([waiting("a"), waiting("b")]);
    countRecords.mockResolvedValue(2);
    const body = await (await call(["a", "b"])).json();
    expect(body).toMatchObject({ requested: 2, approved: 2, mailed: 2, skipped: 0 });
    expect(deliver).toHaveBeenCalledTimes(2);
    // 조회 자체가 대기 건으로 좁혀져 있어야 한다 — 승인된 건을 다시 승인하면 안 된다.
    expect(findManyRecords.mock.calls[0][0].where).toMatchObject({
      emailStatus: "awaiting_approval", registrationNo: null,
    });
  });

  it("이메일 없는 건은 건너뛰고 나머지는 계속 간다", async () => {
    findManyRecords.mockResolvedValue([waiting("a", null), waiting("b")]);
    countRecords.mockResolvedValue(1);
    const body = await (await call(["a", "b"])).json();
    expect(body).toMatchObject({ approved: 1, skipped: 1 });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  /** 다른 운영자가 먼저 처리한 건이 섞여도 **묶음 전체가 멈추지 않는다.** */
  it("경합으로 놓친 건은 건너뛰고 나머지를 승인한다", async () => {
    findManyRecords.mockResolvedValue([waiting("a"), waiting("b")]);
    updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValue({ count: 1 });
    countRecords.mockResolvedValue(1);
    const body = await (await call(["a", "b"])).json();
    expect(body).toMatchObject({ approved: 1, skipped: 1 });
  });

  it("메일이 덜 나가도 승인 건수와 발송 건수를 따로 돌려준다", async () => {
    findManyRecords.mockResolvedValue([waiting("a"), waiting("b")]);
    countRecords.mockResolvedValue(1); // 하나만 sent
    const body = await (await call(["a", "b"])).json();
    expect(body).toMatchObject({ approved: 2, mailed: 1 });
  });

  it("한 건의 발송 실패가 묶음을 멈추지 않는다", async () => {
    findManyRecords.mockResolvedValue([waiting("a"), waiting("b")]);
    deliver.mockRejectedValueOnce(new Error("resend down"));
    const body = await (await call(["a", "b"])).json();
    expect(body).toMatchObject({ approved: 2 });
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("상한을 넘는 요청은 받지 않는다 — 함수 시간 상한에 걸리기 전에 막는다", async () => {
    const res = await call(Array.from({ length: 201 }, (_, i) => `r${i}`));
    expect(res.status).toBe(400);
    expect(findManyRecords).not.toHaveBeenCalled();
  });

  it("MEMBER 는 일괄 승인할 수 없다", async () => {
    findUniqueMembership.mockResolvedValue({ role: "MEMBER" });
    const res = await call(["a"]);
    expect(res.status).toBe(403);
    expect(findManyRecords).not.toHaveBeenCalled();
  });

  it("빈 목록·잘못된 모양은 거른다", async () => {
    expect((await call([])).status).toBe(400);
    expect((await call("a")).status).toBe(400);
    expect((await call([1, 2])).status).toBe(400);
  });
});
