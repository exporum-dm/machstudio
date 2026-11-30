import "server-only";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { buildCollectConfirmationEmail } from "@/lib/collect-confirmation-email";
import { qrPngBuffer } from "@/lib/collect-qr";

const address = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Additional verified domains are provisioned per workspace. */
export function collectSenderAllowed(sender: string, workspaceId: string) {
  if (!address.test(sender) || sender.length > 254) return false;
  const fallback = process.env.EMAIL_FROM || "webinar@mach.studio";
  const domain = sender.split("@")[1].toLowerCase();
  if (sender.toLowerCase() === fallback.replace(/.*</, "").replace(/>.*$/, "").trim().toLowerCase()) return true;
  try {
    const domains: unknown = JSON.parse(process.env.COLLECT_EMAIL_SENDER_DOMAINS || "{}")[workspaceId];
    return Array.isArray(domains) && domains.some((allowed) => typeof allowed === "string" && allowed.toLowerCase() === domain);
  } catch { return false; }
}

export async function deliverCollectConfirmation(input: Parameters<typeof buildCollectConfirmationEmail>[0] & {
  recordId: string; email: string; workspaceId: string;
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
      idempotencyKey: `collect-confirmation/${recordId}`, attachments,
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
