import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { collectAllBriefs } from "@/lib/brief/collect";
import { runReminders } from "@/lib/reminders";
import { sweepAdConnections } from "@/lib/ad-connection-sweep";

// 브리프 수집이 바깥 사이트 여러 곳을 읽으므로 기본 시간 제한보다 넉넉히.
export const maxDuration = 60;

// 매일 한 번 호출 — 모든 유지보수 작업을 묶음.
// Vercel Hobby cron 2개 한도 회피.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result: Record<string, unknown> = {};

  try {
    const { flushEducationEms } = await import("@/lib/education-ems-delivery");
    result.educationEms = await flushEducationEms();
  } catch {
    result.educationEms = { error: "delivery_deferred" };
  }

  // 1) 30일 지난 soft-deleted 영구 제거
  try {
    const cutoff = new Date(Date.now() - 30 * 86400_000);
    const [s, p, w] = await Promise.all([
      prisma.collectSource.deleteMany({ where: { deletedAt: { lt: cutoff } } }),
      prisma.project.deleteMany({ where: { deletedAt: { lt: cutoff } } }),
      prisma.workspace.deleteMany({ where: { deletedAt: { lt: cutoff } } }),
    ]);
    result.purgedSoftDeleted = { sources: s.count, projects: p.count, workspaces: w.count };
  } catch (e) {
    result.purgedSoftDeleted = { error: e instanceof Error ? e.message : String(e) };
  }

  // 2) 보관 정책 적용
  try {
    const policies = await prisma.collectRetentionPolicy.findMany();
    const retention: { sourceId: string; deleted: number }[] = [];
    for (const p of policies) {
      if (p.retainDays <= 0) continue;
      const cutoff = new Date(Date.now() - p.retainDays * 86400_000);
      const r = await prisma.collectRecord.deleteMany({
        where: { sourceId: p.sourceId, createdAt: { lt: cutoff } },
      });
      retention.push({ sourceId: p.sourceId, deleted: r.count });
    }
    result.retention = retention;
  } catch (e) {
    result.retention = { error: e instanceof Error ? e.message : String(e) };
  }

  // 3) 만료된 API 토큰 정리
  try {
    const expired = await prisma.apiToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    result.expiredTokens = expired.count;
  } catch (e) {
    result.expiredTokens = { error: e instanceof Error ? e.message : String(e) };
  }

  // 4) 브리프 자동 수집 — 기업마당·뉴스에서 새 후보를 긁어 온다(KST 09:00). 채택은 사람이 한다.
  try {
    const runs = await collectAllBriefs();
    result.briefCollect = runs.map((r) => ({
      briefId: r.briefId,
      added: r.added,
      errors: r.results.filter((x) => x.error).length,
    }));
  } catch (e) {
    result.briefCollect = { error: e instanceof Error ? e.message : String(e) };
  }

  // 5) 정기 알림 — 월간 엑스포럼 업로드·광고비 충전금 정산처럼 매달 업무일 기준으로 알린다(KST 09:00).
  try {
    result.reminders = await runReminders();
  } catch (e) {
    result.reminders = { error: e instanceof Error ? e.message : String(e) };
  }

  /**
   * 6) 광고 매체 연동 점검 — Meta 토큰 창을 앞으로 밀고, Google 갱신 토큰이 살아 있는지 본다.
   *
   * 야간 동기화는 보고 기간이 열린 폴더만 돌아서, 캠페인 사이의 공백 동안 토큰을 아무도
   * 건드리지 않는다. Meta 장기 토큰은 60일이라 행사 두 번 사이에 조용히 죽었다
   * (src/lib/ad-connection-sweep.ts 머리말).
   */
  try {
    result.adConnections = await sweepAdConnections();
  } catch (e) {
    result.adConnections = { error: e instanceof Error ? e.message : String(e) };
  }

  return NextResponse.json({ ok: true, ...result });
}
