"use client";

import { useEffect, useState } from "react";
import { Building2, FolderOpen, Loader2, Plus, Users } from "lucide-react";
import { ListSearch } from "@/components/ui/page-layout";
import { btnCls } from "@/components/ui/primitives";
import { useWorkspace } from "@/contexts/workspace";

type Division = { id: string; name: string };
type Entry = { id: string; name: string; detail?: string; divisionIds: string[] };
type Organization = {
  divisions: Division[];
  members: { id: string; divisionId: string | null; user: { name: string | null; email: string } }[];
  projects: Entry[];
};
type Kind = "members" | "projects";
type Change = { action: "create"; name: string }
  | { action: "rename"; divisionId: string; name: string }
  | { action: "assign"; divisionId: string | null; kind: "members"; ids: string[] }
  | { action: "project-assignment"; divisionId: string; ids: string[]; assigned: boolean };

const inputClass = "min-w-0 rounded-lg bg-background px-3 py-2 text-sm shadow-sm ring-1 ring-border focus-visible:outline-2 focus-visible:outline-violet-500";

export function WorkspaceDivisions({ workspaceId }: { workspaceId: string }) {
  const { refreshProjects } = useWorkspace();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [editedName, setEditedName] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const endpoint = `/api/workspace/${workspaceId}/divisions`;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Organization = await response.json();
        if (!controller.signal.aborted) setOrganization(data);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [endpoint, retry]);

  const division = organization?.divisions.find((item) => item.id === selected) ?? organization?.divisions[0];
  const displayName = selected === division?.id ? editedName : division?.name ?? "";

  async function save(change: Change) {
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ error: true, text: data.error ?? "저장하지 못했어요. 다시 시도해 주세요." });
        return false;
      }
      setOrganization(data);
      if (change.action === "create" || change.action === "rename") {
        setSelected(data.selectedDivisionId);
        setEditedName(change.name);
        if (change.action === "create") setNewName("");
      }
      if (change.action === "rename" || change.action === "project-assignment") void refreshProjects();
      setFeedback({ error: false, text: "변경 사항을 저장했어요." });
      return true;
    } catch {
      setFeedback({ error: true, text: "저장하지 못했어요. 다시 시도해 주세요." });
      return false;
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
    본부를 불러오지 못했어요.
    <button type="button" className={btnCls("quiet", "", "sm")} onClick={() => { setLoadError(false); setRetry((previous) => previous + 1); }}>다시 시도</button>
  </div>;
  if (!organization) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="motion-safe:animate-spin" />본부 불러오는 중</p>;

  const members = organization.members.map(({ id, divisionId, user }) => ({
    id, divisionIds: divisionId ? [divisionId] : [], name: user.name || user.email, detail: user.name ? user.email : undefined,
  }));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">프로젝트는 여러 본부에 함께 배정할 수 있어요. 워크스페이스 멤버는 다른 본부의 프로젝트도 볼 수 있어요.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!saving && newName.trim()) void save({ action: "create", name: newName.trim() });
      }}>
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-medium">새 본부 이름
          <input className={inputClass} value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={60} disabled={saving} required />
        </label>
        <button className={btnCls("key", "", "sm")} disabled={saving || !newName.trim()}><Plus size={15} /> 본부 만들기</button>
      </form>
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-muted-foreground"}>{feedback.text}</p>}

      {division && (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)]">
          <nav aria-label="본부 목록" className="space-y-1 rounded-xl bg-secondary/50 p-2">
            {organization.divisions.map((item) => (
              <button key={item.id} type="button" aria-current={item.id === division.id ? "true" : undefined}
                disabled={saving} onClick={() => { setSelected(item.id); setEditedName(item.name); setFeedback(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-background aria-[current=true]:bg-background aria-[current=true]:font-semibold aria-[current=true]:shadow-sm">
                <Building2 size={16} className="shrink-0 text-violet-600 dark:text-violet-300" />
                <span className="break-all">{item.name}</span>
              </button>
            ))}
          </nav>
          <div className="min-w-0 space-y-4">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (!saving && displayName.trim() && displayName.trim() !== division.name) {
                void save({ action: "rename", divisionId: division.id, name: displayName.trim() });
              }
            }}>
              <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-medium">본부 이름
                <input className={inputClass} value={displayName} maxLength={60} disabled={saving} required
                  onChange={(event) => { setSelected(division.id); setEditedName(event.target.value); }} />
              </label>
              <button className={btnCls("quiet", "", "sm")} disabled={saving || !displayName.trim() || displayName.trim() === division.name}>이름 저장</button>
            </form>
            <div className="grid items-start gap-3 lg:grid-cols-2">
              <AssignmentList key={`members:${division.id}`} kind="members" division={division} divisions={organization.divisions} entries={members} saving={saving} save={save} />
              <AssignmentList key={`projects:${division.id}`} kind="projects" division={division} divisions={organization.divisions} entries={organization.projects} saving={saving} save={save} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AssignmentList({ kind, division, divisions, entries, saving, save }: {
  kind: Kind; division: Division; divisions: Division[]; entries: Entry[]; saving: boolean; save: (change: Change) => Promise<boolean>;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const label = kind === "members" ? "멤버" : "프로젝트";
  const Icon = kind === "members" ? Users : FolderOpen;
  const assigned = entries.filter((entry) => entry.divisionIds.includes(division.id));
  const available = entries.filter((entry) => !entry.divisionIds.includes(division.id));
  const search = query.trim().toLowerCase();
  const candidates = available.filter(({ name, detail }) => name.toLowerCase().includes(search) || detail?.toLowerCase().includes(search));
  const changeAssignment = (ids: string[], assigned: boolean) => save(kind === "projects"
    ? { action: "project-assignment", divisionId: division.id, ids, assigned }
    : { action: "assign", kind, divisionId: assigned ? division.id : null, ids });

  return (
    <section className="min-w-0 space-y-3 rounded-xl bg-secondary/40 p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon size={16} />{label}<span className="text-xs text-muted-foreground">{assigned.length}</span></h3>
      {assigned.length ? (
        <ul className="max-h-44 space-y-1 overflow-auto">
          {assigned.map((entry) => (
            <li key={entry.id} className="flex items-center gap-2 rounded-lg bg-background p-2 text-sm shadow-sm">
              <span className="min-w-0 flex-1 break-words">
                {entry.name}
                {entry.detail && <span className="block text-xs text-muted-foreground">{entry.detail}</span>}
              </span>
              <button type="button" aria-label={`${entry.name} 배정 해제`} disabled={saving}
                className="shrink-0 rounded-md px-1 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                onClick={() => void changeAssignment([entry.id], false)}>배정 해제</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted-foreground">배정된 {label}가 없어요.</p>}
      {available.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <ListSearch value={query} onChange={setQuery} label={`추가할 ${label} 검색`} count={candidates.length} />
          {candidates.length ? <ul className="max-h-44 space-y-1 overflow-auto">
            {candidates.map((entry) => (
              <li key={entry.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-background p-2 text-sm shadow-sm hover:bg-secondary">
                  <input type="checkbox" className="size-4 shrink-0 accent-violet-600" checked={selected.includes(entry.id)} disabled={saving || (!selected.includes(entry.id) && selected.length >= 100)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelected((previous) => checked ? [...previous, entry.id] : previous.filter((id) => id !== entry.id));
                    }} />
                  <span className="min-w-0 flex-1 break-words">
                    {entry.name}
                    {entry.detail && <span className="block text-xs text-muted-foreground">{entry.detail}</span>}
                    {entry.divisionIds.length > 0 && <span className="block text-xs text-muted-foreground">
                      현재 {divisions.filter((item) => entry.divisionIds.includes(item.id)).map((item) => item.name).join(", ")}
                    </span>}
                  </span>
                </label>
              </li>
            ))}
          </ul> : <p className="text-sm text-muted-foreground">검색 결과가 없어요.</p>}
          <button type="button" className={btnCls("quiet", "", "sm")} disabled={!selected.length || saving}
            onClick={async () => {
              if (await changeAssignment(selected, true)) setSelected([]);
            }}>{selected.length ? `${label} ${selected.length}${kind === "members" ? "명" : "개"} 배정` : `${label} 배정`}</button>
        </div>
      )}
    </section>
  );
}
