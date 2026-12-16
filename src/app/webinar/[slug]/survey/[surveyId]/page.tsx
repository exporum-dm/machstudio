"use client";

import { use, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { Loader2, Check } from "lucide-react";
import SurveyIdentifyForm from "@/components/survey/SurveyIdentifyForm";
import { isValidEmail, isValidPhone, normalizeEmail, normalizePhone } from "@/lib/webinar-config";
import { buildStkCss } from "@/lib/stk-css";
import { webinarTextOn } from "@/lib/color";
import SurveyForm, { SURVEY_FORM_CSS, clearSurveyDraft } from "../../SurveyForm";
import { formatSurveyOpensAt, type SurveyAnswers, type SurveyQuestion } from "@/lib/webinar-survey";

/**
 * 독립 설문 응답 페이지 — /webinar/[slug]/survey/[surveyId]
 * 공유 링크에서 진입. 등록 전화번호나 이메일을 확인하고 받은 티켓으로 응답을 연결한다.
 */
const PAGE_CSS = `
.stk-live .svp-wrap { max-width:640px; margin:0 auto; padding:40px 20px 80px; }
.stk-live .svp-kicker { font-size:12px; font-weight:750; letter-spacing:.12em; text-transform:uppercase; color:var(--webinar-page-accent); text-align:center; margin:0 0 10px; }
.stk-live .svp-title { font-size:26px; font-weight:820; letter-spacing:-.03em; color:var(--webinar-page-text); text-align:center; margin:0; word-break:keep-all; }
.stk-live .svp-desc { font-size:14px; line-height:1.65; color:var(--webinar-page-muted); text-align:center; margin:10px 0 0; white-space:pre-wrap; word-break:keep-all; }
.stk-live .svp-card { margin-top:28px; background:var(--card); border-radius:var(--radius-lg); box-shadow:var(--card-shadow); padding:30px 26px; }
.stk-live .svp-identify { --acc:var(--key); --survey-identify-surface:var(--card-2); --survey-identify-text:var(--text); --survey-identify-error:var(--error-ink); --survey-identify-border:var(--line); --survey-identify-on-accent:var(--on-key); }
.stk-live .svp-identify > form { padding:0; }
.stk-live .svp-methods { margin-bottom:16px; display:grid; grid-template-columns:1fr 1fr; gap:4px; padding:4px; border-radius:var(--radius); background:var(--card-2); }
.stk-live .svp-methods button { min-height:44px; border:0; border-radius:var(--radius); background:transparent; color:var(--text); font:inherit; font-size:14px; font-weight:650; cursor:pointer; }
.stk-live .svp-methods button[aria-pressed="true"] { background:var(--key); color:var(--on-key); box-shadow:var(--btn-shadow); }
.stk-live .svp-methods button:focus-visible { outline:2px solid var(--key-ink); outline-offset:1px; }
.stk-live .svp-methods button:disabled { cursor:default; }
.stk-live .svp-center { min-height:60vh; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; color:var(--webinar-page-muted); text-align:center; padding:0 20px; }
.stk-live .svp-check { width:58px; height:58px; border-radius:50%; background:color-mix(in srgb,#12B76A 14%,transparent); color:var(--webinar-page-success); display:grid; place-items:center; box-shadow:0 0 0 8px color-mix(in srgb,#12B76A 6%,transparent); }
.stk-live .svp-done-title { font-size:22px; font-weight:800; letter-spacing:-.02em; color:var(--webinar-page-text); margin:6px 0 0; }
@media (max-width:480px){ .stk-live .svp-card { padding:22px 16px; } .stk-live .svp-title { font-size:22px; } }
`;

interface PublicSurvey {
  id: string;
  title: string;
  description: string | null;
  questions: SurveyQuestion[];
  isOpen: boolean;
  /** 못 받는 이유 — "아직 시작 전" 과 "마감" 은 시청자에게 다른 말이다. */
  state?: "open" | "off" | "before" | "closed";
  /** 시작 전일 때만 온다 — 언제 다시 오면 되는지 알려주기 위한 값. */
  opensAt?: string | null;
  doneTitle?: string | null;
  doneDescription?: string | null;
}

type PageState = "loading" | "notfound" | "closed" | "before" | "form" | "done";

export default function SurveyPage({ params }: { params: Promise<{ slug: string; surveyId: string }> }) {
  const { slug, surveyId } = use(params);
  return <SurveyPageContent key={`${slug}/${surveyId}`} slug={slug} surveyId={surveyId} />;
}

function SurveyPageContent({ slug, surveyId }: { slug: string; surveyId: string }) {
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [webinarName, setWebinarName] = useState("");
  const [theme, setTheme] = useState<{ accent: string; text: string; surface: string; background?: string; radius?: string; accentTextColor?: string }>({ accent: "#6D28D9", text: "#141320", surface: "#FFFFFF" });
  const [state, setState] = useState<PageState>("loading");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [authMethod, setAuthMethod] = useState<"email" | "phone">("email");
  const [contacts, setContacts] = useState({ email: "", phone: "" });
  const [identityError, setIdentityError] = useState("");
  const [checkingIdentity, setCheckingIdentity] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const surveyPath = `/api/webinar/${slug}/survey/${surveyId}`;

  /**
   * 시작 예약 시각이 되면 **스스로 열린다**.
   *
   * "8월 11일 15:00부터 참여할 수 있어요" 를 읽은 사람이 가장 많이 있는 곳이 바로 이 페이지다.
   * 그 시각에 화면이 그대로면 안내가 거짓이 되고, 사용자는 새로고침해야 하는지 알 수 없다.
   * 서버 시각을 따로 받지 않고 opensAt 까지 남은 시간만큼 기다렸다 다시 부른다(+2초 여유 —
   * 기기 시계가 조금 빠르면 아직 before 로 돌아온다).
   */
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (state !== "before" || !survey?.opensAt) return;
    const delay = new Date(survey.opensAt).getTime() - Date.now() + 2000;
    // setTimeout 은 ~24.8일(32비트)을 넘기면 즉시 발화한다 — 먼 예약은 타이머를 걸지 않는다
    if (!Number.isFinite(delay) || delay > 24 * 3600e3) return;
    const t = setTimeout(() => setReloadKey((k) => k + 1), Math.max(delay, 1000));
    return () => clearTimeout(t);
  }, [state, survey?.opensAt]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [surveyRes, infoRes] = await Promise.all([
          fetch(surveyPath),
          fetch(`/api/webinar/${slug}/info`),
        ]);
        if (cancelled) return;
        if (!surveyRes.ok) { setState("notfound"); return; }
        const surveyData = await surveyRes.json();
        setSurvey(surveyData.survey);
        if (infoRes.ok) {
          const info = await infoRes.json();
          const t = (info?.webinar?.theme ?? {}) as Record<string, string>;
          setWebinarName(String(info?.webinar?.name ?? ""));
          setTheme({
            accent: t.accentColor || "#6D28D9",
            accentTextColor: t.accentTextColor,
            text: t.textColor || "#141320",
            surface: t.surfaceColor || t.bgColor || "#FFFFFF",
            background: t.bgColor,
            radius: t.borderRadius,
          });
        }
        // 시작 전은 마감과 다르게 안내한다 — 마감은 끝난 것이고, 시작 전은 다시 오면 되는 것이다
        setState(surveyData.survey?.isOpen ? "form" : surveyData.survey?.state === "before" ? "before" : "closed");
      } catch {
        if (!cancelled) setState("notfound");
      }
    })();
    return () => { cancelled = true; };
  }, [slug, surveyPath, reloadKey]);

  const css = useMemo(() => buildStkCss(theme.accent, theme.text, theme.surface, theme.radius, theme.accentTextColor ?? "") + SURVEY_FORM_CSS + PAGE_CSS, [theme]);

  const background = theme.background || theme.surface;
  const pageStyle = {
    minHeight: "100vh",
    backgroundColor: background,
    "--webinar-page-text": webinarTextOn(background, theme.text),
    "--webinar-page-muted": webinarTextOn(background, theme.text, 0.76),
    "--webinar-page-accent": webinarTextOn(background, theme.accent),
    "--webinar-page-success": webinarTextOn(background, "#12b76a"),
  } as CSSProperties;

  const identify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (checkingIdentity) return;
    const phone = authMethod === "phone";
    const normalized = phone ? normalizePhone(contacts.phone) : normalizeEmail(contacts.email);
    if (!normalized || !(phone ? isValidPhone(normalized) : isValidEmail(normalized))) {
      setIdentityError(phone ? "올바른 전화번호를 입력해주세요." : "올바른 이메일 주소를 입력해주세요.");
      return;
    }
    if (new URLSearchParams(window.location.search).has("preview")) {
      setTicket("preview");
      return;
    }
    setCheckingIdentity(true);
    setIdentityError("");
    try {
      const res = await fetch(`${surveyPath}/identify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [authMethod]: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setIdentityError(data.error ?? "등록 정보를 확인하지 못했어요. 다시 시도해주세요."); return; }
      if (data.found !== true || typeof data.ticket !== "string") {
        setIdentityError(phone
          ? "이 번호로 등록 정보를 확인하지 못했어요. 등록할 때 사용한 전화번호나 이메일로 다시 확인해주세요."
          : "이 웨비나의 등록 정보를 찾지 못했어요. 등록할 때 사용한 이메일이나 전화번호를 확인해주세요.");
        return;
      }
      setTicket(data.ticket);
    } catch {
      setIdentityError("연결 상태를 확인하고 다시 시도해주세요.");
    } finally {
      setCheckingIdentity(false);
    }
  };

  const handleSubmit = async (answers: SurveyAnswers) => {
    if (!ticket || submitting) return;
    if (new URLSearchParams(window.location.search).has("preview")) { setState("done"); return; }
    setSubmitting(true);
    setSubmitError("");
    try {
      const source = new URLSearchParams(window.location.search).get("src") === "ended" ? "ended" : "link";

      const res = await fetch(surveyPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, ticket, source }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setTicket(null);
          setIdentityError(data.error ?? "등록할 때 사용한 전화번호 또는 이메일을 다시 확인해주세요.");
          return;
        }
        setSubmitError(data.error ?? "제출에 실패했어요. 잠시 후 다시 시도해주세요.");
        return;
      }
      clearSurveyDraft(`mach_survey_draft_page_${surveyId}`); // 제출 완료 — 임시저장 정리
      setState("done");
    } catch {
      setSubmitError("네트워크 오류가 발생했어요. 잠시 후 다시 시도해주세요.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stk-live" style={pageStyle}>
      <style dangerouslySetInnerHTML={{ __html: css }} />

      {state === "loading" && (
        <div className="svp-center"><Loader2 className="animate-spin" style={{ width: 26, height: 26 }} /></div>
      )}

      {state === "notfound" && (
        <div className="svp-center">
          <p className="svp-done-title">설문을 찾을 수 없어요</p>
          <p style={{ margin: 0, fontSize: 14 }}>링크가 만료됐거나 잘못된 주소예요.</p>
        </div>
      )}

      {state === "closed" && (
        <div className="svp-center">
          <p className="svp-done-title">마감된 설문이에요</p>
          <p style={{ margin: 0, fontSize: 14 }}>소중한 관심 감사합니다.</p>
        </div>
      )}

      {state === "before" && (
        <div className="svp-center">
          <p className="svp-done-title">아직 응답을 받기 전이에요</p>
          <p style={{ margin: 0, fontSize: 14 }}>
            {formatSurveyOpensAt(survey?.opensAt) ? `${formatSurveyOpensAt(survey?.opensAt)}부터 참여할 수 있어요.` : "잠시 후 다시 열어주세요."}
          </p>
        </div>
      )}

      {state === "form" && survey && (
        <div className="svp-wrap">
          {webinarName && <p className="svp-kicker">{webinarName}</p>}
          <h1 className="svp-title">{survey.title}</h1>
          {survey.description && <p className="svp-desc">{survey.description}</p>}
          <div className="svp-card">
            {ticket ? (
              <>
                <SurveyForm questions={survey.questions} submitting={submitting} onSubmit={handleSubmit} storageKey={`mach_survey_draft_page_${surveyId}`} />
                {submitError && <p className="sv-err" style={{ marginTop: 12 }} role="alert">{submitError}</p>}
              </>
            ) : (
              <div className="svp-identify">
                <div className="svp-methods" role="group" aria-label="등록 확인 방법">
                  {(["phone", "email"] as const).map((method) => (
                    <button key={method} type="button" aria-pressed={authMethod === method} disabled={checkingIdentity}
                      onClick={() => { setAuthMethod(method); setIdentityError(""); }}>
                      {method === "phone" ? "전화번호" : "이메일"}
                    </button>
                  ))}
                </div>
                <SurveyIdentifyForm
                  inputType={authMethod === "phone" ? "tel" : "email"}
                  label={authMethod === "phone" ? "등록할 때 사용한 전화번호" : "등록할 때 사용한 이메일"}
                  placeholder={authMethod === "phone" ? "01012345678" : "you@example.com"}
                  value={contacts[authMethod]} onChange={(value) => {
                    setContacts((previous) => ({ ...previous, [authMethod]: authMethod === "phone" ? normalizePhone(value) ?? "" : value }));
                    setIdentityError("");
                  }}
                  onSubmit={identify} busy={checkingIdentity} error={identityError} submitLabel="다음" />
              </div>
            )}
          </div>
        </div>
      )}

      {state === "done" && (
        <div className="svp-center">
          <div className="svp-check"><Check strokeWidth={2.6} style={{ width: 28, height: 28 }} /></div>
          <p className="svp-done-title">{survey?.doneTitle?.trim() || "소중한 의견 감사합니다"}</p>
          <p style={{ margin: 0, fontSize: 14, whiteSpace: "pre-wrap" }}>{survey?.doneDescription?.trim() || "보내주신 답변이 다음 웨비나를 더 좋게 만들어요."}</p>
        </div>
      )}
    </div>
  );
}
