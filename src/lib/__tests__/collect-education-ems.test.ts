import { describe, expect, it } from "vitest";
import { educationEmsSnapshot, educationEmsValues } from "@/lib/collect-education-ems";
import { EDUCATION_KOREA_2027_SOURCE, educationFieldVisible } from "@/lib/collect-education-interest";
import { normalizeCollectForm, validateSubmission } from "@/lib/collect-form-config";
import { RESIDENCE_COUNTRIES, RESIDENCE_REGIONS } from "@/lib/collect-residence";
import { educationEmsCancellation, educationEmsRegistration } from "@/lib/education-ems-payload";

const config = normalizeCollectForm({
  fields: [{
    key: "guestType", type: "radio",
    options: [{ ko: "일반 사전등록", en: "General visitor" }, { ko: "바이어", en: "Buyer" }],
  }],
  branch: { enabled: true, fieldKey: "guestType", groups: [{ value: "일반 사전등록" }, { value: "바이어" }] },
});

describe("2027 교육박람회 EMS 키 매핑", () => {
  it("EMS 전송 계약에 맞춰 코드, 동의, 시각과 비어 있는 키를 구성한다", () => {
    const createdAt = new Date("2027-01-10T14:03:00+09:00");
    const updatedAt = new Date("2027-01-11T14:03:00+09:00");
    const { payload, unmappedKeys, validationIssues } = educationEmsRegistration(config, {
      registrationNo: "90000001", createdAt, phoneE164: "+821012345678",
      data: {
        guestType: "일반 사전등록", positionCategory: "조달·구매·MD 담당자", country: "대한민국 +82 / 서울특별시 / 강남구",
        birthDate: "1988-01-01", firstName: "길동", lastName: "홍", __consent_privacy: true, __consent_thirdParty: true,
      },
    }, updatedAt);
    expect(unmappedKeys).toEqual([]);
    expect(validationIssues).toEqual([]);
    expect(payload).toMatchObject({
      exhibitionCode: "EDU27SEL", registrationNo: "90000001", status: "ACTIVE",
      registeredAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
      phoneVerified: null, birthDate: "19880101", guestType: 912, positionCategory: 1739,
      countryId: 366, residenceRegion: 973, residenceSubRegion: 974, companyNameEn: null,
      consent: { privacy: true, thirdParty: true, marketing: false, agreedAt: createdAt.toISOString() },
      survey: { previousVisit: null, visitPurpose: null, purchaseAuthority: null },
    });
    expect(educationEmsCancellation("90000001", updatedAt)).toEqual({
      exhibitionCode: "EDU27SEL", registrationNo: "90000001", status: "CANCELED", updatedAt: updatedAt.toISOString(),
    });
  });

  const emsPayload = (overrides: Record<string, unknown>) => {
    const now = new Date("2026-12-31T15:00:00Z"); // 2027-01-01 in Seoul
    return educationEmsRegistration(config, {
      registrationNo: "90000001", createdAt: now, phoneE164: null,
      data: { guestType: "일반 사전등록", birthDate: "880229", firstName: "길동", lastName: "홍", ...overrides },
    }, now, now);
  };

  it.each([
    ["880229", "19880229"], ["280101", "19280101"], ["270101", "20270101"], ["19000101", "19000101"],
    ["270102", null], ["19881332", null], ["20010229", null], ["18991231", null],
  ])("KST 날짜와 세기 규칙으로 %s을 확인한다", (input, expected) => {
    const result = emsPayload({ birthDate: input });
    expect(result.payload.birthDate).toBe(expected);
    expect(result.validationIssues).toEqual(expected ? [] : ["birthDate.invalid"]);
  });

  it("칸별로 성명을 확인하고 ASCII 영문 이름의 구분 문자만 제거한다", () => {
    expect(emsPayload({ firstName: " Mary Jane. ", lastName: "O'Neil-Smith" }).payload)
      .toMatchObject({ firstName: "MaryJane", lastName: "ONeilSmith" });
    expect(emsPayload({ firstName: "花子", lastName: "山田" }).validationIssues).toEqual([]);
    expect(emsPayload({ firstName: "홍 Mary", lastName: "Smith2" }).validationIssues)
      .toEqual(["firstName.invalid_hangul", "lastName.invalid_english"]);
    expect(emsPayload({ firstName: "ㅇㅏ", lastName: " " }).validationIssues)
      .toEqual(["firstName.invalid_hangul", "lastName.required"]);
    expect(emsPayload({ firstName: "a".repeat(101) }).validationIssues).toEqual(["firstName.too_long"]);
  });

  it("일반 등록에서 바이어 목적을 변환하고 대응 코드가 없는 항목만 뺀다", () => {
    const result = emsPayload({
      "survey.visitPurpose": ["업계동향파악", 1253, 1254, 1255, 1256, 1257, 1258, 1259, 1260, 1261, 1262, 1263, 1321],
      "survey.visitPurposeEtc": "교구 문의",
    });
    expect(result.validationIssues).toEqual([]);
    expect(result.payload.survey.visitPurpose).toEqual([1246, 1247, 1251, 1250, 1249, 1248, 1245, 1320]);
    expect(emsPayload({ "survey.visitPurpose": [1255, 1258] }).validationIssues).toEqual(["survey.visitPurpose.empty_after_conversion"]);
    expect(emsPayload({ "survey.visitPurpose": [1321] }).validationIssues).toEqual(["survey.visitPurposeEtc.required"]);
    expect(emsPayload({ guestType: "바이어", "survey.visitPurpose": [1245, 1321] }).validationIssues)
      .toEqual(["survey.visitPurpose.invalid_code", "survey.visitPurposeEtc.required"]);
    expect(emsPayload({ guestType: "바이어", "survey.visitPurpose": [1263, 1255] }).payload.survey.visitPurpose)
      .toEqual([1263, 1255]);
  });

  it("조달·구매·MD 담당자를 EMS 직책 코드 1739로 변환한다", () => {
    const answers = { guestType: "일반 사전등록", positionCategory: "조달·구매·MD 담당자" };
    const mapping = educationEmsValues(config, answers, null);

    expect(mapping.values.positionCategory).toBe(1739);
    expect(mapping.unmappedKeys).toEqual([]);
    expect(educationEmsSnapshot(config, answers, null)).toMatchObject({ positionCategory: 1739 });
  });

  it("실제 주소 옵션은 각각 고유한 국가 또는 해당 지역 하위 코드가 있다", () => {
    const countryIds = RESIDENCE_COUNTRIES.map((country) =>
      educationEmsValues(config, { guestType: "일반 사전등록", country }, null).values.countryId);
    expect(countryIds).not.toContain(undefined);
    expect(new Set(countryIds).size).toBe(252);
    for (const [region, districts] of RESIDENCE_REGIONS) {
      for (const district of districts) {
        const mapping = educationEmsValues(config, { guestType: "일반 사전등록", country: `대한민국 +82 / ${region} / ${district}` }, null);
        expect(mapping.unmappedKeys).toEqual([]);
        expect(typeof mapping.values.residenceSubRegion).toBe("number");
      }
    }
  });

  it("유형에 따라 같은 참관목적의 코드를 구분하고 국내·해외 항목을 적용한다", () => {
    const answers = {
      "survey.visitPurpose": ["General visit", "기타: 직접입력"],
      "survey.visitPurposeEtc": "교구 상담",
      "survey.interestItem1": "에듀테크 / 스마트 스쿨",
      __consent_privacy: true, __consent_thirdParty: true,
    };
    expect(educationEmsSnapshot(config, {
      ...answers, guestType: "일반 사전등록", country: "대한민국 +82 / 서울특별시 / 강남구",
    }, "+821012345678")).toEqual({
      guestType: 912, countryId: 366, residenceRegion: 973, residenceSubRegion: 974,
      callingCode: "+82", phone: "01012345678", agreedTermsIds: [81, 82],
      survey: { visitPurpose: [1245, 1320], visitPurposeEtc: "교구 상담", interestItem1: 1275 },
    });
    expect(educationEmsSnapshot(config, {
      ...answers, guestType: "Buyer", country: "미국 +1", firstNameEn: "Ignored",
    }, null)).toEqual({
      guestType: 913, countryId: 477, agreedTermsIds: [81, 82],
      survey: { visitPurpose: [1263, 1321], visitPurposeEtc: "교구 상담", interestItem1: 1275 },
    });
    expect(educationFieldVisible("companyNameEn", { country: "미국 +1" })).toBe(false);
    /*
     * 관심품목은 1·2·3순위가 **처음부터 다 보인다**(2026-12-04). 전에는 3순위를 2순위가
     * 채워질 때까지 감췄는데, 어차피 나타날 칸을 숨기니 등록자는 "2개뿐인가" 로 읽고
     * 운영자도 설정이 빠진 줄 알았다. 필수는 1순위뿐이라 다 보여도 부담이 늘지 않는다.
     */
    expect(educationFieldVisible("survey.interestItem3", {})).toBe(true);
    expect(educationFieldVisible("survey.interestItem3", { "survey.interestItem2": "에듀테크" })).toBe(true);
  });
});

/**
 * 관심품목을 같은 값으로 두 번 고르면 막는데, 문구가 "선택지에 없는 값이에요" 였다
 * (2026-12-07). 고른 값은 **선택지에 있는 값**이라 틀린 말이고, 왜 막혔는지 모르면
 * 같은 값을 다시 고르게 된다.
 */
describe("관심품목 중복", () => {
  it("'없는 값'이 아니라 중복으로 알려준다", () => {
    const config = normalizeCollectForm({
      defaultLocale: "ko",
      fields: [
        { key: "survey.interestItem1", type: "education_interest", label: { ko: "관심품목 (1순위)" }, enabled: true, required: true },
        { key: "survey.interestItem2", type: "education_interest", label: { ko: "관심품목 (2순위)" }, enabled: true },
        { key: "survey.interestItem3", type: "education_interest", label: { ko: "관심품목 (3순위)" }, enabled: true },
      ],
      consent: { privacy: { enabled: false } },
    });
    const same = "에듀테크 / 스마트 스쿨";
    const issues = validateSubmission(config, {
      "survey.interestItem1": same,
      "survey.interestItem2": same,
    }, {
      isValidEmail: () => true,
      isValidPhone: () => true,
      consent: {},
      sourceId: EDUCATION_KOREA_2027_SOURCE,
    });
    expect(issues.find((issue) => issue.key === "survey.interestItem2")?.code).toBe("duplicate_choice");
    expect(issues.some((issue) => issue.code === "not_an_option")).toBe(false);
  });
});
