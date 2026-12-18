import "server-only";
import { prisma } from "@/lib/prisma";
import { requireWorkspaceMember } from "@/lib/workspace-access";

/**
 * 업무일지는 **같은 본부끼리만** 본다(2026-12-18).
 *
 * - 일반 멤버: 자기 본부 일지만. 본부가 없으면 업무일지를 열 수 없다("미배정이면 전부"는 구멍).
 * - 소유자: 모든 본부를 고를 수 있다(?divisionId). 안 고르면 자기 본부 → 첫 본부.
 * 공통 칸도 본부마다 따로다 — WorkEntry.divisionId 가 "어느 본부 일지의 줄인가"다.
 */
type ScopeError = { readonly error: string; readonly status: number };
export type WorklogScope = {
  readonly userId: string;
  readonly role: string;
  readonly isAdmin: boolean;
  readonly divisionId: string;
  readonly ownDivisionId: string | null;
  readonly canSwitchDivision: boolean;
  readonly divisions: ReadonlyArray<{ id: string; name: string }>;
};

export async function requireWorklogScope(
  workspaceId: string | null | undefined,
  requestedDivisionId?: unknown,
): Promise<ScopeError | WorklogScope> {
  const access = await requireWorkspaceMember(workspaceId);
  if ("error" in access) return { error: access.error ?? "접근 권한 없음", status: access.status ?? 403 };
  const canSwitchDivision = access.role === "OWNER";
  const all = await prisma.workspaceDivision.findMany({
    where: { workspaceId: workspaceId! },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const requested = typeof requestedDivisionId === "string" ? all.find((d) => d.id === requestedDivisionId)?.id : undefined;
  const divisionId = canSwitchDivision
    ? requested ?? (access.divisionId && all.some((d) => d.id === access.divisionId) ? access.divisionId : all[0]?.id ?? null)
    : access.divisionId;
  if (!divisionId) {
    return {
      error: canSwitchDivision
        ? "본부가 아직 없어요. 워크스페이스 설정 → 조직에서 본부를 먼저 만들어 주세요."
        : "소속 본부가 정해지지 않았어요. 워크스페이스 소유자에게 본부 지정을 요청해 주세요.",
      status: 403,
    };
  }
  return {
    userId: access.userId,
    role: access.role,
    isAdmin: access.isAdmin,
    divisionId,
    ownDivisionId: access.divisionId,
    canSwitchDivision,
    divisions: canSwitchDivision ? all : all.filter((d) => d.id === divisionId),
  };
}

/** 이미 있는 줄·행사를 이 사람이 다룰 수 있나 — 소유자는 전부, 나머지는 자기 본부 것만. */
export async function requireWorklogRowAccess(
  row: { workspaceId: string; divisionId: string | null },
): Promise<ScopeError | { readonly userId: string; readonly role: string; readonly isAdmin: boolean }> {
  const access = await requireWorkspaceMember(row.workspaceId);
  if ("error" in access) return { error: access.error ?? "접근 권한 없음", status: access.status ?? 403 };
  if (access.role !== "OWNER" && (!row.divisionId || row.divisionId !== access.divisionId)) {
    return { error: "다른 본부의 업무일지예요", status: 403 };
  }
  return { userId: access.userId, role: access.role, isAdmin: access.isAdmin };
}
