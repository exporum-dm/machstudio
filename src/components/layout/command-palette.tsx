"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight, Check, Clock, CornerDownLeft, FolderOpen, Moon, PanelLeft, Search, Settings2, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useWorkspace } from "@/contexts/workspace";
import { matchScore, type NavItem } from "./nav-items";
import { readRecentNav, toggleTheme } from "./shell-prefs";

/**
 * 명령 팔레트(⌘K · Ctrl+K) — 어디서든 메뉴 이동·프로젝트 전환·자주 쓰는 동작을 키보드로.
 *
 * 메뉴가 열한 개가 넘고 프로젝트도 여럿이라, 사이드바를 내려가 찾고 드롭다운을 여는 대신
 * "웨비" 몇 글자로 끝내는 길을 하나 더 둔다(Linear·Notion·Stripe 대시보드의 같은 패턴).
 * 사이드바를 대체하지 않는다 — 처음 쓰는 사람은 사이드바로, 손에 익은 사람은 여기로.
 *
 * 프로젝트 전환은 사이드바 선택기와 **같은 상태**(`setCurrentProject`)를 바꾼다 — 메뉴 화면은
 * 그대로 두고 `currentProject` 만 바뀐다(AGENTS「이 앱의 계층」).
 */

interface Command {
  id: string;
  section: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  keywords?: string[];
  active?: boolean;
  shortcut?: string;
  run: () => void;
}

interface PaletteProps {
  onClose: () => void;
  items: readonly NavItem[];
  onToggleSidebar: () => void;
  onOpenWorkspaceSettings: () => void;
}

export function CommandPalette({ open, ...props }: PaletteProps & { open: boolean }) {
  // 열 때마다 새로 마운트 — 검색어·커서·최근 목록이 늘 처음 상태에서 시작한다.
  return <AnimatePresence>{open && <PaletteDialog {...props} />}</AnimatePresence>;
}

function PaletteDialog({ onClose, items, onToggleSidebar, onOpenWorkspaceSettings }: PaletteProps) {
  const router = useRouter();
  const { workspace, workspaces, projects, currentProject, setCurrentProject, switchWorkspace } = useWorkspace();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [recent] = useState<string[]>(readRecentNav);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 닫히면 열기 전에 있던 곳으로 초점을 돌려준다.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    return () => { prev?.focus?.(); };
  }, []);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => { onClose(); router.push(href); };
    const nav = (section: string) => (item: NavItem): Command => ({
      id: `${section}:${item.href}`, section, label: item.label, icon: item.icon, keywords: item.keywords, run: go(item.href),
    });
    const recentItems = recent.map((href) => items.find((i) => i.href === href)).filter((i): i is NavItem => !!i);
    return [
      ...recentItems.map(nav("최근")),
      ...items.map(nav("메뉴")),
      ...projects.map<Command>((p) => ({
        id: `project:${p.id}`,
        section: "프로젝트 전환",
        label: p.name,
        icon: FolderOpen,
        keywords: ["프로젝트", "project", "전시"],
        active: currentProject?.id === p.id,
        run: () => {
          onClose();
          if (currentProject?.id === p.id) return;
          setCurrentProject(p);
          toast.success(`${p.name} 프로젝트로 전환했어요`);
        },
      })),
      ...(workspaces.length > 1
        ? workspaces.map<Command>((ws) => ({
          id: `ws:${ws.id}`,
          section: "워크스페이스 전환",
          label: ws.name,
          icon: ArrowRight,
          keywords: ["워크스페이스", "workspace"],
          active: workspace?.id === ws.id,
          run: () => { onClose(); if (workspace?.id !== ws.id) void switchWorkspace(ws); },
        }))
        : []),
      { id: "act:sidebar", section: "동작", label: "사이드바 접기/펼치기", icon: PanelLeft, keywords: ["sidebar", "메뉴", "넓게"], shortcut: "[", run: () => { onClose(); onToggleSidebar(); } },
      { id: "act:theme", section: "동작", label: "다크/라이트 모드 전환", icon: Moon, keywords: ["theme", "dark", "테마", "어둡게"], run: () => { onClose(); toggleTheme(); } },
      { id: "act:ws-settings", section: "동작", label: "워크스페이스 설정", icon: Settings2, keywords: ["멤버", "권한", "초대", "settings", "브랜드"], run: () => { onClose(); onOpenWorkspaceSettings(); } },
    ];
  }, [items, recent, projects, workspaces, workspace, currentProject, setCurrentProject, switchWorkspace, router, onClose, onToggleSidebar, onOpenWorkspaceSettings]);

  const results = useMemo(() => {
    const q = query.trim();
    // 검색 중에는 "최근" 묶음을 빼서 같은 메뉴가 두 번 나오지 않게 한다.
    const pool = q ? commands.filter((c) => c.section !== "최근") : commands;
    return pool
      .map((c, i) => ({ c, i, score: matchScore(q, c.label, c.keywords) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => (q ? b.score - a.score : 0) || a.i - b.i)
      .map((r) => r.c);
  }, [commands, query]);

  // 검색 결과는 점수순이지만, 화면에는 묶음별로 보여 준다(묶음 순서는 처음 나온 순).
  const grouped = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, Command[]>();
    for (const c of results) {
      if (!map.has(c.section)) { map.set(c.section, []); order.push(c.section); }
      map.get(c.section)!.push(c);
    }
    return order.map((section) => ({ section, list: map.get(section)! }));
  }, [results]);
  const flat = useMemo(() => grouped.flatMap((g) => g.list), [grouped]);

  const safeCursor = Math.min(cursor, Math.max(flat.length - 1, 0));
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${safeCursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [safeCursor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter 는 글자 확정용
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor((safeCursor + 1) % Math.max(flat.length, 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((safeCursor - 1 + flat.length) % Math.max(flat.length, 1)); }
    else if (e.key === "Enter") { e.preventDefault(); flat[safeCursor]?.run(); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "Tab") { e.preventDefault(); inputRef.current?.focus(); } // 대화상자 밖으로 초점이 새지 않게
  };

  let index = -1;
  return (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="명령 팔레트"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl bg-background shadow-2xl ring-1 ring-border/60"
            onKeyDown={onKeyDown}
          >
            <div className="flex items-center gap-3 border-b border-border/60 px-4">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                ref={inputRef}
                autoFocus
                value={query}
                onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
                placeholder="메뉴 이동, 프로젝트 전환, 동작 검색…"
                aria-label="명령 검색"
                aria-controls="command-palette-list"
                aria-activedescendant={flat[safeCursor] ? `cmd-${flat[safeCursor].id}` : undefined}
                role="combobox"
                aria-expanded="true"
                className="h-12 flex-1 bg-transparent text-sm placeholder:text-muted-foreground"
                // 팔레트의 유일한 입력이고 열리자마자 초점이 여기 있다 — 전역 포커스 링(globals.css)은
                // 대화상자 상단에 사각 테두리만 하나 더 그린다. 캐럿과 강조된 결과 행이 위치를 알려 준다.
                style={{ outline: "none" }}
              />
              <kbd className="hidden rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline">ESC</kbd>
            </div>

            <div ref={listRef} id="command-palette-list" role="listbox" className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
              {flat.length === 0 && (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  &lsquo;{query}&rsquo;에 맞는 메뉴나 동작이 없어요
                </p>
              )}
              {grouped.map(({ section, list }) => (
                <div key={section} role="group" aria-label={section} className="mb-1 last:mb-0">
                  <p className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
                    {section === "최근" && <Clock className="h-3 w-3" aria-hidden />}{section}
                  </p>
                  {list.map((c) => {
                    index += 1;
                    const i = index;
                    const selected = i === safeCursor;
                    const Icon = c.icon;
                    return (
                      <button
                        key={c.id}
                        id={`cmd-${c.id}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-index={i}
                        onMouseMove={() => { if (!selected) setCursor(i); }}
                        onClick={c.run}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                          selected ? "bg-violet-500/10 text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${selected ? "text-violet-500" : ""}`} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{c.label}</span>
                        {c.active && <Check className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-label="현재 선택" />}
                        {c.shortcut && <kbd className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{c.shortcut}</kbd>}
                        {selected && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-4 border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> 이동</span>
              <span className="flex items-center gap-1"><Kbd>↵</Kbd> 열기</span>
              <span className="ml-auto hidden items-center gap-1 sm:flex"><Kbd>/</Kbd> 목록 검색 <span className="mx-1 text-border">·</span><Kbd>[</Kbd> 사이드바</span>
            </div>
          </motion.div>
        </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex min-w-[18px] items-center justify-center rounded bg-secondary px-1 py-0.5 text-[10px] font-medium">{children}</kbd>;
}
