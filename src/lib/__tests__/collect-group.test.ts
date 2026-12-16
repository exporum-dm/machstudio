import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { normalizeCollectForm } from "@/lib/collect-form-config";
import { validateGroupRegistration } from "@/lib/collect-group";
import { groupRosterTemplate, parseGroupWorkbook } from "@/lib/collect-group-workbook";

const config = normalizeCollectForm({
  groupRegistration: { enabled: true, minimum: 2 },
  eventInfo: { eventDates: ["2027-01-27", "2027-01-28"] },
  consent: { thirdParty: { enabled: true } },
});
const representative = {
  lastName: "김", firstName: "대표", country: "KR", phoneCountry: "KR",
  phone: "01011112222", email: "Leader@example.com",
};
const member = {
  lastName: "이", firstName: "회원", country: "KR", phoneCountry: "KR",
  phone: "010-3333-4444", email: "member@example.com",
};
const submission = {
  submissionKey: "12345678-1234-4123-a123-123456789012", name: "우리  단체",
  visitDates: ["2027-01-27"], representative, members: [member],
  consent: { privacy: true, thirdParty: true, members: true },
};

describe("group registration", () => {
  it("counts the representative and normalizes all contact details", () => {
    const result = validateGroupRegistration(config, submission);
    expect(result.issues).toEqual([]);
    expect(result.name).toBe("우리 단체");
    expect(result.emails).toEqual(["leader@example.com", "member@example.com"]);
    expect(result.phones).toEqual(["+821011112222", "+821033334444"]);
  });

  it("rejects a roster below the configured minimum", () => {
    const result = validateGroupRegistration({ ...config, groupRegistration: { enabled: true, minimum: 20 } }, submission);
    expect(result.issues).toContainEqual(expect.objectContaining({ key: "members" }));
  });

  it("identifies duplicate addresses and normalized phone numbers on the member row", () => {
    const result = validateGroupRegistration(config, {
      ...submission, members: [{ ...member, email: "LEADER@example.com", phone: "+82 10 1111 2222" }],
    });
    expect(result.issues.map(issue => issue.key)).toEqual(["members.0.email", "members.0.phone"]);
  });

  it("validates dates and required consent", () => {
    const result = validateGroupRegistration(config, { ...submission, visitDates: ["2027-01-29"], consent: {} });
    expect(result.issues.map(issue => issue.key)).toEqual(["visitDates", "privacy", "thirdParty", "membersConsent"]);
  });
});

describe("group workbook import", () => {
  it("skips the sample, preserves leading zeroes and reports the Excel row", () => {
    const workbook = XLSX.read(groupRosterTemplate(), { type: "buffer", cellNF: true });
    const sheet = workbook.Sheets.members;
    expect(sheet.G3.z).toBe("@");
    XLSX.utils.sheet_add_aoa(sheet, [[1, "이", "회원", "대한민국 / South Korea", "member@example.com", "+82", "01033334444", "", ""]], { origin: "A4" });
    const bytes: ArrayBuffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
    expect(parseGroupWorkbook(bytes)).toEqual([{
      ...member, phone: "01033334444", position: "", organization: "", sheetRow: 4,
    }]);
  });
});
