import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const workspaceId = typeof body?.workspaceId === "string" ? body.workspaceId : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!name || !workspaceId) return NextResponse.json({ error: "프로젝트 이름과 워크스페이스가 필요해요" }, { status: 400 });

  const membership = await prisma.workspaceMember.findFirst({
    where: { userId: user.id, workspaceId, workspace: { deletedAt: null } },
  });
  if (!membership) return NextResponse.json({ error: "워크스페이스 없음" }, { status: 400 });

  /*
   * 만든 사람의 본부에 바로 배정한다. 선택기는 내 본부 프로젝트만 보여 주므로
   * (project-visibility.ts) 배정 없이 만들면 만든 사람 목록에서도 사라진다.
   */
  const project = await prisma.project.create({
    data: {
      name, description: description || null, workspaceId: membership.workspaceId,
      ...(membership.divisionId ? {
        divisionId: membership.divisionId,
        divisionAssignments: { create: { divisionId: membership.divisionId } },
      } : {
        // 본부가 없는 사람은 프로젝트 멤버로 남겨 자기가 만든 프로젝트를 계속 고를 수 있게 한다.
        projectMembers: { create: { userId: user.id, role: "ADMIN" } },
      }),
    },
  });

  await logActivity({
    workspaceId: membership.workspaceId,
    userId: user.id,
    action: "project.created",
    meta: { projectId: project.id, name: project.name },
  });

  return NextResponse.json({ project });
}
