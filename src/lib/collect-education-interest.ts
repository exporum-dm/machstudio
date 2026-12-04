import { KOREA_RESIDENCE, RESIDENCE_SEPARATOR } from "@/lib/collect-residence";

export const EDUCATION_KOREA_2027_SOURCE = "cmw4oysah0000domy6xb1epwb";
export const EDUCATION_VISIT_PURPOSE = "survey.visitPurpose";
export const EDUCATION_VISIT_PURPOSE_OTHER = "survey.visitPurposeEtc";
export const EDUCATION_OTHER_LABEL = "기타: 직접입력";
export const EDUCATION_INTEREST_KEYS = ["survey.interestItem1", "survey.interestItem2", "survey.interestItem3"];

export function educationFieldVisible(key: string, values: Record<string, unknown>): boolean {
  if (key === "firstNameEn" || key === "lastNameEn" || key === "companyNameEn") {
    return typeof values.country === "string" && values.country.split(RESIDENCE_SEPARATOR)[0] === KOREA_RESIDENCE;
  }
  /*
   * 관심품목 1·2·3순위는 **처음부터 셋 다 보인다**(2026-12-04 요청).
   * 전에는 3순위를 2순위가 채워질 때까지 감췄는데, 어차피 나타날 칸을 숨기면
   * 등록자는 "2개뿐인가?" 로 읽고 운영자도 설정이 틀린 줄 안다 — 실제로 그렇게 물어 왔다.
   * 필수는 1순위뿐이고 2·3순위는 선택이라, 다 보여도 아무도 더 채워야 하지 않는다.
   */
  return true;
}

export const EDUCATION_INTERESTS = [
  { label: { ko: "평생·직업교육", en: "Lifelong and Vocational Education" }, options: [
    { ko: "평생교육", en: "Lifelong Learning" }, { ko: "직업교육", en: "Vocational Education" },
    { ko: "외국어교육", en: "Foreign Language Education" }, { ko: "유학", en: "Study Abroad" },
    { ko: "HRD", en: "Human Resource Development (HRD)" }, { ko: "성인교육", en: "Adult Education" }, { ko: "기타", en: "Other" },
  ] },
  { label: { ko: "에듀테크", en: "EdTech" }, options: [
    { ko: "에듀테크", en: "EdTech" }, { ko: "스마트 스쿨", en: "Smart Schools" },
    { ko: "원격교육", en: "Distance Learning" }, { ko: "메타버스", en: "Metaverse" },
    { ko: "코딩/STEAM", en: "Coding and STEAM" }, { ko: "교육시설 및 환경", en: "Educational Facilities and Environments" },
    { ko: "교육콘텐츠", en: "Educational Content" }, { ko: "기타", en: "Other" },
  ] },
  { label: { ko: "조기·초등교육", en: "Early Childhood and Primary Education" }, options: [
    { ko: "유아동 및 초·중등교육", en: "Early Childhood, Primary and Secondary Education" },
    { ko: "문화예술교육", en: "Arts and Culture Education" }, { ko: "체육교육", en: "Physical Education" },
    { ko: "방과후교실", en: "After-School Programs" }, { ko: "기타", en: "Other" },
  ] },
  { label: { ko: "글로벌 파빌리온", en: "Global Pavilion" }, options: [
    { ko: "글로벌 에듀케이션 콘텐츠 및 서비스", en: "Global Education Content and Services" }, { ko: "기타", en: "Other" },
  ] },
];

export const EDUCATION_INTEREST_SEPARATOR = " / ";

export function educationInterestIssue(value: unknown): "required" | "not_an_option" | undefined {
  if (typeof value !== "string") return "not_an_option";
  const [parent, child, ...rest] = value.split(EDUCATION_INTEREST_SEPARATOR);
  const group = EDUCATION_INTERESTS.find(({ label }) => label.ko === parent);
  if (!group || rest.length > 0) return "not_an_option";
  if (!child) return "required";
  if (!group.options.some((option) => option.ko === child)) return "not_an_option";
}
