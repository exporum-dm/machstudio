import { flushEducationEms } from "@/lib/education-ems-delivery";
import { prisma } from "@/lib/prisma";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  const secrets = [process.env.CRON_SECRET, process.env.EDUCATION_EMS_RUNNER_KEY];
  if (!secrets.some((secret) => secret && auth === `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (process.env.VERCEL_ENV !== "production" || !process.env.EDUCATION_EMS_API_KEY) {
    return Response.json({ enabled: false }, { status: 503 });
  }
  const params = new URL(request.url).searchParams;
  if (params.get("retryBlocked") === "1") {
    await prisma.educationEmsDelivery.updateMany({
      where: { blocked: true },
      data: { blocked: false, attempts: 0, nextAttemptAt: new Date() },
    });
  }
  let sent = 0;
  let failed = 0;
  const single = params.get("single") === "1";
  for (let batch = 0; batch < (single ? 1 : 5); batch++) {
    const result = await flushEducationEms(single ? { limit: 1 } : {});
    sent += result.sent;
    failed += result.failed;
    if (result.sent + result.failed === 0) break;
  }
  const [total, delivered, blocked, errors] = await Promise.all([
    prisma.educationEmsDelivery.count(),
    prisma.educationEmsDelivery.count({ where: { deliveredAt: { not: null } } }),
    prisma.educationEmsDelivery.count({ where: { blocked: true } }),
    prisma.educationEmsDelivery.groupBy({
      by: ["errorKey"], where: { blocked: true }, _count: { _all: true },
    }),
  ]);
  return Response.json({ sent, failed, total, delivered, blocked, errors });
}
