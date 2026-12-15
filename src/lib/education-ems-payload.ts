import { educationEmsValues } from "@/lib/collect-education-ems";
import type { CollectFormConfig } from "@/lib/collect-form-config";
import { educationToday, normalizeBirthDate, normalizeEnglishName, normalizeName } from "@/lib/education-registration-validation";

const exhibitionCode = "EDU27SEL";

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
  const birthDate = normalizeBirthDate(values.birthDate, educationToday(now));
  const firstName = normalizeName(values.firstName);
  const lastName = normalizeName(values.lastName);
  const firstNameEn = normalizeEnglishName(values.firstNameEn);
  const lastNameEn = normalizeEnglishName(values.lastNameEn);
  if (values.firstNameEn && !firstNameEn) validationIssues.push("firstNameEn.invalid_english");
  if (values.lastNameEn && !lastNameEn) validationIssues.push("lastNameEn.invalid_english");
  if (!birthDate) validationIssues.push(values.birthDate ? "birthDate.invalid" : "birthDate.required");
  if (firstName.reason) validationIssues.push(`firstName.${firstName.reason}`);
  if (lastName.reason) validationIssues.push(`lastName.${lastName.reason}`);
  return { unmappedKeys, validationIssues, payload: {
    exhibitionCode, registrationNo, status: "ACTIVE",
    registeredAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
    guestType: value("guestType"),
    firstName: firstName.value, lastName: lastName.value,
    firstNameEn, lastNameEn,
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
