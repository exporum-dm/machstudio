/**
 * 거절 안내 메일 — 승인 대기 건을 되돌려보낼 때.
 *
 * ── 이 메일의 목적 ────────────────────────────────────────────────────
 * "떨어졌습니다" 를 알리는 게 아니라 **다시 등록하게 하는 것**이다. 바이어 자격이 안 맞는
 * 신청자 대부분은 일반 참관으로는 와도 되는 사람이라, 거절만 통보하고 끝내면 올 수 있던
 * 사람을 잃는다. 그래서 본문은 사유 한 줄 + **다시 등록 버튼**이 전부다.
 *
 * 확인 메일(collect-confirmation-email)과 따로 두는 이유: 저쪽은 QR·등록번호·행사 개요를
 * 싣는 입장권이고 이쪽은 짧은 안내문이다. 한 함수에 합치면 "QR 없는 확인 메일" 이라는
 * 어중간한 분기가 생긴다.
 */
import { localize, type CollectFormConfig } from "@/lib/collect-form-config";
import { emailCopy } from "@/lib/collect-email-copy";
import { fill } from "@/lib/collect-form/copy";
import { noAutoLink } from "@/lib/collect-confirmation-email";

const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const lines = (value: string) => escapeHtml(value).replace(/\r?\n/g, "<br>");

export function buildCollectRejectionEmail({
  config,
  sourceName,
  locale,
  reason,
}: {
  config: CollectFormConfig;
  sourceName: string;
  locale: string;
  /** 운영자가 거절하며 적은 사유 — 본문의 전부다. */
  reason: string;
}) {
  const copy = emailCopy(locale);
  const eventName = localize(config.legal.eventName, locale) || sourceName;
  const accent = config.theme.accentColor || "#F28C18";
  const registerUrl = localize(config.rejection.registerUrl, locale);
  const buttonLabel = localize(config.rejection.buttonLabel, locale) || copy.rejectButton;

  const subject = fill(copy.rejectSubject, { event: eventName });

  /**
   * 버튼은 **주소가 있을 때만**. 비어 있으면 "다시 등록하기" 를 눌렀는데 아무 데도 안 가는
   * 메일이 되고, 그건 거절 통보보다 나쁘다.
   */
  const buttonHtml = registerUrl
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:26px 0 6px;">
        <tr><td bgcolor="${accent}" style="border-radius:12px;">
          <a href="${escapeHtml(registerUrl)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:800;color:#ffffff;text-decoration:none;">${escapeHtml(buttonLabel)}</a>
        </td></tr>
      </table>
      <div style="font-size:12px;color:#888;word-break:break-all;">${escapeHtml(registerUrl)}</div>`
    : "";

  const headHtml = `<head><meta charset="utf-8"><meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no"><meta name="x-apple-disable-message-reformatting"></head>`;
  const html = `<!doctype html><html>${headHtml}<body id="body" style="margin:0;padding:0;background:#f4f5f7;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f5f7;"><tr><td align="center" style="padding:32px 12px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;">
        <tr><td style="height:8px;background:${accent};font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:34px 34px 36px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#171717;">
          <div style="font-size:13px;font-weight:700;color:${accent};letter-spacing:.04em;">${noAutoLink(escapeHtml(eventName))}</div>
          <h1 style="margin:10px 0 14px;font-size:24px;line-height:1.3;">${escapeHtml(copy.rejectHeading)}</h1>
          <p style="margin:0;color:#444;font-size:14px;line-height:1.75;">${lines(reason)}</p>
          ${registerUrl ? `<p style="margin:16px 0 0;color:#555;font-size:14px;line-height:1.75;">${escapeHtml(copy.rejectNext)}</p>` : ""}
          ${buttonHtml}
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;

  return { subject, html };
}
