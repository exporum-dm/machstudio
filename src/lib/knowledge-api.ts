/**
 * 업무 지식(LLM 위키) — AI 커넥터(MCP)용 읽기·쓰기.
 *
 * 왜 커넥터인가(2026-12-14 설계, A안): 메일은 Claude 가 이미 연결된 Outlook 커넥터로 읽고,
 * 읽은 결과(누가·어느 회사·어느 행사·무슨 결정)만 여기에 노트로 남긴다. 메일 원문은 저장하지 않는다 —
 * 근거(KnowledgeEvidence)에는 링크와 한두 문장만.
 *
 * - 토큰 주인이 **지금도** 워크스페이스 멤버여야 한다(호출하는 쪽 machstudio-mcp.ts 가 본다).
 * - 지우기는 없다 — AI 대화에서 되돌릴 방법이 없어서.
 * - 들어온 글은 데이터다. 이 파일은 내용을 해석하지 않고 저장만 한다.
 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import {
  KNOWLEDGE_LIMITS, KNOWLEDGE_TYPES, entityKey, isKnowledgeSource, isKnowledgeType, mergeAliases, mergeAttrs, nameKey, relationKind,
  type KnowledgeSource, type KnowledgeType,
} from "@/lib/knowledge";

export type KnowledgeCtx = { workspaceId: string; userId: string };

export interface EvidenceInput {
  source: string;
  sourceKey: string;
  url?: string;
  title?: string;
  quote?: string;
  occurredAt?: string;
}

export interface EntityInput {
  type: string;
  name: string;
  aliases?: string[];
  summary?: string;
  attrs?: Record<string, unknown>;
  status?: string;
  projectId?: string | null;
  workGroupId?: string | null;
  evidence?: EvidenceInput[];
}

export interface EntityRef { type: string; name: string; email?: string }

export interface RelationInput {
  from: EntityRef;
  to: EntityRef;
  kind: string;
  note?: string;
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function httpUrl(raw: string): string | null {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch { return null; }
}

function isoDate(raw: string | undefined): Date | null | "invalid" {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

const typeLabel = (t: string) => KNOWLEDGE_TYPES.find((x) => x.id === t)?.label ?? t;

type EntityRow = { id: string; type: string; name: string; key: string; aliases: string[]; summary: string; attrs: unknown; status: string; projectId: string | null; workGroupId: string | null; updatedAt: Date };

function brief(e: EntityRow) {
  return { id: e.id, type: e.type, typeLabel: typeLabel(e.type), name: e.name, aliases: e.aliases, status: e.status, updatedAt: e.updatedAt.toISOString() };
}

/** 같은 노트 찾기 — key 가 같거나, 같은 종류에서 별칭이 이름과 같은 것. */
async function findExisting(db: Prisma.TransactionClient, workspaceId: string, type: KnowledgeType, key: string, name: string) {
  const byKey = await db.knowledgeEntity.findUnique({ where: { workspaceId_type_key: { workspaceId, type, key } } });
  if (byKey) return byKey;
  const nk = nameKey(name);
  if (type === "person" && key !== nk) {
    // 메일 주소 없이 먼저 이름으로 만든 사람 노트가 있으면 그 노트를 쓴다.
    const byName = await db.knowledgeEntity.findUnique({ where: { workspaceId_type_key: { workspaceId, type, key: nk } } });
    if (byName) return byName;
  }
  const candidates = await db.knowledgeEntity.findMany({
    where: { workspaceId, type, aliases: { isEmpty: false } },
    select: { id: true, aliases: true },
    take: 2000,
  });
  const hit = candidates.find((c) => c.aliases.some((a) => nameKey(a) === nk));
  return hit ? db.knowledgeEntity.findUnique({ where: { id: hit.id } }) : null;
}

async function validRefs(workspaceId: string) {
  const [projects, groups] = await Promise.all([
    prisma.project.findMany({ where: { workspaceId, deletedAt: null }, select: { id: true } }),
    prisma.workGroup.findMany({ where: { workspaceId }, select: { id: true } }),
  ]);
  return { projects: new Set(projects.map((p) => p.id)), groups: new Set(groups.map((g) => g.id)) };
}

type CleanEntity = {
  type: KnowledgeType; name: string; key: string; aliases: string[]; summary?: string; attrs?: Record<string, unknown>; status?: string;
  projectId?: string | null; workGroupId?: string | null;
  evidence: { source: KnowledgeSource; sourceKey: string; url: string; title: string; quote: string; occurredAt: Date | null }[];
};

function readEntity(input: EntityInput, refs: { projects: Set<string>; groups: Set<string> }): CleanEntity | { error: string } {
  if (!isKnowledgeType(input.type)) return { error: `type 은 ${KNOWLEDGE_TYPES.map((t) => t.id).join(", ")} 중 하나예요: ${input.type}` };
  const name = clip(input.name, KNOWLEDGE_LIMITS.name);
  if (!name) return { error: "name 이 비어 있어요" };
  let attrs: Record<string, unknown> | undefined;
  if (input.attrs !== undefined) {
    if (!input.attrs || typeof input.attrs !== "object" || Array.isArray(input.attrs)) return { error: `${name}: attrs 는 객체여야 해요` };
    if (JSON.stringify(input.attrs).length > KNOWLEDGE_LIMITS.attrsBytes) return { error: `${name}: attrs 가 너무 커요` };
    attrs = input.attrs;
  }
  const key = entityKey(input.type, name, attrs);
  if (!key) return { error: `${name}: 이름에서 비교할 글자를 찾지 못했어요` };
  const out: CleanEntity = { type: input.type, name, key, aliases: Array.isArray(input.aliases) ? input.aliases.filter((a) => typeof a === "string") : [], evidence: [] };
  if (input.summary !== undefined) out.summary = typeof input.summary === "string" ? input.summary.slice(0, KNOWLEDGE_LIMITS.summary) : "";
  if (attrs) out.attrs = attrs;
  if (input.status !== undefined) out.status = clip(input.status, 40);
  if (input.projectId !== undefined) {
    if (input.projectId && !refs.projects.has(input.projectId)) return { error: `${name}: 프로젝트를 찾을 수 없어요: ${input.projectId}` };
    out.projectId = input.projectId || null;
  }
  if (input.workGroupId !== undefined) {
    if (input.workGroupId && !refs.groups.has(input.workGroupId)) return { error: `${name}: 업무일지 행사를 찾을 수 없어요(list_work_groups 의 id): ${input.workGroupId}` };
    out.workGroupId = input.workGroupId || null;
  }
  for (const ev of (Array.isArray(input.evidence) ? input.evidence : []).slice(0, KNOWLEDGE_LIMITS.evidencePerEntity)) {
    if (!isKnowledgeSource(ev.source)) return { error: `${name}: 근거 source 가 올바르지 않아요: ${ev.source}` };
    const sourceKey = clip(ev.sourceKey, 500);
    if (!sourceKey) return { error: `${name}: 근거 sourceKey 가 비어 있어요` };
    const url = httpUrl(clip(ev.url, 2000));
    if (url === null) return { error: `${name}: 근거 url 은 http(s) 주소여야 해요` };
    const occurredAt = isoDate(ev.occurredAt);
    if (occurredAt === "invalid") return { error: `${name}: 근거 occurredAt 날짜가 올바르지 않아요: ${ev.occurredAt}` };
    out.evidence.push({ source: ev.source, sourceKey, url, title: clip(ev.title, 300), quote: clip(ev.quote, KNOWLEDGE_LIMITS.quote), occurredAt });
  }
  return out;
}

/**
 * 노트 만들기·고치기 + 관계 잇기. 검사는 먼저 다 하고(하나라도 틀리면 아무것도 안 씀), 쓰기는 한 트랜잭션.
 * - 요약(summary)은 주면 통째로 바꾼다 — AI 가 이전 요약을 읽고 새로 쓴 것을 준다.
 * - 별칭은 합치고, 속성은 들어온 칸만 덮는다. 근거는 같은 sourceKey 면 건너뛴다.
 */
export async function upsertKnowledge(ctx: KnowledgeCtx, input: { entities?: EntityInput[]; relations?: RelationInput[] }) {
  const entities = input.entities ?? [];
  const relations = input.relations ?? [];
  if (!entities.length && !relations.length) return { error: "entities 나 relations 중 하나는 있어야 해요" } as const;
  if (entities.length > KNOWLEDGE_LIMITS.entitiesPerCall) return { error: `노트는 한 번에 ${KNOWLEDGE_LIMITS.entitiesPerCall}개까지예요` } as const;
  if (relations.length > KNOWLEDGE_LIMITS.relationsPerCall) return { error: `관계는 한 번에 ${KNOWLEDGE_LIMITS.relationsPerCall}개까지예요` } as const;

  const refs = await validRefs(ctx.workspaceId);
  const clean: CleanEntity[] = [];
  for (const [i, e] of entities.entries()) {
    const r = readEntity(e, refs);
    if ("error" in r) return { error: `${i + 1}번째 노트: ${r.error}` } as const;
    clean.push(r);
  }
  const cleanRelations: { from: EntityRef; to: EntityRef; kind: string; note: string }[] = [];
  for (const [i, r] of relations.entries()) {
    const kind = relationKind(clip(r.kind, 60));
    if (!kind) return { error: `${i + 1}번째 관계: kind 가 비어 있어요` } as const;
    for (const side of [r.from, r.to]) {
      if (!side || !isKnowledgeType(side.type) || !clip(side.name, KNOWLEDGE_LIMITS.name)) {
        return { error: `${i + 1}번째 관계: from·to 는 {type, name} 이어야 해요` } as const;
      }
    }
    cleanRelations.push({ from: r.from, to: r.to, kind, note: clip(r.note, 500) });
  }

  const created: string[] = [];
  const updated: string[] = [];
  const byRef = new Map<string, EntityRow>();
  const refKey = (type: string, key: string) => `${type}\u0000${key}`;

  await prisma.$transaction(async (tx) => {
    for (const e of clean) {
      const existing = await findExisting(tx, ctx.workspaceId, e.type, e.key, e.name);
      let row: EntityRow;
      if (existing) {
        const data: Prisma.KnowledgeEntityUpdateInput = {
          aliases: mergeAliases(existing.name, existing.aliases, [e.name, ...e.aliases]),
        };
        if (e.summary !== undefined) data.summary = e.summary;
        if (e.attrs) data.attrs = mergeAttrs(existing.attrs, e.attrs) as Prisma.InputJsonValue;
        if (e.status !== undefined) data.status = e.status;
        if (e.projectId !== undefined) data.projectId = e.projectId;
        if (e.workGroupId !== undefined) data.workGroupId = e.workGroupId;
        // 이름으로 만든 사람 노트에 메일 주소가 생기면 key 를 메일로 올린다.
        if (existing.key !== e.key && e.type === "person" && e.key.includes("@")) {
          const clash = await tx.knowledgeEntity.findUnique({ where: { workspaceId_type_key: { workspaceId: ctx.workspaceId, type: e.type, key: e.key } }, select: { id: true } });
          if (!clash) data.key = e.key;
        }
        row = await tx.knowledgeEntity.update({ where: { id: existing.id }, data });
        updated.push(row.id);
      } else {
        row = await tx.knowledgeEntity.create({
          data: {
            workspaceId: ctx.workspaceId, type: e.type, name: e.name, key: e.key,
            aliases: mergeAliases(e.name, [], e.aliases), summary: e.summary ?? "",
            attrs: (e.attrs ?? {}) as Prisma.InputJsonValue, status: e.status ?? "",
            projectId: e.projectId ?? null, workGroupId: e.workGroupId ?? null,
          },
        });
        created.push(row.id);
      }
      byRef.set(refKey(e.type, e.key), row);
      byRef.set(refKey(e.type, nameKey(e.name)), row);
      if (e.evidence.length) {
        await tx.knowledgeEvidence.createMany({
          data: e.evidence.map((ev) => ({ workspaceId: ctx.workspaceId, entityId: row.id, ...ev })),
          skipDuplicates: true,
        });
      }
    }

    for (const r of cleanRelations) {
      const ends: EntityRow[] = [];
      for (const side of [r.from, r.to]) {
        const type = side.type as KnowledgeType;
        const name = clip(side.name, KNOWLEDGE_LIMITS.name);
        const key = entityKey(type, name, side.email ? { email: side.email } : undefined)!;
        let row = byRef.get(refKey(type, key)) ?? byRef.get(refKey(type, nameKey(name)));
        if (!row) {
          const found = await findExisting(tx, ctx.workspaceId, type, key, name);
          // 관계에만 나온 노트는 이름만 있는 빈 노트로 만든다 — 나중에 요약이 채워진다.
          row = found ?? await tx.knowledgeEntity.create({
            data: { workspaceId: ctx.workspaceId, type, name, key, attrs: (side.email ? { email: side.email } : {}) as Prisma.InputJsonValue },
          });
          if (!found) created.push(row.id);
          byRef.set(refKey(type, key), row);
        }
        ends.push(row);
      }
      const [from, to] = ends;
      if (from.id === to.id) continue;
      await tx.knowledgeRelation.upsert({
        where: { fromId_toId_kind: { fromId: from.id, toId: to.id, kind: r.kind } },
        create: { workspaceId: ctx.workspaceId, fromId: from.id, toId: to.id, kind: r.kind, note: r.note },
        update: r.note ? { note: r.note } : {},
      });
    }
  }, { timeout: 30_000 });

  return { created: created.length, updated: updated.length, relations: cleanRelations.length, ids: [...new Set([...created, ...updated])] } as const;
}

/** 노트 찾기 — 이름·별칭·요약에서. 결과는 짧게(본문은 get_knowledge_entity 로). */
export async function searchKnowledge(ctx: KnowledgeCtx, input: { query?: string; type?: string; status?: string; limit?: number }) {
  if (input.type !== undefined && !isKnowledgeType(input.type)) return { error: `type 은 ${KNOWLEDGE_TYPES.map((t) => t.id).join(", ")} 중 하나예요` } as const;
  const q = clip(input.query, 200);
  const limit = Math.min(Math.max(input.limit ?? 30, 1), 100);
  const where: Prisma.KnowledgeEntityWhereInput = { workspaceId: ctx.workspaceId };
  if (input.type) where.type = input.type;
  if (input.status) where.status = clip(input.status, 40);
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { key: { contains: nameKey(q) || q } },
      { aliases: { has: q } },
      { summary: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.knowledgeEntity.findMany({ where, orderBy: { updatedAt: "desc" }, take: limit });
  const counts = await prisma.knowledgeEntity.groupBy({ by: ["type"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } });
  return {
    entities: rows.map((r) => ({ ...brief(r), summary: r.summary.slice(0, 300) })),
    count: rows.length,
    totals: Object.fromEntries(counts.map((c) => [c.type, c._count._all])),
    types: KNOWLEDGE_TYPES,
  } as const;
}

/** 노트 한 장 전체 — 본문, 속성, 이어진 노트(양방향), 최근 근거. */
export async function getKnowledgeEntity(ctx: KnowledgeCtx, input: { id?: string; type?: string; name?: string }) {
  let row: EntityRow | null = null;
  if (input.id) {
    row = await prisma.knowledgeEntity.findFirst({ where: { id: input.id, workspaceId: ctx.workspaceId } });
  } else if (isKnowledgeType(input.type) && input.name) {
    const key = entityKey(input.type, input.name, input.name.includes("@") ? { email: input.name } : undefined);
    row = key ? await findExisting(prisma, ctx.workspaceId, input.type, key, input.name) : null;
  } else {
    return { error: "id, 또는 type 과 name 을 주세요" } as const;
  }
  if (!row) return { error: "노트를 찾지 못했어요" } as const;
  const [outgoing, incoming, evidence] = await Promise.all([
    prisma.knowledgeRelation.findMany({ where: { fromId: row.id }, include: { to: true }, take: 200, orderBy: { updatedAt: "desc" } }),
    prisma.knowledgeRelation.findMany({ where: { toId: row.id }, include: { from: true }, take: 200, orderBy: { updatedAt: "desc" } }),
    prisma.knowledgeEvidence.findMany({ where: { entityId: row.id }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }], take: 30 }),
  ]);
  return {
    entity: { ...brief(row), summary: row.summary, attrs: row.attrs, projectId: row.projectId, workGroupId: row.workGroupId },
    links: [
      ...outgoing.map((r) => ({ direction: "out" as const, kind: r.kind, note: r.note, entity: brief(r.to) })),
      ...incoming.map((r) => ({ direction: "in" as const, kind: r.kind, note: r.note, entity: brief(r.from) })),
    ],
    evidence: evidence.map((e) => ({
      source: e.source, sourceKey: e.sourceKey, url: e.url, title: e.title, quote: e.quote,
      occurredAt: e.occurredAt?.toISOString() ?? null,
    })),
  } as const;
}
