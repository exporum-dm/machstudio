"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/**
 * 앱 셸의 개인 설정 — 사이드바 접힘·테마·최근 연 메뉴. 모두 이 브라우저의 localStorage 에만 남는다.
 *
 * 사이드바 접힘은 `<html data-sidebar="collapsed">` 로도 걸어 둔다. 메인 영역의 왼쪽 여백(globals.css
 * `.app-main`)이 그 속성을 보고 따라 줄어들고, 루트 레이아웃의 프리-페인트 스크립트가 첫 그림 전에
 * 같은 속성을 걸어 새로고침 때 펼쳤다 접히는 깜빡임이 없다.
 */
export const SIDEBAR_KEY = "mach_sidebar"; // "collapsed" | "expanded"
const THEME_KEY = "mach_theme"; // "dark" | "light"
const RECENT_KEY = "mach_recent_nav";
const SHELL_EVENT = "mach:shell";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* private mode — 이 세션 한정 */ }
}

export function useSidebarCollapsed(): [boolean, (next?: boolean) => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const sync = () => setCollapsed(document.documentElement.dataset.sidebar === "collapsed");
    sync();
    window.addEventListener(SHELL_EVENT, sync);
    return () => window.removeEventListener(SHELL_EVENT, sync);
  }, []);
  const set = useCallback((next?: boolean) => {
    const value = next ?? document.documentElement.dataset.sidebar !== "collapsed";
    if (value) document.documentElement.dataset.sidebar = "collapsed";
    else delete document.documentElement.dataset.sidebar;
    write(SIDEBAR_KEY, value ? "collapsed" : "expanded");
    window.dispatchEvent(new Event(SHELL_EVENT));
  }, []);
  return [collapsed, set];
}

/** 테마 전환 — 사이드바 토글과 명령 팔레트가 같이 쓴다. 토글 아이콘은 `<html>` 클래스 변화를 보고 따라온다. */
export function toggleTheme() {
  const next = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", next);
  write(THEME_KEY, next ? "dark" : "light");
}

/** 화면 폭이 데스크톱(lg, 1024px)인가 — 모바일 드로어에서는 접힘을 적용하지 않는다. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(min-width: 1024px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => true,
  );
}

/** 맥인가 — 단축키 표기를 ⌘K / Ctrl K 로 나눈다. 서버 렌더에서는 맥으로 본다. */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => true,
  );
}

/** 최근 연 메뉴(최신순, 최대 4개) — 명령 팔레트 첫 화면에 둔다. */
export function readRecentNav(): string[] {
  try {
    const parsed = JSON.parse(read(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string").slice(0, 4) : [];
  } catch {
    return [];
  }
}
export function pushRecentNav(href: string) {
  const next = [href, ...readRecentNav().filter((h) => h !== href)].slice(0, 4);
  write(RECENT_KEY, JSON.stringify(next));
}

/** 키 입력이 글을 쓰는 중인 곳에서 왔는가 — 그때는 한 글자 단축키를 가로채지 않는다. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
