import "server-only";
import { prisma } from "@/lib/prisma";
import { reminderEmailHtml, sendEmailBatch } from "@/lib/email";
import type { GroupRoster } from "@/lib/collect-group";

export async function sendGroupConfirmation(id: string) {
  const group = await prisma.collectGroupRegistration.findUnique({ where: { id } });
  if (!group || group.emailStatus === "sent") return;
  const roster = group.roster as unknown as GroupRoster;
  const { representative } = roster;
  const title = `[${group.eventName}] 단체 참관등록 접수 완료`;
  const messages = [representative, ...roster.members].map(person => ({
    to: person.email,
    subject: title,
    html: reminderEmailHtml({
      title,
      body: [
        `${person.lastName}${person.firstName}님, ${representative.lastName}${representative.firstName}님이 ${group.name} 대표자로 회원님의 참관을 신청했습니다.`,
        `단체명 ${group.name}`,
        `대표자 포함 ${group.emails.length}명`,
        ...(group.visitDates.length ? [`관람 예정일 ${group.visitDates.join(", ")}`] : []),
      ].join("\n"),
    }),
  }));
  const result = await sendEmailBatch(messages, { idempotencyKey: `collect-group/${group.id}` });
  await prisma.collectGroupRegistration.updateMany({
    where: { id, emailStatus: { not: "sent" } },
    data: { emailStatus: result.sent === messages.length ? "sent" : "failed" },
  });
}
