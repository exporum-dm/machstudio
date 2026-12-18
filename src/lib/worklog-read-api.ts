/**
 * 업무일지 읽기 — MCP `list_my_work_entries` (worklog:read).
 *
 * 토큰 주인의 칸 + 공통 칸만 돌려준다. 다른 팀원 칸은 주지 않는다 — 개인 위키·할 일 추적이 목적이라
 * "내 일"만 있으면 되고, 남의 칸까지 밖으로 내보낼 이유가 없다.
 * 상태는 화면과 같은 규칙(effectiveStatus): 완료가 아니면 날짜가 지났을 때 진행, 아직이면 예정.
 */
import { prisma } from "@/lib/prisma";
import { effectiveStatus, isValidDay, type WorkStatus } from "@/lib/worklog";

export const MAX_WORKLOG_READ_DAYS = 120;

type Ctx = { workspaceId: string; userId: string };
type Input = { from: string; to: string; includeUndated?: boolean; today?: string };

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const dayMs = 86_400_000;

export async function listMyWorkEntries(ctx: Ctx, input: Input) {
  if (!isValidDay(input.from) || !isValidDay(input.to)) return { error: "from·to 는 YYYY-MM-DD 로 주세요." } as const;
  const from = new Date(`${input.from}T00:00:00Z`);
  const to = new Date(`${input.to}T00:00:00Z`);
  if (to < from) return { error: "to 가 from 보다 앞이에요." } as const;
  if ((to.getTime() - from.getTime()) / dayMs > MAX_WORKLOG_READ_DAYS) return { error: `조회 기간은 최대 ${MAX_WORKLOG_READ_DAYS}일이에요.` } as const;
  const today = input.today && isValidDay(input.today) ? input.today : kstToday();

  // 공통은 **내 본부의** 공통만(2026-12-18 — 업무일지는 본부끼리만 본다).
  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: ctx.userId, workspaceId: ctx.workspaceId } },
    select: { divisionId: true },
  });
  const mineOrCommon = {
    OR: [{ authorId: ctx.userId }, ...(member?.divisionId ? [{ common: true, divisionId: member.divisionId }] : [])],
  };
  const dateFilter = input.includeUndated
    ? { OR: [{ date: { gte: from, lte: to } }, { date: null }] }
    : { date: { gte: from, lte: to } };

  const [rows, groups] = await Promise.all([
    prisma.workEntry.findMany({
      where: { workspaceId: ctx.workspaceId, AND: [mineOrCommon, dateFilter] },
      orderBy: [{ date: "asc" }, { sortOrder: "asc" }],
      select: {
        id: true, groupId: true, authorId: true, date: true, common: true, category: true,
        content: true, status: true, result: true, note: true, updatedAt: true,
      },
    }),
    prisma.workGroup.findMany({ where: { workspaceId: ctx.workspaceId, ...(member?.divisionId ? { divisionId: member.divisionId } : {}) }, select: { id: true, name: true } }),
  ]);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));

  const entries = rows.map((e) => {
    const date = e.date ? e.date.toISOString().slice(0, 10) : null;
    return {
      id: e.id,
      date,
      column: e.common ? "common" : "mine",
      group: e.groupId ? groupName.get(e.groupId) ?? null : null,
      category: e.category,
      content: e.content,
      status: effectiveStatus(e.status as WorkStatus, date, today),
      result: e.result,
      note: e.note,
      updatedAt: e.updatedAt.toISOString(),
    };
  });
  return { today, from: input.from, to: input.to, entries, count: entries.length } as const;
}
