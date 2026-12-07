/**
 * 확인 메일 기본 문구 — 폼의 **기본 언어**(formConfig.defaultLocale)를 따른다.
 *
 * ── 왜 생겼나 ──────────────────────────────────────────────────────────
 * 메일 문구(제목·머리글·본문·QR 안내)는 번역 표에 있어서 운영자가 언어별로 적을 수 있다.
 * 그런데 **안 적으면** 쓰이는 기본 문구가 영어로 박혀 있었다 — 한국어 폼으로 등록해도
 * "You're registered" 가 날아갔다(2026-12-04 교육박람회). 운영자가 아무것도 안 적은
 * 상태가 기본값인데, 그 기본값이 폼 언어를 무시하면 "기본 언어로 먼저 만든다"는 약속이
 * 메일에서만 깨진다.
 *
 * ── 왜 collect-form/copy.ts 와 따로 두나 ──────────────────────────────
 * 그 파일은 **임베드 번들에 통째로 들어간다**(form-runtime). 메일 문구는 브라우저에서
 * 한 번도 안 쓰이므로 거기 넣으면 방문자가 네 언어치 메일 문구를 같이 받게 된다.
 * 대신 언어 판정(`copyLang`)은 그 파일에서 가져온다 — 화면과 메일이 다른 언어로 갈리면
 * 안 되고, 그 판정이 갈라질 수 있는 유일한 지점이다.
 *
 * 운영자가 적은 문구는 여기 없다. 여기는 **안 적었을 때** 나가는 글이다.
 */
import { copyLang, type CopyLang } from "@/lib/collect-form/copy";

const EN = {
  /** 제목 — {event} 자리에 행사명이 들어간다. */
  subject: "Registration confirmed — {event}",
  heading: "You're registered",
  body: "Your pre-registration is complete. Please show this QR code at the venue.",
  /** QR 강조 박스 — 접수대에서 QR 을 보여 달라는 안내. 운영자가 행사마다 바꿀 수 있다. */
  calloutTitle: "Show this QR code at the registration desk",
  calloutBody: "to check in and enter the event.",
  /** 행사 개요 표의 라벨 — 화면(등록 폼)의 같은 표와 같은 말을 쓴다. */
  date: "Date",
  venue: "Venue",
  openingHours: "Opening hours",
  /** {time} 자리에 마지막 입장 시각. */
  lastEntrance: "(Last entrance {time})",
  phone: "Phone",
  email: "E-mail",
  qrAlt: "Registration QR code",
  /** 등록번호 아래 한 줄. */
  showAtVenue: "Show this at the venue",
  followUs: "Follow us for event updates",
  /** 거절 안내 — {event} 자리에 행사명. */
  rejectSubject: "About your registration for {event}",
  rejectHeading: "We couldn't approve this registration",
  /** 사유 아래 붙는 다음 걸음 안내. */
  rejectNext: "You're still welcome to join as a general visitor. Please register again using the button below.",
  rejectButton: "Register again",
};

export type EmailCopy = typeof EN;

const KO: EmailCopy = {
  subject: "{event} 사전등록이 완료됐어요",
  heading: "등록이 완료됐어요",
  body: "사전등록이 완료됐어요. 행사장에서 이 QR 코드를 보여 주세요.",
  calloutTitle: "등록 데스크에서 이 QR 코드를 보여 주세요",
  calloutBody: "확인 후 입장하실 수 있어요.",
  date: "기간",
  venue: "장소",
  openingHours: "운영 시간",
  lastEntrance: "(마지막 입장 {time})",
  phone: "연락처",
  email: "이메일",
  qrAlt: "등록 QR 코드",
  showAtVenue: "현장에서 보여 주세요",
  followUs: "행사 소식을 받아보세요",
  rejectSubject: "{event} 등록 안내",
  rejectHeading: "이번 등록은 승인되지 않았어요",
  rejectNext: "일반 참관으로는 참여하실 수 있어요. 아래 버튼으로 다시 등록해 주세요.",
  rejectButton: "다시 등록하기",
};

const FR: EmailCopy = {
  subject: "Inscription confirmée — {event}",
  heading: "Votre inscription est confirmée",
  body: "Votre préinscription est terminée. Veuillez présenter ce QR code sur place.",
  calloutTitle: "Présentez ce QR code à l'accueil",
  calloutBody: "pour vous enregistrer et accéder à l'événement.",
  date: "Dates",
  venue: "Lieu",
  openingHours: "Horaires",
  lastEntrance: "(Dernière entrée {time})",
  phone: "Téléphone",
  email: "E-mail",
  qrAlt: "QR code d'inscription",
  showAtVenue: "À présenter sur place",
  followUs: "Suivez-nous pour les actualités de l'événement",
  rejectSubject: "À propos de votre inscription à {event}",
  rejectHeading: "Nous n'avons pas pu approuver cette inscription",
  rejectNext: "Vous pouvez toujours participer en tant que visiteur. Veuillez vous réinscrire via le bouton ci-dessous.",
  rejectButton: "S'inscrire à nouveau",
};

const JA: EmailCopy = {
  subject: "{event} 事前登録が完了しました",
  heading: "登録が完了しました",
  body: "事前登録が完了しました。会場でこの QR コードをご提示ください。",
  calloutTitle: "受付でこの QR コードをご提示ください",
  calloutBody: "確認後、ご入場いただけます。",
  date: "日程",
  venue: "会場",
  openingHours: "開催時間",
  lastEntrance: "(最終入場 {time})",
  phone: "電話番号",
  email: "メールアドレス",
  qrAlt: "登録 QR コード",
  showAtVenue: "会場でご提示ください",
  followUs: "イベントの最新情報をフォロー",
  rejectSubject: "{event} のご登録について",
  rejectHeading: "今回のご登録は承認されませんでした",
  rejectNext: "一般来場者としてはご参加いただけます。下のボタンから再度ご登録ください。",
  rejectButton: "もう一度登録する",
};

// Record 로 둔다 — 언어를 늘렸는데 표 한 줄이 비면 컴파일이 깨진다(폼 문구와 같은 규칙).
const EMAIL_DICT: Record<CopyLang, EmailCopy> = { ko: KO, en: EN, fr: FR, ja: JA };

/** 언어 코드 → 메일 기본 문구. 모르는 언어는 영어(화면 문구와 같은 판정). */
export function emailCopy(locale: string | undefined): EmailCopy {
  return EMAIL_DICT[copyLang(locale)];
}
