import { describe, expect, it } from "vitest";
import { educationEmsSnapshot, educationEmsValues } from "@/lib/collect-education-ems";
import { educationFieldVisible } from "@/lib/collect-education-interest";
import { normalizeCollectForm } from "@/lib/collect-form-config";
import { RESIDENCE_COUNTRIES, RESIDENCE_REGIONS } from "@/lib/collect-residence";

const config = normalizeCollectForm({
  fields: [{
    key: "guestType", type: "radio",
    options: [{ ko: "일반 사전등록", en: "General visitor" }, { ko: "바이어", en: "Buyer" }],
  }],
  branch: { enabled: true, fieldKey: "guestType", groups: [{ value: "일반 사전등록" }, { value: "바이어" }] },
});

describe("2027 교육박람회 EMS 키 매핑", () => {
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
