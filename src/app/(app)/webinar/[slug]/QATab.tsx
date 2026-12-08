"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, MessageSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatKst } from "@/lib/datetime";
import { InlineError } from "@/components/ui/inline-error";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useUndoableDelete } from "@/components/ui/use-undoable-delete";

const spring = { type: "spring", stiffness: 420, damping: 30 } as const;

/**
 * 삭제 — 아이콘만. 저빈도 위험 액션이라 [답변 완료] 같은 채운 버튼과 나란히 두면 안 된다
 * (AGENTS 판별질문 2: "위험한 저빈도 액션은 멀리·작게"). 터치 타깃은 28×28 을 지킨다.
 */
function DeleteQaButton({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      whileTap={{ scale: 0.94 }}
      transition={spring}
      onClick={onClick}
      aria-label="질문 삭제"
      title="기록에서 완전히 지워요 — 추천 수·분석 상위 질문에서도 사라져요"
      className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground/60 transition-colors hover:bg-destructive/10 hover:text-destructive"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </motion.button>
  );
}

type QAStatus = "pending" | "answered" | "dismissed";

interface QAItem {
  id: string;
  question: string;
  /** 표시번호(실제 세션만 1..N). 오프닝·휴식·클로징을 가리키거나 미지정이면 null — 라우트가 변환해 준다. */
  sessionNo: number | null;
  status: QAStatus;
  name: string | null;
  company: string | null;
  voteCount: number;
  onScreen: boolean;
  createdAt: string;
  /** 주최자가 글로 단 답변 — 질문자의 "내가 남긴 질문" 에 그대로 보인다. */
  answer?: string | null;
  answeredAt?: string | null;
}


/**
 * 답변 입력 — 질문 바로 아래에서 쓴다(AGENTS §2 고치는 영역).
 *
 * 모달을 한 겹 더 띄우지 않는 이유: 적는 글이 그대로 질문자에게 가므로 **질문과 답이
 * 한 화면에** 있어야 하고, 라이브 중에는 모달을 열고 닫을 틈이 없다.
 * 이미 답이 있으면 접어 두고 '답변 보기'로 편다 — 목록이 답변 길이만큼 길어지면 대기 중인
 * 질문을 찾기 어려워진다.
 */
function QaAnswerBox({ question, onSave }: { question: QAItem; onSave: (text: string) => void }) {
  const [open, setOpen] = useState(!question.answer);
  const [text, setText] = useState(question.answer ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = text.trim() !== (question.answer ?? "").trim();

  if (!open) {
    return (
      <div className="mt-2 rounded-lg border-l-2 border-violet-500/50 bg-secondary/30 px-2.5 py-1.5">
        <p className="text-[10px] font-semibold text-violet-600 dark:text-violet-400">답변 — 질문자에게 보여요</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[12px]">{question.answer}</p>
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-[11px] text-muted-foreground underline">고치기</button>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-1">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        maxLength={4000}
        placeholder="답변을 적으면 질문자에게 그대로 보여요"
        className="w-full resize-y rounded-lg border border-border bg-background px-2 py-1.5 text-[12px] leading-relaxed"
      />
      <div className="flex items-center gap-1.5">
        <motion.button
          whileTap={{ scale: 0.96 }}
          transition={spring}
          disabled={saving || !dirty}
          onClick={async () => { setSaving(true); try { await onSave(text); if (text.trim()) setOpen(false); } finally { setSaving(false); } }}
          className="rounded-lg bg-violet-500 px-2.5 py-1 text-[11.5px] font-medium text-white transition hover:brightness-110 disabled:opacity-40"
        >
          {saving ? "보내는 중…" : question.answer ? "답변 고치기" : "답변 보내기"}
        </motion.button>
        {question.answer && (
          <button
            type="button"
            disabled={saving}
            onClick={() => { setText(question.answer ?? ""); setOpen(false); }}
            className="rounded-lg px-2.5 py-1 text-[11.5px] text-muted-foreground transition hover:bg-secondary"
          >
            취소
          </button>
        )}
      </div>
    </div>
  );
}

export default function QATab({ webinarId, embedded = false, fillHeight = false, tick = 0 }: { webinarId: string; embedded?: boolean; fillHeight?: boolean; tick?: number }) {
  const [questions, setQuestions] = useState<QAItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<QAStatus | "all">("pending");
  const confirm = useConfirm();
  const { remove: undoableRemove } = useUndoableDelete();
  /**
   * 삭제 유예(5초) 중 화면에서만 숨긴 id.
   *
   * 이 목록은 tick 마다 조용히 재조회하므로(아래 useEffect) 낙관적 제거만으로는 유예 안에
   * 행이 되살아난다. 그래서 '지운 것처럼 보이는' 상태를 별도로 들고 렌더에서 뺀다.
   */
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  // 진행 중 mutation 동안 사일런트 tick 폴링이 낙관적 갱신을 덮어쓰지 않게 가드(PollPanel editIdRef 패턴).
  const mutatingRef = useRef(false);
  // 인플라이트 응답 펜스 — mutation 시작 전 출발한 tick fetch 가 뒤늦게 도착해 낙관적 변경을 되돌리지 않게.
  const reqIdRef = useRef(0);

  const fetchQA = useCallback(async (silent = false) => {
    const gen = ++reqIdRef.current;
    if (!silent) setIsLoading(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("status", filter);
      const res = await fetch(`/api/webinars/${webinarId}/qa?${params}`);
      if (!res.ok) { setLoadError(true); return; }
      const data = await res.json();
      if (gen !== reqIdRef.current) return; // 더 새로운 요청/뮤테이션이 발생 — 이 응답 폐기
      setQuestions(data.questions ?? []);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [webinarId, filter]);

  useEffect(() => { fetchQA(); }, [fetchQA]);
  // 라이브 주기(tick)마다 조용히 갱신 — 새 질문·상태변경이 목록에 자동 반영(채팅·투표 패널과 대칭). 스피너 없이 in-place.
  useEffect(() => { if (tick > 0 && !mutatingRef.current) void fetchQA(true); }, [tick, fetchQA]);

  /**
   * 답변 저장 — 적은 글이 **그대로 질문자에게** 간다("내가 남긴 질문" 에 함께 보인다).
   * 빈 값으로 저장하면 답을 지운다 — 잘못 단 답을 되돌릴 길이 없으면 운영자는 질문 자체를
   * 지우게 되고, 그러면 질문자의 기록까지 사라진다.
   */
  const saveAnswer = async (id: string, answer: string) => {
    const res = await fetch(`/api/webinars/${webinarId}/qa/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer }),
    });
    if (!res.ok) { toast.error("답변을 저장하지 못했어요"); return; }
    const { question } = await res.json().catch(() => ({ question: null }));
    setQuestions((prev) => prev.map((q) => (q.id === id
      ? { ...q, answer: question?.answer ?? (answer.trim() || null), answeredAt: question?.answeredAt ?? null, status: question?.status ?? q.status }
      : q)));
    toast.success(answer.trim() ? "답변을 보냈어요 — 질문자에게 보여요" : "답변을 지웠어요");
  };

  const updateStatus = async (id: string, status: QAStatus) => {
    mutatingRef.current = true; reqIdRef.current++;
    try {
      const res = await fetch(`/api/webinars/${webinarId}/qa/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) { toast.error("상태 변경 실패"); return; }
      // 답변완료·미채택이면 송출도 함께 종료(서버와 일치). 현재 필터에 안 맞으면 목록에서 바로 제거 — 대기 큐에서 사라져 클릭 결과가 즉시 보인다.
      setQuestions((prev) => {
        const next = prev.map((q) => q.id === id ? { ...q, status, ...(status !== "pending" ? { onScreen: false } : {}) } : q);
        return filter === "all" ? next : next.filter((q) => q.status === filter);
      });
      toast.success(status === "answered" ? "답변 완료로 옮겼어요" : status === "dismissed" ? "미채택으로 옮겼어요" : "대기로 되돌렸어요");
    } finally { mutatingRef.current = false; }
  };

  // 화면에 띄우기 — 웨비나당 1개만(단일 활성). 켜면 나머지는 자동으로 꺼진다.
  const setOnScreen = async (id: string, onScreen: boolean) => {
    mutatingRef.current = true; reqIdRef.current++;
    try {
      const res = await fetch(`/api/webinars/${webinarId}/qa/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onScreen }),
      });
      if (!res.ok) {
        // 409 = 다른 질문이 방금 송출됨(단일 활성). 사유를 알려주고 목록을 맞춘다.
        toast.error(res.status === 409
          ? "다른 질문이 방금 송출됐어요. 목록을 새로고침했어요."
          : onScreen ? "송출하지 못했어요" : "송출을 끄지 못했어요");
        await fetchQA(true);
        return;
      }
      setQuestions((prev) => prev.map((q) => q.id === id ? { ...q, onScreen } : (onScreen ? { ...q, onScreen: false } : q)));
      if (onScreen) toast.success("시청 화면에 띄웠어요");
    } finally { mutatingRef.current = false; }
  };

  /**
   * 질문 삭제 — '숨기기'(dismissed)와 다른 물건이다.
   *   숨기기 : 시청자에게만 안 보인다. 되돌릴 수 있고 운영 대시보드·분석 탭에는 계속 뜬다.
   *   삭제   : 기록에서 사라진다. 추천 표도 함께 지워지고 분석 숫자가 줄어든다.
   * 둘이 나란히 있으면 반드시 혼동되므로 되돌릴 수 없다는 걸 확인창이 말한다.
   *
   * 확인창을 **송출 중이거나 추천이 있는 질문에만** 띄운다 — AGENTS §3 "시청자에게 노출되거나
   * 파괴적인 동작만 확인 단계". 나머지(테스트·중복 질문)는 5초 되돌리기가 확인창보다 낫다.
   */
  const deleteQuestion = async (q: QAItem) => {
    const risky = q.onScreen || q.voteCount > 0;
    if (risky) {
      const ok = await confirm({
        title: "이 질문을 삭제할까요?",
        description: q.onScreen
          ? "지금 시청 화면에 띄워 둔 질문이에요. 삭제하면 시청자 화면에서도 사라지고, 추천 수와 분석의 상위 질문에서도 되돌릴 수 없이 지워져요."
          : `${q.voteCount}명이 추천한 질문이에요. 삭제하면 추천 수와 분석의 상위 질문에서 되돌릴 수 없이 지워져요.`,
        confirmLabel: "삭제",
        tone: "danger",
      });
      if (!ok) return;
    }

    undoableRemove({
      key: q.id,
      message: "질문을 삭제했어요",
      onOptimistic: () => setHiddenIds((prev) => new Set(prev).add(q.id)),
      onUndo: () => setHiddenIds((prev) => { const n = new Set(prev); n.delete(q.id); return n; }),
      commit: async () => {
        mutatingRef.current = true; reqIdRef.current++;
        try {
          const res = await fetch(`/api/webinars/${webinarId}/qa/${q.id}`, { method: "DELETE" });
          if (!res.ok) {
            // 실패하면 숨김을 되돌린다 — 지운 줄 알았는데 남아 있는 게 더 나쁘다.
            setHiddenIds((prev) => { const n = new Set(prev); n.delete(q.id); return n; });
            toast.error("삭제하지 못했어요. 잠시 후 다시 시도해주세요.");
            return;
          }
          setQuestions((prev) => prev.filter((x) => x.id !== q.id));
          setHiddenIds((prev) => { const n = new Set(prev); n.delete(q.id); return n; });
        } finally { mutatingRef.current = false; }
      },
    });
  };

  // 추천순 정렬(voteCount desc, 동점은 먼저 올라온 순). 삭제 유예 중인 행은 뺀다.
  const ordered = [...questions]
    .filter((q) => !hiddenIds.has(q.id))
    .sort((a, b) => (b.voteCount - a.voteCount) || (a.createdAt < b.createdAt ? -1 : 1));
  const maxVote = ordered.reduce((m, q) => Math.max(m, q.voteCount), 0);

  const filters: { value: QAStatus | "all"; label: string }[] = [
    { value: "pending", label: "대기 중" },
    { value: "answered", label: "답변 완료" },
    { value: "dismissed", label: "미채택" },
    { value: "all", label: "전체" },
  ];

  return (
    <div className={fillHeight ? "flex h-full min-h-0 flex-col gap-3" : embedded ? "space-y-4" : "p-4 sm:p-6 lg:p-8 space-y-4"}>
      <div className="relative flex shrink-0 items-center gap-1">
        {filters.map(({ value, label }) => {
          const active = filter === value;
          return (
            <button
              key={value}
              onClick={() => setFilter(value)}
              aria-pressed={active}
              className={`relative z-10 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                active ? "text-violet-500" : "text-muted-foreground hover:bg-secondary"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="qa-filter-pill"
                  transition={spring}
                  className="absolute inset-0 -z-10 rounded-xl bg-violet-500/10"
                />
              )}
              {label}
            </button>
          );
        })}
      </div>

      <div className={fillHeight ? "min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5" : ""}>
      {isLoading ? (
        <div className="flex items-center justify-center h-40">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      ) : loadError ? (
        <InlineError message="Q&A를 불러오지 못했어요" onRetry={() => fetchQA()} />
      ) : questions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <MessageSquare className="w-10 h-10 text-muted-foreground/20 mb-3" />
          <p className="text-sm text-muted-foreground">질문이 없어요</p>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
          {ordered.map((q) => {
            const hot = q.voteCount > 0 && q.voteCount === maxVote;
            return (
            <motion.div
              key={q.id}
              layout
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={spring}
              className={`flex gap-3 rounded-xl border bg-background p-3 transition-colors ${q.onScreen ? "border-green-500/40 ring-2 ring-green-500/20" : "border-border"}`}
            >
              {/* 추천수 — 좌측 배지(정렬 키). 최다 득표는 강조 */}
              <div className={`flex w-11 shrink-0 flex-col items-center justify-center rounded-lg py-1.5 ${hot ? "bg-violet-500 text-white" : "bg-secondary text-foreground"}`}>
                <span className="text-[15px] font-bold leading-none tabular-nums">{q.voteCount}</span>
                <span className={`mt-0.5 text-[9.5px] ${hot ? "text-white/80" : "text-muted-foreground"}`}>추천</span>
              </div>
              {/* 질문 본문 + 작성자 + 액션 */}
              <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-snug">{q.question}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  {q.name && <span>{q.name}</span>}
                  {q.company && <span>· {q.company}</span>}
                  {q.sessionNo != null && <span>· 세션 {q.sessionNo}</span>}
                  {q.onScreen && <span className="font-semibold text-green-600 dark:text-green-400">· 지금 답변 중</span>}
                  <span>· {formatKst(q.createdAt, { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {q.status === "pending" ? (
                    <>
                      <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => updateStatus(q.id, "answered")}
                        className="rounded-lg bg-violet-500 px-2.5 py-1 text-[11.5px] font-medium text-white transition hover:brightness-110">답변 완료</motion.button>
                      <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => setOnScreen(q.id, !q.onScreen)}
                        className={`rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition ${q.onScreen ? "border border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400" : "border border-border hover:border-violet-500/40 hover:text-violet-500"}`}>
                        {q.onScreen ? "송출 끄기" : "화면에 띄우기"}</motion.button>
                      <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => updateStatus(q.id, "dismissed")}
                        className="rounded-lg px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                        title="시청자에게만 안 보이게 해요 — 되돌릴 수 있어요">숨기기</motion.button>
                      <DeleteQaButton onClick={() => void deleteQuestion(q)} />
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${q.status === "answered" ? "bg-green-500/10 text-green-600 dark:text-green-400" : "bg-secondary text-muted-foreground"}`}>
                        {q.status === "answered" ? "답변 완료" : "미채택"}</span>
                      <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => updateStatus(q.id, "pending")}
                        className="rounded-lg px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground">대기로 되돌리기</motion.button>
                      <DeleteQaButton onClick={() => void deleteQuestion(q)} />
                    </div>
                  )}
                </div>
                <QaAnswerBox question={q} onSave={(text) => void saveAnswer(q.id, text)} />
              </div>
            </motion.div>
            );
          })}
          </AnimatePresence>
        </div>
      )}
      </div>
    </div>
  );
}
