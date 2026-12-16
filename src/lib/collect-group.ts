import { isKnownCountry } from "@/lib/collect-country";
import { isValidCollectEmail, normalizeEmail } from "@/lib/collect-email";
import { type CollectFormConfig, resolveRegistrationStatus } from "@/lib/collect-form-config";
import { toE164 } from "@/lib/collect-phone";

export type GroupPerson = {
  lastName: string; firstName: string; country: string; email: string;
  phoneCountry: string; phone: string; position: string; organization: string;
};
export type GroupRoster = { representative: GroupPerson; members: GroupPerson[] };
export type GroupIssue = { key: string; message: string };

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

export function validateGroupRegistration(config: CollectFormConfig, payload: unknown) {
  const input = object(payload);
  const issues: GroupIssue[] = [];
  const issue = (key: string, message: string) => issues.push({ key, message });
  const submissionKey = text(input.submissionKey);
  if (!/^[0-9a-f-]{36}$/i.test(submissionKey)) issue("submissionKey", "신청 화면을 다시 열어주세요.");
  const name = text(input.name).replace(/\s+/g, " ");
  if (!name || name.length > 120) issue("name", "단체명을 120자 이내로 입력해주세요.");
  const dates = [...new Set(Array.isArray(input.visitDates) ? input.visitDates.map(text) : [])];
  const allowedDates = [...config.eventInfo.eventDates, ...config.eventInfo.openingHours.map((row) => row.date)];
  if ((allowedDates.length > 0 && dates.length === 0) || dates.some((date) => !allowedDates.includes(date))) {
    issue("visitDates", "관람 예정일을 선택해주세요.");
  }

  const rawMembers = Array.isArray(input.members) ? input.members : [];
  const total = rawMembers.length + 1;
  if (total < config.groupRegistration.minimum || total > 100) {
    issue("members", `대표자 포함 ${config.groupRegistration.minimum}~100명을 입력해주세요.`);
  }
  const emails = new Set<string>();
  const phones = new Set<string>();
  function person(raw: unknown, key: string): GroupPerson {
    const value = object(raw);
    const lastName = text(value.lastName);
    const firstName = text(value.firstName);
    const country = text(value.country).toUpperCase();
    const phoneCountry = text(value.phoneCountry).toUpperCase();
    const email = normalizeEmail(value.email) ?? "";
    const phone = toE164(text(value.phone), phoneCountry) ?? "";
    const position = text(value.position);
    const organization = text(value.organization);
    if (!lastName || lastName.length > 100) issue(`${key}.lastName`, "성을 입력해주세요.");
    if (!firstName || firstName.length > 100) issue(`${key}.firstName`, "이름을 입력해주세요.");
    if (!isKnownCountry(country)) issue(`${key}.country`, "국가를 선택해주세요.");
    if (!isKnownCountry(phoneCountry)) issue(`${key}.phoneCountry`, "국가번호를 선택해주세요.");
    if (!isValidCollectEmail(email)) issue(`${key}.email`, "이메일 주소를 확인해주세요.");
    else if (emails.has(email)) issue(`${key}.email`, "명단에서 이미 입력한 이메일이에요.");
    else emails.add(email);
    if (!phone) issue(`${key}.phone`, "휴대폰 번호를 확인해주세요.");
    else if (phones.has(phone)) issue(`${key}.phone`, "명단에서 이미 입력한 휴대폰 번호예요.");
    else phones.add(phone);
    if (position.length > 120) issue(`${key}.position`, "직책은 120자 이내로 입력해주세요.");
    if (organization.length > 120) issue(`${key}.organization`, "소속은 120자 이내로 입력해주세요.");
    return { lastName, firstName, country, email, phoneCountry, phone, position, organization };
  }

  const roster: GroupRoster = {
    representative: person(input.representative, "representative"),
    members: rawMembers.slice(0, 99).map((member, index) => person(member, `members.${index}`)),
  };
  const rawConsent = object(input.consent);
  const consent = {
    privacy: rawConsent.privacy === true, thirdParty: rawConsent.thirdParty === true,
    members: rawConsent.members === true, marketing: rawConsent.marketing === true,
  };
  if (!consent.privacy) issue("privacy", "개인정보 수집·이용 동의가 필요해요.");
  if (config.consent.thirdParty.enabled && !consent.thirdParty) issue("thirdParty", "개인정보 제3자 제공 동의가 필요해요.");
  if (!consent.members) issue("membersConsent", "단체원 사전 동의를 확인해주세요.");

  return { issues, submissionKey, name, normalizedName: name.normalize("NFKC").toLowerCase(),
    dates, roster, emails: [...emails], phones: [...phones], consent };
}

export function isGroupRegistrationOpen(config: CollectFormConfig, now = new Date()) {
  return config.groupRegistration.enabled && resolveRegistrationStatus(config, now) === "open";
}
