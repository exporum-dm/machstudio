"use client";

/**
 * 프로젝트별 GTM 설치 체크리스트 — 엑셀 "이벤트 택소노미" 시트를 대체한다(2026-11-05).
 * 워크스페이스 공통 이벤트 사전(위 섹션)과 달리 프로젝트(+ Korea Expo 처럼 쇼가 여럿이면 행사)로
 * 묶이고, 이름은 자유 텍스트다. 고치는 화면이다(AGENTS §2): 값은 표에서 바로 고치고 벗어나면 저장.
 *
 * 한 프로젝트에 줄이 많아(수십 줄) 카드형 펼치기는 스크롤이 너무 길어진다 — 원래 엑셀처럼
 * 한 행 = 한 줄, 칸마다 바로 입력하는 표로 보여준다(2026-11-05, 카드형에서 교체).
 *
 * 2026-12-08: **열 너비 조절**과 **수치 열**을 더했다. 한 칸에는 긴 URL 이 들어가고 옆 칸은
 * 숫자 하나라 고정 폭이 누구에게도 안 맞았고, "태깅했다" 체크만으로는 그 태그가 실제로
 * 찍히는지 알 수 없었다 — 체크는 사람의 주장이고 수치는 사실이다.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FIELD_CLS } from "@/components/ui/primitives";
import { eventNameFromChecklistRow } from "@/lib/registration-funnel";
import { ColumnResizer, useColumnWidths } from "./useColumnWidths";
import type { EventMetrics } from "./useEventMetrics";

interface ChecklistRow {
  id: string;
  projectId: string | null;
  groupId: string | null;
  step: number | null;
  name: string;
  trigger: string;
  triggerCondition: string;
  content: string;
  className: string;
  tagged: boolean;
  note: string;
}

interface WorkGroupOption { id: string; name: string; projectId: string | null }

// 빽빽한 표 전용 — FIELD_CLS(최소 36px·넉넉한 패딩)를 쓰면 h-7 로 줄여도 min-h-9 가 이긴다.
// 표 칸은 테두리를 TD 가 이미 그려서 칸마다 또 테두리를 두르지 않는다.
const CELL = "h-7 w-full border-0 bg-transparent px-1.5 text-xs text-foreground placeholder:text-muted-foreground/40 outline-none";
const TH = "relative whitespace-nowrap border-b border-border px-1.5 py-1.5 text-left font-medium text-muted-foreground";
const TD = "border-b border-border p-0 align-top";

/** 열 기본 폭(px) — 저장된 값이 이 위에 덮인다. */
const COLUMNS = [
  { key: "step", label: "단계", width: 48 },
  { key: "name", label: "이름", width: 160 },
  { key: "trigger", label: "트리거", width: 160 },
  { key: "triggerCondition", label: "트리거 조건", width: 160 },
  { key: "content", label: "내용", width: 256 },
  { key: "className", label: "class명", width: 128 },
  { key: "tagged", label: "태깅", width: 56 },
  { key: "measured", label: "수치", width: 120 },
  { key: "note", label: "비고", width: 160 },
  { key: "remove", label: "삭제", width: 40 },
] as const;

const DEFAULT_WIDTHS = Object.fromEntries(COLUMNS.map((c) => [c.key, c.width]));
const WIDTH_STORAGE_KEY = "gtm-checklist-widths";

export default function GtmChecklistSection({
  workspaceId, projects, projectId, onProjectChange, metrics, onEventNamesChange,
}: {
  workspaceId: string;
  projects: { id: string; name: string }[];
  /** 프로젝트 선택은 **위에서 들고 있다** — 퍼널과 체크리스트가 같은 프로젝트를 봐야 한다. */
  projectId: string;
  onProjectChange: (id: string) => void;
  metrics: EventMetrics | null;
  /** 이 표의 행에서 뽑은 이벤트 이름 — 위가 그걸 함께 조회해 준다. */
  onEventNamesChange: (names: string[]) => void;
}) {
  const confirm = useConfirm();
  const [allGroups, setAllGroups] = useState<WorkGroupOption[]>([]);
  const [groupId, setGroupId] = useState("");
  const [rows, setRows] = useState<ChecklistRow[] | null>(null);
  const { widths, setWidth, reset } = useColumnWidths(WIDTH_STORAGE_KEY, DEFAULT_WIDTHS);

  useEffect(() => {
    fetch(`/api/worklog/groups?workspaceId=${workspaceId}`).then((r) => r.json()).then((d) => setAllGroups(d.groups ?? [])).catch(() => {});
  }, [workspaceId]);

  const groupsForProject = allGroups.filter((g) => g.projectId === projectId);

  const load = useCallback(async () => {
    if (!projectId) { setRows(null); return; }
    setRows(null);
    const params = new URLSearchParams({ workspaceId, projectId, ...(groupId ? { groupId } : {}) });
    const r = await fetch(`/api/event-taxonomy?${params}`).then((r) => r.json()).catch(() => ({ events: [] }));
    setRows(r.events ?? []);
  }, [workspaceId, projectId, groupId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  // 행에서 이벤트 이름을 뽑아 위로 올린다 — 퍼널 조회에 같이 실어 한 번만 묻는다.
  const eventNames = useMemo(
    () => [...new Set((rows ?? []).map(eventNameFromChecklistRow).filter(Boolean))],
    [rows],
  );
  const namesKey = eventNames.join(",");
  useEffect(() => { onEventNamesChange(namesKey ? namesKey.split(",") : []); }, [namesKey, onEventNamesChange]);

  const addRow = async () => {
    if (!projectId) return;
    const nextStep = Math.max(0, ...(rows ?? []).map((r) => r.step ?? 0)) + 1;
    const res = await fetch("/api/event-taxonomy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId, projectId, groupId: groupId || null, name: "새 단계", step: nextStep }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error ?? "추가하지 못했어요"); return; }
    setRows((prev) => [...(prev ?? []), data.event]);
  };

  const patchRow = async (id: string, patch: Partial<ChecklistRow>) => {
    setRows((prev) => (prev ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)));
    const res = await fetch("/api/event-taxonomy", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      // projectId 를 항상 같이 보낸다 — 없으면 서버가 "워크스페이스 공통 사전" 검증(snake_case)으로 오해한다.
      body: JSON.stringify({ id, projectId, groupId: groupId || null, ...patch }),
    });
    if (!res.ok) { toast.error("저장하지 못했어요"); void load(); }
  };

  const removeRow = async (row: ChecklistRow) => {
    if (!(await confirm({ title: `'${row.name}' 단계를 지울까요?`, confirmLabel: "삭제", tone: "danger" }))) return;
    setRows((prev) => (prev ?? []).filter((x) => x.id !== row.id));
    const res = await fetch(`/api/event-taxonomy?id=${row.id}`, { method: "DELETE" });
    if (!res.ok) { toast.error("지우지 못했어요"); void load(); }
  };

  const totalWidth = COLUMNS.reduce((sum, c) => sum + (widths[c.key] ?? c.width), 0);

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">프로젝트별 GTM 설치 체크리스트</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">태그·트리거·설치 코드까지 — 프로젝트(쇼)를 골라 그 설치 과정을 기록해요. 열 경계를 끌면 너비를 조절할 수 있어요.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={projectId}
          onChange={(e) => { onProjectChange(e.target.value); setGroupId(""); }}
          className={`${FIELD_CLS} h-8 w-56 text-xs`}
        >
          <option value="">프로젝트를 선택해주세요</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {projectId && groupsForProject.length > 0 && (
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className={`${FIELD_CLS} h-8 w-44 text-xs`}
          >
            <option value="">전체 쇼</option>
            {groupsForProject.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
        <button
          type="button"
          onClick={reset}
          className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary"
          title="열 너비를 기본값으로 되돌립니다"
        >
          <RotateCcw className="h-3 w-3" />열 너비 초기화
        </button>
      </div>

      {!projectId ? (
        <p className="px-1 py-3 text-xs text-muted-foreground">프로젝트를 고르면 그 설치 체크리스트가 보여요.</p>
      ) : rows === null ? (
        <div className="flex h-24 items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-background">
          {rows.length === 0 ? (
            <p className="px-4 py-5 text-center text-xs text-muted-foreground">아직 등록한 단계가 없어요</p>
          ) : (
            <table className="border-collapse table-fixed" style={{ width: totalWidth }}>
              <colgroup>
                {COLUMNS.map((c) => <col key={c.key} style={{ width: widths[c.key] ?? c.width }} />)}
              </colgroup>
              <thead>
                <tr className="bg-secondary/40">
                  {COLUMNS.map((c, i) => (
                    <th key={c.key} className={`${TH} ${c.key === "tagged" || c.key === "remove" ? "text-center" : ""}`}>
                      {c.label}
                      {/* 마지막 열 뒤에는 손잡이를 두지 않는다 — 끌 곳이 없다. */}
                      {i < COLUMNS.length - 1 && (
                        <ColumnResizer width={widths[c.key] ?? c.width} onResize={(px) => setWidth(c.key, px)} />
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <ChecklistTableRow
                    key={row.id}
                    row={row}
                    metrics={metrics}
                    onPatch={(patch) => void patchRow(row.id, patch)}
                    onRemove={() => void removeRow(row)}
                  />
                ))}
              </tbody>
            </table>
          )}
          <div className="flex items-center gap-2 border-t border-border p-2">
            <button onClick={() => void addRow()} className="flex items-center gap-1 rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-600">
              <Plus className="h-3 w-3" />단계 추가
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * 수치 칸 — "태깅했다" 체크 옆에 **실제로 찍히는지**를 둔다.
 * 체크는 사람의 주장이고 수치는 사실이라, 둘이 어긋나는 행이 곧 점검할 행이다.
 */
function MeasuredCell({ row, metrics }: { row: ChecklistRow; metrics: EventMetrics | null }) {
  const event = eventNameFromChecklistRow(row);
  if (!event) return <span className="text-[11px] text-muted-foreground/50">—</span>;
  if (metrics === null) return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />;
  if (metrics.state !== "ready") {
    return <span className="text-[11px] text-muted-foreground/60" title="GA4 속성이 연결돼 있지 않거나 조회에 실패했어요">조회 불가</span>;
  }
  const m = metrics.metrics[event];
  if (!m) {
    return (
      <span className="text-[11px] text-amber-600 dark:text-amber-400" title={`${event} 기록이 이 기간에 없어요`}>
        {row.tagged ? "기록 없음 ⚠" : "기록 없음"}
      </span>
    );
  }
  return (
    <span className="tabular-nums text-[11px]" title={`${event} · ${m.sessions.toLocaleString()}세션 / ${m.eventCount.toLocaleString()}회`}>
      <b className="font-semibold">{m.sessions.toLocaleString()}</b>
      <span className="text-muted-foreground"> 세션</span>
    </span>
  );
}

function ChecklistTableRow({
  row, metrics, onPatch, onRemove,
}: {
  row: ChecklistRow;
  metrics: EventMetrics | null;
  onPatch: (patch: Partial<ChecklistRow>) => void;
  onRemove: () => void;
}) {
  return (
    <tr className="hover:bg-secondary/20">
      <td className={TD}>
        <input
          type="number"
          defaultValue={row.step ?? ""}
          onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== row.step) onPatch({ step: v }); }}
          className={CELL}
          aria-label="단계"
        />
      </td>
      <td className={TD}>
        <input defaultValue={row.name} onBlur={(e) => { if (e.target.value !== row.name) onPatch({ name: e.target.value }); }} className={CELL} aria-label="이름" />
      </td>
      <td className={TD}>
        <input defaultValue={row.trigger} onBlur={(e) => { if (e.target.value !== row.trigger) onPatch({ trigger: e.target.value }); }} className={CELL} aria-label="트리거" />
      </td>
      <td className={TD}>
        <input defaultValue={row.triggerCondition} onBlur={(e) => { if (e.target.value !== row.triggerCondition) onPatch({ triggerCondition: e.target.value }); }} className={`${CELL} font-mono`} aria-label="트리거 조건" />
      </td>
      <td className={TD}>
        <input defaultValue={row.content} onBlur={(e) => { if (e.target.value !== row.content) onPatch({ content: e.target.value }); }} className={`${CELL} font-mono`} aria-label="내용" />
      </td>
      <td className={TD}>
        <input defaultValue={row.className} onBlur={(e) => { if (e.target.value !== row.className) onPatch({ className: e.target.value }); }} className={`${CELL} font-mono`} aria-label="class명" />
      </td>
      <td className={`${TD} text-center`}>
        <input type="checkbox" checked={row.tagged} onChange={(e) => onPatch({ tagged: e.target.checked })} className="accent-violet-500" aria-label="태깅 완료" />
      </td>
      <td className={`${TD} px-1.5 py-1.5 text-right`}>
        <MeasuredCell row={row} metrics={metrics} />
      </td>
      <td className={TD}>
        <input defaultValue={row.note} onBlur={(e) => { if (e.target.value !== row.note) onPatch({ note: e.target.value }); }} className={CELL} aria-label="비고" />
      </td>
      <td className={`${TD} text-center`}>
        <button onClick={onRemove} className="rounded p-1 text-muted-foreground transition-colors hover:text-red-500" aria-label={`${row.name} 지우기`}>
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </td>
    </tr>
  );
}
