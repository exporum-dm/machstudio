"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { creatorEntryPath } from "@/lib/creator/entry";
import { assignmentStageKey, assignmentStages, latestSubmission, webUrl, platforms, missionSchema, workQueue, type AssignmentStage, type CreatorAction } from "@/lib/creator/model";
import { kstDateString, kstDateTimeLocalInput, kstDateTimeLocalToIso } from "@/lib/datetime";
import type { CreatorContact, CreatorMissionView, CreatorPerson, CreatorProgramView, CreatorView } from "@/lib/creator/types";
import { History } from "./CreatorPortal";
import { button, primary, input, Empty, Field, panel, Text, dateTime } from "./ui";

type Save = (action: CreatorAction) => Promise<boolean>;
type Copy = (value: string) => void;
const groups = { soon: "24시간 내 미제출", overdue: "마감 지남", revision: "수정 요청 중", review: "검수 대기", posting: "게시 링크 대기" } as const;
type Queue = keyof typeof groups;
type Work = { person: CreatorPerson; assignment: CreatorPerson["assignments"][number]; mission: CreatorMissionView; contact: string };
function missionDate(value: FormDataEntryValue | null) {
  return typeof value === "string" && value ? kstDateTimeLocalToIso(value) : null;
}

function MissionEditor({ mission, save, onDone }: { mission?: CreatorMissionView; save: Save; onDone?: () => void }) {
  const confirm = useConfirm();
  const chosen = (mission?.platforms ?? ["instagram"]) as (typeof platforms[number])[];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(mission?.draft ?? false);
  return <form className={panel + " grid gap-4"} onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = missionSchema.safeParse({
      title: String(form.get("title")), guide: String(form.get("guide")),
      startsAt: missionDate(form.get("startsAt")), dueAt: missionDate(form.get("dueAt")),
      published: form.get("published") === "on", driveProof: draft ? "off" : form.get("driveProof"),
      linkCount: Number(form.get("linkCount")), draft,
      proof: draft ? "off" : form.get("proof"), platforms: form.getAll("platform"),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "미션 설정을 확인해 주세요.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (await save({ action: "mission", id: mission?.id, mission: parsed.data })) onDone?.();
      else setError("저장하지 못했어요. 입력 내용을 확인하고 다시 시도해 주세요.");
    } finally { setBusy(false); }
  }}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-semibold">{mission?.title ?? "미션 추가"}</h3>
      {mission && <span className="text-xs font-medium text-muted-foreground">{mission.published ? "게시 중" : "초안"}</span>}
    </div>
    <div className="grid gap-3 lg:grid-cols-3">
      <Field label="미션 이름"><Text name="title" required maxLength={160} defaultValue={mission?.title ?? ""} /></Field>
      <Field label="게시 시작 (KST)"><Text name="startsAt" type="datetime-local" defaultValue={mission?.startsAt ? kstDateTimeLocalInput(mission.startsAt) : ""} /></Field>
      <Field label="제출 마감 (KST)"><Text name="dueAt" type="datetime-local" defaultValue={mission?.dueAt ? kstDateTimeLocalInput(mission.dueAt) : ""} /></Field>
      <Field label="필수 게시 링크 수"><Text name="linkCount" type="number" min={draft ? 1 : 0} max={10} defaultValue={mission?.linkCount ?? 1} required /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={draft}
        onChange={(event) => setDraft(event.target.checked)} />게시 전 초안 검수</label>
      {draft ? <p className="self-end pb-2 text-xs text-muted-foreground">초안은 Drive 영상 링크와 캡션을 받고, 승인 후 게시 링크를 받아요.</p> : <>
      <Field label="최종 제출 증빙 파일"><select className={input} name="proof" defaultValue={mission?.proof ?? "optional"}>
        <option value="off">사용 안 함</option><option value="optional">선택</option><option value="required">필수</option>
      </select></Field>
      <Field label="Drive 원본 영상 파일 링크"><select className={input} name="driveProof" defaultValue={mission?.driveProof ?? "off"}>
        <option value="off">사용 안 함</option><option value="optional">선택</option><option value="required">필수</option>
      </select></Field>
      </>}
    </div>
    <Field label="미션 가이드"><textarea className={input} name="guide" rows={3} defaultValue={mission?.guide ?? ""} maxLength={10000} /></Field>
    <fieldset className="flex flex-wrap gap-3"><legend className="mb-2 text-xs font-medium text-muted-foreground">허용 채널</legend>
      {platforms.map((platform) => <label key={platform} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="platform" value={platform} defaultChecked={chosen.includes(platform)} />{platform}</label>)}
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="published" defaultChecked={mission?.published ?? true} />크리에이터에게 게시</label>
        <button className={primary} disabled={busy}>{busy ? "저장 중…" : mission ? "미션 저장" : "미션 만들기"}</button>
      </div>
      {mission && <button type="button" className={button + " text-destructive"} disabled={busy} onClick={async () => {
        if (!(await confirm({ title: "미션을 삭제할까요?", description: "활동 페이지에서 내려가고 제출 이력은 보관돼요. 삭제한 미션 목록에서 복구할 수 있어요.", confirmLabel: "미션 삭제", tone: "danger" }))) return;
        setBusy(true);
        try { await save({ action: "archiveMission", id: mission.id, archived: true }); }
        finally { setBusy(false); }
      }}>미션 삭제</button>}
    </div>
  </form>;
}

export function Missions({ program, save, origin, copy }: { program: CreatorProgramView; save: Save; origin: string; copy: Copy }) {
  const active = program.missions.filter((mission) => !mission.archivedAt);
  const archived = program.missions.filter((mission) => mission.archivedAt);
  const [newForm, setNewForm] = useState(!active.length);
  const [restoring, setRestoring] = useState<string | null>(null);
  return <section className="grid gap-4">
    <div className={panel + " flex flex-wrap items-center justify-between gap-3"}>
      <div><h2 className="text-xl font-semibold">미션</h2>
        <p className="mt-1 text-sm text-muted-foreground">게시한 미션은 선발자의 활동 페이지에 나타나요.</p></div>
      <div className="flex flex-wrap gap-2">
        <Link href={"/creators/" + program.id + "/preview"} target="_blank" rel="noopener noreferrer" className={button}>활동 화면 미리보기</Link>
        <a href={(origin || "") + creatorEntryPath(program.id)} target="_blank" rel="noopener noreferrer" className={button}>공통 활동 페이지 열기</a>
        {origin && <button className={button} onClick={() => copy(origin + creatorEntryPath(program.id))}>공통 활동 링크 복사</button>}
        <button className={primary} aria-expanded={newForm} onClick={() => setNewForm(!newForm)}>{newForm ? "추가 닫기" : "미션 추가"}</button>
      </div>
    </div>
    {newForm && <MissionEditor save={save} onDone={() => setNewForm(false)} />}
    {active.map((mission) => <div className="grid gap-1" key={mission.id}>
      <p className="pl-1 text-xs text-muted-foreground">선발자 배정 {program.participants.filter((person) => person.assignments.some((assignment) => assignment.missionId === mission.id)).length}명</p>
      <MissionEditor mission={mission} save={save} />
    </div>)}
    {archived.length > 0 && <details className={panel}>
      <summary className="cursor-pointer font-medium">삭제한 미션 {archived.length}개</summary>
      <ul className="mt-3 grid gap-2">{archived.map((mission) => <li key={mission.id} className="flex flex-wrap items-center justify-between gap-2">
        <span>{mission.title}</span><button className={button} disabled={restoring !== null} onClick={async () => {
          setRestoring(mission.id);
          try { await save({ action: "archiveMission", id: mission.id, archived: false }); }
          finally { setRestoring(null); }
        }}>{restoring === mission.id ? "복구 중…" : "복구"}</button>
      </li>)}</ul>
    </details>}
  </section>;
}

function queueContactUrl(contact: string) {
  if (webUrl.safeParse(contact).success) return contact;
  if (/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(contact)) return "mailto:" + encodeURIComponent(contact);
  if (/^\+?[\d -]{7,20}$/.test(contact)) return "tel:" + contact.replace(/[ -]/g, "");
  return "";
}

function QueueItem({ work, group, programId, origin, save, copy }: { work: Work; group: Queue; programId: string; origin: string; save: Save; copy: Copy }) {
  const { person, assignment, mission, contact } = work;
  const [feedback, setFeedback] = useState("");
  const [method, setMethod] = useState("DM");
  const [busy, setBusy] = useState(false);
  const contacts = assignment.contacts as CreatorContact[];
  const last = contacts.at(-1);
  const contactUrl = queueContactUrl(contact);

  async function submit(action: CreatorAction) {
    setBusy(true);
    try { if (await save(action)) setFeedback(""); }
    finally { setBusy(false); }
  }

  return <article className="grid min-w-0 gap-3 rounded-xl bg-muted/28 p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="break-words font-semibold">{person.name} <span className="font-normal text-muted-foreground">· {mission.title}</span></h3>
        <p className="mt-1 text-xs text-muted-foreground">{group === "posting" ? "초안 승인 완료 · 게시 링크 대기" : assignment.stage === "draft" ? "초안" : "최종"} · {mission.dueAt ? "마감 " + dateTime(mission.dueAt) + " (KST)" : "마감일 미정"} · 담당 {person.owner || "미지정"}</p>
      </div>
      <span className="text-xs text-muted-foreground">{last ? "최근 연락 " + dateTime(last.at) + " · " + last.channel : "연락 기록 없음"}</span>
    </div>
    {group === "review" ? <>
      <History history={assignment.history} proofBase={"/api/creators/" + programId + "/proof/"} uploads={assignment.uploads} />
      <Field label="검수 피드백"><textarea className={input} rows={2} value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="수정 요청할 때는 변경 내용을 입력해 주세요." /></Field>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy} onClick={() => void submit({ action: "review", id: assignment.id, version: assignment.version, approved: true, feedback })}>{assignment.stage === "draft" ? "초안 승인" : "완료 승인"}</button>
        <button className={button} disabled={busy || !feedback.trim()} onClick={() => void submit({ action: "review", id: assignment.id, version: assignment.version, approved: false, feedback })}>수정 요청</button>
      </div>
    </> : <>
      {Array.isArray(assignment.history) && assignment.history.length > 0 && <details className="min-w-0">
        <summary className="cursor-pointer text-sm font-medium">제출·검수 이력 {assignment.history.length}건</summary>
        <div className="mt-2"><History history={assignment.history} proofBase={"/api/creators/" + programId + "/proof/"} uploads={assignment.uploads} /></div>
      </details>}
      <div className="flex flex-wrap items-center gap-2">
      <button className={primary} disabled={!origin} onClick={() => copy(
        person.name + "님, 안녕하세요! " + mission.title + " 미션의 " + (group === "posting" ? "게시 링크" : (assignment.stage === "draft" ? "초안" : "최종")) +
        (assignment.status === "revision" ? " 수정 후 다시 제출" : " 제출") + "을 부탁드려요." + (mission.dueAt ? " 마감은 " + dateTime(mission.dueAt) + " (KST)입니다." : "") + "\n활동 페이지 " + origin + creatorEntryPath(programId),
      )}>리마인드 복사</button>
      {contactUrl ? <a className={button} href={contactUrl} target="_blank" rel="noopener noreferrer">연락 열기</a> :
        contact && <span className="break-all text-xs text-muted-foreground">{contact}</span>}
      <select aria-label="연락 채널" className={input} value={method} onChange={(event) => setMethod(event.target.value)}>{["DM", "이메일", "전화", "기타"].map((channel) => <option key={channel}>{channel}</option>)}</select>
      <button className={button} disabled={busy} onClick={() => void submit({ action: "contact", id: assignment.id, channel: method })}>연락 완료 기록</button>
    </div></>}
    {contacts.length > 1 && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">연락 이력 {contacts.length}건</summary>
      <ul className="mt-2 grid gap-1">{[...contacts].reverse().map(({ at, channel }, index) => <li key={index}>{dateTime(at)} · {channel}</li>)}</ul></details>}
  </article>;
}

function stageCounts(items: Work[]) {
  const counts = new Map<AssignmentStage, number>();
  items.forEach(({ assignment }) => {
    const key = assignmentStageKey(assignment);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return assignmentStages.flatMap(({ key, label }) => (counts.get(key) ? [{ key, label, count: counts.get(key)! }] : []));
}

/**
 * 완료율만 보여 주던 자리. 바 하나로는 "누가 어디서 멈춰 있나" 를 알 수 없어
 * 결국 사람마다 대기열을 뒤져야 했다. 미션을 고르면 그 미션 전체를 한 표로 본다.
 */
function MissionStatus({ missions, work }: { missions: CreatorMissionView[]; work: Work[] }) {
  const [pick, setPick] = useState("");
  const mission = missions.find(({ id }) => id === pick);
  const rows = mission ? work.filter((item) => item.mission.id === mission.id) : [];
  return <section className={panel + " grid gap-4"}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">미션 현황</h2>
        {mission && <p className="mt-1 text-sm text-muted-foreground">배정 {rows.length}명 · {mission.dueAt ? "마감 " + dateTime(mission.dueAt) + " (KST)" : "마감일 미정"}</p>}
      </div>
      {missions.length > 0 && <select aria-label="미션 선택" className={input} value={pick} onChange={(event) => setPick(event.target.value)}>
        <option value="">전체 미션</option>
        {missions.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
      </select>}
    </div>
    {!missions.length ? <Empty>미션을 추가하면 진행률이 표시돼요.</Empty> : !mission ? <ul className="grid gap-3">{missions.map((item) => {
      const assigned = work.filter((row) => row.mission.id === item.id);
      const done = assigned.filter(({ assignment }) => assignment.status === "done").length;
      const counts = stageCounts(assigned).filter(({ key }) => key !== "done");
      return <li key={item.id} className="grid gap-1">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setPick(item.id)}>{item.title}</button>
          <span className="text-muted-foreground tabular-nums">{done}/{assigned.length} 완료</span>
        </div>
        <progress className="h-2 w-full accent-primary" aria-label={item.title + " 완료율"} value={done} max={assigned.length || 1} />
        {counts.length > 0 && <p className="text-xs text-muted-foreground">{counts.map(({ label, count }) => label + " " + count).join(" · ")}</p>}
      </li>;
    })}</ul> : !rows.length ? <Empty>이 미션에 배정된 선발자가 없어요.</Empty> : <>
      <ul className="flex flex-wrap gap-2" aria-label="단계별 인원">{stageCounts(rows).map(({ key, label, count }) => (
        <li key={key} className="rounded-full bg-muted/50 px-3 py-1 text-xs font-medium tabular-nums">{label} {count}</li>
      ))}</ul>
      <div className="overflow-x-auto"><table className="w-full min-w-120 text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">크리에이터</th><th>담당</th><th>현황</th><th>최근 제출</th><th>게시 링크</th></tr></thead>
        <tbody>{[...rows].sort((a, b) =>
          assignmentStages.findIndex(({ key }) => key === assignmentStageKey(a.assignment)) - assignmentStages.findIndex(({ key }) => key === assignmentStageKey(b.assignment)) ||
          a.person.name.localeCompare(b.person.name, "ko"),
        ).map(({ person, assignment }) => {
          const stage = assignmentStageKey(assignment);
          const latest = latestSubmission(assignment.history);
          return <tr key={assignment.id} className="border-t border-border/50 align-top">
            <td className="py-2 font-medium">{person.name}</td>
            <td className="text-muted-foreground">{person.owner || "미지정"}</td>
            <td className={stage === "done" ? "font-semibold" : stage === "none" ? "text-muted-foreground" : ""}>{assignmentStages.find(({ key }) => key === stage)?.label}</td>
            <td className="text-muted-foreground">{latest ? dateTime(latest.at) : "—"}</td>
            <td className="min-w-0">{latest?.links.length ? <div className="grid gap-0.5">{latest.links.map((link) => (
              <a key={link} href={link} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">{link}</a>
            ))}</div> : latest?.driveUrl ? <a href={latest.driveUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Drive 원본</a> : <span className="text-muted-foreground">—</span>}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </>}
  </section>;
}

type Traffic = { status: "ready"; sessions: Record<string, number> } | { status: "unconfigured" | "unavailable" };

function ConversionMetrics({ program, registrations }: { program: CreatorProgramView; registrations: CreatorView["registrations"] }) {
  const [range, setRange] = useState(14);
  const [now] = useState(() => Date.now());
  const [result, setResult] = useState<{ url: string; data: Traffic } | null>(null);
  const trafficUrl = `/api/creators/${program.id}/traffic?days=${range}`;
  const traffic = result?.url === trafficUrl ? result.data : null;
  const links = program.participants.flatMap((person) => person.links.map((link) => ({ ...link, person: person.name })));
  const hasLinks = links.length > 0;

  useEffect(() => {
    if (!hasLinks) return;
    const controller = new AbortController();
    void fetch(trafficUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Traffic = await response.json();
        if (!controller.signal.aborted) setResult({ url: trafficUrl, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ url: trafficUrl, data: { status: "unavailable" } });
      });
    return () => controller.abort();
  }, [hasLinks, trafficUrl]);

  const days = Array.from({ length: range }, (_, index) => ({
    day: kstDateString(now - (range - 1 - index) * 86400000),
    value: 0,
  }));
  const totals = new Map<string, number>();
  const daily = new Map<string, number>();
  let registered = 0;
  registrations.forEach(({ utmId, day, count }) => {
    if (day < days[0].day || day > days[days.length - 1].day) return;
    totals.set(utmId, (totals.get(utmId) ?? 0) + count);
    daily.set(day, (daily.get(day) ?? 0) + count);
    registered += count;
  });
  for (const item of days) item.value = daily.get(item.day) ?? 0;
  const sessions = traffic?.status === "ready" ? traffic.sessions : null;
  const totalSessions = links.reduce((sum, link) => sum + (sessions?.[link.code] ?? 0), 0);
  const max = Math.max(1, ...days.map(({ value }) => value));
  return <section className={panel + " grid gap-4"}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">방문객 등록 성과</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {program.registrationSourceId && `등록 ${registered.toLocaleString()}건`}
          {sessions && `${program.registrationSourceId ? " · " : ""}UTM 유입 ${totalSessions.toLocaleString()}세션`}
        </p>
      </div>
      {(program.registrationSourceId || hasLinks) && <select aria-label="성과 조회 기간" className={input} value={range} onChange={(event) => setRange(Number(event.target.value))}>{[7, 14, 30, 60].map((days) => <option key={days} value={days}>최근 {days}일</option>)}</select>}
    </div>
    {program.registrationSourceId && <>
      <ol aria-label="일별 등록 건수" className="flex h-28 items-end gap-1 rounded-xl bg-muted/25 px-3 pb-1 pt-4 sm:gap-2">
        {days.map(({ day, value }) => <li key={day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={day + " · " + value + "건"}>
          <span className="sr-only">{day} {value}건</span><div aria-hidden="true" className="min-h-px w-full max-w-8 rounded-t bg-primary/70" style={{ height: (value / max * 100) + "%" }} />
        </li>)}
      </ol>
      <div className="-mt-3 flex justify-between text-xs text-muted-foreground"><span>{days[0]?.day}</span><span>{days.at(-1)?.day}</span></div>
    </>}
      {hasLinks ? <div className="overflow-x-auto"><table className="w-full min-w-72 text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">크리에이터</th><th>채널</th><th className="text-right">UTM 유입 세션</th><th className="text-right">등록</th></tr></thead>
        <tbody>{links.sort((a, b) => (sessions?.[b.code] ?? 0) - (sessions?.[a.code] ?? 0) || (totals.get(b.code) ?? 0) - (totals.get(a.code) ?? 0)).map((link) => <tr key={link.code} className="border-t border-border/50">
          <td className="py-2">{link.person}</td><td>{link.platform}</td><td className="text-right tabular-nums">{sessions ? (sessions[link.code] ?? 0).toLocaleString() : "—"}</td><td className="text-right font-semibold tabular-nums">{program.registrationSourceId ? (totals.get(link.code) ?? 0).toLocaleString() : "—"}</td>
        </tr>)}</tbody>
      </table></div> : <Empty>선발자에게 홍보 계정을 추가하면 채널별 성과가 표시돼요.</Empty>}
    {hasLinks && !sessions && <p role="status" className="text-xs text-muted-foreground">
      {traffic?.status === "unconfigured" ? "프로젝트에 GA4 속성을 연결하면 UTM 유입 세션이 표시돼요."
        : traffic?.status === "unavailable" ? "GA4 유입 데이터를 불러오지 못했어요."
        : "GA4 유입 데이터를 불러오는 중이에요."}
    </p>}
    {!program.registrationSourceId && <p className="text-xs text-muted-foreground">방문객 등록 폼을 연결하면 홍보 링크로 유입된 등록을 집계해요.</p>}
  </section>;
}

export function Dashboard({ data, program, programId, origin, save, copy }: {
  data: CreatorView; program: CreatorProgramView; programId: string; origin: string; save: Save; copy: Copy;
}) {
  const [group, setGroup] = useState<Queue>("soon");
  const [now] = useState(() => Date.now());
  const visibleMissions = program.missions.filter((mission) => mission.published && !mission.archivedAt);
  const missions = new Map(visibleMissions.map((mission) => [mission.id, mission]));
  const applicants = new Map(data.applications.map(({ id, emailNormalized, phoneE164 }) => [id, emailNormalized || phoneE164]));
  const work: Work[] = program.participants.flatMap((person) => person.assignments.flatMap((assignment) => {
    const mission = missions.get(assignment.missionId);
    return mission ? [{ person, assignment, mission, contact: person.contact || (person.applicationId ? applicants.get(person.applicationId) : "") || "" }] : [];
  })).sort((a, b) => (a.mission.dueAt ?? "\uffff").localeCompare(b.mission.dueAt ?? "\uffff"));
  const queues = Object.fromEntries((Object.keys(groups) as Queue[]).map((key) => [key, work.filter(({ mission, assignment }) => workQueue({ ...assignment, mission }, now) === key)])) as Record<Queue, Work[]>;

  return <div className="grid gap-5">
    <section className={panel + " grid gap-4"}>
      <div><h2 className="text-xl font-semibold">지금 처리할 일</h2><p className="mt-1 text-sm text-muted-foreground">새 제출은 대시보드를 열어두면 자동으로 표시돼요.</p></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="할 일 유형">
        {(Object.entries(groups) as [Queue, string][]).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={group === key} className={"grid gap-1 rounded-xl p-3 text-left shadow-sm transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none " +
            (group === key ? "bg-primary text-primary-foreground" : "bg-muted/45")} onClick={() => setGroup(key)}>
            <span className="text-xs font-medium">{label}</span><strong className="text-xl tabular-nums">{queues[key].length}</strong>
          </button>
        ))}
      </div>
      {!queues[group].length ? <Empty>해당하는 미션이 없어요.</Empty> : queues[group].map((work) => (
        <QueueItem key={work.assignment.id} work={work} group={group} programId={programId} origin={origin} save={save} copy={copy} />
      ))}
    </section>
    <MissionStatus missions={visibleMissions} work={work} />
    <ConversionMetrics program={program} registrations={data.registrations} />
  </div>;
}
