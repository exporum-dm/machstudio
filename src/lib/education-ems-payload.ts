import { educationEmsValues } from "@/lib/collect-education-ems";
import type { CollectFormConfig } from "@/lib/collect-form-config";
import { kstDateString } from "@/lib/datetime";

const exhibitionCode = "EDU27SEL";

function normalizeBirthDate(input: unknown, today: string): string | null {
  if (typeof input !== "string") return null;
  let value = input.trim().replace(/^(\d{4})[-/.](\d{2})[-/.](\d{2})$/, "$1$2$3");
  if (/^\d{6}$/.test(value)) {
    const century = Number(value.slice(0, 2)) > Number(today.slice(2, 4)) ? "19" : "20";
    value = century + value;
  }
  if (!/^\d{8}$/.test(value) || value < "19000101" || value > today) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value : null;
}

function normalizeName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return { value: null, reason: "required" };
  if (Array.from(name).length > 100) return { value: null, reason: "too_long" };
  if (/\p{Script=Hangul}/u.test(name)) {
    return /^[가-힣]+$/.test(name) ? { value: name } : { value: null, reason: "invalid_hangul" };
  }
  if (/[A-Za-z]/.test(name)) {
    const compact = name.replace(/[\s'.-]/gu, "");
    return /^[A-Za-z]+$/.test(compact) ? { value: compact } : { value: null, reason: "invalid_english" };
  }
  return /^[\p{L}\p{M}]+$/u.test(name) ? { value: name } : { value: null, reason: "invalid_letters" };
}

export function educationEmsCancellation(registrationNo: string, updatedAt: Date) {
  return { exhibitionCode, registrationNo, status: "CANCELED", updatedAt: updatedAt.toISOString() };
}

export function educationEmsRegistration(config: CollectFormConfig, record: {
  registrationNo: string;
  data: Record<string, unknown>;
  createdAt: Date;
  phoneE164: string | null;
}, updatedAt: Date, now = new Date()) {
  const { data, createdAt, registrationNo, phoneE164 } = record;
  const { values, unmappedKeys, validationIssues } = educationEmsValues(config, data, phoneE164, { strictVisitPurpose: true });
  const value = (key: string) => values[key] ?? null;
  const birthDate = normalizeBirthDate(values.birthDate, kstDateString(now).replaceAll("-", ""));
  const firstName = normalizeName(values.firstName);
  const lastName = normalizeName(values.lastName);
  if (!birthDate) validationIssues.push(values.birthDate ? "birthDate.invalid" : "birthDate.required");
  if (firstName.reason) validationIssues.push(`firstName.${firstName.reason}`);
  if (lastName.reason) validationIssues.push(`lastName.${lastName.reason}`);
  return { unmappedKeys, validationIssues, payload: {
    exhibitionCode, registrationNo, status: "ACTIVE",
    registeredAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
    guestType: value("guestType"),
    firstName: firstName.value, lastName: lastName.value,
    firstNameEn: value("firstNameEn"), lastNameEn: value("lastNameEn"),
    email: value("email"), callingCode: value("callingCode"), phone: value("phone"), phoneVerified: null,
    gender: value("gender"), birthDate,
    countryId: value("countryId"), residenceRegion: value("residenceRegion"), residenceSubRegion: value("residenceSubRegion"),
    companyCategory: value("companyCategory"), companyName: value("companyName"), companyNameEn: value("companyNameEn"),
    departmentName: value("departmentName"), positionCategory: value("positionCategory"), positionName: value("positionName"),
    consent: {
      privacy: data.__consent_privacy === true,
      thirdParty: data.__consent_thirdParty === true,
      marketing: data.__consent_marketing === true,
      agreedAt: createdAt.toISOString(),
    },
    survey: {
      previousVisit: value("survey.previousVisit"), visitPurpose: value("survey.visitPurpose"), visitPurposeEtc: value("survey.visitPurposeEtc"),
      interestItem1: value("survey.interestItem1"), interestItem2: value("survey.interestItem2"), interestItem3: value("survey.interestItem3"),
      industry: value("survey.industry"), purchaseAuthority: value("survey.purchaseAuthority"),
      annualRevenue: value("survey.annualRevenue"), interestRegion: value("survey.interestRegion"),
    },
  } };
}
