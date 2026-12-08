"use client";

/**
 * 표 열 너비를 **사용자가 끌어서 조절**하고 다음 방문에도 유지한다.
 *
 * GTM 체크리스트는 한 칸에 긴 URL 이 들어가는가 하면(내용) 옆 칸은 숫자 하나다(단계).
 * 고정 폭으로는 누구에게도 안 맞는다 — 보는 사람마다 지금 보고 싶은 칸이 다르다.
 *
 * 서버에 저장하지 않는 이유: 이건 **그 사람의 화면 사정**(모니터 폭)이지 문서의 속성이
 * 아니다. 워크스페이스에 저장하면 넓은 모니터를 쓰는 사람이 좁은 화면을 쓰는 동료의 폭을
 * 말없이 바꾼다.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 900;

export function clampWidth(px: number): number {
  return Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(px)));
}

export function useColumnWidths(storageKey: string, defaults: Record<string, number>) {
  const [widths, setWidths] = useState<Record<string, number>>(defaults);

  // 저장된 값은 **기본값 위에 덮는다** — 열이 새로 생겨도 그 열만 기본 폭으로 나온다.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      const merged = { ...defaults };
      for (const [key, value] of Object.entries(saved)) {
        if (key in defaults && typeof value === "number" && Number.isFinite(value)) merged[key] = clampWidth(value);
      }
      setWidths(merged);
    } catch { /* 저장값이 깨졌으면 기본 폭으로 — 표가 안 보이는 것보다 낫다 */ }
    // defaults 는 호출부에서 상수다(매 렌더 새 객체여도 내용은 같다) — key 로만 다시 읽는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const save = useCallback((next: Record<string, number>) => {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* 저장 못 해도 이번 화면은 멀쩡하다 */ }
  }, [storageKey]);

  const setWidth = useCallback((key: string, px: number) => {
    setWidths((prev) => {
      const next = { ...prev, [key]: clampWidth(px) };
      save(next);
      return next;
    });
  }, [save]);

  const reset = useCallback(() => {
    setWidths(defaults);
    try { localStorage.removeItem(storageKey); } catch { /* 무시 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  return { widths, setWidth, reset };
}

/**
 * 열 경계의 끌기 손잡이.
 *
 * `onPointerDown` 에서 시작 좌표와 시작 폭을 잡아 두고 move 로 더한다 — 이벤트마다
 * 현재 폭을 다시 읽으면 상태 갱신이 한 박자 늦어 손이 커서보다 앞서 간다.
 */
export function ColumnResizer({ width, onResize }: { width: number; onResize: (px: number) => void }) {
  const start = useRef<{ x: number; w: number } | null>(null);

  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="열 너비 조절"
      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none touch-none hover:bg-violet-500/40"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start.current = { x: e.clientX, w: width };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        onResize(start.current.w + (e.clientX - start.current.x));
      }}
      onPointerUp={(e) => {
        start.current = null;
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      }}
      onDoubleClick={() => onResize(MIN_COLUMN_WIDTH)}
    />
  );
}
