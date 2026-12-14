import { after } from "next/server";
import { EDUCATION_KOREA_2027_SOURCE } from "@/lib/collect-education-interest";

export function scheduleEducationEms(sourceId: string, registrationNo?: string) {
  if (sourceId !== EDUCATION_KOREA_2027_SOURCE || process.env.VERCEL_ENV !== "production" || !process.env.EDUCATION_EMS_API_KEY) return;
  after(async () => {
    try {
      const { flushEducationEms } = await import("@/lib/education-ems-delivery");
      await flushEducationEms({ registrationNo });
    } catch {
      console.warn("[education-ems] immediate delivery deferred");
    }
  });
}
