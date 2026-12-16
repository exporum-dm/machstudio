/**
 * 빌더형 수집 소스(CollectSource.mode === "builder")의 폼 정의 한 곳.
 *
 * **이 파일은 임베드 런타임과 서버가 함께 읽는다.** 검증을 양쪽에 따로 쓰면 반드시 갈라진다 —
 * 브라우저에서는 통과하는데 서버가 400 을 주거나, 반대로 서버가 무르면 클라이언트만 믿게 된다.
 * 그래서 스키마·정규화·검증이 전부 여기 있고, 라우트와 번들이 같은 함수를 부른다(설계 §19).
 *
 * React·Next 에 의존하지 않는다(브라우저 번들에 그대로 들어간다).
 *
 * ── 정규화가 왜 필요한가 ──────────────────────────────────────────────
 * formConfig 는 JSONB 라 스키마 강제가 없다. 빌더가 자동저장하는 중간 상태, 예전 버전이 저장한
 * 모양, 손으로 고친 값이 전부 들어올 수 있다. 읽는 쪽에서 한 번 정규화해 **화면·검증이 항상
 * 같은 모양을 보게** 한다(웨비나 normalizeRegistrationForm 과 같은 계약).
 */
// 항목 형식·URL 판정은 **웨비나 쪽 단일 출처를 그대로 쓴다.** 사본을 두면 유형을 하나 늘릴 때
// 한쪽만 고쳐도 컴파일이 통과하고, 그 순간 빌더와 제출 경로가 서로 다른 목록을 보게 된다.
import { EMPTY_REFERRAL, normalizeReferral, type CollectReferralConfig } from "@/lib/collect-referral";
import { residenceIssue } from "@/lib/collect-residence";
import { educationToday, normalizeBirthDate, normalizeEnglishName, normalizeName } from "@/lib/education-registration-validation";
import {
  educationFieldVisible, educationInterestIssue, EDUCATION_INTEREST_KEYS, EDUCATION_KOREA_2027_SOURCE,
  EDUCATION_OTHER_LABEL, EDUCATION_VISIT_PURPOSE, EDUCATION_VISIT_PURPOSE_OTHER,
} from "@/lib/collect-education-interest";
import { FIELD_TYPES as WEBINAR_FIELD_TYPES, safeHttpUrl, type WebinarFieldType } from "@/lib/webinar-config";
// 법률 문구 생성기(§legal)도 이 파일처럼 React·Next 에 의존하지 않는 순수 모듈이라 그대로 들여온다.
import { isLegalCountry, type Country, type ThirdParty, type OrgProfile } from "@/lib/legal-templates/types";
import { resolveOrgTokens } from "@/lib/legal-templates/tokens";

// ── 다국어 ────────────────────────────────────────────────────────────
/**
 * 라벨은 처음부터 로케일 맵으로 저장한다. 지금은 영어 단일이지만, 나중에 다국어를 얹을 때
 * 저장된 값을 통째로 마이그레이션하지 않아도 되게 하려는 것이다(설계 §11).
 * 예전 단일 문자열은 읽을 때 `{ [defaultLocale]: value }` 로 승격한다 — 아래 toLocalized.
 */
export type Localized = Record<string, string>;

export const DEFAULT_LOCALE = "en";

/**
 * 폼 언어 — 방문자에게 보이는 기본 문구(버튼·안내·오류)의 언어. "기본 정보" 탭에서 고른다(2026-11-03, 프랑스어·일본어 2026-11-04).
 * 운영자가 적은 항목 이름·선택지는 적은 그대로 나간다(번역하지 않는다).
 * DEFAULT_LOCALE 은 라벨 맵의 저장 키라 바꾸지 않는다 — 이 값은 화면 문구만 고른다.
 */
export const FORM_LOCALES = [
  { id: "ko", label: "한국어" },
  { id: "en", label: "English" },
  { id: "fr", label: "Français" },
  { id: "ja", label: "日本語" },
] as const;
export type FormLocale = (typeof FORM_LOCALES)[number]["id"];
export const isFormLocale = (v: unknown): v is FormLocale => FORM_LOCALES.some((l) => l.id === v);

/** 문자열이든 로케일 맵이든 받아 맵으로 통일한다. 값이 없으면 빈 맵. */
export function toLocalized(value: unknown, locale: string = DEFAULT_LOCALE): Localized {
  // 문자열도 반드시 trim 한다 — 공백뿐인 값("  ")을 그냥 두면 truthy 라 살아남아서
  // 선택지 필터를 통과하고 공개 폼에 **빈 드롭다운 줄**이 생긴다(객체 분기와 규칙을 맞춘다).
  // 숫자·불리언도 라벨이 된다. 문자열만 받으면 JSON 의 `options: [2026, 2027]` 이 통째로
  // 사라져 **선택지 0개짜리 select** 가 되고, 그러면 선택지 대조가 꺼져서 아무 값이나 통과한다
  // (중첩 분기는 이미 safeStr 로 받고 있었다 — 두 갈래의 규칙이 달랐다).
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    const s = safeStr(value).trim();
    return s ? { [locale]: s } : {};
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const out: Localized = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const s = safeStr(v).trim();
      if (s) out[k] = s;
    }
    return out;
  }
  return {};
}

/**
 * 표시할 문자열 하나를 고른다. **폴백 사슬**: 요청 로케일 → 기본 로케일 → 채워진 첫 값.
 * 번역이 비었다고 화면이 비면 안 된다 — 빈 라벨은 사용자에게 "고장" 으로 보인다.
 */
export function localize(value: Localized | undefined, locale = DEFAULT_LOCALE): string {
  if (!value) return "";
  // **자기 속성만** 본다. 로케일은 뷰어가 정하는 값이고(`?lang=`), 맵은 객체 리터럴이라
  // Object.prototype 을 상속한다 — `?lang=constructor` 면 value["constructor"] 가 함수라서
  // ?? 사슬을 통과해 **함수가 라벨로 반환된다**(React 가 "Functions are not valid as a
  // React child" 로 죽거나 빈 라벨이 뜬다). 타입이 string 이라 컴파일도 잡아 주지 못한다.
  const own = (k: string) => (Object.prototype.hasOwnProperty.call(value, k) ? value[k] : undefined);
  const picked = own(locale) ?? own(DEFAULT_LOCALE) ?? Object.values(value)[0];
  return typeof picked === "string" ? picked : "";
}

/**
 * 저장된 "열어 둔 언어" 목록을 정리한다 — 문자열만, 중복 제거, 기본 언어는 뺀다.
 *
 * **여기서는 번역 내용을 보지 않는다.** 아직 한 글자도 안 적은 언어도 목록에 남아야
 * 새로고침 후에도 번역 탭이 그대로 있다. 실제 번역 유무는 `collectFormLocales` 의 질문이고,
 * 둘을 합쳐 보여 주는 일은 편집 화면이 한다(`editableFormLocales`).
 */
function normalizeExplicitLocales(raw: unknown, base: string): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const v = safeStr(item).trim().toLowerCase();
    if (!v || v === base || out.includes(v)) continue;
    out.push(v);
  }
  return out;
}

/**
 * 편집 화면에 띄울 언어 탭 — **열어 둔 언어 ∪ 실제 번역이 있는 언어**. 기본 언어가 맨 앞.
 *
 * 합집합인 이유: `locales` 가 생기기 전에 저장된 폼에는 목록이 없는데 번역은 들어 있을 수
 * 있다(로케일 맵은 처음부터 있었다). 그때 탭이 안 뜨면 이미 적어 둔 번역이 화면에서
 * 사라진 것처럼 보이고, 운영자는 그 글을 다시 찾을 방법이 없다.
 */
export function editableFormLocales(config: CollectFormConfig): string[] {
  const base = config.defaultLocale || DEFAULT_LOCALE;
  const out = [base];
  for (const l of [...config.locales, ...collectFormLocales(config)]) {
    if (l && l !== base && !out.includes(l)) out.push(l);
  }
  return out;
}

/**
 * 이 폼에 **실제로 번역이 들어 있는** 언어들. 기본 언어가 항상 맨 앞이다.
 *
 * 왜 "설정된 언어 목록" 컬럼을 따로 안 두나: 그 목록과 실제 번역이 어긋나는 순간이
 * 반드시 온다(언어를 추가했다가 한 글자도 안 적고 떠난 경우, 마지막 번역을 지운 경우).
 * 그때 화면은 "영어로 바꿨는데 아무것도 안 바뀐다" 가 되고, 원인이 안 보인다.
 * 저장된 글에서 **되읽는** 쪽은 어긋날 수가 없다.
 *
 * 훑는 범위는 방문자가 **보는 글** 전부다 — 항목(라벨·플레이스홀더·선택지), 유형 분기 안의
 * 항목, 안내 블록, 동의 문구, 제출 버튼, 행사 개요. 확인 메일 문구는 뺀다: 메일은 화면이
 * 아니라서 언어 전환의 근거가 되면 "메일만 번역했는데 폼 언어가 생겼다" 가 된다.
 */
export function collectFormLocales(config: CollectFormConfig): string[] {
  const seen = new Set<string>();
  const add = (v: Localized | undefined) => {
    if (!v) return;
    for (const k of Object.keys(v)) if (v[k]) seen.add(k);
  };
  const addField = (f: CollectField) => {
    add(f.label);
    add(f.placeholder);
    for (const o of f.options) add(o);
  };

  for (const f of config.fields) addField(f);
  for (const g of config.branch.groups) for (const f of g.fields) addField(f);
  for (const n of config.notices) {
    add(n.title);
    add(n.body);
  }
  for (const c of [config.consent.privacy, config.consent.marketing, config.consent.thirdParty]) {
    add(c.label);
    add(c.body);
  }
  add(config.submitLabel);
  add(config.eventInfo.venue);
  for (const r of config.eventInfo.extraRows) {
    add(r.label);
    add(r.value);
  }

  const base = config.defaultLocale || DEFAULT_LOCALE;
  seen.delete(base);
  return [base, ...[...seen].sort()];
}

// ── 항목 ──────────────────────────────────────────────────────────────
/** 공용 유형에 사전등록 빌더에서만 지원하는 유형을 더한다. */
export type CollectFieldType = WebinarFieldType | "radio" | "residence" | "education_interest";

const FIELD_TYPES: readonly CollectFieldType[] = [...WEBINAR_FIELD_TYPES, "radio", "residence", "education_interest"];

export interface CollectField {
  id: string;
  /** 저장 키. CollectRecord.data 의 키가 된다 — 한 번 정하면 바꾸지 않는다(기존 레코드와 어긋난다). */
  key: string;
  label: Localized;
  type: CollectFieldType;
  placeholder: Localized;
  required: boolean;
  enabled: boolean;
  /** 프로젝트 대시보드에서 이 항목의 응답 분포 차트를 보여줄지. 기본값은 true. */
  showInDashboard?: boolean;
  /** select·radio·multiple 의 선택지. 빈 문자열은 걸러진다(빈 선택지 방지). */
  options: Localized[];
  /** multiple 전용 — 최대 선택 개수. 옵션 수 이상이면 무제한과 같아 저장하지 않는다. */
  maxSelect?: number;
  /** select·multiple 전용 — '기타(직접입력)'. 켜면 저장 값이 선택지 밖 자유 문장이 된다. */
  allowOther?: boolean;
  /**
   * 티켓 화면(`/t/{regNo}`)·완료 화면·QR 카드에도 이 항목의 답을 보여준다. 기본 꺼짐 —
   * 두 화면은 "다른 문항 답변은 절대 넣지 않는다"는 최소 노출 원칙(§10.2)이 있어서,
   * 노출은 운영자가 항목별로 명시적으로 켠 것만 예외로 둔다(예: 동반 인원 수 — 현장에서
   * 인원을 확인해야 하는 값). 선택지·연락처처럼 이미 최소 노출 규칙에 걸려 있는 값을
   * 굳이 다시 켜도 위험하지 않다 — 운영자 책임하에 켠 값이라 그대로 보여준다.
   */
  showOnTicket?: boolean;
}

/**
 * 유형 분기 — **폼당 하나**(설계 §16).
 *
 * 분기 기준은 별도 항목이 아니라 **일반 항목 중 하나**(보통 select·radio)다. 그 항목에서 값을 고르면
 * 해당 그룹의 문항이 **그 항목 바로 아래**에 삽입된다(§4). 유형을 바꾸면 이전 그룹 문항은
 * 사라지되 공통 입력값은 남는다 — 그 동작은 렌더러 몫이고 여기서는 정의만 든다.
 */
export interface CollectBranch {
  enabled: boolean;
  /** 기준이 되는 항목의 key. 비었거나 없는 key 면 분기가 꺼진 것으로 읽는다. */
  fieldKey: string;
  groups: Array<{ value: string; fields: CollectField[] }>;
}

/**
 * 저장된 응답값으로 기본 참가자 유형 배지의 문구를 바꾸는 규칙.
 * 특정 행사나 "Ambassador" 같은 단어를 코드에 넣지 않고 폼마다 운영자가 정의한다.
 */
export interface CollectBadgeRule {
  id: string;
  fieldKey: string;
  operator: "equals" | "contains";
  value: string;
  label: string;
  /** 비우면 배지 이름에서 안정적으로 자동 배정한다. */
  backgroundColor?: string;
}

// ── 행사 개요 ─────────────────────────────────────────────────────────
/**
 * 표시용이 아니라 **동작하는 데이터**(설계 §5.1). 개최 기간은 현장 체크인의 일자 판정에 쓰이고,
 * 사전등록 기간은 **폼을 자동으로 열고 닫는다.** 그래서 개요를 한 곳에 두고 폼·완료·티켓·이메일이
 * 같은 소스를 렌더한다 — 페이지마다 복사돼 있으면 날짜가 바뀔 때 또 여러 곳을 고친다.
 */
export interface CollectEventInfo {
  enabled: boolean;
  /** ["2026-10-22", "2026-10-23"] — 현장 체크인의 일자 판정 키. */
  eventDates: string[];
  openingHours: Array<{ date: string; open: string; close: string; lastEntrance: string }>;
  venue: Localized;
  /** ISO. null 이면 그 방향으로 제한 없음(열려 있음). */
  registrationWindow: { opensAt: string | null; closesAt: string | null };
  extraRows: Array<{ label: Localized; value: Localized }>;
}

/**
 * 등록 운영 일정 — 사전등록 기간과 현장등록(행사일별 운영 시간)을 **시각으로 자동 전환**한다(2026-10-28).
 *
 * 왜: LA 2026 은 사전등록을 행사 전날 14:00(PT)에 닫고, 행사 사흘 동안 08:00~17:00 에만 현장등록을 열었다.
 * 매번 사람이 폼을 손으로 열고 닫다 보니 둘째 날은 1시간 늦게 열렸다. 일정을 적어 두면 서버·공개 폼이
 * 같은 판정으로 열고 닫는다. 현장등록도 같은 온라인 폼이다 — 구분은 시각뿐이고, 새 등록에는 entryChannel
 * ("online" | "onsite")로 남는다.
 *
 * 시각은 **행사 현지 벽시계**("2026-10-21T14:00")로 저장하고 timezone 으로 해석한다 — 서울에서 입력해도
 * LA 시간 그대로 적으면 된다. enabled 면 eventInfo.registrationWindow 대신 이 일정이 쓰인다.
 * statusOverride(수동 고정)는 여전히 이긴다.
 */
export interface RegistrationSchedule {
  enabled: boolean;
  /** IANA 시간대 — 현장 체크인 시간대와 같은 목록 */
  timezone: string;
  /** 사전등록 시작(현지). null = 이미 열려 있음 */
  preOpensAt: string | null;
  /** 사전등록 마감(현지). null = 첫 현장등록 시작까지 */
  preClosesAt: string | null;
  /** 현장등록 — 날짜별 운영 시간(현지 "HH:mm") */
  onsite: Array<{ date: string; open: string; close: string }>;
  /** 사전등록 마감 뒤·현장등록 시작 전(또는 행사일 사이)에 보이는 안내. {next} = 다음 현장등록 시작 시각 */
  betweenTitle: Localized;
  betweenBody: Localized;
  /** 모든 등록이 끝난 뒤(다음 현장등록 없음)·수동 마감에 보이는 안내. 비우면 기본 문구 */
  closedTitle: Localized;
  closedBody: Localized;
}

// ── 안내 블록 ─────────────────────────────────────────────────────────
export type NoticePlacement = "top" | "above-consent" | "bottom" | "completion" | "email";
export type NoticeMode = "notice" | "checkbox-optional" | "checkbox-required";

const NOTICE_PLACEMENTS: readonly NoticePlacement[] = ["top", "above-consent", "bottom", "completion", "email"];
const NOTICE_MODES: readonly NoticeMode[] = ["notice", "checkbox-optional", "checkbox-required"];

/**
 * 초상권 안내 등. **mode 만 바꾸면 안내 → 동의로 승격**되게 설계했다 —
 * LA(미국)는 고지 + 사후 삭제 대응이 통상이지만, 파리는 droit à l'image 때문에 사전 동의가
 * 필요하다는 것이 통설이라 전시마다 갈린다(설계 §5.3). 코드를 고치지 않고 설정으로 넘긴다.
 */
export interface CollectNotice {
  id: string;
  enabled: boolean;
  placement: NoticePlacement;
  title: Localized;
  /** 줄바꿈을 보존해 표시한다(AGENTS.md). */
  body: Localized;
  /** 본문을 일반 텍스트 또는 안전하게 제한된 HTML로 표시한다. */
  bodyFormat: "text" | "html";
  mode: NoticeMode;
  /** 길면 접고 "자세히". */
  collapsible: boolean;
}

// ── 검증·동의·완료·등록 확인 ──────────────────────────────────────────
export interface CollectValidation {
  /** 연락처 기본 국가(ISO 3166-1 alpha-2). LA 파일럿은 "US". */
  defaultCountry: string;
  /** 이메일 중복이면 등록을 막는다. 지금은 block 만 쓴다 — allow 는 유료 전시에서 재검토. */
  onDuplicate: "block" | "allow";
}

export interface CollectConsentItem {
  enabled: boolean;
  /** 제3자 제공 동의의 제출 필수 여부. */
  required?: boolean;
  label: Localized;
  /** "자세히" 팝업 본문. 줄바꿈 보존. */
  body: Localized;
  /** 본문을 일반 텍스트 또는 안전하게 제한된 HTML로 표시한다. */
  bodyFormat: "text" | "link";
  linkUrl: string;
  /**
   * 기본 체크. **기본값 false 다**(설계 §7).
   * 필수 동의는 어차피 체크해야 제출되므로 사전 체크의 실익이 없고, GDPR 관할(파리)에서는
   * 사전 체크가 유효한 동의로 인정되지 않는다. 빌더에서 켜면 경고를 띄운다.
   */
  defaultChecked: boolean;
}

export interface CollectCompletion {
  /**
   * 플레이스홀더 `{type}` `{regNo}` `{rid}` `{lang}`.
   * **비우면 이동하지 않고** 폼 자리에 완료 카드(QR 포함)를 그린다 — 이메일 연동 전에는
   * 이 화면이 등록자가 QR 을 받는 첫 경로다(설계 §2·§8).
   */
  redirectUrlTemplate: string;
  /** 완료 화면에 QR·등록번호를 보여준다. */
  showQr: boolean;
}

/**
 * 거절 안내 — 승인 대기 건을 되돌려보낼 때.
 *
 * 바이어로 신청했지만 자격이 안 맞는 사람을 **일반으로 다시 받기** 위한 길이다. 그래서
 * 핵심은 "거절했다" 가 아니라 **다시 등록할 주소**다. 주소가 언어별로 다르므로 로케일 맵이다
 * (국문 www…/pre-registration, 영문 en…/pre-registration).
 *
 * 거절 사유는 여기 두지 않는다 — 건마다 다르고, 운영자가 거절하는 그 자리에서 쓴다.
 */
export interface CollectRejection {
  /** 다시 등록할 주소. 비면 메일에 버튼이 안 나가고 사유만 간다. */
  registerUrl: Localized;
  /** 버튼 문구. 비우면 사전 기본값. */
  buttonLabel: Localized;
}

export const COLLECT_EMAIL_TIMINGS = ["disabled", "immediate", "approval"] as const;
export type CollectEmailTiming = (typeof COLLECT_EMAIL_TIMINGS)[number];
export type CollectEmailTypeTiming = { value: string; timing: CollectEmailTiming };

export type CollectEmailDelivery = {
  enabled: boolean;
  approval: "off" | "all" | "types";
  approvalTypes: string[];
  timingByType?: CollectEmailTypeTiming[];
  sender: string;
};

/** 거래성 확인 메일. 발송 권한은 서버에서 검증한다. */
export interface CollectConfirmationEmail extends CollectEmailDelivery {
  subject: Localized;
  heading: Localized;
  /** 줄바꿈을 보존해 본문 첫머리에 표시한다. */
  body: Localized;
  buttonLabel: Localized;
  /** 비우면 답장 주소를 지정하지 않는다. 발신 주소와 별개다. */
  replyTo: string;
  showQr: boolean;
  /**
   * QR 위 강조 박스 문구. 비우면 기본("Show this QR code at the registration desk" / "to check in and enter
   * the event."). 행사마다 QR 을 보여 줄 곳이 다르다 — 예: 메인 스테이지 프로그램은 입구가 아니라 무대 앞
   * 접수대에서 한 번 더 확인한다(2026-10 원데이클래스).
   */
  calloutTitle: Localized;
  calloutBody: Localized;
  includeEventInfo: boolean;
  /** 메일 하단 팔로우 링크 — 비우면 그 항목을 아예 그리지 않는다. */
  instagramUrl: string;
  tiktokUrl: string;
}

/**
 * 등록 확인(Find My QR) — 설계 §10.
 * 무료 전시는 `or`(둘 중 하나만 맞아도 열림)가 합리적이다. 티켓에 금전 가치가 없어 남의 티켓을
 * 얻을 동기가 약한 반면 조회 편의가 문의 응대를 크게 줄인다. **유료로 전환하면 `and`** 로 올린다 —
 * 설정만 바꾸면 되고 코드 수정이 없다.
 */
export interface CollectLookup {
  enabled: boolean;
  fields: Array<"email" | "phone">;
  logic: "or" | "and";
  showQr: boolean;
}

/**
 * 법률 문구 생성기(§legal-templates)가 쓰는 "빈칸" — 국가·현장 촬영 여부·제3자 제공 대상 등
 * 소스마다 다시 채워야 하는 값만 둔다. eventDates·venue 는 `eventInfo`에 이미 있어 여기서
 * 중복으로 받지 않는다(생성기 호출부가 두 곳을 합쳐 넘긴다).
 */
export interface CollectEventLegal {
  country: Country;
  /**
   * 행사명. 법률 문서와 **폼 제목**이 같이 쓴다 — 비면 생성기가 소스 이름으로 대신 채운다(호출부 책임).
   *
   * 로케일 맵인 이유: 영문 페이지 제목이 "2027 대한민국 교육박람회 Buyer" 처럼 반쪽만 번역돼
   * 나왔다(2026-12-04). 유형 이름은 번역 표에 있는데 행사명만 단일 문자열이라 기본 언어 값이
   * 그대로 샜다. 번역 표(§collect-form-i18n)에 올려 한 곳에서 채우게 한다.
   */
  eventName: Localized;
  onSitePhotography: boolean;
  thirdParties: ThirdParty[];
  dataRetentionNote: string;
  effectiveDate: string;
  /** 성인 전용 행사 여부 — 끄면(기본) 미성년자 참가를 전제로 한 법정대리인 동의 문단이 들어간다. */
  adultsOnly: boolean;
}

/**
 * 폼 색상 — 파트너 사이트(아임웹 등)의 브랜드 톤에 맞추는 용도. 비워 두면 CSS 기본값을
 * 그대로 쓴다(collect-form/css.ts 의 --msf-accent 등). 대회 시스템의 CompetitionTheme 와
 * 같은 개념이지만 CollectSource 는 항목이 여기 셋뿐이라 로고·모서리 반경은 아직 안 둔다 —
 * 필요해지면 그때 늘린다.
 */
export interface CollectTheme {
  accentColor: string;
  textColor: string;
  surfaceColor: string;
}

export interface CollectFormConfig {
  builderVariant: "international" | "domestic";
  registrationPrefix: string;
  fields: CollectField[];
  branch: CollectBranch;
  badgeRules: CollectBadgeRule[];
  eventInfo: CollectEventInfo;
  groupRegistration: { enabled: boolean; minimum: number };
  /** 사전등록·현장등록 자동 전환 일정. 꺼져 있으면 eventInfo.registrationWindow 로 판정(예전 그대로). */
  schedule: RegistrationSchedule;
  notices: CollectNotice[];
  validation: CollectValidation;
  consent: { privacy: CollectConsentItem; marketing: CollectConsentItem; thirdParty: CollectConsentItem };
  completion: CollectCompletion;
  confirmationEmail: CollectConfirmationEmail;
  /** 승인 대기 건을 **거절**할 때 쓰는 설정. 승인을 안 쓰는 폼에서는 의미가 없다. */
  rejection: CollectRejection;
  lookup: CollectLookup;
  legal: CollectEventLegal;
  theme: CollectTheme;
  /** 제출 버튼 문구. 비면 렌더러 기본 문구. */
  submitLabel: Localized;
  defaultLocale: string;
  /**
   * 운영자가 **열어 둔** 번역 언어(기본 언어 제외).
   *
   * `collectFormLocales` 와 다른 질문에 답한다. 그쪽은 "실제로 번역이 들어 있는 언어"(= 방문자
   * 화면이 바뀌는 근거)이고, 이쪽은 "번역 탭을 띄워 둔 언어"다. 둘을 하나로 묶으면 언어를
   * 추가하고 아직 한 글자도 안 적은 상태가 **저장되지 않아** 새로고침하면 탭이 사라진다.
   */
  locales: string[];
  /**
   * 접수 창 수동 전환. 시각 계산을 이기고 상태를 고정한다 — 마감을 앞당기거나 연장할 일이
   * 실제로 생긴다(웨비나 statusOverride 와 같은 이유). null 이면 시각으로 판정.
   */
  statusOverride: RegistrationStatus | null;
  /**
   * 지인 초대(추천) — 완료 화면의 초대 링크·공개 순위판·혜택 기준. "추천" 탭이 혼자 소유한다
   * (빌더 자동 저장이 낡은 값으로 덮지 않게 mergeFormConfigUpdate 가 지킨다). 기본 꺼짐.
   */
  referral: CollectReferralConfig;
}

// ── 기본값 ────────────────────────────────────────────────────────────
/**
 * 빈 폼으로 시작한다 — **문항을 코드에 넣지 않는다**(설계 §23).
 * 전시마다 빌더에서 직접 채우는 것이 기본이고, 여기 기본 문항을 박으면 다음 전시에서
 * 지우는 일부터 하게 된다. 단 이름·이메일 없이 등록이 성립하지 않으므로 **신규 소스 생성 시**
 * 빌더가 씨앗 항목을 넣어 준다(그건 UI 몫이고 이 정규화의 기본값이 아니다).
 */
export const EMPTY_FORM_CONFIG: CollectFormConfig = {
  builderVariant: "international", registrationPrefix: "90",
  groupRegistration: { enabled: false, minimum: 10 },
  fields: [],
  branch: { enabled: false, fieldKey: "", groups: [] },
  badgeRules: [],
  eventInfo: {
    enabled: false,
    eventDates: [],
    openingHours: [],
    venue: {},
    registrationWindow: { opensAt: null, closesAt: null },
    extraRows: [],
  },
  schedule: { enabled: false, timezone: "Asia/Seoul", preOpensAt: null, preClosesAt: null, onsite: [], betweenTitle: {}, betweenBody: {}, closedTitle: {}, closedBody: {} },
  notices: [],
  validation: { defaultCountry: "US", onDuplicate: "block" },
  consent: {
    privacy: { enabled: true, label: {}, body: {}, bodyFormat: "text", linkUrl: "", defaultChecked: false },
    marketing: { enabled: false, label: {}, body: {}, bodyFormat: "text", linkUrl: "", defaultChecked: false },
    // 마케팅과 같은 이유로 기본 꺼짐 — 모든 행사가 제3자에게 정보를 제공하는 건 아니다.
    thirdParty: { enabled: false, label: {}, body: {}, bodyFormat: "text", linkUrl: "", defaultChecked: false },
  },
  completion: { redirectUrlTemplate: "", showQr: true },
  confirmationEmail: {
    enabled: false, approval: "off", approvalTypes: [], timingByType: [], sender: "",
    subject: {},
    heading: {},
    body: {},
    buttonLabel: {},
    replyTo: "",
    showQr: true,
    calloutTitle: {},
    calloutBody: {},
    includeEventInfo: true,
    instagramUrl: "",
    tiktokUrl: "",
  },
  /* 등록 확인은 **꺼진 채로 시작한다.** 켜면 이메일 하나만 아는 사람에게 남의 QR 티켓을
     보여 주는 화면이라, 운영자가 의식적으로 켜야 한다. 이 파일의 다른 토글도 전부 닫힘이 기본이다
     (eventInfo.enabled, consent.marketing.enabled, branch.enabled). or/showQr 은 켠 뒤의 기본값. */
  rejection: { registerUrl: {}, buttonLabel: {} },
  lookup: { enabled: false, fields: ["email", "phone"], logic: "or", showQr: true },
  legal: { country: "us", eventName: {}, onSitePhotography: false, thirdParties: [], dataRetentionNote: "", effectiveDate: "", adultsOnly: false },
  theme: { accentColor: "", textColor: "", surfaceColor: "" },
  submitLabel: {},
  defaultLocale: DEFAULT_LOCALE,
  locales: [],
  statusOverride: null,
  referral: EMPTY_REFERRAL,
};

/** 로케일 맵의 값마다 http(s) 검사를 건다 — 한 언어에 엉뚱한 값이 들어와도 그 언어만 빈다. */
function localizedUrl(value: unknown, locale: string): Localized {
  const out: Localized = {};
  for (const [key, text] of Object.entries(toLocalized(value, locale))) {
    const url = safeHttpUrl(text);
    if (url) out[key] = url;
  }
  return out;
}

// ── 정규화 ────────────────────────────────────────────────────────────
function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 값 하나를 문자열로. **던지지 않는다.**
 *
 * 맨 `String(v)` 는 JSON 이 `{"toString":1,"valueOf":2}` 처럼 호출 불가능한 원시 변환기를
 * 들고 오면 `TypeError: Cannot convert object to primitive value` 를 던진다. 그러면
 * 정규화는 폼을 통째로 못 그리게 만들고, 검증은 400 으로 거를 요청에 500 을 낸다 —
 * 이 파일 머리말의 "어떤 입력이 와도 던지지 않는다" 가 바로 깨지는 지점이다.
 */
function safeStr(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  try {
    return String(value);
  } catch {
    return "";
  }
}

function normalizeFieldType(value: unknown): CollectFieldType {
  const t = safeStr(value);
  return (FIELD_TYPES as readonly string[]).includes(t) ? (t as CollectFieldType) : "text";
}

/** 선택지 — 빈 값은 버린다. 빈 항목이 남으면 공개 폼에 빈 드롭다운 줄이 생기고 필수 검증이 꼬인다. */
function normalizeOptions(value: unknown, locale: string): Localized[] {
  if (!Array.isArray(value)) return [];
  return value.map((o) => toLocalized(o, locale)).filter((o) => Object.keys(o).length > 0);
}

function normalizeChoiceExtras(raw: Record<string, unknown>, optionCount: number) {
  const out: { maxSelect?: number; allowOther?: boolean } = {};
  // 정수만 받는다 — webinar-config 의 같은 함수(Number.isInteger)와 판정을 맞춘다. 예전엔
  // Number()+Math.floor 라 maxSelect: 2.7 이 한쪽에선 2, 다른 쪽에선 무제한이 됐고,
  // Number(true) === 1 이라 true 하나가 3지선다를 1개 제한으로 바꿔 놓기도 했다.
  const max = typeof raw.maxSelect === "number" ? raw.maxSelect : NaN;
  // 옵션 전체 이상이면 무제한과 같다 — 저장하지 않는다(웨비나 설문과 같은 계약).
  // "기타"도 하나의 선택지로 센다 — 3개 + 기타에서 3개 제한은 의미가 있다.
  const total = optionCount + (raw.allowOther === true ? 1 : 0);
  if (Number.isInteger(max) && max >= 1 && max < total) out.maxSelect = max;
  if (raw.allowOther === true) out.allowOther = true;
  return out;
}

function normalizeField(raw: unknown, index: number, locale: string): CollectField | null {
  const r = obj(raw);
  const key = str(r.key);
  // key 없는 항목은 저장할 자리가 없다 — 그리면 값이 어디에도 안 들어간다.
  if (!key) return null;
  // `notice_` 는 안내 블록 체크박스의 예약 접두다. 운영자가 같은 key 의 항목을 만들면
  // 그 항목에 체크한 것만으로 **법적 필수 동의(초상권 등)가 충족된 것처럼 통과한다.**
  if (key.startsWith(NOTICE_KEY_PREFIX)) return null;
  const options = normalizeOptions(r.options, locale);
  return {
    id: str(r.id) || key || `field_${index}`,
    key,
    label: toLocalized(r.label, locale),
    type: normalizeFieldType(r.type),
    placeholder: toLocalized(r.placeholder, locale),
    required: r.required === true,
    enabled: r.enabled !== false,
    showInDashboard: r.showInDashboard !== false,
    options,
    ...normalizeChoiceExtras(r, options.length),
    // 기존 QR 표시 토글 값은 더 이상 사용하지 않는다.
    showOnTicket: false,
  };
}

function normalizeFields(raw: unknown, locale: string): CollectField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CollectField[] = [];
  raw.forEach((item, i) => {
    const f = normalizeField(item, i, locale);
    // 중복 key 는 뒤엣것을 버린다 — 같은 키가 둘이면 저장 값이 서로를 덮어쓴다.
    if (!f || seen.has(f.key)) return;
    seen.add(f.key);
    out.push(f);
  });
  return out;
}

function normalizeNotice(raw: unknown, index: number, locale: string): CollectNotice {
  const r = obj(raw);
  const placement = str(r.placement) as NoticePlacement;
  const mode = str(r.mode) as NoticeMode;
  return {
    id: str(r.id) || `n${index}`,
    enabled: r.enabled !== false,
    placement: NOTICE_PLACEMENTS.includes(placement) ? placement : "top",
    title: toLocalized(r.title, locale),
    body: toLocalized(r.body, locale),
    bodyFormat: r.bodyFormat === "html" ? "html" : "text",
    mode: NOTICE_MODES.includes(mode) ? mode : "notice",
    collapsible: r.collapsible === true,
  };
}

function normalizeConsentItem(raw: unknown, locale: string, fallback: CollectConsentItem): CollectConsentItem {
  const r = obj(raw);
  return {
    enabled: r.enabled === undefined ? fallback.enabled : r.enabled !== false,
    ...(r.required === true ? { required: true } : {}),
    label: toLocalized(r.label, locale),
    body: toLocalized(r.body, locale),
    bodyFormat: r.bodyFormat === "link" ? "link" : "text",
    linkUrl: str(r.linkUrl),
    // 명시적으로 true 일 때만 사전 체크한다 — 기본은 항상 미체크(설계 §7).
    defaultChecked: r.required !== true && r.defaultChecked === true,
  };
}

/**
 * ISO 문자열만 통과시킨다. 못 읽는 값은 null(= 그 방향 제한 없음)로 떨어뜨린다.
 *
 * **오프셋이 없는 값은 거부한다.** `Date.parse("2026-09-01T18:00")` 은 실행 환경의 로컬
 * 시간대로 해석된다 — 이 모듈은 서버(UTC)와 브라우저(KST)에서 **둘 다** 돌기 때문에 같은
 * 저장값이 9시간 어긋난 순간으로 풀린다. 그러면 접수 창이 한쪽에선 열려 보이고 다른 쪽에선
 * 마감이라 제출이 거부된다. `datetime-local` 입력이 바로 이 오프셋 없는 모양을 낸다.
 *
 * 느슨한 값("2026", "Dec 5")도 막는다 — Date.parse 는 그것들도 그럴싸한 시각으로 만들어
 * 오타 하나가 진짜 접수 창이 돼 버린다(의도는 null = 제한 없음이다).
 */
/** 숫자 항목(type: "number") 검증 — 자릿수만, 부호·소수점 없음(런타임이 타이핑 시점에 이미 걸러낸다). */
const NUMERIC_ONLY = /^[0-9]+$/;

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
/** datetime-local 이 내는 모양 — 오프셋이 없다. */
const NAIVE_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function isoOrNull(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  if (ISO_WITH_OFFSET.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  /**
   * 오프셋이 없으면 **UTC 로 읽는다.**
   *
   * 두 가지를 동시에 피해야 한다. `Date.parse` 에 그냥 넘기면 실행 환경의 로컬 시간대로
   * 해석돼 서버(UTC)와 브라우저(KST)가 9시간 갈린다. 그렇다고 null(제한 없음)로 떨어뜨리면
   * **운영자가 입력한 마감이 조용히 "무제한"이 된다** — 화면엔 마감일이 그대로 보이는데
   * 폼은 계속 등록을 받는, 더 나쁜 실패다.
   * 이 저장소는 이미 "naive timestamp 는 UTC" 규약을 웨비나 일정에서 쓰고 있으므로 그걸 따른다.
   */
  if (NAIVE_DATETIME.test(s)) {
    const t = Date.parse(`${s.length === 16 ? `${s}:00` : s}Z`);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  // 그 외("2026", "Dec 5")는 거부한다 — Date.parse 가 그럴싸한 시각을 만들어 오타 하나가
  // 진짜 접수 창이 돼 버린다.
  return null;
}

/**
 * 저장된 formConfig 를 화면·검증이 믿고 쓸 수 있는 모양으로 만든다.
 * **어떤 입력이 와도 던지지 않는다** — 임베드 런타임에서 예외가 나면 폼이 통째로 안 그려진다.
 */
export function normalizeCollectForm(raw: unknown): CollectFormConfig {
  const c = obj(raw);
  const locale = str(c.defaultLocale) || DEFAULT_LOCALE;

  const branchRaw = obj(c.branch);
  const branchGroups = Array.isArray(branchRaw.groups) ? branchRaw.groups : [];
  const fields = normalizeFields(c.fields, locale);
  const fieldKey = str(branchRaw.fieldKey);
  const badgeRulesRaw = Array.isArray(c.badgeRules) ? c.badgeRules : [];

  const eventRaw = obj(c.eventInfo);
  const windowRaw = obj(eventRaw.registrationWindow);
  const validationRaw = obj(c.validation);
  const consentRaw = obj(c.consent);
  const completionRaw = obj(c.completion);
  const confirmationEmailRaw = obj(c.confirmationEmail);
  const lookupRaw = obj(c.lookup);
  const legalRaw = obj(c.legal);
  const thirdPartiesRaw = Array.isArray(legalRaw.thirdParties) ? legalRaw.thirdParties : [];
  const themeRaw = obj(c.theme);
  const hexOrEmpty = (value: unknown) => (/^#[0-9a-fA-F]{6}$/.test(str(value)) ? str(value) : "");

  // 기본값은 **복사해서** 준다. 모듈 상수 배열을 그대로 돌려주면 호출부가 push/splice 하는
  // 순간(조회 항목 토글이 딱 그 모양이다) 상수 자체가 오염돼, 웜 람다에서 뒤이어 정규화되는
  // 다른 워크스페이스의 소스까지 바뀐 기본값을 물려받는다.
  const lookupFields = Array.isArray(lookupRaw.fields)
    ? (lookupRaw.fields.map(safeStr).filter((f) => f === "email" || f === "phone") as Array<"email" | "phone">)
    : [...EMPTY_FORM_CONFIG.lookup.fields];

  const override = str(c.statusOverride);
  const scheduleRaw = obj(c.schedule);
  const groupRaw = obj(c.groupRegistration);
  const localDateTime = (v: unknown) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(v)) ? str(v) : null);
  const hhmm = (v: unknown) => (/^\d{2}:\d{2}$/.test(str(v)) ? str(v) : "");

  return {
    builderVariant: c.builderVariant === "domestic" ? "domestic" : "international",
    groupRegistration: {
      enabled: groupRaw.enabled === true,
      minimum: typeof groupRaw.minimum === "number" && Number.isInteger(groupRaw.minimum)
        ? Math.min(100, Math.max(2, groupRaw.minimum))
        : EMPTY_FORM_CONFIG.groupRegistration.minimum,
    },
    registrationPrefix: /^[0-9]{2}$/.test(str(c.registrationPrefix)) ? str(c.registrationPrefix) : "90",
    fields,
    branch: {
      // 기준 항목이 실제로 존재할 때만 분기를 켠다 — 항목을 지웠는데 분기가 남으면
      // 렌더러가 없는 key 를 기다리며 유형 문항을 영영 안 그린다.
      // 기준 항목이 **켜져 있을 때만** 분기를 켠다. 지우는 것뿐 아니라 "표시" 를 끄는 것도
      // 한 번의 토글이고, 끈 채로 분기가 살아 있으면 visibleFields 가 기준 항목을 못 찾아
      // 그룹을 맨 뒤에 붙이고(§4 위반) 어떤 제출도 통과하지 못한다.
      enabled: branchRaw.enabled === true && fields.some((f) => f.key === fieldKey && f.enabled),
      fieldKey,
      groups: branchGroups.map((g) => {
        const gr = obj(g);
        return { value: str(gr.value), fields: normalizeFields(gr.fields, locale) };
      }).filter((g) => g.value !== ""),
    },
    badgeRules: badgeRulesRaw.map((rule, index) => {
      const r = obj(rule);
      return {
        id: str(r.id) || `badge-rule-${index + 1}`,
        fieldKey: str(r.fieldKey),
        operator: r.operator === "equals" ? "equals" as const : "contains" as const,
        value: str(r.value).slice(0, 300),
        label: str(r.label).slice(0, 80),
        backgroundColor: /^#[0-9a-fA-F]{6}$/.test(str(r.backgroundColor)) ? str(r.backgroundColor) : "",
      };
    }).filter((rule) => rule.fieldKey && rule.value && rule.label).slice(0, 30),
    eventInfo: {
      enabled: eventRaw.enabled === true,
      eventDates: Array.isArray(eventRaw.eventDates) ? eventRaw.eventDates.map(safeStr).map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [],
      openingHours: Array.isArray(eventRaw.openingHours)
        ? eventRaw.openingHours.map((h) => {
            const hr = obj(h);
            return { date: str(hr.date), open: str(hr.open), close: str(hr.close), lastEntrance: str(hr.lastEntrance) };
          }).filter((h) => h.date !== "")
        : [],
      venue: toLocalized(eventRaw.venue, locale),
      registrationWindow: { opensAt: isoOrNull(windowRaw.opensAt), closesAt: isoOrNull(windowRaw.closesAt) },
      extraRows: Array.isArray(eventRaw.extraRows)
        ? eventRaw.extraRows.map((r) => {
            const rr = obj(r);
            return { label: toLocalized(rr.label, locale), value: toLocalized(rr.value, locale) };
          })
        : [],
    },
    schedule: {
      enabled: scheduleRaw.enabled === true,
      timezone: isScheduleTimezone(scheduleRaw.timezone) ? str(scheduleRaw.timezone) : "Asia/Seoul",
      preOpensAt: localDateTime(scheduleRaw.preOpensAt),
      preClosesAt: localDateTime(scheduleRaw.preClosesAt),
      onsite: Array.isArray(scheduleRaw.onsite)
        ? scheduleRaw.onsite
            .map((row) => { const r = obj(row); return { date: str(r.date), open: hhmm(r.open), close: hhmm(r.close) }; })
            .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.open && r.close)
        : [],
      betweenTitle: toLocalized(scheduleRaw.betweenTitle, locale),
      betweenBody: toLocalized(scheduleRaw.betweenBody, locale),
      closedTitle: toLocalized(scheduleRaw.closedTitle, locale),
      closedBody: toLocalized(scheduleRaw.closedBody, locale),
    },
    // id 가 겹치면 뒤엣것을 버린다 — 같은 값 키(notice_x)를 두 블록이 나눠 쓰면 하나만 체크해도
    // 둘 다 충족되거나, 한 컨트롤에 오류가 두 번 붙는다(항목 key 중복을 거르는 이유와 같다).
    notices: Array.isArray(c.notices)
      ? c.notices.map((n, i) => normalizeNotice(n, i, locale))
          .filter((n, i, all) => all.findIndex((o) => o.id === n.id) === i)
      : [],
    validation: {
      // 대문자 2글자만 국가 코드로 인정한다 — 소문자·전체 이름이 들어오면 기본값으로.
      // 여기선 모양만 본다. **실재하는 코드인지**(UK 는 없다 — 영국은 GB)는 국가 목록이 필요해
      // collect-phone.isSupportedCountry 가 맡고, 빌더가 입력 시점에 거른다 —
      // 이 모듈은 임베드 번들에 들어가므로 국가 메타데이터를 들이지 않는다.
      defaultCountry: /^[A-Za-z]{2}$/.test(str(validationRaw.defaultCountry))
        ? str(validationRaw.defaultCountry).toUpperCase()
        : EMPTY_FORM_CONFIG.validation.defaultCountry,
      onDuplicate: validationRaw.onDuplicate === "allow" ? "allow" : "block",
    },
    consent: {
      privacy: normalizeConsentItem(consentRaw.privacy, locale, EMPTY_FORM_CONFIG.consent.privacy),
      marketing: normalizeConsentItem(consentRaw.marketing, locale, EMPTY_FORM_CONFIG.consent.marketing),
      thirdParty: normalizeConsentItem(consentRaw.thirdParty, locale, EMPTY_FORM_CONFIG.consent.thirdParty),
    },
    completion: {
      // 공개 완료 화면이 이 값으로 이동한다 — 저장소의 단일 URL 관문을 그대로 쓴다.
      // 맨 trim 만 하면 javascript:/data: 가 살아남아 시청자 화면에 심어진다. 비면 "이동 안 함"
      // 이라 안전한 쪽으로 닫힌다. {regNo} 같은 자리표시자는 경로·쿼리 문자로 문제없이 파싱된다.
      redirectUrlTemplate: safeHttpUrl(str(completionRaw.redirectUrlTemplate)),
      showQr: completionRaw.showQr !== false,
    },
    confirmationEmail: {
      enabled: confirmationEmailRaw.enabled === true,
      approval: confirmationEmailRaw.approval === "all" || confirmationEmailRaw.approval === "types" ? confirmationEmailRaw.approval : "off",
      approvalTypes: Array.isArray(confirmationEmailRaw.approvalTypes)
        ? [...new Set(confirmationEmailRaw.approvalTypes.map(str).map((value) => value.trim()).filter(Boolean))].slice(0, 100) : [],
      timingByType: Array.isArray(confirmationEmailRaw.timingByType)
        ? confirmationEmailRaw.timingByType.slice(0, 100).flatMap((entry): CollectEmailTypeTiming[] => {
            const item = obj(entry);
            const value = str(item.value).trim();
            const timing = item.timing;
            return value && (timing === "disabled" || timing === "immediate" || timing === "approval") ? [{ value, timing }] : [];
          }) : [],
      sender: str(confirmationEmailRaw.sender).trim().toLowerCase(),
      subject: toLocalized(confirmationEmailRaw.subject, locale),
      heading: toLocalized(confirmationEmailRaw.heading, locale),
      body: toLocalized(confirmationEmailRaw.body, locale),
      buttonLabel: toLocalized(confirmationEmailRaw.buttonLabel, locale),
      replyTo: str(confirmationEmailRaw.replyTo),
      showQr: confirmationEmailRaw.showQr !== false,
      calloutTitle: toLocalized(confirmationEmailRaw.calloutTitle, locale),
      calloutBody: toLocalized(confirmationEmailRaw.calloutBody, locale),
      includeEventInfo: confirmationEmailRaw.includeEventInfo !== false,
      instagramUrl: safeHttpUrl(confirmationEmailRaw.instagramUrl),
      tiktokUrl: safeHttpUrl(confirmationEmailRaw.tiktokUrl),
    },
    rejection: {
      registerUrl: localizedUrl(obj(c.rejection).registerUrl, locale),
      buttonLabel: toLocalized(obj(c.rejection).buttonLabel, locale),
    },
    lookup: {
      enabled: lookupRaw.enabled === true,
      // 조회 항목이 하나도 없으면 열 수 없는 화면이 된다 — 기본으로 되돌린다.
      fields: lookupFields.length ? [...new Set(lookupFields)] : [...EMPTY_FORM_CONFIG.lookup.fields],
      logic: lookupRaw.logic === "and" ? "and" : "or",
      showQr: lookupRaw.showQr !== false,
    },
    legal: {
      country: isLegalCountry(legalRaw.country) ? legalRaw.country : EMPTY_FORM_CONFIG.legal.country,
      eventName: toLocalized(legalRaw.eventName, locale),
      onSitePhotography: legalRaw.onSitePhotography === true,
      thirdParties: thirdPartiesRaw
        .map((t) => {
          const tr = obj(t);
          return { name: str(tr.name), purpose: str(tr.purpose) };
        })
        .filter((t) => t.name !== ""),
      dataRetentionNote: str(legalRaw.dataRetentionNote),
      effectiveDate: str(legalRaw.effectiveDate),
      adultsOnly: legalRaw.adultsOnly === true,
    },
    theme: {
      accentColor: hexOrEmpty(themeRaw.accentColor),
      textColor: hexOrEmpty(themeRaw.textColor),
      surfaceColor: hexOrEmpty(themeRaw.surfaceColor),
    },
    submitLabel: toLocalized(c.submitLabel, locale),
    defaultLocale: locale,
    locales: normalizeExplicitLocales(c.locales, locale),
    statusOverride: REGISTRATION_STATUSES.includes(override as RegistrationStatus)
      ? (override as RegistrationStatus)
      : null,
    referral: normalizeReferral(c.referral, (v) => toLocalized(v, locale)),
  };
}

/**
 * 동의 전문에 남아 있는 조직 토큰({{ORG_ADDRESS}} 등, §legal-templates/tokens)을 지금 워크스페이스
 * 값으로 채운다. 공개 화면에 config 를 내보내기 **직전**(임베드 로더·미리보기 페이지)에 불러야
 * 방문자가 항상 최신 회사 정보를 본다 — 저장 시점에 풀어 버리면 나중에 주소가 바뀌어도
 * 이미 저장된 문서는 옛 값에 묶인다.
 */
export function resolveCollectFormConfigOrgTokens(
  config: CollectFormConfig,
  org: OrgProfile,
): CollectFormConfig {
  const locale = config.legal.country === "kr" ? "ko" : "en";
  const resolveLocalized = (value: Localized): Localized =>
    Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveOrgTokens(v, org, locale)]));
  return {
    ...config,
    consent: {
      privacy: { ...config.consent.privacy, body: resolveLocalized(config.consent.privacy.body) },
      marketing: { ...config.consent.marketing, body: resolveLocalized(config.consent.marketing.body) },
      thirdParty: { ...config.consent.thirdParty, body: resolveLocalized(config.consent.thirdParty.body) },
    },
  };
}

// ── 접수 창 ───────────────────────────────────────────────────────────
export type RegistrationStatus = "before" | "open" | "closed";

export const REGISTRATION_STATUSES: readonly RegistrationStatus[] = ["before", "open", "closed"];

/**
 * 지금 등록을 받는가. 웨비나 resolveWebinarStatus 와 같은 구조다 — 시각으로 판정하되
 * **수동 override 가 시각을 이긴다.**
 *
 * `now` 를 인자로 받는 이유: 서버와 클라이언트가 서로 다른 시계를 갖는다. 임베드 런타임은
 * 응답의 serverNow 로 보정한 값을 넣어 호출하고, 서버는 자기 시각을 넣는다. 여기서 new Date()
 * 를 부르면 그 보정이 무의미해진다.
 *
 * **서버에서도 반드시 부른다.** 클라이언트만 막으면 마감 후 API 로 등록이 들어온다(설계 §5.1).
 */
export function resolveRegistrationStatus(
  config: Pick<CollectFormConfig, "eventInfo" | "statusOverride"> & { schedule?: RegistrationSchedule },
  now: Date,
): RegistrationStatus {
  if (config.statusOverride) return config.statusOverride;
  if (config.schedule?.enabled) return resolveRegistrationPhase(config.schedule, now).status;
  const { opensAt, closesAt } = config.eventInfo.registrationWindow;
  const t = now.getTime();
  if (opensAt && t < Date.parse(opensAt)) return "before";
  if (closesAt && t >= Date.parse(closesAt)) return "closed";
  return "open";
}

/** 일정 시간대 — 현장 체크인과 같은 목록(collect-checkin CHECKIN_TIMEZONES)이되, 런타임 번들을 가볍게 두려고 값만 본다. */
const SCHEDULE_TIMEZONES = ["Asia/Seoul", "America/Los_Angeles", "America/New_York", "Europe/Paris", "Europe/London", "Asia/Tokyo", "Asia/Singapore", "Asia/Ho_Chi_Minh"];
export function isScheduleTimezone(v: unknown): boolean {
  return typeof v === "string" && SCHEDULE_TIMEZONES.includes(v);
}

/** 현지 벽시계 "YYYY-MM-DDTHH:mm(:ss)" → UTC ms. 서머타임 경계도 맞춘다(collect-checkin.zonedLocalToUtc 와 같은 식). */
export function scheduleLocalToUtcMs(local: string, timeZone: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!m) return NaN;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return NaN;
  }
  const offsetAt = (t: number) => {
    const p: Record<string, string> = {};
    for (const x of fmt.formatToParts(new Date(t))) p[x.type] = x.value;
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t);
  return t;
}

export type RegistrationPhase = "pre" | "onsite" | null;

/**
 * 일정으로 본 지금 상태.
 *  · 현장등록 창 안 → open / onsite
 *  · 사전등록 시작 전 → before
 *  · 사전등록 기간(마감 전, 마감이 없으면 첫 현장등록 시작 전) → open / pre
 *  · 그 밖 → closed. 앞으로 열릴 현장등록 창이 있으면 nextOpenAt(ISO)을 준다 — "현장등록은 ○○부터" 안내용
 */
export function resolveRegistrationPhase(
  schedule: RegistrationSchedule,
  now: Date,
): { status: RegistrationStatus; phase: RegistrationPhase; nextOpenAt: string | null } {
  const tz = schedule.timezone;
  const t = now.getTime();
  const windows = schedule.onsite
    .map((w) => ({ open: scheduleLocalToUtcMs(`${w.date}T${w.open}`, tz), close: scheduleLocalToUtcMs(`${w.date}T${w.close}`, tz) }))
    .filter((w) => Number.isFinite(w.open) && Number.isFinite(w.close) && w.close > w.open)
    .sort((a, b) => a.open - b.open);
  if (windows.some((w) => t >= w.open && t < w.close)) return { status: "open", phase: "onsite", nextOpenAt: null };

  const preOpen = schedule.preOpensAt ? scheduleLocalToUtcMs(schedule.preOpensAt, tz) : NaN;
  const preClose = schedule.preClosesAt ? scheduleLocalToUtcMs(schedule.preClosesAt, tz) : windows[0]?.open ?? NaN;
  if (Number.isFinite(preOpen) && t < preOpen) return { status: "before", phase: null, nextOpenAt: new Date(preOpen).toISOString() };
  if (!Number.isFinite(preClose) || t < preClose) return { status: "open", phase: "pre", nextOpenAt: null };

  const next = windows.find((w) => w.open > t);
  return { status: "closed", phase: null, nextOpenAt: next ? new Date(next.open).toISOString() : null };
}

/** 새 등록의 entryChannel — 일정이 켜져 있고 현장등록 창 안이면 "onsite", 아니면 "online"(예전 그대로). */
/**
 * 기본 정보에서 소유하는 등록 시간·폼 언어·메일 발송 설정은 전용 PATCH 키로만 바꾼다.
 * 폼 빌더가 처음 읽은 formConfig를 나중에 보내도 기본 정보에서 바꾼 값을 유지한다.
 */
export function mergeFormConfigUpdate(currentRaw: unknown, formConfig: unknown, schedule: unknown, locale?: unknown, referral?: unknown, delivery?: CollectEmailDelivery): CollectFormConfig | undefined {
  if (formConfig === undefined && schedule === undefined && locale === undefined && referral === undefined && delivery === undefined) return undefined;
  const current = normalizeCollectForm(currentRaw);
  const base = formConfig !== undefined ? normalizeCollectForm(formConfig) : current;
  return {
    ...base,
    builderVariant: current.builderVariant,
    registrationPrefix: obj(formConfig).registrationPrefix === undefined ? current.registrationPrefix : base.registrationPrefix,
    schedule: schedule !== undefined ? normalizeCollectForm({ ...base, schedule }).schedule : current.schedule,
    defaultLocale: isFormLocale(locale) ? locale : current.defaultLocale,
    // 추천 설정도 "추천" 탭이 혼자 소유한다 — 빌더가 통째로 보낸 formConfig 의 값은 쓰지 않는다.
    referral: referral !== undefined ? normalizeCollectForm({ ...base, referral }).referral : current.referral,
    confirmationEmail: {
      ...base.confirmationEmail,
      enabled: current.confirmationEmail.enabled,
      approval: current.confirmationEmail.approval, approvalTypes: current.confirmationEmail.approvalTypes,
      timingByType: current.confirmationEmail.timingByType ?? [], sender: current.confirmationEmail.sender, ...delivery,
    },
  };
}

export function entryChannelAt(config: Pick<CollectFormConfig, "schedule">, now: Date): "online" | "onsite" {
  return config.schedule.enabled && resolveRegistrationPhase(config.schedule, now).phase === "onsite" ? "onsite" : "online";
}

// ── 제출 검증 ─────────────────────────────────────────────────────────
/**
 * 안내 블록 체크박스가 values 에 실려 오는 키의 **예약 접두**.
 * 항목 key 가 이걸로 시작하면 정규화에서 버린다(normalizeField) — 겹치면 그 항목에 체크한 것만으로
 * 법적 필수 동의가 충족된 것처럼 통과한다.
 */
export const NOTICE_KEY_PREFIX = "notice_";

/** 안내 블록 체크박스가 values 에 실려 오는 키. 렌더러·검증이 같은 규칙을 쓰게 한 곳에 둔다. */
export function noticeValueKey(noticeId: string): string {
  return `${NOTICE_KEY_PREFIX}${noticeId}`;
}

/**
 * 이 배치의 안내가 **폼 위에 그려지는가.**
 * completion·email 에 놓인 안내는 폼에 컨트롤이 없다 — 그런 블록에 필수 체크를 요구하면
 * 누를 수 없는 동의를 요구하는 셈이라 어떤 제출도 통과하지 못하고, 오류를 붙일 필드도 없다.
 */
function isOnFormPlacement(placement: NoticePlacement): boolean {
  return placement === "top" || placement === "above-consent" || placement === "bottom";
}

export interface SubmissionIssue {
  /** 어느 항목의 문제인가. 폼이 이 key 아래에 인라인으로 붙인다(AGENTS.md). */
  key: string;
  code: "required" | "invalid_email" | "invalid_phone" | "invalid_number" | "invalid_birth_date" | "invalid_name" | "invalid_english_name" | "unknown_key" | "too_many" | "not_an_option" | "duplicate_choice" | "consent_required";
}

/**
 * 분기 기준 항목에서 고른 값으로 그룹을 찾는다.
 *
 * 그룹 매칭은 **어느 로케일의 라벨로 골랐든** 같은 그룹을 찾아야 한다.
 *
 * group.value 는 평문 한 줄인데 선택지는 로케일 맵이다. 그대로 비교하면 한국어로 고른
 * 사람의 값("바이어")이 group.value("Buyer")와 안 맞아 **분기 문항이 통째로 사라진다** —
 * 선택지 검증(not_an_option)은 모든 로케일 라벨을 받아 주므로 제출은 통과하고, 필수 문항이
 * 검증 없이 지나가거나 채워 넣은 답이 unknown_key 로 거부된다(둘 다 조용히 잘못된다).
 * 그래서 고른 값이 속한 선택지를 먼저 찾아 그 **모든 번역**을 후보로 놓고 매칭한다.
 */
function resolveBranchGroup(
  config: CollectFormConfig,
  chosen: string,
): { value: string; fields: CollectField[] } | undefined {
  const trigger = config.fields.find((f) => f.key === config.branch.fieldKey);
  const picked = trigger?.options.find((o) => Object.values(o).includes(chosen));
  const aliases = new Set<string>(picked ? Object.values(picked) : []);
  aliases.add(chosen);
  return config.branch.groups.find((g) => aliases.has(g.value));
}

/** 분기 그룹까지 펼친 "지금 이 응답에 유효한 항목" 목록. */
export function visibleFields(config: CollectFormConfig, values: Record<string, unknown>): CollectField[] {
  const base = config.fields.filter((f) => f.enabled);
  if (!config.branch.enabled) return base;
  const chosen = safeStr(values[config.branch.fieldKey] ?? "");
  const group = resolveBranchGroup(config, chosen);
  if (!group) return base;

  // 기준 항목 **바로 아래**에 끼워 넣는다 — 화면 순서와 검증 순서가 같아야 한다(§4).
  const at = base.findIndex((f) => f.key === config.branch.fieldKey);
  // 공통 항목과 key 가 겹치는 그룹 항목은 버린다. 둘 다 그리면 입력칸 두 개가 같은 저장 키를
  // 물고 서로를 덮어쓰고, 같은 오류가 두 번 표시된다(중복 key 를 거르는 이유와 같다).
  const taken = new Set(base.map((f) => f.key));
  const extra = group.fields.filter((f) => f.enabled && !taken.has(f.key));
  if (at < 0) return [...base, ...extra];
  return [...base.slice(0, at + 1), ...extra, ...base.slice(at + 1)];
}

/**
 * 분기 선택값을 **로케일 무관 canonical 값**(group.value)으로 정규화한다.
 *
 * 분석 이벤트(ms_visitor_type_selected, generate_lead 등)에 로케일 화면 라벨을 그대로 실으면
 * 같은 세그먼트가 언어별로 다른 값("바이어" vs "Buyer")으로 갈라져, GTM 트리거가 언어마다
 * 따로 깨진다(설계 §18). 매칭되는 그룹이 없으면(분기 꺼짐·값 없음) 원본을 그대로 돌려준다 —
 * 이벤트가 최소한 뭔가는 싣게.
 */
export function canonicalBranchValue(config: CollectFormConfig, chosen: string): string {
  if (!config.branch.enabled || !chosen) return chosen;
  return resolveBranchGroup(config, chosen)?.value ?? chosen;
}

/**
 * 저장된 분기 값 → **보는 사람 언어의 라벨**.
 *
 * 레코드에는 기본 언어 라벨("일반 사전등록")이 저장된다. 완료 화면·입장권·확인 메일의
 * 배지가 그 값을 그대로 찍어, 영문으로 등록한 사람도 한국어 배지를 받았다(2026-12-07).
 * 화면의 나머지가 전부 영어인데 배지만 한글이면 그게 제일 먼저 눈에 띈다.
 *
 * 선택지에서 못 찾으면 **저장값을 그대로** 돌려준다 — 운영자가 선택지를 고친 뒤에도
 * 옛 레코드의 배지가 빈칸이 되면 안 된다.
 */
export function branchValueLabel(config: CollectFormConfig, stored: string, locale: string): string {
  if (!config.branch.enabled || !stored) return stored;
  const field = config.fields.find((f) => f.key === config.branch.fieldKey);
  const match = field?.options.find((option) =>
    Object.values(option).some((text) => text.trim() === stored.trim()),
  );
  return match ? localize(match, locale) || stored : stored;
}

export const COLLECT_AWAITING_APPROVAL = "awaiting_approval";
/** 운영자가 되돌려보낸 건 — 기록은 남고 이메일만 풀려 재등록이 열린다. */
export const COLLECT_REJECTED = "rejected";

function collectEmailOptionValue(config: CollectFormConfig, option: Localized) {
  return canonicalBranchValue(config, localize(option, DEFAULT_LOCALE));
}

export function collectEmailTypes(config: CollectFormConfig) {
  if (!config.branch.enabled) return [];
  const field = config.fields.find((item) => item.enabled && item.key === config.branch.fieldKey);
  const options = new Map<string, string>();
  for (const option of field?.options ?? []) {
    const value = collectEmailOptionValue(config, option);
    if (value) options.set(value, localize(option, config.defaultLocale));
  }
  return [...options].map(([value, label]) => ({ value, label }));
}

export function collectEmailTiming(config: CollectFormConfig, data: Record<string, unknown>): CollectEmailTiming {
  const { enabled, approval, approvalTypes, timingByType } = config.confirmationEmail;
  const chosen = data[config.branch.fieldKey];
  if (timingByType?.length) {
    const field = config.branch.enabled && config.fields.find((item) => item.enabled && item.key === config.branch.fieldKey);
    const option = field && typeof chosen === "string" && field.options.find((item) => Object.values(item).includes(chosen));
    const match = option && timingByType.find((item) => item.value === collectEmailOptionValue(config, option));
    // A missing or newly added choice can wait for review, but cannot opt into mail automatically.
    return match ? match.timing : timingByType.some(({ timing }) => timing === "approval") ? "approval" : "disabled";
  }
  if (!enabled) return "disabled";
  if (approval === "off") return "immediate";
  if (approval === "all" || !config.branch.enabled || !approvalTypes.length ||
      approvalTypes.some((type) => !config.branch.groups.some(({ value }) => value === type))) return "approval";
  return typeof chosen !== "string" || !chosen.trim() || approvalTypes.includes(canonicalBranchValue(config, chosen)) ? "approval" : "immediate";
}

export function collectNeedsApproval(config: CollectFormConfig, data: Record<string, unknown>) {
  return collectEmailTiming(config, data) === "approval";
}

const COMPANION_FIELD_PATTERNS = [
  /companion/i,
  /accompany(?:ing|ied)?/i,
  /동반\s*(?:자|인원|아동|어린이)?\s*(?:수|인원)?/,
];

const COMPANION_COUNT_PATTERNS = [
  /how\s+many/i,
  /(?:number|count)\s+of/i,
  /companions?\s*(?:count|number)?$/i,
  /(?:동반|아동|어린이).*(?:몇\s*명|인원\s*수|명\s*수|수)/,
];

function companionFieldScore(field: CollectField): number {
  const candidates = [field.key, ...Object.values(field.label)].map(String);
  if (!candidates.some((value) => COMPANION_FIELD_PATTERNS.some((pattern) => pattern.test(value)))) return -1;

  // An explicit operator choice always wins. Otherwise prefer a question that asks for a count;
  // prose such as an age option's "must be accompanied by a companion" must not become the count.
  if (field.showOnTicket) return 3;
  if (candidates.some((value) => COMPANION_COUNT_PATTERNS.some((pattern) => pattern.test(value)))) return 2;
  if (field.type === "number") return 1;
  return 0;
}

/** 동반자 수 문항을 자동으로 찾아 1명 이상일 때만 티켓용 표시 값을 만든다. */
export function companionTicketExtras(
  config: CollectFormConfig,
  data: Record<string, unknown>,
): Array<{ label: string; value: string }> {
  const field = config.fields
    .map((candidate) => ({ candidate, score: companionFieldScore(candidate) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)[0]?.candidate;
  if (!field) return [];

  const raw = data[field.key];
  const count = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isFinite(count) || count < 1) return [];
  return [{ label: "Companions", value: String(Math.floor(count)) }];
}

/**
 * 런타임과 서버가 **같이** 부르는 검증. 서버는 이걸 통과한 뒤에도 접수 창과 중복을 따로 본다
 * (창은 시각, 중복은 DB 라 순수 함수로 못 본다).
 *
 * `isValidEmail`·`normalizePhoneToE164` 를 주입받는 이유: 전화 정규화는 libphonenumber-js 에
 * 의존하는데 그걸 이 순수 모듈에 묶으면 임베드 번들이 통째로 커진다. 호출부가 넣는다.
 */
export function validateSubmission(
  config: CollectFormConfig,
  values: Record<string, unknown>,
  deps: {
    isValidEmail: (v: string) => boolean;
    isValidPhone: (v: string, country: string) => boolean;
    /**
     * 그 전화 항목을 **어느 나라 번호로 읽을 것인가**.
     * 방문자가 폼에서 국가를 고를 수 있으므로(§6.3) 설정값 하나로는 부족하다 —
     * LA 폼(기본 US)에 한국 참관객이 오는 것이 파일럿의 기본 시나리오다.
     * 주지 않으면 설정의 기본 국가를 쓴다(옛 호출부 호환).
     */
    countryFor?: (fieldKey: string) => string;
    consent: { privacy?: boolean; marketing?: boolean; thirdParty?: boolean };
    sourceId?: string;
  },
): SubmissionIssue[] {
  const issues: SubmissionIssue[] = [];
  const education = deps.sourceId === EDUCATION_KOREA_2027_SOURCE;
  const fields = visibleFields(config, values).filter((field) => !education || educationFieldVisible(field.key, values));
  const allowed = new Set(fields.map((f) => f.key));
  if (education && allowed.has(EDUCATION_VISIT_PURPOSE)) allowed.add(EDUCATION_VISIT_PURPOSE_OTHER);
  // 체크박스로 쓰이는 안내 블록도 **정당한 폼 입력**이다. 항목 key 만 허용하면 필수 안내에
  // 동의한 제출이 unknown_key 로 거부된다(등록이 통째로 막힌다).
  for (const n of config.notices) {
    if (n.enabled && n.mode !== "notice") allowed.add(noticeValueKey(n.id));
  }

  // 정의에 없는 키는 거부한다 — 받아 두면 CollectRecord.data 가 임의 입력으로 오염된다.
  for (const key of Object.keys(values)) {
    if (!allowed.has(key)) issues.push({ key, code: "unknown_key" });
  }

  for (const f of fields) {
    const raw = Object.prototype.hasOwnProperty.call(values, f.key) ? values[f.key] : undefined;

    if (f.type === "residence" || f.type === "education_interest") {
      const validate = f.type === "residence" ? residenceIssue : educationInterestIssue;
      const code = raw == null || raw === "" ? (f.required ? "required" : undefined) : validate(raw);
      if (code) issues.push({ key: f.key, code });
      continue;
    }

    /**
     * 체크박스는 **true 만 채워진 것**이다.
     *
     * 다른 유형과 같은 규칙(문자열로 바꿔 빈 문자열인가)을 쓰면 `String(false) === "false"` 라
     * 안 누른 체크박스가 "값이 있음" 으로 통과한다 — 필수 동의·확인이 서버까지 무사히 지나가고
     * data 에 false 가 정답처럼 저장된다. 아래 안내 블록 체크박스는 처음부터 `!== true` 였는데
     * 겉모습이 같은 두 컨트롤의 규칙이 반대였다.
     */
    const empty = f.type === "checkbox"
      ? raw !== true
      : raw == null || safeStr(raw).trim() === "" || (Array.isArray(raw) && raw.length === 0);

    if (f.required && empty) {
      issues.push({ key: f.key, code: "required" });
      continue;
    }
    if (empty) continue;

    if (education) {
      const value = safeStr(raw);
      if (f.key === "birthDate" && !normalizeBirthDate(value, educationToday())) {
        issues.push({ key: f.key, code: "invalid_birth_date" });
      } else if ((f.key === "firstName" || f.key === "lastName") && !normalizeName(value).value) {
        issues.push({ key: f.key, code: "invalid_name" });
      } else if ((f.key === "firstNameEn" || f.key === "lastNameEn") && !normalizeEnglishName(value)) {
        issues.push({ key: f.key, code: "invalid_english_name" });
      }
    }

    if (f.type === "email" && !deps.isValidEmail(safeStr(raw).trim())) {
      issues.push({ key: f.key, code: "invalid_email" });
    }
    const telCountry = deps.countryFor?.(f.key) || config.validation.defaultCountry;
    if (f.type === "tel" && !deps.isValidPhone(safeStr(raw).trim(), telCountry)) {
      issues.push({ key: f.key, code: "invalid_phone" });
    }
    // 숫자만 — 국가별 규칙이 없는 단순 자릿수 검증이라 tel 처럼 의존성을 주입받지 않고 여기서 바로 본다.
    if (f.type === "number" && !NUMERIC_ONLY.test(safeStr(raw).trim())) {
      issues.push({ key: f.key, code: "invalid_number" });
    }
    if (f.type === "multiple") {
      const arr = Array.isArray(raw) ? raw : [raw];
      if (f.maxSelect != null && arr.length > f.maxSelect) issues.push({ key: f.key, code: "too_many" });
      // allowOther 면 선택지 대조를 하지 않는다 — 하면 '기타' 자유 입력이 전부 막힌다.
      const educationPurpose = education && f.key === EDUCATION_VISIT_PURPOSE;
      if ((!f.allowOther && f.options.length) || educationPurpose) {
        const labels = new Set(f.options.flatMap((o) => Object.values(o)));
        if (educationPurpose && f.allowOther) labels.add(EDUCATION_OTHER_LABEL);
        if (arr.some((v) => !labels.has(safeStr(v)))) issues.push({ key: f.key, code: "not_an_option" });
      }
    }
    if ((f.type === "select" || f.type === "radio") && !f.allowOther && f.options.length) {
      const labels = new Set(f.options.flatMap((o) => Object.values(o)));
      if (!labels.has(safeStr(raw))) issues.push({ key: f.key, code: "not_an_option" });
    }
  }

  if (education) {
    const selected = values[EDUCATION_VISIT_PURPOSE];
    const other = safeStr(values[EDUCATION_VISIT_PURPOSE_OTHER]).trim();
    if (Array.isArray(selected) && selected.includes(EDUCATION_OTHER_LABEL)) {
      if (!other) issues.push({ key: EDUCATION_VISIT_PURPOSE, code: "required" });
      else if (other.length > 50) issues.push({ key: EDUCATION_VISIT_PURPOSE, code: "too_many" });
    } else if (other) {
      issues.push({ key: EDUCATION_VISIT_PURPOSE, code: "not_an_option" });
    }
    /*
     * 관심품목 1·2·3순위에 같은 품목을 두 번 고를 수 없다. 전에는 `not_an_option` 을 써서
     * "선택지에 없는 값이에요" 가 떴는데, 고른 값은 **선택지에 있는 값**이라 틀린 말이었다
     * (2026-12-07). 왜 막혔는지 모르면 같은 값을 다시 고르게 된다 — 전용 코드로 가른다.
     */
    const seen = new Set<unknown>();
    for (const key of EDUCATION_INTEREST_KEYS) {
      const value = values[key];
      if (!value || !allowed.has(key)) continue;
      if (seen.has(value)) issues.push({ key, code: "duplicate_choice" });
      seen.add(value);
    }
  }
  if (config.consent.privacy.enabled && deps.consent.privacy !== true) {
    issues.push({ key: "consent_privacy", code: "consent_required" });
  }
  if (config.consent.thirdParty.enabled && config.consent.thirdParty.required && deps.consent.thirdParty !== true) {
    issues.push({ key: "consent_thirdParty", code: "consent_required" });
  }
  // 안내 블록 중 필수 체크로 승격된 것(파리의 초상권 등)도 같은 규칙으로 본다.
  // **폼 위에 그려지는 배치만** — 완료 화면·이메일에 놓인 안내는 체크할 컨트롤이 없어서
  // 요구해 봐야 누를 수 없는 동의가 되고, 그러면 어떤 제출도 통과하지 못한다.
  for (const n of config.notices) {
    if (!n.enabled || n.mode !== "checkbox-required" || !isOnFormPlacement(n.placement)) continue;
    const k = noticeValueKey(n.id);
    if (values[k] !== true) issues.push({ key: k, code: "consent_required" });
  }

  return issues;
}
