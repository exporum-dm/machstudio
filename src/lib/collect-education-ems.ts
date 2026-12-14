import { parsePhoneNumberFromString } from "libphonenumber-js";
import { canonicalBranchValue, localize, visibleFields, type CollectFormConfig } from "@/lib/collect-form-config";
import tables from "@/lib/collect-education-ems-codes.json";
import { EDUCATION_INTEREST_SEPARATOR } from "@/lib/collect-education-interest";
import { RESIDENCE_SEPARATOR } from "@/lib/collect-residence";
import { toE164 } from "@/lib/collect-phone";

// 2027 대한민국 교육박람회 참관객 사전등록 폼 키 매핑 (2026-12-03), 코드표·국가표.
const normalized = (value: string) => value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const text = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
const countryIds = new Map(tables.countries.map(([id, , dial, ko]) => [normalized(`${ko}${dial}`), Number(id)]));
type CodeGroup = keyof typeof tables.groups;
const choiceFields = {
  gender: "GENDER",
  companyCategory: "COMPANY_CATEGORY",
  positionCategory: "POSITION_CATEGORY",
  "survey.previousVisit": "SURVEY_PREVIOUS_VISIT",
  "survey.industry": "SURVEY_INDUSTRY",
  "survey.purchaseAuthority": "SURVEY_PURCHASE_AUTHORITY",
  "survey.annualRevenue": "SURVEY_ANNUAL_REVENUE",
  "survey.interestRegion": "SURVEY_INTEREST_REGION",
} as const;
const aliases: Record<string, string> = {
  "기타(학부모,학생,언론사)": "기타(학부모,학생,언론사등)",
  "새롬동": "세롬동", // EMS 코드표의 1065 표기
};
const buyerFields = ["firstNameEn", "lastNameEn", "companyNameEn"] as const;
const interestFields = ["survey.interestItem1", "survey.interestItem2", "survey.interestItem3"] as const;
const buyerToVisitorPurpose = new Map([
  [1253, 1246], [1254, 1247], [1259, 1251], [1260, 1250],
  [1261, 1249], [1262, 1248], [1263, 1245], [1321, 1320],
]);
const buyerOnlyPurposes = new Set([1255, 1256, 1257, 1258]);
const visitorPurposeCodes = new Set(tables.groups.SURVEY_VISIT_PURPOSE_VISITOR.map(([code]) => Number(code)));
const buyerPurposeCodes = new Set(tables.groups.SURVEY_VISIT_PURPOSE_BUYER.map(([code]) => Number(code)));
const textFields = ["lastName", "firstName", "email", "birthDate", "companyName", "departmentName", "positionName"] as const;

export const EDUCATION_EMS_FIELD_KEYS = [
  "registrationNo", "guestType", "agreedTermsIds", "lastName", "firstName", "callingCode", "phone",
  "email", "gender", "birthDate", "countryId", "residenceRegion", "residenceSubRegion",
  "companyCategory", "companyName", "departmentName", "positionCategory", "positionName",
  ...buyerFields,
  "survey.industry", "survey.purchaseAuthority", "survey.annualRevenue", "survey.interestRegion",
  "survey.previousVisit", "survey.visitPurpose", "survey.visitPurposeEtc", ...interestFields,
] as const;

function codeFor(group: CodeGroup, label: string, parent?: number): number | undefined {
  const word = normalized(label);
  const row = tables.groups[group].find(([, parentCode, ko, en]) =>
    (parent === undefined || parentCode === parent) &&
    [normalized(String(ko)), normalized(String(en))].includes(aliases[word] ?? word));
  return row ? Number(row[0]) : undefined;
}

export function educationEmsValues(
  config: CollectFormConfig,
  data: Record<string, unknown>,
  phoneE164: string | null,
  { strictVisitPurpose = false } = {},
) {
  const result: Record<string, string | number | number[]> = {};
  const unmappedKeys: string[] = [];
  const validationIssues: string[] = [];
  const type = canonicalBranchValue(config, text(data.guestType));
  const buyer = type === "바이어";
  if (buyer || type === "일반 사전등록") result.guestType = buyer ? 913 : 912;
  else unmappedKeys.push("guestType");

  const terms = [
    data.__consent_privacy === true && 81,
    data.__consent_thirdParty === true && 82,
    data.__consent_marketing === true && 83,
  ].filter((id): id is number => typeof id === "number");
  result.agreedTermsIds = terms;

  const fields = visibleFields(config, data);
  const koreanOption = (key: string, value: string) => {
    const item = fields.find((field) => field.key === key)?.options.find((option) => Object.values(option).includes(value));
    return item ? localize(item, "ko") : value;
  };
  const putCode = (key: string, display: string, code: number | undefined) => {
    if (code !== undefined) result[key] = code;
    else if (display) unmappedKeys.push(key);
  };

  for (const key of textFields) {
    const value = text(data[key]);
    if (value) result[key] = value;
  }
  const phone = phoneE164 || toE164(data.phone, config.validation.defaultCountry);
  if (phone) {
    const parsed = parsePhoneNumberFromString(phone);
    if (parsed) {
      const mainCode = `+${parsed.countryCallingCode}`;
      const matching = tables.countries.find(([, iso, dial]) =>
        iso === parsed.country && dial !== mainCode && phone.startsWith(normalized(String(dial))));
      const dial = matching ? String(matching[2]) : mainCode;
      result.callingCode = dial;
      result.phone = matching ? phone.slice(normalized(dial).length) : parsed.formatNational().replace(/\D/g, "");
    }
  } else if (text(data.phone)) {
    unmappedKeys.push("phone");
  }

  const [country = "", region = "", district = ""] = text(data.country).split(RESIDENCE_SEPARATOR);
  const countryId = countryIds.get(normalized(country));
  putCode("countryId", country, countryId);
  if (countryId === 366) {
    const regionCode = codeFor("RESIDENCE_REGION", region, 972);
    putCode("residenceRegion", region, regionCode);
    putCode("residenceSubRegion", district, regionCode === undefined ? undefined : codeFor("RESIDENCE_REGION", district, regionCode));
    if (buyer) {
      for (const key of buyerFields) {
        const value = text(data[key]);
        if (value) result[key] = value;
      }
    }
  }

  for (const [key, group] of Object.entries(choiceFields)) {
    if (!buyer && key.startsWith("survey.") && key !== "survey.previousVisit") continue;
    const value = text(data[key]);
    putCode(key, value, codeFor(group, koreanOption(key, value)));
  }

  const purposeGroup = buyer ? "SURVEY_VISIT_PURPOSE_BUYER" : "SURVEY_VISIT_PURPOSE_VISITOR";
  const purposeValues = data["survey.visitPurpose"];
  const purposeOptions = Array.isArray(purposeValues) ? purposeValues : text(purposeValues) ? [purposeValues] : [];
  const purposes = new Set<number>();
  let other = text(data["survey.visitPurposeEtc"]);
  let removedBuyerPurpose = false;
  for (const value of purposeOptions) {
    const label = text(value);
    if (!label) continue;
    const canonicalLabel = koreanOption("survey.visitPurpose", label);
    if (strictVisitPurpose) {
      const allowedCodes = buyer ? buyerPurposeCodes : visitorPurposeCodes;
      const code = /^\d+$/.test(label) ? Number(label) : codeFor(purposeGroup, canonicalLabel)
        ?? (!buyer ? codeFor("SURVEY_VISIT_PURPOSE_BUYER", canonicalLabel) : undefined);
      const converted = !buyer && code !== undefined ? buyerToVisitorPurpose.get(code) : undefined;
      if (code !== undefined && allowedCodes.has(code)) purposes.add(code);
      else if (converted !== undefined) purposes.add(converted);
      else if (!buyer && code !== undefined && buyerOnlyPurposes.has(code)) removedBuyerPurpose = true;
      else if (!validationIssues.includes("survey.visitPurpose.invalid_code")) validationIssues.push("survey.visitPurpose.invalid_code");
      continue;
    }
    const code = codeFor(purposeGroup, canonicalLabel);
    if (code !== undefined) purposes.add(code);
    else if (fields.some((field) => field.key === "survey.visitPurpose" && field.options.some((option) => Object.values(option).includes(label)))) {
      unmappedKeys.push("survey.visitPurpose");
    }
    else if (!other) other = label; // 기존 등록에서 '기타'는 주관식 값 자체를 배열에 저장했다.
    else unmappedKeys.push("survey.visitPurpose");
  }
  const otherCode = buyer ? 1321 : 1320;
  if (other && (!strictVisitPurpose || purposes.has(otherCode))) {
    purposes.add(otherCode);
    result["survey.visitPurposeEtc"] = other;
  }
  if (strictVisitPurpose) {
    if (removedBuyerPurpose && !purposes.size) validationIssues.push("survey.visitPurpose.empty_after_conversion");
    if (purposes.has(otherCode) && !other) validationIssues.push("survey.visitPurposeEtc.required");
  }
  if (purposes.size) result["survey.visitPurpose"] = [...purposes];

  for (const key of buyer ? interestFields : interestFields.slice(0, 1)) {
    const value = text(data[key]);
    const [category = "", item = ""] = value.split(EDUCATION_INTEREST_SEPARATOR);
    const parent = codeFor("SURVEY_INTEREST_ITEM", category, 1264);
    putCode(key, value, parent === undefined ? undefined : codeFor("SURVEY_INTEREST_ITEM", item, parent));
  }
  return { values: result, unmappedKeys, validationIssues };
}

export function educationEmsSnapshot(config: CollectFormConfig, data: Record<string, unknown>, phoneE164: string | null) {
  const { values } = educationEmsValues(config, data, phoneE164);
  const entryValues = Object.entries(values);
  return {
    ...Object.fromEntries(entryValues.filter(([key]) => !key.startsWith("survey."))),
    survey: Object.fromEntries(entryValues.filter(([key]) => key.startsWith("survey.")).map(([key, value]) => [key.slice(7), value])),
  };
}
