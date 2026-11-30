"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FIELD_CLS } from "@/components/ui/primitives";
import { normalizeCollectForm, type CollectEmailDelivery } from "@/lib/collect-form-config";

export default function EmailDeliverySection({ sourceId, formConfig, onSaved }: {
  sourceId: string; formConfig: unknown; onSaved?: (config: unknown) => void;
}) {
  const config = normalizeCollectForm(formConfig);
  const [delivery, setDelivery] = useState<CollectEmailDelivery>(() => {
    const { enabled, approval, approvalTypes, sender } = config.confirmationEmail;
    return { enabled, approval, approvalTypes, sender };
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState(false);
  const groups = config.branch.enabled ? config.branch.groups : [];
  const mode = !delivery.enabled ? "disabled" : delivery.approval === "off" ? "immediate" : "approval";
  const patch = (next: Partial<CollectEmailDelivery>) => {
    setDelivery((current) => ({ ...current, ...next }));
    setFeedback("");
  };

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
          body: JSON.stringify({ emailDelivery: { ...delivery, approval: mode === "approval" && groups.length === 0 ? "all" : delivery.approval } }),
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
      <label className="grid gap-1.5 text-xs font-medium">발송 시점
        <select className={FIELD_CLS} value={mode} onChange={(event) => {
          const next = event.target.value;
          patch({ enabled: next !== "disabled", approval: next === "approval" ? (delivery.approval === "types" ? "types" : "all") : "off" });
        }}>
          <option value="disabled">발송 안 함</option>
          <option value="immediate">접수 즉시 발송</option>
          <option value="approval">승인 후 발송</option>
        </select>
      </label>
      {mode === "approval" && groups.length > 0 && <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs font-medium">승인 대상</legend>
        <select aria-label="승인 대상" className={FIELD_CLS} value={delivery.approval} onChange={(event) =>
          patch({ approval: event.target.value === "types" ? "types" : "all" })}>
          <option value="all">모든 등록 유형</option>
          <option value="types">선택한 등록 유형만</option>
        </select>
        {delivery.approval === "types" && <div className="flex flex-wrap gap-3">{groups.map(({ value }) =>
          <label key={value} className="flex items-baseline gap-1.5 text-sm">
            <input type="checkbox" checked={delivery.approvalTypes.includes(value)} onChange={(event) =>
              patch({ approvalTypes: event.target.checked ? [...delivery.approvalTypes, value] : delivery.approvalTypes.filter((type) => type !== value) })} />
            {value}
          </label>
        )}</div>}
        {delivery.approval === "types" && <p className="text-xs text-muted-foreground">선택하지 않은 유형은 접수하면 바로 메일을 보내요.</p>}
      </fieldset>}
      <label className="grid gap-1.5 text-xs font-medium">보내는 이메일 주소
        <input type="email" className={FIELD_CLS} maxLength={254} value={delivery.sender}
          placeholder="비워 두면 기본 발신 주소 사용" onChange={(event) => patch({ sender: event.target.value.trim() })} />
        <span className="font-normal text-muted-foreground">인증된 발신 도메인의 주소를 사용할 수 있어요.</span>
      </label>
      {feedback && <p role={error ? "alert" : "status"} className={"text-xs " + (error ? "text-destructive" : "text-muted-foreground")}>{feedback}</p>}
      <div><Button type="submit" size="sm" disabled={saving}>{saving ? "저장 중…" : "발송 설정 저장"}</Button></div>
    </form>
  </section>;
}
