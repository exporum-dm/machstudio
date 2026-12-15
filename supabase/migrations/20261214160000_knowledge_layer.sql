-- 업무 지식 층(LLM 위키) + 업무일지 "제안" 줄. 순수 추가라 재실행해도 안전하다.

ALTER TABLE "WorkEntry" ADD COLUMN IF NOT EXISTS "suggestedAt" TIMESTAMP(3);
ALTER TABLE "WorkEntry" ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "WorkEntry" ADD COLUMN IF NOT EXISTS "sourceKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "WorkEntry_workspaceId_sourceKey_key" ON "WorkEntry" ("workspaceId", "sourceKey");

CREATE TABLE IF NOT EXISTS "KnowledgeEntity" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "type" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "summary" TEXT NOT NULL DEFAULT '',
  "attrs" JSONB NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT '',
  "projectId" TEXT,
  "workGroupId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeEntity_workspaceId_type_key_key" ON "KnowledgeEntity" ("workspaceId", "type", "key");
CREATE INDEX IF NOT EXISTS "KnowledgeEntity_workspaceId_updatedAt_idx" ON "KnowledgeEntity" ("workspaceId", "updatedAt");

CREATE TABLE IF NOT EXISTS "KnowledgeRelation" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "fromId" TEXT NOT NULL REFERENCES "KnowledgeEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "toId" TEXT NOT NULL REFERENCES "KnowledgeEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeRelation_fromId_toId_kind_key" ON "KnowledgeRelation" ("fromId", "toId", "kind");
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_toId_idx" ON "KnowledgeRelation" ("toId");
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_workspaceId_idx" ON "KnowledgeRelation" ("workspaceId");

CREATE TABLE IF NOT EXISTS "KnowledgeEvidence" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "entityId" TEXT NOT NULL REFERENCES "KnowledgeEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "url" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL DEFAULT '',
  "quote" TEXT NOT NULL DEFAULT '',
  "occurredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeEvidence_entityId_sourceKey_key" ON "KnowledgeEvidence" ("entityId", "sourceKey");
CREATE INDEX IF NOT EXISTS "KnowledgeEvidence_workspaceId_occurredAt_idx" ON "KnowledgeEvidence" ("workspaceId", "occurredAt");

-- 메일에서 온 내용이라 브라우저(anon·authenticated)에서 직접 읽지 못하게 막는다. 서버(Prisma)만 쓴다.
ALTER TABLE "KnowledgeEntity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KnowledgeRelation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KnowledgeEvidence" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "KnowledgeEntity" FROM anon, authenticated;
REVOKE ALL ON "KnowledgeRelation" FROM anon, authenticated;
REVOKE ALL ON "KnowledgeEvidence" FROM anon, authenticated;
