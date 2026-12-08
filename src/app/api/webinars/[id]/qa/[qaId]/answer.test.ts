import { beforeEach, describe, expect, it, vi } from "vitest";

const findWebinar = vi.fn();
const findMembership = vi.fn();
const findFirstQa = vi.fn();
const updateQa = vi.fn();
const findUniqueQa = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } } })) },
  })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    webinar: { findUnique: (...a: unknown[]) => findWebinar(...a) },
    workspaceMember: { findUnique: (...a: unknown[]) => findMembership(...a) },
    webinarQA: {
      findFirst: (...a: unknown[]) => findFirstQa(...a),
      update: (...a: unknown[]) => updateQa(...a),
      findUnique: (...a: unknown[]) => findUniqueQa(...a),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn(async () => undefined) }));

const { PATCH } = await import("./route");

const call = (body: unknown) =>
  PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "web-1", qaId: "qa-1" }) });

const dataOf = (call: number) => updateQa.mock.calls[call][0].data;

beforeEach(() => {
  vi.clearAllMocks();
  findWebinar.mockResolvedValue({ id: "web-1", workspaceId: "ws-1" });
  findMembership.mockResolvedValue({ role: "ADMIN" });
  findFirstQa.mockResolvedValue({ id: "qa-1" });
  updateQa.mockResolvedValue({});
  findUniqueQa.mockResolvedValue({ id: "qa-1", answer: "답변입니다" });
});

/**
 * 답변은 **질문자에게 그대로 간다**. 그래서 저장·삭제가 둘 다 되어야 하고,
 * 저장했는데 목록에서 '대기' 로 남아 다른 운영자가 또 집는 일이 없어야 한다.
 */
describe("Q&A 주최자 답변", () => {
  it("답을 달면 답변 시각이 남고 상태가 '답변 완료' 로 올라간다", async () => {
    await call({ answer: "  내년 1월에 공개됩니다  " });
    const data = dataOf(0);
    expect(data.answer).toBe("내년 1월에 공개됩니다");
    expect(data.answeredAt).toBeInstanceOf(Date);
    expect(data.status).toBe("answered");
    // 글로 답했으면 화면 송출은 끝난 것으로 본다 — 투표·팝업과 같은 규칙.
    expect(data.onScreen).toBe(false);
  });

  it("빈 값으로 저장하면 답을 지운다 — 되돌릴 길이 있어야 한다", async () => {
    await call({ answer: "   " });
    expect(dataOf(0)).toEqual({ answer: null, answeredAt: null });
  });

  /** 같은 요청에서 상태를 명시했으면 그 뜻을 따른다 — 답만 적어 두고 대기로 두는 운영도 있다. */
  it("상태를 함께 보내면 답변이 상태를 덮어쓰지 않는다", async () => {
    await call({ answer: "답", status: "pending" });
    const answerUpdate = updateQa.mock.calls.map((c) => c[0].data).find((d) => d.answer === "답");
    expect(answerUpdate.status).toBeUndefined();
  });

  it("4000자를 넘으면 잘라서 저장한다", async () => {
    await call({ answer: "가".repeat(5000) });
    expect(dataOf(0).answer).toHaveLength(4000);
  });

  it("answer 를 안 보내면 답변을 건드리지 않는다", async () => {
    await call({ status: "dismissed" });
    for (const c of updateQa.mock.calls) {
      expect(c[0].data).not.toHaveProperty("answer");
    }
  });

  it("다른 워크스페이스 사람은 답을 달 수 없다", async () => {
    findMembership.mockResolvedValue(null);
    expect((await call({ answer: "답" })).status).toBe(403);
    expect(updateQa).not.toHaveBeenCalled();
  });

  it("그 웨비나의 질문이 아니면 404", async () => {
    findFirstQa.mockResolvedValue(null);
    expect((await call({ answer: "답" })).status).toBe(404);
    expect(updateQa).not.toHaveBeenCalled();
  });
});
