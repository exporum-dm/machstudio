/**
 * 업무일지 "제안" 줄 — AI 커넥터(MCP)가 메일·문서에서 뽑은 할 일을 사람 칸에 넣는다(2026-12-14, A안).
 *
 * 제안 줄(suggestedAt 있음)은 일지 화면에 흐리게 보이고, 사람이 ✓ 하면 보통 줄(예정)이 되고 ✕ 하면 지워진다.
 * 주간 보고에는 들어가지 않는다 — 사람이 받아들이기 전까지는 "할 일"이 아니다.
 *
 * - 같은 근거(sourceKey)로는 두 번 넣지 않는다. 사람이 ✕ 로 지운 제안은 sourceKey 가 사라지므로
 *   다시 들어올 수 있다 — 그래서 커넥터는 날마다 "새로 온 메일"만 본다(호출하는 쪽 규칙).
 * - 칸 주인은 이름으로 받는다(없으면 토큰 주인 = 커넥터를 연결한 사람).
 * - 행사는 id 나 이름·줄임말("코엑", "[교박]")로 받는다.
 */
import { prisma } from "@/lib/prisma";
import { isValidDay } from "@/lib/worklog";

export const MAX_SUGGESTIONS = 50;

export interface SuggestionInput {
  content: string;
  date?: string | null;
  group?: string;
  category?: string;
  assignee?: string;
  common?: boolean;
  note?: string;
  sourceUrl?: string;
  sourceKey: string;
}

type Ctx = { workspaceId: string; userId: string };

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const nameKey = (v: string) => v.normalize("NFC").replace(/[\s[\]()]+/g, "").toLowerCase();
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const displayName = (u: { name: string | null; email: string }) => u.name || u.email.split("@")[0];

async function team(workspaceId: string) {
  const rows = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: { userId: true, user: { select: { name: true, email: true } } },
    orderBy: { joinedAt: "asc" },
  });
  return rows.map((m) => ({ id: m.userId, name: displayName(m.user), emailLocal: m.user.email.split("@")[0] }));
}

/** 행사 고르기 — id, 이름, 줄임말 순으로. 보관한 행사는 마지막 수단. */
export function matchGroup<T extends { id: string; name: string; aliases: string[]; archived: boolean }>(groups: T[], raw: string): T | null {
  const v = raw.trim();
  if (!v) return null;
  const byId = groups.find((g) => g.id === v);
  if (byId) return byId;
  const k = nameKey(v);
  const hits = groups.filter((g) => nameKey(g.name) === k || g.aliases.some((a) => nameKey(a) === k));
  return hits.find((g) => !g.archived) ?? hits[0] ?? null;
}

export async function listWorkGroups(ctx: Ctx) {
  const [groups, members, pending] = await Promise.all([
    prisma.workGroup.findMany({ where: { workspaceId: ctx.workspaceId }, orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] }),
    team(ctx.workspaceId),
    prisma.workEntry.count({ where: { workspaceId: ctx.workspaceId, suggestedAt: { not: null } } }),
  ]);
  return {
    groups: groups.map((g) => ({ id: g.id, name: g.name, aliases: g.aliases, archived: g.archived, startDate: day(g.startDate), endDate: day(g.endDate), projectId: g.projectId })),
    teamMembers: members.map((m) => m.name),
    me: members.find((m) => m.id === ctx.userId)?.name ?? null,
    pendingSuggestions: pending,
  } as const;
}

/** 하나라도 틀리면 아무것도 넣지 않는다. 이미 넣은 근거는 건너뛰고 그 수를 알려 준다. */
export async function suggestWorkEntries(ctx: Ctx, inputs: SuggestionInput[]) {
  if (!inputs.length) return { error: "넣을 제안이 없어요" } as const;
  if (inputs.length > MAX_SUGGESTIONS) return { error: `한 번에 최대 ${MAX_SUGGESTIONS}건까지예요` } as const;
  const [members, groups] = await Promise.all([
    team(ctx.workspaceId),
    prisma.workGroup.findMany({ where: { workspaceId: ctx.workspaceId }, select: { id: true, name: true, aliases: true, archived: true } }),
  ]);
  const now = new Date();
  const rows = [];
  const keys = new Set<string>();
  for (const [i, input] of inputs.entries()) {
    const at = `${i + 1}번째 제안`;
    const content = clip(input.content, 2000);
    if (!content) return { error: `${at}: content 가 비어 있어요` } as const;
    const sourceKey = clip(input.sourceKey, 500);
    if (!sourceKey) return { error: `${at}: sourceKey 가 비어 있어요(같은 메일로 두 번 넣지 않게 필요해요)` } as const;
    if (keys.has(sourceKey)) continue;
    keys.add(sourceKey);
    let date: Date | null = null;
    if (input.date !== undefined && input.date !== null && input.date !== "") {
      if (!isValidDay(input.date)) return { error: `${at}: 날짜는 YYYY-MM-DD 형식이어야 해요: ${input.date}` } as const;
      date = new Date(`${input.date}T00:00:00Z`);
    }
    const sourceUrl = clip(input.sourceUrl, 2000);
    if (sourceUrl) {
      try { if (!/^https?:$/.test(new URL(sourceUrl).protocol)) throw new Error(); } catch { return { error: `${at}: sourceUrl 은 http(s) 주소여야 해요` } as const; }
    }
    let groupId: string | null = null;
    if (input.group) {
      const g = matchGroup(groups, input.group);
      if (!g) return { error: `${at}: 행사 "${input.group}" 를 찾지 못했어요. 행사: ${groups.filter((x) => !x.archived).map((x) => x.name).join(", ")}` } as const;
      groupId = g.id;
    }
    const common = input.common === true;
    let owner = members.find((m) => m.id === ctx.userId);
    if (!common && input.assignee) {
      const k = nameKey(input.assignee);
      owner = members.find((m) => nameKey(m.name) === k || nameKey(m.emailLocal) === k);
      if (!owner) return { error: `${at}: 담당자 "${input.assignee}" 를 팀원 중에서 찾지 못했어요. 팀원: ${members.map((m) => m.name).join(", ")}` } as const;
    }
    if (!owner) return { error: "워크스페이스 멤버가 아니에요" } as const;
    rows.push({
      workspaceId: ctx.workspaceId, groupId, authorId: owner.id, authorName: owner.name, createdById: ctx.userId,
      date, common, sortOrder: -1, category: clip(input.category, 40), content, status: "planned",
      note: clip(input.note, 1000), suggestedAt: now, sourceUrl, sourceKey,
    });
  }
  const existing = await prisma.workEntry.findMany({
    where: { workspaceId: ctx.workspaceId, sourceKey: { in: rows.map((r) => r.sourceKey) } },
    select: { sourceKey: true },
  });
  const seen = new Set(existing.map((e) => e.sourceKey));
  const fresh = rows.filter((r) => !seen.has(r.sourceKey));
  const created = fresh.length ? await prisma.workEntry.createMany({ data: fresh, skipDuplicates: true }) : { count: 0 };
  return {
    added: created.count,
    skipped: rows.length - created.count,
    note: "제안은 업무일지에 흐리게 보이고, 사람이 ✓ 해야 일지에 들어가요.",
  } as const;
}
