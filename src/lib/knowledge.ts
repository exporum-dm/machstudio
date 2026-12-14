/**
 * 업무 지식(LLM 위키) — 서버·화면이 같이 쓰는 규칙(DB 없음, 테스트하기 쉽게).
 *
 * 노트 한 장 = KnowledgeEntity. 같은 종류(type) 안에서 key 가 같으면 같은 노트다.
 * key 는 이름을 정규화한 값 — "현대 그린푸드"와 "현대그린푸드"가 두 장이 되지 않게.
 * 사람은 메일 주소가 있으면 그게 key 다(동명이인·영문 이름 표기 차이를 피한다).
 */

export const KNOWLEDGE_TYPES = [
  { id: "event", label: "행사" },
  { id: "organization", label: "회사·기관" },
  { id: "person", label: "사람" },
  { id: "deal", label: "제안·거래" },
  { id: "meeting", label: "미팅" },
  { id: "document", label: "문서" },
  { id: "decision", label: "결정" },
  { id: "topic", label: "주제" },
] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number]["id"];

export function isKnowledgeType(v: unknown): v is KnowledgeType {
  return typeof v === "string" && KNOWLEDGE_TYPES.some((t) => t.id === v);
}

export const KNOWLEDGE_SOURCES = ["outlook", "sharepoint", "drive", "teams", "machstudio", "manual"] as const;
export type KnowledgeSource = (typeof KNOWLEDGE_SOURCES)[number];

export function isKnowledgeSource(v: unknown): v is KnowledgeSource {
  return typeof v === "string" && (KNOWLEDGE_SOURCES as readonly string[]).includes(v);
}

/** 한 번에 받는 양 — 메일 몇십 통을 한 번에 정리해도 넉넉하고, 실수로 수천 건을 붓지는 못하게. */
export const KNOWLEDGE_LIMITS = {
  entitiesPerCall: 50,
  relationsPerCall: 100,
  evidencePerEntity: 10,
  aliases: 20,
  name: 200,
  summary: 20_000,
  quote: 1_000,
  attrsBytes: 8_000,
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 이름 비교용 — 유니코드 정규화, 공백·구두점 제거, 소문자. "(주)" "주식회사" 같은 법인 표기도 뗀다. */
export function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\(주\)|㈜|주식회사|\binc\.?|\bco\.,?\s*ltd\.?|\bltd\.?|\bcorp\.?/g, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** 노트의 key — 사람은 메일 주소(있으면), 나머지는 이름. 빈 값이면 null(저장 불가). */
export function entityKey(type: KnowledgeType, name: string, attrs?: Record<string, unknown>): string | null {
  if (type === "person") {
    const email = typeof attrs?.email === "string" ? attrs.email.trim().toLowerCase() : "";
    if (EMAIL.test(email)) return email;
  }
  const key = nameKey(name);
  return key || null;
}

/** 별칭 합치기 — 원래 이름과 겹치거나 비어 있는 것은 빼고, 순서는 먼저 온 것부터. */
export function mergeAliases(name: string, existing: string[], incoming: string[]): string[] {
  const own = nameKey(name);
  const seen = new Set<string>([own]);
  const out: string[] = [];
  for (const raw of [...existing, ...incoming]) {
    const v = typeof raw === "string" ? raw.trim().slice(0, KNOWLEDGE_LIMITS.name) : "";
    const k = nameKey(v);
    if (!v || !k || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= KNOWLEDGE_LIMITS.aliases) break;
  }
  return out;
}

/** 속성 합치기 — 들어온 칸만 덮는다. null 을 주면 그 칸을 지운다. */
export function mergeAttrs(existing: unknown, incoming: Record<string, unknown> | undefined): Record<string, unknown> {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...(existing as Record<string, unknown>) } : {};
  for (const [k, v] of Object.entries(incoming ?? {})) {
    if (v === null) delete base[k];
    else base[k] = v;
  }
  return base;
}

/** 관계 이름 — 소문자 snake 로 맞춘다("Works At" → "works_at"). */
export function relationKind(v: string): string {
  return v.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 40);
}

export function isEmail(v: string) {
  return EMAIL.test(v);
}
