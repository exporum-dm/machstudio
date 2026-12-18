import type { Prisma } from "@/generated/prisma";

/**
 * 사이드바 프로젝트 선택기에 내려줄 프로젝트 — **본인 소속 본부의 프로젝트만**.
 *
 * 2026-12-18: 프로젝트가 여러 본부에 공유되면서 선택기에 모든 본부의 프로젝트가
 * 본부별로 중복돼 떴다. 고를 수 있는 건 내 본부에 배정된 프로젝트와, 프로젝트 멤버로
 * 따로 초대받은 프로젝트뿐이다. 본부가 아직 없는 사람은 초대받은 프로젝트만 본다 —
 * "미배정이면 전부" 로 두면 본부를 안 정한 사람이 가장 넓게 보는 구멍이 된다.
 *
 * 최고 관리자(super admin)는 운영 점검을 위해 전부 본다.
 */
export function visibleProjectsWhere(viewer: {
  userId: string;
  divisionId: string | null;
  isSuperAdmin: boolean;
}): Prisma.ProjectWhereInput {
  if (viewer.isSuperAdmin) return { deletedAt: null };
  return {
    deletedAt: null,
    OR: [
      ...(viewer.divisionId ? [{ divisionAssignments: { some: { divisionId: viewer.divisionId } } }] : []),
      { projectMembers: { some: { userId: viewer.userId } } },
    ],
  };
}

export const PROJECT_LIST_INCLUDE = {
  divisionAssignments: { select: { division: { select: { id: true, name: true } } } },
} satisfies Prisma.ProjectInclude;
