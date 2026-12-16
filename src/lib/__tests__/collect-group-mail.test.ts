import { expect, it, vi } from "vitest";
import { sendGroupConfirmation } from "@/lib/collect-group-mail";

const { lookup, update, batch } = vi.hoisted(() => ({ lookup: vi.fn(), update: vi.fn(), batch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { collectGroupRegistration: { findUnique: lookup, updateMany: update } } }));
vi.mock("@/lib/email", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/email")>(),
  sendEmailBatch: batch,
}));

it("sends a separate confirmation to the representative and each member with a stable delivery key", async () => {
  const representative = { firstName: "대표", lastName: "김", email: "lead@example.test" };
  const member = { firstName: "회원", lastName: "이", email: "member@example.test" };
  lookup.mockResolvedValue({
    id: "group-a", emailStatus: "pending", name: "교육 단체", eventName: "교육박람회",
    roster: { representative, members: [member] }, emails: [representative.email, member.email], visitDates: ["2027-01-27"],
  });
  batch.mockResolvedValue({ sent: 2, failed: 0, skipped: 0 });

  await sendGroupConfirmation("group-a");

  expect(batch).toHaveBeenCalledWith([
    expect.objectContaining({ to: representative.email, html: expect.stringContaining("김대표님이 교육 단체 대표자로") }),
    expect.objectContaining({ to: member.email, html: expect.stringContaining("김대표님이 교육 단체 대표자로") }),
  ], { idempotencyKey: "collect-group/group-a" });
  expect(batch.mock.calls[0][0][1].html).not.toContain(representative.email);
  expect(update).toHaveBeenCalledWith({
    where: { id: "group-a", emailStatus: { not: "sent" } },
    data: { emailStatus: "sent" },
  });
});
