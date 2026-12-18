"use client";

/**
 * 업무일지 — 매일 한 일을 적으면 주간업무보고가 자동으로 써진다(2026-10-17).
 *
 *  일지      : 날짜·행사·분류·내역·상태·결과를 한 줄씩. 표에서 바로 고친다.
 *  주간 보고 : DM 주간 업무 보고 시트와 같은 표 — 엑셀로 받아 회사 양식에 붙이거나 글로 복사.
 *  행사 관리 : 보고서의 "행사" 줄(이름·기간·이어진 프로젝트·순서).
 *
 * 본부(2026-12-18): 같은 본부끼리만 본다 — 일지·공통 칸·행사·주간 보고 모두 본부마다 따로.
 * 소유자만 머리글에서 본부를 바꿔 볼 수 있다. 규칙은 서버(lib/worklog-scope.ts)가 정한다.
 */
import { useCallback, useEffect, useState, useRef } from "react";
import { CalendarDays, FileSpreadsheet, Loader2, NotebookPen } from "lucide-react";
import { PageHeader, PageTabs } from "@/components/ui/page-layout";
import { useQueryTab } from "@/components/ui/use-query-tab";
import { InlineError } from "@/components/ui/inline-error";
import { useWorkspace } from "@/contexts/workspace";
import JournalTab from "./JournalTab";
import ReportTab from "./ReportTab";
import GroupsTab from "./GroupsTab";
import type { WorkGroupDto } from "./types";

const TABS = [
  { id: "journal", label: "일지", icon: NotebookPen },
  { id: "report", label: "주간 보고", icon: FileSpreadsheet },
  { id: "groups", label: "행사 관리", icon: CalendarDays },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function WorklogPage() {
  const { workspace, isLoading } = useWorkspace();
  const [tab, select] = useQueryTab<TabId>(TABS.map(t => t.id), "journal");
  const requestSequence = useRef(0);
  const [loadedWorkspace, setLoadedWorkspace] = useState("");
  const [error, setError] = useState(false);
  /** 서버가 막은 이유(본부 미지정 등) — 다시 시도로 풀리지 않으니 재시도 대신 안내만 */
  const [blocked, setBlocked] = useState<string | null>(null);
  const [groups, setGroups] = useState<WorkGroupDto[] | null>(null);
  /** 지금 보는 본부 · 고를 수 있는 본부(소유자만 여럿) */
  const [division, setDivision] = useState<{ id: string; options: Array<{ id: string; name: string }>; canSwitch: boolean } | null>(null);
  const [requestedDivision, setRequestedDivision] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    if (!workspace) return;
    const sequence = ++requestSequence.current;
    setError(false);
    setBlocked(null);
    try {
      const qs = requestedDivision ? `&divisionId=${encodeURIComponent(requestedDivision)}` : "";
      const res = await fetch(`/api/worklog/groups?workspaceId=${workspace.id}${qs}`);
      const data = await res.json().catch(() => ({}));
      if (sequence !== requestSequence.current) return;
      if (res.status === 403) { setBlocked(data.error ?? "업무일지를 볼 권한이 없어요"); setLoadedWorkspace(workspace.id); return; }
      if (!res.ok) throw new Error();
      setGroups(data.groups ?? []);
      setDivision({ id: data.divisionId, options: data.divisions ?? [], canSwitch: data.canSwitchDivision === true });
      setLoadedWorkspace(workspace.id);
    } catch { if (sequence === requestSequence.current) { setError(true); setLoadedWorkspace(workspace.id); } }
  }, [workspace, requestedDivision]);
  useEffect(() => {
    const sequence = requestSequence;
    let disposed = false;
    void Promise.resolve().then(() => { if (!disposed) void loadGroups(); });
    return () => { disposed = true; sequence.current++; };
  }, [loadGroups]);

  if (isLoading || !workspace) {
    return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  const divisionName = division?.options.find((d) => d.id === division.id)?.name;
  const ready = !blocked && groups !== null && division !== null && loadedWorkspace === workspace.id;

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="업무일지"
        context={divisionName ? `${workspace.name} · ${divisionName}` : workspace.name}
        description="매일 한 일을 적고 주간 보고로 모읍니다. 같은 본부 사람끼리만 봅니다."
        actions={division?.canSwitch && division.options.length > 1 ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            본부
            <select
              value={division.id}
              onChange={(e) => setRequestedDivision(e.target.value)}
              className="rounded-lg bg-secondary px-2.5 py-1.5 text-sm text-foreground shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {division.options.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        ) : undefined}
      />
      {blocked ? (
        <div className="rounded-2xl bg-secondary/50 px-6 py-12 text-center">
          <p className="text-sm font-medium">{blocked}</p>
          <p className="mt-1.5 text-xs text-muted-foreground">업무일지는 같은 본부 사람끼리만 볼 수 있어요.</p>
        </div>
      ) : (
        <>
          <PageTabs label="업무일지" value={tab} onChange={select} options={TABS} />
          {error && <InlineError message="행사 목록을 불러오지 못했어요" onRetry={loadGroups} />}
          {!ready ? (
            !error && <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            // 본부를 바꾸면 탭을 새로 그린다 — 다른 본부의 줄·칸 상태가 섞이지 않게.
            <div key={division.id}>
              {tab === "journal" && <JournalTab workspaceId={workspace.id} divisionId={division.id} groups={groups} onGoGroups={() => select("groups")} />}
              {tab === "report" && <ReportTab workspaceId={workspace.id} divisionId={division.id} hasGroups={groups.length > 0} />}
              {tab === "groups" && <GroupsTab workspaceId={workspace.id} divisionId={division.id} groups={groups} onChange={setGroups} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
