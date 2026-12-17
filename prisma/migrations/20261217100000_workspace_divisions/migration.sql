CREATE TABLE "WorkspaceDivision" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    CONSTRAINT "WorkspaceDivision_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "WorkspaceMember" ADD COLUMN "divisionId" TEXT;
ALTER TABLE "Project" ADD COLUMN "divisionId" TEXT;

CREATE UNIQUE INDEX "WorkspaceDivision_workspaceId_name_key" ON "WorkspaceDivision"("workspaceId", "name");
CREATE INDEX "WorkspaceMember_divisionId_idx" ON "WorkspaceMember"("divisionId");
CREATE INDEX "Project_divisionId_idx" ON "Project"("divisionId");

ALTER TABLE "WorkspaceDivision" ADD CONSTRAINT "WorkspaceDivision_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Project" ADD CONSTRAINT "Project_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkspaceDivision" ENABLE ROW LEVEL SECURITY;
