import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { checkSuperAdminAccess } from "@/lib/super-admin-server";
import { PROJECT_LIST_INCLUDE, visibleProjectsWhere } from "@/lib/project-visibility";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const { id } = await params;

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: id } },
    include: { workspace: true },
  });

  if (!membership) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  if (membership.workspace.deletedAt) return NextResponse.json({ error: "삭제된 워크스페이스" }, { status: 404 });

  // 선택기에는 내 본부의 프로젝트만 — 규칙은 project-visibility.ts.
  const projects = await prisma.project.findMany({
    where: {
      workspaceId: id,
      ...visibleProjectsWhere({ userId: user.id, divisionId: membership.divisionId, isSuperAdmin: await checkSuperAdminAccess(user) }),
    },
    orderBy: { createdAt: "asc" },
    include: PROJECT_LIST_INCLUDE,
  });

  return NextResponse.json({
    workspace: {
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      role: membership.role,
      // 약관 전문 템플릿 — 워크스페이스 설정에서 편집하고 등록 폼이 상속한다.
      privacyBodyTemplate: membership.workspace.privacyBodyTemplate,
      marketingBodyTemplate: membership.workspace.marketingBodyTemplate,
      // 법률 문구 생성기의 조직 정보(회사명·주소·담당 이메일) — WorkspaceLegalProfile 모양.
      legalProfile: membership.workspace.legalProfile,
      // 유입경로 도넛 차트 채널별 사용자 지정 색 — { "네이버": "#hex", ... }.
      channelColors: membership.workspace.channelColors,
    },
    projects,
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const { id } = await params;
  const body = await request.json();
  const { name, privacyBodyTemplate, marketingBodyTemplate, legalProfile, channelColors } = body ?? {};

  /**
   * 이름과 약관 템플릿은 **따로 저장된다** — 템플릿만 바꾸는 호출에 이름을 요구하면
   * 워크스페이스 설정 화면이 이름을 매번 함께 보내야 하고, 그러면 옛 스냅샷이 이름을 되돌린다.
   * 그래서 보낸 키만 반영한다(기존 name-only 호출은 그대로 동작).
   */
  const wantsName = name !== undefined;
  const wantsTemplates = privacyBodyTemplate !== undefined || marketingBodyTemplate !== undefined;
  const wantsLegalProfile = legalProfile !== undefined;
  const wantsChannelColors = channelColors !== undefined;
  if (!wantsName && !wantsTemplates && !wantsLegalProfile && !wantsChannelColors) {
    return NextResponse.json({ error: "바꿀 값이 없어요" }, { status: 400 });
  }
  if (wantsName && !name?.trim()) {
    return NextResponse.json({ error: "이름을 입력해주세요" }, { status: 400 });
  }
  // 빈 문자열은 "템플릿 없음"(null)으로 저장한다 — 상속 판정이 trim 기준이라 저장도 같은 기준.
  const asTemplate = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  // 객체가 아니면 "설정 안 함". Json 컬럼을 비우는 건 그냥 null 이 아니라 Prisma.DbNull 이다.
  const asLegalProfile = (v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull =>
    v && typeof v === "object" ? (v as Prisma.InputJsonValue) : Prisma.DbNull;
  // hex 아닌 값은 조용히 버린다 — 이 값이 그대로 도넛 차트의 inline style 로 들어가므로
  // 형식을 여기서 강제해야 저장 단계에서 잘못된 값이 걸러진다. 키는 도넛 라벨과 같은
  // 기준(trim + 소문자)으로 정규화해야 조회 시 그대로 매칭된다.
  const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const asChannelColors = (v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return Prisma.DbNull;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
      const label = key.trim().toLowerCase();
      if (!label || typeof value !== "string" || !HEX_COLOR.test(value.trim())) continue;
      out[label] = value.trim();
    }
    return Object.keys(out).length > 0 ? out : Prisma.DbNull;
  };

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: id } },
    include: { workspace: true },
  });
  if (!membership || !["OWNER", "ADMIN"].includes(membership.role)) {
    return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  }

  const before = membership.workspace.name;
  const workspace = await prisma.workspace.update({
    where: { id },
    data: {
      ...(wantsName && { name: name.trim() }),
      ...(privacyBodyTemplate !== undefined && { privacyBodyTemplate: asTemplate(privacyBodyTemplate) }),
      ...(marketingBodyTemplate !== undefined && { marketingBodyTemplate: asTemplate(marketingBodyTemplate) }),
      ...(wantsLegalProfile && { legalProfile: asLegalProfile(legalProfile) }),
      ...(wantsChannelColors && { channelColors: asChannelColors(channelColors) }),
    },
  });

  if (wantsName) {
    await logActivity({
      workspaceId: id,
      userId: user.id,
      action: "workspace.renamed",
      meta: { before, after: workspace.name },
    });
  }
  if (wantsTemplates) {
    // 전문 본문은 로그에 남기지 않는다 — 어떤 것을 바꿨는지만.
    await logActivity({
      workspaceId: id,
      userId: user.id,
      action: "workspace.consent_template_updated",
      meta: {
        privacy: privacyBodyTemplate !== undefined,
        marketing: marketingBodyTemplate !== undefined,
      },
    });
  }
  if (wantsLegalProfile) {
    await logActivity({
      workspaceId: id,
      userId: user.id,
      action: "workspace.legal_profile_updated",
      meta: {},
    });
  }
  if (wantsChannelColors) {
    await logActivity({
      workspaceId: id,
      userId: user.id,
      action: "workspace.channel_colors_updated",
      meta: {},
    });
  }

  return NextResponse.json({ workspace });
}

// 워크스페이스 삭제 (soft-delete) — OWNER만 가능. 확인 이름 일치 필수.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const confirmName = typeof body.confirmName === "string" ? body.confirmName.trim() : "";
  if (!confirmName) return NextResponse.json({ error: "워크스페이스 이름 확인이 필요합니다." }, { status: 400 });

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: id } },
    include: { workspace: true },
  });
  if (!membership) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  if (membership.role !== "OWNER") {
    return NextResponse.json({ error: "워크스페이스 OWNER만 삭제할 수 있습니다." }, { status: 403 });
  }
  if (membership.workspace.deletedAt) {
    return NextResponse.json({ error: "이미 삭제된 워크스페이스입니다." }, { status: 404 });
  }
  if (membership.workspace.name !== confirmName) {
    return NextResponse.json({ error: "워크스페이스 이름이 일치하지 않습니다." }, { status: 400 });
  }

  await prisma.workspace.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  await logActivity({
    workspaceId: id,
    userId: user.id,
    action: "workspace.deleted",
    meta: { name: membership.workspace.name },
  });

  return NextResponse.json({ ok: true });
}
