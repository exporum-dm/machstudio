"use client";

import { useEffect, useState } from "react";
import { ListSearch, PageHeader } from "@/components/ui/page-layout";
import type { GroupRoster } from "@/lib/collect-group";
import { serializeCsv } from "@/lib/webinar-registrant-csv";

type Group = { id: string; name: string; visitDates: string[]; count: number; emailStatus: string; createdAt: string };
type GroupDetail = Pick<Group, "id" | "name" | "visitDates" | "emailStatus"> & { roster: GroupRoster };
const statusLabel: Record<string, string> = { sent: "발송 완료", pending: "발송 대기", failed: "발송 실패" };
const btn = "rounded-lg bg-secondary px-3 py-2 text-sm font-medium shadow-sm hover:bg-accent disabled:opacity-50";

export default function GroupRegistrationsTab({ sourceId }: { sourceId: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [value, setValue] = useState("");
  const [query, setQuery] = useState("");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const path = `/api/collect-sources/${encodeURIComponent(sourceId)}/groups`;

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(value.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError("");
    fetch(`${path}?${new URLSearchParams({ page: String(page), q: query })}`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(result => { setGroups(result.groups); setTotal(result.total); })
      .catch(() => { if (!controller.signal.aborted) setListError("단체 등록 목록을 불러오지 못했어요."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, query, page, refresh]);
  useEffect(() => {
    setDetail(null);
    setDetailError("");
    if (!selected) return;
    const controller = new AbortController();
    fetch(`${path}?group=${encodeURIComponent(selected)}`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(result => setDetail(result.group))
      .catch(() => { if (!controller.signal.aborted) setDetailError("단체원 명단을 불러오지 못했어요."); });
    return () => controller.abort();
  }, [path, selected, refresh]);

  async function retryConfirmation(group: string) {
    setRetrying(true);
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ group }) });
      if (!response.ok) throw new Error();
      setRefresh(current => current + 1);
    } catch {
      setDetailError("확인 메일 재발송을 요청하지 못했어요.");
    } finally { setRetrying(false); }
  }

  function exportRoster(group: GroupDetail) {
    const rows = [group.roster.representative, ...group.roster.members];
    const csv = serializeCsv([
      ["구분", "성", "이름", "국가", "이메일", "국가번호 국가", "휴대폰", "직책", "소속", "관람 예정일"],
      ...rows.map((person, i) => [
        i === 0 ? "대표자" : "단체원", person.lastName, person.firstName, person.country, person.email,
        person.phoneCountry, person.phone, person.position, person.organization, group.visitDates.join(" · "),
      ]),
    ]);
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${group.name.replace(/[\\/:*?"<>|]/g, "_")}-단체원.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const roster = detail ? [detail.roster.representative, ...detail.roster.members] : [];
  return (
    <section className="space-y-4">
      <PageHeader title="단체 등록" description="대표자와 단체원 명단, 확인 메일 발송 상태를 확인하세요." />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ListSearch value={value} onChange={setValue} label="단체명 검색" count={total} />
        <button type="button" className={btn} onClick={() => setRefresh(current => current + 1)}>새로고침</button>
      </div>
      {listError ? <p role="alert" className="text-sm text-destructive">{listError}</p>
        : loading ? <p role="status" className="text-sm text-muted-foreground">단체 등록을 불러오는 중이에요.</p>
          : groups.length === 0 ? <p className="text-sm text-muted-foreground">{query ? "검색 결과가 없어요." : "아직 접수된 단체가 없어요."}</p>
            : <div className="overflow-x-auto rounded-xl bg-card shadow-sm">
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead><tr className="text-muted-foreground">
                  {["단체명", "총인원", "관람 예정일", "접수일", "확인 메일"].map(label => <th key={label} className="px-4 py-3">{label}</th>)}
                </tr></thead>
                <tbody>{groups.map(group => (
                  <tr key={group.id} className="border-t border-border">
                    <td className="px-4 py-3"><button type="button" className="font-semibold underline-offset-4 hover:underline"
                      aria-expanded={selected === group.id} onClick={() => setSelected(current => current === group.id ? null : group.id)}>{group.name}</button></td>
                    <td className="px-4 py-3">{group.count}명</td>
                    <td className="px-4 py-3">{group.visitDates.join(" · ") || "—"}</td>
                    <td className="px-4 py-3">{new Date(group.createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}</td>
                    <td className="px-4 py-3">{statusLabel[group.emailStatus] ?? group.emailStatus}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>}
      {total > 25 && <nav aria-label="단체 목록 페이지" className="flex items-center justify-end gap-2">
        <button type="button" className={btn} disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span className="text-sm">{page} / {Math.ceil(total / 25)}</span>
        <button type="button" className={btn} disabled={page * 25 >= total} onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
      {selected && (detailError ? <p role="alert" className="text-sm text-destructive">{detailError}</p>
        : detail ? <section className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{detail.name} 명단 · {roster.length}명</h3>
            <div className="flex flex-wrap gap-2">
              {detail.emailStatus !== "sent" && <button type="button" className={btn} disabled={retrying}
                onClick={() => { if (window.confirm("이 단체의 확인 메일 발송을 다시 요청할까요?")) void retryConfirmation(detail.id); }}>확인 메일 다시 요청</button>}
              <button type="button" className={btn} onClick={() => exportRoster(detail)}>명단 CSV</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead><tr className="text-muted-foreground">
                {["구분", "이름", "국가", "이메일", "휴대폰", "직책", "소속"].map(label => <th key={label} className="px-3 py-2">{label}</th>)}
              </tr></thead>
              <tbody>{roster.map((person, index) => <tr key={person.email} className="border-t border-border">
                {[index === 0 ? "대표자" : "단체원", `${person.lastName} ${person.firstName}`, person.country, person.email,
                  person.phone, person.position || "—", person.organization || "—"].map((value, column) => <td key={column} className="px-3 py-2">{value}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </section> : <p role="status" className="text-sm text-muted-foreground">단체원 명단을 불러오는 중이에요.</p>)}
    </section>
  );
}
