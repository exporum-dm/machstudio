import { kstDateString } from "@/lib/datetime";

export function educationToday(now = new Date()) {
  return kstDateString(now).replaceAll("-", "");
}

export function normalizeBirthDate(input: unknown, today: string): string | null {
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

export function normalizeName(value: unknown) {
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

export function normalizeEnglishName(value: unknown): string | null {
  if (typeof value !== "string" || Array.from(value.trim()).length > 100) return null;
  const compact = value.replace(/[\s'.-]/gu, "");
  return /^[A-Za-z]+$/.test(compact) ? compact : null;
}
