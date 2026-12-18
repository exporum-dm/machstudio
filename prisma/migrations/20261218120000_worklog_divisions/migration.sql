-- 업무일지 본부 분리(2026-12-18). 운영 적용은 두 단계로 나눈다(배포가 마이그레이션을 적용하지 않는다):
--   1단계(배포 전) — 이 파일의 "PHASE 1". 지금 운영 코드가 그대로 돌아가도 되는 변경만.
--   2단계(배포 후) — "PHASE 2". 그 사이 옛 코드가 본부 없이 적은 줄을 채우고, 옛 unique 를 내린다.
-- 기존 일지·행사·주간보고는 전부 디지털혁신본부 것이다(퇴사자 줄 포함, 2026-12-18 확인).

-- PHASE 1 ---------------------------------------------------------------
ALTER TABLE "WorkEntry"    ADD COLUMN IF NOT EXISTS "divisionId" TEXT;
ALTER TABLE "WorkGroup"    ADD COLUMN IF NOT EXISTS "divisionId" TEXT;
ALTER TABLE "WeeklyReport" ADD COLUMN IF NOT EXISTS "divisionId" TEXT;

ALTER TABLE "WorkEntry"    ADD CONSTRAINT "WorkEntry_divisionId_fkey"    FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkGroup"    ADD CONSTRAINT "WorkGroup_divisionId_fkey"    FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WeeklyReport" ADD CONSTRAINT "WeeklyReport_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "WorkEntry_workspaceId_divisionId_date_idx" ON "WorkEntry"("workspaceId", "divisionId", "date");
CREATE INDEX IF NOT EXISTS "WorkGroup_divisionId_idx" ON "WorkGroup"("divisionId");
CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyReport_workspaceId_divisionId_reportDate_key" ON "WeeklyReport"("workspaceId", "divisionId", "reportDate");

-- 기존 행 → 그 워크스페이스의 디지털혁신본부
UPDATE "WorkEntry" e SET "divisionId" = d.id FROM "WorkspaceDivision" d
  WHERE e."divisionId" IS NULL AND d."workspaceId" = e."workspaceId" AND d.name = '디지털혁신본부';
UPDATE "WorkGroup" g SET "divisionId" = d.id FROM "WorkspaceDivision" d
  WHERE g."divisionId" IS NULL AND d."workspaceId" = g."workspaceId" AND d.name = '디지털혁신본부';
UPDATE "WeeklyReport" r SET "divisionId" = d.id FROM "WorkspaceDivision" d
  WHERE r."divisionId" IS NULL AND d."workspaceId" = r."workspaceId" AND d.name = '디지털혁신본부';

-- PHASE 2 (배포 후) -------------------------------------------------------
-- 옛 코드가 1단계~배포 사이에 적은 줄: 사람 칸은 칸 주인 본부, 나머지는 디지털혁신본부.
-- UPDATE "WorkEntry" e SET "divisionId" = m."divisionId" FROM "WorkspaceMember" m
--   WHERE e."divisionId" IS NULL AND NOT e.common AND m."userId" = e."authorId" AND m."workspaceId" = e."workspaceId" AND m."divisionId" IS NOT NULL;
-- (위 PHASE 1 의 UPDATE 세 줄을 다시 실행)
-- DROP INDEX IF EXISTS "WeeklyReport_workspaceId_reportDate_key";
