"use client";

import { useEffect, useRef, useState } from "react";
import { FolderOpen, Loader2, Trash2, UserPlus, Users, X } from "lucide-react";
import { ListSearch } from "@/components/ui/page-layout";
import { btnCls } from "@/components/ui/primitives";

const roleLabels = { VIEWER: "보기", EDITOR: "편집", ADMIN: "관리" };
type Role = keyof typeof roleLabels;
type Person = { userId: string; user: { name: string | null; email: string } };
type Member = Person & { id: string; role: Role };
type Props = { projectId: string; projectName: string; workspaceId: string; onClose: () => void; canManage?: boolean };

function PersonLabel({ user }: { user: Person["user"] }) {
  const name = user.name || user.email;
  return (
    <>
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-violet-500/10 text-xs font-semibold text-violet-600 dark:text-violet-300">
        {name[0]?.toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        {user.name && <span className="block truncate text-xs text-muted-foreground">{user.email}</span>}
      </span>
    </>
  );
}

function RoleSelect({ label, value, onChange, disabled }: {
  label: string; value: Role; onChange: (role: Role) => void; disabled: boolean;
}) {
  return (
    <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as Role)}
      className="h-8 rounded-lg bg-background px-2 text-sm shadow-sm ring-1 ring-border focus-visible:outline-2 focus-visible:outline-violet-500">
      {Object.entries(roleLabels).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
    </select>
  );
}

export default function ProjectMembersModal(props: Props) {
  return <ProjectMembersDialog key={`${props.workspaceId}:${props.projectId}`} {...props} />;
}

function ProjectMembersDialog({ projectId, projectName, workspaceId, onClose, canManage = true }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [role, setRole] = useState<Role>("VIEWER");
  const [removing, setRemoving] = useState<string | null>(null);
  const endpoint = `/api/projects/${projectId}/members`;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [projectResponse, workspaceResponse] = await Promise.all([
          fetch(endpoint, { signal: controller.signal }),
          canManage ? fetch(`/api/workspace/${workspaceId}/members`, { signal: controller.signal }) : null,
        ]);
        if (!projectResponse.ok || (workspaceResponse && !workspaceResponse.ok)) throw new Error();
        const [projectData, workspaceData] = await Promise.all([projectResponse.json(), workspaceResponse?.json()]);
        if (controller.signal.aborted) return;
        setMembers(projectData.members);
        setPeople(workspaceData?.members ?? []);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, workspaceId, retry, canManage]);

  const assigned = new Set(members.map((member) => member.userId));
  const available = people.filter((person) => !assigned.has(person.userId));
  const search = query.trim().toLowerCase();
  const candidates = available.filter(({ user }) =>
    user.name?.toLowerCase().includes(search) || user.email.toLowerCase().includes(search));

  async function saveRole(person: Person, nextRole: Role): Promise<Member> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: person.userId, role: nextRole }),
    });
    if (!response.ok) throw new Error();
    const { member } = await response.json();
    return { ...member, user: person.user };
  }

  async function addMembers() {
    setSaving(true);
    setFeedback(null);
    const pending = available.filter((person) => selected.includes(person.userId));
    const added: Member[] = [];
    try {
      for (const person of pending) {
        try {
          added.push(await saveRole(person, role));
        } catch {
          // Keep unsuccessful selections available for retry.
        }
      }
      const addedIds = new Set(added.map((member) => member.userId));
      setMembers((previous) => [...previous, ...added]);
      setSelected((previous) => previous.filter((id) => !addedIds.has(id)));
      const failed = pending.length - added.length;
      const success = added.length ? `${added.length}명에게 프로젝트 역할을 부여했어요. ` : "";
      setFeedback({
        text: failed ? `${success}${failed}명은 저장에 실패했어요. 다시 시도해 주세요.` : success.trim(),
        error: failed > 0,
      });
    } finally {
      setSaving(false);
    }
  }

  async function changeRole(member: Member, nextRole: Role) {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await saveRole(member, nextRole);
      setMembers((previous) => previous.map((item) => item.userId === member.userId ? updated : item));
      setFeedback({ text: "변경한 역할을 저장했어요." });
    } catch {
      setFeedback({ text: "역할을 저장하지 못했어요. 다시 시도해 주세요.", error: true });
    } finally {
      setSaving(false);
    }
  }

  async function removeMember(member: Member) {
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch(`${endpoint}?userId=${encodeURIComponent(member.userId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setMembers((previous) => previous.filter((item) => item.userId !== member.userId));
      setRemoving(null);
      setFeedback({ text: "프로젝트 역할을 해제했어요." });
    } catch {
      setFeedback({ text: "역할을 해제하지 못했어요. 다시 시도해 주세요.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="project-members-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      onKeyDown={(event) => {
        if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement) return;
        const search = dialogRef.current?.querySelector<HTMLInputElement>("[data-list-search]");
        if (search) { event.preventDefault(); search.focus(); search.select(); }
      }}
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-3xl overflow-auto rounded-2xl bg-background text-foreground shadow-2xl backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-border bg-background px-5 py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-300"><FolderOpen size={19} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">프로젝트 멤버</p>
          <h2 id="project-members-title" className="break-words font-semibold">{projectName}</h2>
        </div>
        <button type="button" aria-label="닫기" disabled={saving} onClick={onClose}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary disabled:opacity-50"><X size={16} /></button>
      </header>
      <div className="space-y-4 p-5">
        <p className="text-sm text-muted-foreground">프로젝트 역할을 따로 지정하지 않은 멤버는 워크스페이스 기본 권한을 사용해요.</p>
        {loading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 size={16} className="motion-safe:animate-spin" />멤버 불러오는 중</div>
        ) : loadError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 py-4 text-sm">
            멤버를 불러오지 못했어요.
            <button type="button" className={btnCls("quiet", "", "sm")}
              onClick={() => { setLoading(true); setLoadError(false); setRetry((value) => value + 1); }}>다시 시도</button>
          </div>
        ) : (
          <div className={`grid items-start gap-4 ${canManage ? "md:grid-cols-2" : ""}`}>
            <section className="min-w-0 space-y-3 rounded-xl bg-secondary/40 p-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Users size={16} />역할이 지정된 멤버 <span className="text-xs text-muted-foreground">{members.length}명</span></h3>
              {members.length === 0 && <p className="py-3 text-sm text-muted-foreground">프로젝트 역할을 지정한 멤버가 없어요.</p>}
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {members.map((member) => (
                  <li key={member.userId} className="rounded-lg bg-background p-2 shadow-sm">
                    <div className="flex items-center gap-2">
                      <PersonLabel user={member.user} />
                      {canManage ? (
                        <>
                          <RoleSelect label={`${member.user.name || member.user.email} 역할`} value={member.role} disabled={saving}
                            onChange={(nextRole) => void changeRole(member, nextRole)} />
                          <button type="button" aria-label={`${member.user.name || member.user.email} 역할 해제`} disabled={saving}
                            onClick={() => setRemoving(member.userId)}
                            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50">
                            <Trash2 size={15} />
                          </button>
                        </>
                      ) : <span className="text-sm text-muted-foreground">{roleLabels[member.role]}</span>}
                    </div>
                    {canManage && removing === member.userId && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <span className="flex-1 text-muted-foreground">워크스페이스 기본 권한으로 돌아가요.</span>
                        <button type="button" disabled={saving} onClick={() => setRemoving(null)} className={btnCls("quiet", "", "sm")}>취소</button>
                        <button type="button" disabled={saving} onClick={() => void removeMember(member)} className="rounded-lg bg-red-500/10 px-2 py-1 font-medium text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300">역할 해제</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            {canManage && <section className="min-w-0 space-y-3 rounded-xl bg-secondary/40 p-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><UserPlus size={16} />워크스페이스에서 추가</h3>
              {available.length ? (
                <>
                  <ListSearch value={query} onChange={setQuery} label="이름 또는 이메일로 멤버 검색" count={candidates.length} />
                  <ul className="max-h-56 space-y-1.5 overflow-y-auto">
                    {candidates.map((person) => (
                      <li key={person.userId}>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-background p-2 shadow-sm transition-colors hover:bg-secondary has-[:checked]:ring-1 has-[:checked]:ring-violet-500">
                          <input type="checkbox" className="size-4 shrink-0 accent-violet-600" checked={selected.includes(person.userId)} disabled={saving}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setSelected((previous) => checked ? [...previous, person.userId] : previous.filter((id) => id !== person.userId));
                            }} />
                          <PersonLabel user={person.user} />
                        </label>
                      </li>
                    ))}
                  </ul>
                  {candidates.length === 0 && <p className="text-sm text-muted-foreground">검색 결과가 없어요.</p>}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <RoleSelect label="추가할 멤버의 역할" value={role} onChange={setRole} disabled={saving} />
                    <button type="button" className={btnCls("key", "", "sm")} disabled={!selected.length || saving} onClick={() => void addMembers()}>
                      {selected.length ? `${selected.length}명 추가` : "멤버 추가"}
                    </button>
                  </div>
                </>
              ) : <p className="py-3 text-sm text-muted-foreground">추가할 수 있는 워크스페이스 멤버가 없어요.</p>}
            </section>}
          </div>
        )}
        {saving && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={14} className="motion-safe:animate-spin" />변경 사항 저장 중</p>}
        {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-muted-foreground"}>{feedback.text}</p>}
      </div>
    </dialog>
  );
}
