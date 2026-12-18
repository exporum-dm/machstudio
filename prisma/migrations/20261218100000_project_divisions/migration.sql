CREATE TABLE "ProjectDivision" (
    "projectId" TEXT NOT NULL,
    "divisionId" TEXT NOT NULL,
    CONSTRAINT "ProjectDivision_pkey" PRIMARY KEY ("projectId", "divisionId"),
    CONSTRAINT "ProjectDivision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProjectDivision_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "WorkspaceDivision"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProjectDivision_divisionId_idx" ON "ProjectDivision"("divisionId");
ALTER TABLE "ProjectDivision" ENABLE ROW LEVEL SECURITY;

INSERT INTO "ProjectDivision" ("projectId", "divisionId")
SELECT p.id, d.id
FROM "Project" p
JOIN "WorkspaceDivision" d ON d.id = p."divisionId" AND d."workspaceId" = p."workspaceId";
