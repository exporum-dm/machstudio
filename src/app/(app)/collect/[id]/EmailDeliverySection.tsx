"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FIELD_CLS } from "@/components/ui/primitives";
import { COLLECT_EMAIL_TIMINGS, collectEmailTiming, collectEmailTypes, normalizeCollectForm, type CollectEmailTiming } from "@/lib/collect-form-config";

const timingLabels: Record<CollectEmailTiming, string> = {
  disabled: "발송 안 함", immediate: "접수 즉시 발송", approval: "승인 후 발송",
};

export default function EmailDeliverySection({ sourceId, formConfig, onSaved }: {
  sourceId: string; formConfig: unknown; onSaved?: (config: unknown) => void;
}) {
  const config = normalizeCollectForm(formConfig);
  const types = collectEmailTypes(config);
  const [mode, setMode] = useState(() => collectEmailTiming(config, {}));
  const [typeTimings, setTypeTimings] = useState(() => new Map(types.map(({ value }) =>
    [value, collectEmailTiming(config, { [config.branch.fieldKey]: value })])));
  const [savedLocal, savedDomain = ""] = config.confirmationEmail.sender.split("@");
  const [senderDomain, setSenderDomain] = useState(savedDomain);
  const [senderLocal, setSenderLocal] = useState(savedLocal);
  const [domains, setDomains] = useState<string[]>([]);
  const [domainState, setDomainState] = useState("loading");
  const [domainAttempt, setDomainAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/collect-sources/${sourceId}?senderDomains=1`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Lookup failed");
        const result = await response.json() as { domains?: unknown; state?: string };
        if (!Array.isArray(result.domains) || !result.state) throw new Error("Invalid lookup result");
        if (controller.signal.aborted) return;
        setDomains(result.domains.filter((domain): domain is string => typeof domain === "string"));
        setDomainState(result.state);
      }).catch(() => {
        if (!controller.signal.aborted) setDomainState("unavailable");
      });
    return () => controller.abort();
  }, [sourceId, domainAttempt]);


  return <section className="grid gap-3">
    <div>
      <h3 className="text-sm font-medium">등록 확정 메일</h3>
      <p className="mt-1 text-xs text-muted-foreground">앞으로 접수되는 신청에 적용돼요. 승인 대상에는 운영자가 확인한 후 메일이 나가요.</p>
    </div>
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true);
      setFeedback("");
      try {
        const res = await fetch(`/api/collect-sources/${sourceId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emailDelivery: {
            enabled: mode !== "disabled", approval: mode === "approval" ? "all" : "off", approvalTypes: [],
            timingByType: types.map(({ value }) => ({ value, timing: typeTimings.get(value) ?? "disabled" })),
            sender: senderDomain ? senderLocal.trim() + "@" + senderDomain : "",
          } }),
        });
        const data = await res.json().catch(() => null);
        setError(!res.ok);
        setFeedback(res.ok ? "발송 설정을 저장했어요." : data?.error ?? "발송 설정을 저장하지 못했어요.");
        if (res.ok && data?.source) onSaved?.(data.source.formConfig);
      } catch {
        setError(true);
        setFeedback("연결을 확인하고 다시 시도해 주세요.");
      } finally { setSaving(false); }
    }}>
      {types.length > 0 ? <fieldset className="grid gap-2">
        <legend className="mb-2 text-xs font-medium">등록 유형별 발송 시점</legend>
        {types.map(({ value: type, label }) => <label key={type} className="grid min-w-0 items-center gap-1.5 rounded-lg bg-muted/40 px-3 py-2 text-sm font-medium sm:grid-cols-2">
          <span className="break-words">{label}</span>
          <select className={FIELD_CLS} aria-label={label + " 발송 시점"} value={typeTimings.get(type) ?? "disabled"}
            onChange={(event) => {
              const value = event.target.value as CollectEmailTiming;
              setTypeTimings((current) => new Map(current).set(type, value));
              setFeedback("");
            }}>
            {COLLECT_EMAIL_TIMINGS.map((timing) => <option key={timing} value={timing}>{timingLabels[timing]}</option>)}
          </select>
        </label>)}
      </fieldset> : <label className="grid gap-1.5 text-xs font-medium">발송 시점
        <select className={FIELD_CLS} value={mode} onChange={(event) => {
          setMode(event.target.value as CollectEmailTiming);
          setFeedback("");
        }}>
          {COLLECT_EMAIL_TIMINGS.map((timing) => <option key={timing} value={timing}>{timingLabels[timing]}</option>)}
        </select>
      </label>}
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-xs font-medium">보내는 이메일 주소</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5 text-xs font-medium">발신 도메인
            <select className={FIELD_CLS} value={senderDomain} onChange={(event) => {
              setSenderDomain(event.target.value);
              setFeedback("");
            }}>
              <option value="">기본 발신 주소 사용</option>
              {senderDomain && !domains.includes(senderDomain) && <option value={senderDomain}>{senderDomain} (기존 설정)</option>}
              {domains.map((domain) => <option value={domain} key={domain}>{domain}</option>)}
            </select>
          </label>
          {senderDomain && <label className="grid min-w-0 gap-1.5 text-xs font-medium">주소의 @ 앞부분
            <input className={FIELD_CLS} required maxLength={64} pattern={"[^@\\s]+"} value={senderLocal}
              autoCapitalize="none" placeholder="예: registration" onChange={(event) => {
                setSenderLocal(event.target.value.trim());
                setFeedback("");
              }} />
          </label>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <p aria-live="polite">
            {domainState === "loading" ? "Resend에서 도메인을 불러오는 중이에요." :
              domainState === "not_connected" ? "이 워크스페이스에 Resend 도메인 조회가 연결되면 목록이 표시돼요." :
              domainState === "unavailable" ? "Resend 도메인 목록을 불러오지 못했어요." :
              domains.length ? "Resend에서 발송 인증이 완료된 도메인이 표시돼요." : "선택할 수 있는 인증된 도메인이 없어요."}
          </p>
          {domainState !== "loading" && <Button type="button" size="sm" variant="ghost" onClick={() => {
            setDomainState("loading");
            setDomainAttempt((attempt) => attempt + 1);
          }}>목록 새로고침</Button>}
        </div>
      </fieldset>
      {feedback && <p role={error ? "alert" : "status"} className={"text-xs " + (error ? "text-destructive" : "text-muted-foreground")}>{feedback}</p>}
      <div><Button type="submit" size="sm" disabled={saving}>{saving ? "저장 중…" : "발송 설정 저장"}</Button></div>
    </form>
  </section>;
}
