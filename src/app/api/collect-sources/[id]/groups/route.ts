import { after, NextResponse } from "next/server";
import { sendGroupConfirmation } from "@/lib/collect-group-mail";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";

async function authorize(sourceId: string) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 }) };
  const source = await prisma.collectSource.findFirst({
    where: { id: sourceId, mode: "builder", deletedAt: null, workspace: { members: { some: { userId: user.id } } } },
    select: { id: true },
  });
  if (!source) return { error: NextResponse.json({ error: "등록 폼을 찾을 수 없어요." }, { status: 404 }) };
  return { sourceId: source.id };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize((await params).id);
  if (auth.error) return auth.error;
  const query = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(500, Math.floor(Number(query.get("page")) || 1)));
  const id = query.get("group");
  if (id) {
    const group = await prisma.collectGroupRegistration.findFirst({
      where: { id, sourceId: auth.sourceId },
      select: { id: true, name: true, visitDates: true, roster: true, emailStatus: true },
    });
    return group
      ? NextResponse.json({ group }, { headers: { "Cache-Control": "private, no-store" } })
      : NextResponse.json({ error: "단체 신청을 찾을 수 없어요." }, { status: 404 });
  }
  const search = query.get("q")?.trim().slice(0, 120);
  const where = { sourceId: auth.sourceId, ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}) };
  const [rows, total] = await Promise.all([
    prisma.collectGroupRegistration.findMany({
      where, skip: (page - 1) * 25, take: 25, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, visitDates: true, emails: true, emailStatus: true, createdAt: true },
    }),
    prisma.collectGroupRegistration.count({ where }),
  ]);
  const groups = rows.map(({ emails, ...row }) => ({ ...row, count: emails.length }));
  return NextResponse.json({ groups, total }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize((await params).id);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.group !== "string") return NextResponse.json({ error: "단체를 선택해주세요." }, { status: 400 });
  const group = await prisma.collectGroupRegistration.findFirst({
    where: { id: body.group, sourceId: auth.sourceId }, select: { id: true, emailStatus: true },
  });
  if (!group) return NextResponse.json({ error: "단체 신청을 찾을 수 없어요." }, { status: 404 });
  if (group.emailStatus !== "sent") after(() => sendGroupConfirmation(group.id));
  return NextResponse.json({ ok: true }, { status: 202 });
}
