"use client";
import { Button } from "@/components/ui/button";
import { COLLECT_AWAITING_APPROVAL, COLLECT_REJECTED } from "@/lib/collect-form-config";
import { AttendanceDetails } from "./AttendanceDisplay";
import type { RecordAttendance } from "@/lib/collect-record-attendance";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Loader2, Check, Edit2, Save, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import { formatKstDateTime } from "@/lib/datetime";
import ModalShell from "./ModalShell";
import { dateTimeIn } from "@/lib/collect-checkin";
import { formatCollectValue } from "@/lib/collect-columns";
import { formLocaleLabel } from "@/lib/form-locale";

const spring = { type: "spring", stiffness: 420, damping: 30 } as const;

interface FieldMapping {
  id: string;
  key: string;
  label: string;
  type: string;
}

interface CollectRecord {
  id: string;
  data: Record<string, string>;
  registrationNo: string | null;
  emailStatus?: string | null;
  emailNormalized?: string | null;
  emailError?: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  firstUtmSource: string | null;
  firstUtmMedium: string | null;
  firstUtmCampaign: string | null;
  firstUtmTerm: string | null;
  firstUtmContent: string | null;
  firstReferrer: string | null;
  firstSeenAt: string | null;
  referrer: string | null;
  createdAt: string;
  /** 어느 언어 폼에서 제출됐나(없으면 이 값이 없던 시절의 레코드 = 폼 기본 언어). */
  locale: string | null;
  /** 현장 체크인 스캔 기록(최근 순) */
  attendance?: RecordAttendance | null;
  checkIns?: { scannedAt: string; method: string; staffLabel: string }[];
  checkinTimezone?: string;
}

const CHECKIN_METHOD_LABEL: Record<string, string> = { camera: "카메라", scanner: "스캐너", manual: "직접 입력" };

interface Props {
  sourceId: string;
  recordId: string;
  fieldMappings: FieldMapping[];
  onClose: () => void;
  onChanged: () => void;
}

export default function RecordDetailModal({ sourceId, recordId, fieldMappings, onClose, onChanged }: Props) {
  const confirm = useConfirm();
  const [record, setRecord] = useState<CollectRecord | null>(null);
  /** 이 폼이 실제로 번역돼 있는 언어들 — 둘 이상일 때만 '작성 언어' 줄을 띄운다. */
  const [formLocales, setFormLocales] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [draftUtm, setDraftUtm] = useState<Partial<CollectRecord>>({});
  const [saving, setSaving] = useState(false);
  /** 거절 사유 입력을 펼쳤는가. 사유는 신청자에게 그대로 가므로 적는 자리를 눈앞에 둔다. */
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`);
        const data = await res.json();
        if (!res.ok) { toast.error(data.error ?? "불러오기 실패"); onClose(); return; }
        setRecord(data.record);
        setFormLocales(Array.isArray(data.formLocales) ? data.formLocales : []);
        setDraft({ ...(data.record.data ?? {}) });
        setDraftUtm({
          utmSource: data.record.utmSource ?? "",
          utmMedium: data.record.utmMedium ?? "",
          utmCampaign: data.record.utmCampaign ?? "",
          utmTerm: data.record.utmTerm ?? "",
          utmContent: data.record.utmContent ?? "",
          referrer: data.record.referrer ?? "",
        });
      } finally {
        setLoading(false);
      }
    })();
  }, [sourceId, recordId, onClose]);

  const checkingMail = record?.emailStatus === "pending" || record?.emailStatus === "sending";
  useEffect(() => {
    if (!checkingMail) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    const refresh = async () => {
      if (controller.signal.aborted) return;
      try {
        const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (res.ok) {
          const { record: latest } = await res.json();
          if (controller.signal.aborted) return;
          if (latest?.emailStatus !== "pending" && latest?.emailStatus !== "sending") {
            setRecord((current) => current && latest ? {
              ...current, emailStatus: latest.emailStatus, emailError: latest.emailError,
            } : current);
            return;
          }
        }
      } catch {
        // A later check can recover from a transient connection failure.
      }
      if (!controller.signal.aborted && ++checks < 20) timer = setTimeout(refresh, 3000);
    };
    timer = setTimeout(refresh, 1500);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [checkingMail, sourceId, recordId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: draft,
          utmSource: draftUtm.utmSource || null,
          utmMedium: draftUtm.utmMedium || null,
          utmCampaign: draftUtm.utmCampaign || null,
          utmTerm: draftUtm.utmTerm || null,
          utmContent: draftUtm.utmContent || null,
          referrer: draftUtm.referrer || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "저장 실패"); return; }
      toast.success("저장됐어요");
      setRecord(data.record);
      setEditing(false);
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleApproval = async (retry: boolean) => {
    if (!(await confirm({
      title: retry ? "등록 확정 메일을 다시 보낼까요?" : "이 등록을 승인할까요?",
      description: record?.emailNormalized
        ? `${record.emailNormalized} 주소로 등록 확정 메일을 보내요.`
        : "신청자가 제출한 이메일 주소로 등록 확정 메일을 보내요.",
      confirmLabel: retry ? "다시 보내기" : "승인하고 발송",
    }))) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: retry ? "retryConfirmation" : "approve" }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "처리하지 못했어요."); return; }
      setRecord((current) => current && { ...current, registrationNo: data.registrationNo, emailStatus: data.emailStatus, emailError: null });
      toast.success("확정 메일 발송을 시작했어요.");
      onChanged();
    } catch {
      toast.error("연결을 확인하고 다시 시도해 주세요.");
    } finally { setSaving(false); }
  };

  /**
   * 거절 — 사유가 **그대로 신청자에게 간다.** 그래서 확인 단계에서 적게 하고, 빈 사유는 막는다.
   * 기록은 남고 이메일만 풀려 같은 주소로 다시 등록할 수 있다(API 머리말).
   */
  const handleReject = async () => {
    const reason = rejectReason.trim();
    if (!reason) { toast.error("사유를 적어야 보낼 수 있어요."); return; }
    if (!(await confirm({
      title: "이 등록을 거절할까요?",
      description: "신청자에게 사유와 재등록 안내를 메일로 보내요. 같은 이메일로 다시 등록할 수 있게 열어 둡니다.",
      confirmLabel: "거절하고 안내 보내기",
      tone: "danger",
    }))) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", reason }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "거절하지 못했어요."); return; }
      setRejecting(false);
      setRejectReason("");
      setRecord((current) => current && { ...current, emailStatus: data.emailStatus, emailError: null });
      // 메일이 못 나가도 거절 자체는 끝났다 — 두 가지를 구분해서 알린다.
      if (data.mailSent) toast.success("거절하고 안내 메일을 보냈어요.");
      else toast.warning(`거절했어요. 다만 안내 메일은 못 보냈어요 — ${data.mailError ?? "원인 불명"}`);
      onChanged();
    } catch {
      toast.error("연결을 확인하고 다시 시도해 주세요.");
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!(await confirm({ title: "레코드를 삭제할까요?", description: "되돌릴 수 없어요.", confirmLabel: "삭제", tone: "danger" }))) return;
    const res = await fetch(`/api/collect-sources/${sourceId}/records/${recordId}`, { method: "DELETE" });
    if (!res.ok) { toast.error("삭제 실패"); return; }
    toast.success("삭제됐어요");
    onChanged();
    onClose();
  };

  const headerExtra = !loading && record ? (
    <>
      {editing ? (
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          transition={spring}
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 text-white text-xs font-medium hover:bg-violet-600 transition-colors disabled:opacity-40"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          저장
        </motion.button>
      ) : (
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          transition={spring}
          onClick={() => setEditing(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-secondary transition-colors"
        >
          <Edit2 className="w-3.5 h-3.5" />편집
        </motion.button>
      )}
      <motion.button
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.92 }}
        transition={spring}
        onClick={handleDelete}
        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors"
        title="삭제"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </motion.button>
    </>
  ) : null;

  return (
    <ModalShell
      open
      onClose={onClose}
      title="레코드 상세"
      description={record ? `${formatKstDateTime(record.createdAt)} KST · ${record.id}` : undefined}
      size="md"
      headerExtra={headerExtra}
      footer={editing && !loading ? (
        <>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={spring}
            onClick={() => { setEditing(false); if (record) { setDraft({ ...record.data }); } }}
            className="px-3 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            취소
          </motion.button>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={spring}
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-500 text-white text-sm font-medium hover:bg-violet-600 transition-colors disabled:opacity-40"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            저장
          </motion.button>
        </>
      ) : null}
    >
      <div className="space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : record ? (
            <>
              {record.emailStatus && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 p-3">
                <div>
                  <p className="text-sm font-medium">
                    {record.emailStatus === COLLECT_AWAITING_APPROVAL ? "등록 승인 대기" :
                      record.emailStatus === "sent" ? "확정 메일 발송 완료" :
                      record.emailStatus === "failed" || record.emailStatus === "skipped" ? "확정 메일 발송 실패" :
                      record.emailStatus === COLLECT_REJECTED ? "거절됨 — 같은 이메일로 다시 등록할 수 있어요" :
                      record.emailStatus === "missing_recipient" ? "확정 메일 수신 주소 없음" : "확정 메일 발송 중"}
                  </p>
                  {record.emailError && <p className="text-xs text-muted-foreground break-words">{record.emailError}</p>}
                </div>
                {record.emailStatus === COLLECT_AWAITING_APPROVAL && <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" disabled={saving || editing} onClick={() => setRejecting((v) => !v)} aria-expanded={rejecting}>거절</Button>
                  <Button size="sm" disabled={saving || editing} onClick={() => void handleApproval(false)}>승인하고 발송</Button>
                </div>}
                {(record.emailStatus === "sent" || record.emailStatus === "failed" || record.emailStatus === "skipped") && record.registrationNo && record.emailNormalized &&
                  <Button size="sm" variant="outline" disabled={saving || editing} onClick={() => void handleApproval(true)}>다시 보내기</Button>}
              </div>}
              {/*
                거절 사유 — 적은 글이 **그대로 신청자 메일 본문**이 된다. 그래서 모달을 한 겹 더
                띄우지 않고 이 자리에서 바로 쓰게 한다(§2 고치는 영역). 보내기는 확인 단계 뒤에.
              */}
              {rejecting && record.emailStatus === COLLECT_AWAITING_APPROVAL && (
                <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                  <label htmlFor="reject-reason" className="block text-xs font-medium">
                    거절 사유 — 신청자에게 <b className="font-semibold">이 글 그대로</b> 메일로 갑니다
                  </label>
                  <textarea
                    id="reject-reason"
                    autoFocus
                    rows={3}
                    maxLength={2000}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="예) 바이어 자격을 확인하기 어려워 승인하지 못했습니다."
                    className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    같은 이메일로 다시 등록할 수 있게 열어 둬요. 기록은 ‘거절됨’으로 남습니다.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="destructive" disabled={saving || !rejectReason.trim()} onClick={() => void handleReject()}>
                      거절하고 안내 보내기
                    </Button>
                    <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setRejecting(false); setRejectReason(""); }}>취소</Button>
                  </div>
                </div>
              )}
              <AttendanceDetails attendance={record.attendance} timezone={record.checkinTimezone ?? "Asia/Seoul"} />
              <div className="space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">필드</p>
                {record.registrationNo && (
                  <div className="grid grid-cols-[120px_1fr] gap-3 items-start">
                    <div className="text-xs text-muted-foreground pt-2">등록번호</div>
                    <div className="text-sm py-2 break-words">{record.registrationNo}</div>
                  </div>
                )}
                {/* 작성 언어 — 다국어 폼에서만. 국문 페이지와 영문 페이지의 등록이 한 명단에
                    섞여 들어오므로, 어느 쪽에서 왔는지는 이 줄에만 남는다. */}
                {formLocales.length > 1 && (
                  <div className="grid grid-cols-[120px_1fr] gap-3 items-start">
                    <div className="text-xs text-muted-foreground pt-2">작성 언어</div>
                    <div className="text-sm py-2">{formLocaleLabel(record.locale || formLocales[0])}</div>
                  </div>
                )}
                {record.checkIns && record.checkIns.length > 0 && (
                  <div className="grid grid-cols-[120px_1fr] gap-3 items-start">
                    <div className="text-xs text-muted-foreground pt-2">입장 스캔 기록</div>
                    <ul className="py-2 space-y-0.5 text-sm">
                      {record.checkIns.map((c, i) => (
                        <li key={i} className="tabular-nums">
                          {dateTimeIn(record.checkinTimezone ?? "Asia/Seoul", c.scannedAt)}
                          <span className="ml-1.5 text-xs text-muted-foreground">
                            {[CHECKIN_METHOD_LABEL[c.method] ?? c.method, c.staffLabel].filter(Boolean).join(" · ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {fieldMappings.length === 0 && <p className="text-xs text-muted-foreground">필드 설정이 없어요</p>}
                {fieldMappings.map((f) => (
                  <div key={f.id} className="grid grid-cols-[120px_1fr] gap-3 items-start">
                    <div className="text-xs text-muted-foreground pt-2">{f.label}</div>
                    {editing ? (
                      <input
                        type="text"
                        value={draft[f.key] ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                        className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:border-violet-400 transition-colors"
                      />
                    ) : (
                      <div className="text-sm py-2 break-words">{formatCollectValue(record.data[f.key]) || <span className="text-muted-foreground italic">(비어있음)</span>}</div>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">최종 유입 (Last touch) · Referrer</p>
                {([
                  ["utmSource", "UTM 소스"],
                  ["utmMedium", "UTM 매체"],
                  ["utmCampaign", "UTM 캠페인"],
                  ["utmTerm", "UTM 키워드"],
                  ["utmContent", "UTM 콘텐츠"],
                  ["referrer", "Referrer"],
                ] as const).map(([key, label]) => (
                  <div key={key} className="grid grid-cols-[120px_1fr] gap-3 items-start">
                    <div className="text-xs text-muted-foreground pt-2">{label}</div>
                    {editing ? (
                      <input
                        type="text"
                        value={(draftUtm[key] as string) ?? ""}
                        onChange={(e) => setDraftUtm((d) => ({ ...d, [key]: e.target.value }))}
                        className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:border-violet-400 transition-colors"
                      />
                    ) : (
                      <div className="text-sm py-2 break-words">{(record[key] as string) || <span className="text-muted-foreground italic">-</span>}</div>
                    )}
                  </div>
                ))}
              </div>

              {/* 최초 유입 (편집 불가, 어트리뷰션 무결성 위해) */}
              {(record.firstUtmSource || record.firstReferrer || record.firstSeenAt) && (
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">최초 유입 (First touch)</p>
                  {([
                    ["firstUtmSource", "UTM 소스"],
                    ["firstUtmMedium", "UTM 매체"],
                    ["firstUtmCampaign", "UTM 캠페인"],
                    ["firstUtmTerm", "UTM 키워드"],
                    ["firstUtmContent", "UTM 콘텐츠"],
                    ["firstReferrer", "Referrer"],
                  ] as const).map(([key, label]) => (
                    <div key={key} className="grid grid-cols-[120px_1fr] gap-3 items-start">
                      <div className="text-xs text-muted-foreground pt-2">{label}</div>
                      <div className="text-sm py-2 break-words">{(record[key] as string) || <span className="text-muted-foreground italic">-</span>}</div>
                    </div>
                  ))}
                  {record.firstSeenAt && (
                    <div className="grid grid-cols-[120px_1fr] gap-3 items-start">
                      <div className="text-xs text-muted-foreground pt-2">First Seen</div>
                      <div className="text-sm py-2 text-muted-foreground">{formatKstDateTime(record.firstSeenAt)} KST</div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
      </div>
    </ModalShell>
  );
}
