import "server-only";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { buildCollectConfirmationEmail } from "@/lib/collect-confirmation-email";
import { buildCollectRejectionEmail } from "@/lib/collect-rejection-email";
import { isCollectAccountWorkspace, configuredSenderDomains } from "@/lib/collect-sender-domains";
import { qrPngBuffer } from "@/lib/collect-qr";

const address = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Additional verified domains are provisioned per workspace. */
export function collectSenderAllowed(sender: string, workspaceId: string) {
  if (!address.test(sender) || sender.length > 254) return false;
  const fallback = process.env.EMAIL_FROM || "webinar@mach.studio";
  const domain = sender.split("@")[1].toLowerCase();
  if (sender.toLowerCase() === fallback.replace(/.*</, "").replace(/>.*$/, "").trim().toLowerCase()) return true;
  return isCollectAccountWorkspace(workspaceId) || configuredSenderDomains(workspaceId).includes(domain);
}

export async function deliverCollectConfirmation(input: Parameters<typeof buildCollectConfirmationEmail>[0] & {
  recordId: string; email: string; workspaceId: string; resendId?: string;
}) {
  const { recordId, email, workspaceId, config, registrationNo } = input;
  const claimed = await prisma.collectRecord.updateMany({
    where: { id: recordId, emailStatus: "pending" },
    data: { emailStatus: "sending", emailError: null },
  });
  if (!claimed.count) return;
  try {
    const { sender, replyTo, showQr } = config.confirmationEmail;
    if (sender && !collectSenderAllowed(sender, workspaceId)) throw new Error("사용할 수 없는 발신 주소예요.");
    const message = buildCollectConfirmationEmail(input);
    const attachments = showQr ? [{
      content: (await qrPngBuffer(registrationNo)).toString("base64"),
      filename: `Korea-Expo-registration-${registrationNo}.png`,
      contentId: message.qrContentId,
    }] : undefined;
    const result = await sendEmail({
      to: email, subject: message.subject, html: message.html, from: sender || undefined,
      replyTo: address.test(replyTo) ? replyTo : undefined,
      idempotencyKey: input.resendId
        ? `collect-confirmation/${recordId}/${input.resendId}`
        : `collect-confirmation/${recordId}`,
      attachments,
    });
    await prisma.collectRecord.update({
      where: { id: recordId },
      data: result.sent ? { emailStatus: "sent", emailSentAt: new Date(), emailError: null } : {
        emailStatus: result.skipped ? "skipped" : "failed",
        emailError: (result.error || "RESEND_API_KEY is not configured").slice(0, 500),
      },
    });
  } catch (error) {
    await prisma.collectRecord.update({
      where: { id: recordId },
      data: { emailStatus: "failed", emailError: (error instanceof Error ? error.message : "confirmation email failed").slice(0, 500) },
    }).catch(() => undefined);
  }
}

/**
 * 거절 안내 발송 — 승인 대기 건을 되돌려보낼 때.
 *
 * 확인 메일과 달리 **보내기 전에 레코드를 잠그지 않는다**(claim 이 없다). 거절은 운영자가
 * 버튼을 눌러 한 건씩 하는 일이라 동시 발송 경합이 없고, 레코드 상태는 호출부가 이미
 * 조건부 update 로 한 번만 넘어가게 막아 둔다.
 */
export async function deliverCollectRejection(input: {
  email: string;
  workspaceId: string;
  config: Parameters<typeof buildCollectRejectionEmail>[0]["config"];
  sourceName: string;
  locale: string;
  reason: string;
  recordId: string;
}): Promise<{ sent: boolean; error?: string }> {
  const { email, workspaceId, config, sourceName, locale, reason, recordId } = input;
  const { sender, replyTo } = config.confirmationEmail;
  if (sender && !collectSenderAllowed(sender, workspaceId)) {
    return { sent: false, error: "사용할 수 없는 발신 주소예요." };
  }
  const message = buildCollectRejectionEmail({ config, sourceName, locale, reason });
  const result = await sendEmail({
    to: email, subject: message.subject, html: message.html, from: sender || undefined,
    replyTo: address.test(replyTo) ? replyTo : undefined,
    idempotencyKey: `collect-rejection/${recordId}`,
  });
  return { sent: result.sent, error: result.sent ? undefined : (result.error || "메일 발송이 설정돼 있지 않아요.") };
}
