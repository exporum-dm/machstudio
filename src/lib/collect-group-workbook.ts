import * as XLSX from "xlsx";
import { COUNTRY_DIALS, dialFor, isKnownCountry } from "@/lib/collect-country";
import type { GroupPerson } from "@/lib/collect-group";

const headers = [
  "No.", "성 (Last name) *", "이름 (First name) *", "국가 (Country) *",
  "이메일 (Email) *", "국가번호 (Calling code) *", "휴대폰 (Mobile) *",
  "직위/직책 (Position)", "소속 (Organization)",
];
const ko = new Intl.DisplayNames(["ko"], { type: "region" });
const en = new Intl.DisplayNames(["en"], { type: "region" });
const countries = new Map(COUNTRY_DIALS.flatMap(({ code, name }) =>
  [code, name, ko.of(code), en.of(code)].filter(Boolean).map((label) => [label!.toLowerCase(), code] as const),
));

export function groupRosterTemplate(): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    headers,
    ["예시 (Example)", "홍", "길동", "대한민국 / South Korea", "member@example.com", "+82", "01012345678", "", ""],
  ]);
  // 휴대폰과 국가번호는 숫자로 바뀌지 않도록 명단 칸을 텍스트로 지정한다.
  for (let row = 2; row < 101; row++) {
    for (const column of [5, 6]) {
      sheet[XLSX.utils.encode_cell({ r: row, c: column })] = { t: "s", v: "", z: "@" };
    }
  }
  sheet["!ref"] = "A1:I101";
  sheet["!cols"] = [12, 22, 22, 30, 34, 26, 26, 26, 28].map(wch => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "members");
  return XLSX.write(book, { bookType: "xlsx", type: "buffer" });
}

export function parseGroupWorkbook(buffer: ArrayBuffer): Array<GroupPerson & { sheetRow: number }> {
  const book = XLSX.read(buffer, { type: "array", sheetRows: 150, sheets: ["members"] });
  const sheet = book.Sheets.members;
  if (!sheet?.["!ref"]) throw new Error("양식의 members 시트를 찾을 수 없어요.");
  const range = XLSX.utils.decode_range(sheet["!fullref"] ?? sheet["!ref"]);
  if (range.e.r >= 150) throw new Error("양식에 150행 이상 들어 있어요. 빈 행을 정리해주세요.");
  const rowAt = (r: number) => headers.map((_, c) => {
    const cell = sheet[XLSX.utils.encode_cell({ r, c })];
    return cell && !cell.f ? XLSX.utils.format_cell(cell).trim() : "";
  });
  if (rowAt(0).some((value, index) => value !== headers[index])) {
    throw new Error("템플릿의 첫 줄을 유지하고 명단을 입력해주세요.");
  }
  const roster: Array<GroupPerson & { sheetRow: number }> = [];
  for (let index = 1; index <= range.e.r; index++) {
    const [no, lastName, firstName, countryText, email, callingCode, phone, position, organization] = rowAt(index);
    if (/^(예시|example)/i.test(no) || ![lastName, firstName, countryText, email, callingCode, phone, position, organization].some(Boolean)) continue;
    const country = countryText.split("/").map(part => countries.get(part.trim().toLowerCase())).find(Boolean) ?? "";
    const dial = callingCode.replace(/\D/g, "");
    const phoneCountry = isKnownCountry(callingCode) ? callingCode.toUpperCase()
      : country && dialFor(country) === dial ? country
        : COUNTRY_DIALS.find(item => item.dial === dial)?.code ?? "";
    roster.push({ lastName, firstName, country, email, phoneCountry, phone, position, organization, sheetRow: index + 1 });
  }
  if (roster.length === 0 || roster.length > 99) throw new Error("단체원 명단을 1~99명 입력해주세요.");
  return roster;
}
