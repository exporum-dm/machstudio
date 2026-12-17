import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

const name = z.string().trim().min(1).max(60);
const identifier = z.string().min(1).max(100);
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name }),
  z.object({ action: z.literal("rename"), divisionId: identifier, name }),
  z.object({
    action: z.literal("assign"),
    divisionId: identifier.nullable(),
    kind: z.enum(["members", "projects"]),
    ids: z.array(identifier).min(1).max(100),
  }),
]);

async function authorize(workspaceId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  const membership = await prisma.workspaceMember.findFirst({
    where: { userId: user.id, workspaceId, workspace: { deletedAt: null }, role: { in: ["OWNER", "ADMIN"] } },
    select: { id: true },
  });
  if (!membership) return NextResponse.json({ error: "본부를 관리할 권한이 없어요." }, { status: 403 });
}

async function readOrganization(workspaceId: string) {
  const [divisions, members, projects] = await prisma.$transaction([
    prisma.workspaceDivision.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { id: true, divisionId: true, user: { select: { name: true, email: true } } },
      orderBy: { joinedAt: "asc" },
    }),
    prisma.project.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true, divisionId: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { divisions, members, projects };
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await authorize(id);
  if (denied) return denied;
  return NextResponse.json(await readOrganization(id));
}

class InvalidAssignment extends Error {}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: workspaceId } = await params;
  const denied = await authorize(workspaceId);
  if (denied) return denied;
  const input = change.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "본부 이름이나 선택한 항목을 확인해 주세요." }, { status: 400 });
  const data = input.data;

  try {
    let selectedDivisionId: string | null = null;
    switch (data.action) {
      case "create": {
        const division = await prisma.workspaceDivision.create({ data: { workspaceId, name: data.name } });
        selectedDivisionId = division.id;
        break;
      }
      case "rename": {
        const renamed = await prisma.workspaceDivision.updateMany({
          where: { id: data.divisionId, workspaceId },
          data: { name: data.name },
        });
        if (!renamed.count) throw new InvalidAssignment();
        selectedDivisionId = data.divisionId;
        break;
      }
      case "assign": {
        const { divisionId, kind } = data;
        const ids = [...new Set(data.ids)];
        await prisma.$transaction(async (tx) => {
          if (divisionId && !await tx.workspaceDivision.findFirst({
            where: { id: divisionId, workspaceId },
            select: { id: true },
          })) throw new InvalidAssignment();

          const where = { workspaceId, id: { in: ids } };
          const updated = kind === "members"
            ? await tx.workspaceMember.updateMany({ where, data: { divisionId } })
            : await tx.project.updateMany({ where: { ...where, deletedAt: null }, data: { divisionId } });
          if (updated.count !== ids.length) throw new InvalidAssignment();
        });
        selectedDivisionId = divisionId;
        break;
      }
    }
    return NextResponse.json({ ...await readOrganization(workspaceId), selectedDivisionId });
  } catch (error) {
    if (error instanceof InvalidAssignment) {
      return NextResponse.json({ error: "이 워크스페이스에서 본부나 배정할 항목을 찾을 수 없어요." }, { status: 404 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "같은 이름의 본부가 이미 있어요." }, { status: 409 });
    }
    throw error;
  }
}
