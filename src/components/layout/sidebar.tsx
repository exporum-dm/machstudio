"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  LogOut, ChevronDown, Plus, FolderOpen, Check, Loader2, Settings2, Settings, Pencil, Trash2, ShieldCheck, Menu, Search,
  PanelLeftClose, PanelLeftOpen, Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/contexts/workspace";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import { WorkspaceSettingsModal } from "@/components/workspace/workspace-settings-modal";
import { ProfileSettingsModal } from "@/components/user/profile-settings-modal";
import { NotificationPanel } from "@/components/notifications/notification-panel";
import ThemeToggle from "@/components/layout/theme-toggle";
import ApiTokensModal from "@/components/settings/ApiTokensModal";
import ProjectMembersModal from "@/components/settings/ProjectMembersModal";
import NotificationPrefsModal from "@/components/settings/NotificationPrefsModal";
import { ApiTokenIcon, NotificationSettingsIcon } from "@/components/settings/settings-icons";
import { isSuperAdminEmail } from "@/lib/super-admin";

import { CommandPalette } from "@/components/layout/command-palette";
import { NAV_GROUPS, filterNavItems, isNavActive, navItems } from "@/components/layout/nav-items";
import { isTypingTarget, pushRecentNav, useIsDesktop, useIsMac, useSidebarCollapsed } from "@/components/layout/shell-prefs";

import { btnCls } from "@/components/ui/primitives";
// 메뉴 정의는 명령 팔레트와 같이 쓰려고 nav-items.ts 로 옮겼다. 기존 import 경로는 그대로 둔다.
export { filterNavItems, navItems, type NavItem } from "@/components/layout/nav-items";

function Dropdown({
  open, onClose, children,
}: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  // Escape 로 닫기 — 키보드 사용자가 드롭다운에서 빠져나올 수 있게
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute top-full left-0 right-0 mt-1 bg-background border border-border rounded-2xl shadow-lg z-50 overflow-hidden"
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export interface SidebarProps {
  /**
   * 홈페이지 메뉴를 그릴지. **서버가 요청 시점에 판정해 내려 준다**(`(app)/layout.tsx`).
   * 클라이언트가 스스로 조회하지 않는다.
   */
  expoHomepageEnabled?: boolean;
}

export function Sidebar({ expoHomepageEnabled = false }: SidebarProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const confirm = useConfirm();
  const supabase = useMemo(() => createClient(), []);
  const {
    workspace, workspaces, projects, currentProject,
    setCurrentProject, switchWorkspace, refreshProjects, isLoading,
  } = useWorkspace();

  const visibleNavItems = useMemo(
    () => filterNavItems(navItems, { expoHomepageEnabled }),
    [expoHomepageEnabled],
  );
  const projectRows = useMemo(() => {
    const groups = new Map<string, { name: string; projects: typeof projects }>();
    for (const project of projects) {
      const divisions = project.divisionAssignments?.map(({ division }) => division) ?? [];
      for (const { id, name } of divisions.length ? divisions : [{ id: "", name: "미배정" }]) {
        const group = groups.get(id) ?? { name, projects: [] };
        group.projects.push(project);
        groups.set(id, group);
      }
    }
    const sorted = [...groups.entries()].sort(([leftId, left], [rightId, right]) => {
      if (!leftId) return 1;
      if (!rightId) return -1;
      return left.name.localeCompare(right.name, "ko");
    });
    return sorted.flatMap(([id, group]) => group.projects.map((project, index) => ({
      project,
      key: `${id}:${project.id}`,
      heading: index === 0 && (id || sorted.length > 1) ? group.name : null,
    })));
  }, [projects]);

  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [wsSettingsOpen, setWsSettingsOpen] = useState(false);
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [apiTokensOpen, setApiTokensOpen] = useState(false);
  const [notifPrefsOpen, setNotifPrefsOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [memberProject, setMemberProject] = useState<{ id: string; name: string; workspaceId: string } | null>(null);
  const canManageProjectMembers = workspace?.role === "OWNER" || workspace?.role === "ADMIN";
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [fabHidden, setFabHidden] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const isDesktop = useIsDesktop();
  const paletteKey = useIsMac() ? "⌘K" : "Ctrl K";
  /** 아이콘 레일로 그리는가 — 접힘은 데스크톱에서만. 모바일 드로어는 늘 펼친 모양이다. */
  const rail = collapsed && isDesktop;
  /** 레일에서 워크스페이스·프로젝트·프로필을 누르면 먼저 펼친 뒤 그 드롭다운을 연다(좁은 폭에 드롭다운을 띄우지 않는다). */
  const expandThen = (open: () => void) => { if (rail) setCollapsed(false); open(); };

  const [showNewWs, setShowNewWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [isCreatingWs, setIsCreatingWs] = useState(false);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editingProjectRow, setEditingProjectRow] = useState<string | null>(null);
  const [editingProjectName, setEditingProjectName] = useState("");
  const [isRenamingProject, setIsRenamingProject] = useState(false);

  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");
  const [dbSuperAdmin, setDbSuperAdmin] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      setUserEmail(user.email ?? "");
    });
    fetch("/api/user/profile").then((r) => r.json()).then((d) => {
      if (d.profile?.name) setUserName(d.profile.name);
    }).catch(() => {});
    // /api/workspace 응답에 isSuperAdmin 포함됨 — 사이드바 admin 메뉴 표시용
    fetch("/api/workspace").then((r) => r.json()).then((d) => {
      if (d.isSuperAdmin === true) setDbSuperAdmin(true);
    }).catch(() => {});
  }, [supabase.auth]);

  // 모바일: 라우트 이동 시 드로어 자동 닫기
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  // 모바일: 드로어 열렸을 때 배경 스크롤 잠금
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [mobileOpen]);

  // 모바일: 본문 스크롤 다운 시 floating 버튼 숨김(콘텐츠 가림 방지), 멈춤/업 시 표시
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    let lastY = main.scrollTop;
    let idle: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      const y = main.scrollTop;
      if (y > lastY + 4 && y > 80) setFabHidden(true);
      else if (y < lastY - 4) setFabHidden(false);
      lastY = y;
      clearTimeout(idle);
      idle = setTimeout(() => setFabHidden(false), 700);
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => { main.removeEventListener("scroll", onScroll); clearTimeout(idle); };
  }, []);

  // 최근 연 메뉴 — 명령 팔레트 첫 화면의 "최근" 묶음.
  useEffect(() => {
    const hit = visibleNavItems.find((item) => isNavActive(item, pathname));
    if (hit) pushRecentNav(hit.href);
  }, [pathname, visibleNavItems]);

  /**
   * 전역 단축키. 글을 쓰는 중(input·textarea·contenteditable)에는 한 글자 단축키를 가로채지 않는다.
   * - ⌘K / Ctrl+K: 명령 팔레트
   * - [ : 사이드바 접기/펼치기(데스크톱)
   * - / : 이 화면의 목록 검색칸으로(ListSearch)
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isTypingTarget(e.target)) return;
      if (document.querySelector("[role=dialog]")) return; // 모달 위에서는 화면 뒤를 건드리지 않는다
      if (e.key === "[" && window.matchMedia("(min-width: 1024px)").matches) {
        e.preventDefault();
        setCollapsed();
      } else if (e.key === "/") {
        const field = document.querySelector<HTMLInputElement>("main [data-list-search]");
        if (field) { e.preventDefault(); field.focus(); field.select(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setCollapsed]);

  const displayName = userName || userEmail;
  const initial = displayName?.[0]?.toUpperCase() ?? "?";
  const isSuperAdmin = isSuperAdminEmail(userEmail) || dbSuperAdmin;

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/");
  };

  const handleCreateWorkspace = async () => {
    if (!newWsName.trim()) return;
    setIsCreatingWs(true);
    try {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWsName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(`생성 실패: ${data.error}`); return; }
      await switchWorkspace(data.workspace);
      setNewWsName(""); setShowNewWs(false); setWsMenuOpen(false);
      toast.success(`'${data.workspace.name}' 워크스페이스가 생성됐어요`);
    } catch (err) {
      toast.error(`워크스페이스 생성 실패: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setIsCreatingWs(false); }
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return;
    setIsCreatingProject(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newProjectName.trim(), workspaceId: workspace?.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "다시 시도해주세요");
      await refreshProjects();
      setCurrentProject(data.project);
      setNewProjectName(""); setShowNewProject(false); setProjectMenuOpen(false);
      toast.success(`'${data.project.name}' 프로젝트가 생성됐어요`);
    } catch (err) {
      toast.error(`프로젝트를 생성하지 못했어요. ${err instanceof Error ? err.message : "다시 시도해주세요"}`);
    } finally { setIsCreatingProject(false); }
  };

  const startRenameProject = (project: { id: string; name: string }, row: string) => {
    setEditingProjectRow(row);
    setShowNewProject(false);
    setEditingProjectId(project.id);
    setEditingProjectName(project.name);
  };

  const cancelRenameProject = () => {
    setEditingProjectId(null);
    setEditingProjectRow(null);
    setEditingProjectName("");
  };

  const handleRenameProject = async () => {
    if (!editingProjectId || !editingProjectName.trim()) return;
    setIsRenamingProject(true);
    try {
      const res = await fetch(`/api/projects/${editingProjectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editingProjectName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "프로젝트 이름을 변경하지 못했어요");
        return;
      }
      if (currentProject?.id === data.project.id) setCurrentProject(data.project);
      await refreshProjects();
      cancelRenameProject();
      toast.success("프로젝트 이름이 변경됐어요");
    } catch (err) {
      toast.error(`프로젝트 이름 변경 실패: ${err instanceof Error ? err.message : "다시 시도해주세요"}`);
    } finally {
      setIsRenamingProject(false);
    }
  };

  const handleDeleteProject = async (project: { id: string; name: string }) => {
    const ok = await confirm({
      title: "프로젝트를 삭제할까요?",
      description: `"${project.name}" 프로젝트는 이 프로젝트의 웨비나와 등록자 데이터를 포함해 30일 후 영구 삭제되고, 그 전까지는 관리자에게 복구를 요청할 수 있어요.`,
      confirmLabel: "삭제",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "프로젝트를 삭제하지 못했어요");
        return;
      }
      // 현재 프로젝트를 지웠으면 남은 프로젝트로 전환 (마지막 프로젝트는 서버가 삭제를 막음)
      if (currentProject?.id === project.id) {
        const next = projects.find((p) => p.id !== project.id);
        if (next) setCurrentProject(next);
      }
      await refreshProjects();
      toast.success("프로젝트가 삭제됐어요");
    } catch (err) {
      toast.error(`프로젝트 삭제 실패: ${err instanceof Error ? err.message : "다시 시도해주세요"}`);
    }
  };

  return (
    <>
    {/* 모바일 상단바 — lg 미만에서만 표시 */}
    <header className="lg:hidden fixed top-0 inset-x-0 h-14 z-30 flex items-center justify-between gap-2 px-3 bg-background/90 backdrop-blur-md border-b border-border/60">
      <button
        onClick={() => setMobileOpen(true)}
        className="flex items-center gap-2 min-w-0 p-1.5 rounded-xl hover:bg-secondary active:scale-95 transition"
      >
        <div className="w-7 h-7 rounded-lg bg-violet-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
          {workspace?.name?.[0]?.toUpperCase() ?? "W"}
        </div>
        <div className="min-w-0 text-left">
          <p className="text-sm font-semibold truncate leading-tight">{workspace?.name ?? "mach"}</p>
          {currentProject?.name && <p className="text-[10px] text-muted-foreground truncate leading-tight">{currentProject.name}</p>}
        </div>
      </button>
      <button
        onClick={() => setMobileOpen(true)}
        aria-label="메뉴 열기"
        className="w-8 h-8 rounded-full bg-violet-500/15 flex items-center justify-center text-violet-500 text-xs font-bold shrink-0 active:scale-95 transition"
      >
        {initial}
      </button>
    </header>

    {/* 모바일 드로어 backdrop */}
    <AnimatePresence>
      {mobileOpen && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setMobileOpen(false)}
          className="lg:hidden fixed inset-0 bg-black/40 z-40"
        />
      )}
    </AnimatePresence>

    <aside className={`flex flex-col bg-background shadow-2xl transition-transform duration-300 ease-out z-50 fixed inset-x-0 bottom-0 max-h-[85vh] rounded-t-3xl lg:inset-x-auto lg:left-2 lg:top-2 lg:bottom-2 lg:max-h-none lg:rounded-2xl lg:shadow-md lg:z-30 lg:translate-y-0 lg:transition-[width] lg:duration-300 ${rail ? "lg:w-[4.5rem]" : "lg:w-60"} ${mobileOpen ? "translate-y-0" : "translate-y-full"}`}>
      {/* 모바일 시트 핸들 */}
      <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0"><div className="h-1 w-9 rounded-full bg-border" /></div>
      {/* 워크스페이스 switcher */}
      <div className={`pt-4 pb-2 ${rail ? "px-2" : "px-3"}`}>
        <div className="relative">
          {rail ? (
            <button
              onClick={() => expandThen(() => { setWsMenuOpen(true); setProjectMenuOpen(false); setProfileOpen(false); })}
              title={`${workspace?.name ?? "워크스페이스"} · 워크스페이스 전환`}
              aria-label={`워크스페이스: ${workspace?.name ?? "선택"} — 펼쳐서 전환`}
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl hover:bg-secondary transition-colors"
            >
              <span className="w-7 h-7 rounded-lg bg-violet-500 flex items-center justify-center text-white text-xs font-bold">
                {workspace?.name?.[0]?.toUpperCase() ?? "W"}
              </span>
            </button>
          ) : (
          <button
            onClick={() => { setWsMenuOpen(!wsMenuOpen); setProjectMenuOpen(false); setProfileOpen(false); }}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-secondary transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-violet-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                {workspace?.name?.[0]?.toUpperCase() ?? "W"}
              </div>
              <div className="min-w-0 text-left">
                <p className="text-sm font-semibold truncate leading-tight">
                  {isLoading ? "로딩 중..." : (workspace?.name ?? "워크스페이스")}
                </p>
                <p className="text-[11px] text-muted-foreground">워크스페이스</p>
              </div>
            </div>
            <motion.div animate={{ rotate: wsMenuOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            </motion.div>
          </button>
          )}

          <Dropdown open={wsMenuOpen} onClose={() => { setWsMenuOpen(false); setShowNewWs(false); setNewWsName(""); }}>
            <div className="p-1">
              <p className="px-3 py-1.5 text-[11px] font-medium text-muted-foreground uppercase tracking-wider">워크스페이스</p>
              {workspaces.map((ws) => (
                <button key={ws.id}
                  onClick={() => { switchWorkspace(ws); setWsMenuOpen(false); }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-md bg-violet-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                      {ws.name[0].toUpperCase()}
                    </div>
                    <span className="truncate">{ws.name}</span>
                  </div>
                  {workspace?.id === ws.id && <Check className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
                </button>
              ))}
            </div>
            <div className="border-t border-border p-1">
              <button
                onClick={() => { setWsMenuOpen(false); setWsSettingsOpen(true); }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground">
                <Settings2 className="w-3.5 h-3.5" />워크스페이스 설정
              </button>
            </div>
            <div className="border-t border-border p-2">
              <AnimatePresence mode="wait">
                {showNewWs ? (
                  <motion.div key="input" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-2">
                    <input autoFocus type="text" placeholder="워크스페이스 이름" value={newWsName}
                      onChange={(e) => setNewWsName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleCreateWorkspace(); if (e.key === "Escape") setShowNewWs(false); }}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-violet-400"
                    />
                    <div className="flex gap-1.5">
                      <motion.button whileTap={{ scale: 0.95 }} onClick={handleCreateWorkspace} disabled={!newWsName.trim() || isCreatingWs}
                        className={btnCls("key", "flex-1", "sm")}>
                        {isCreatingWs ? "생성 중..." : "생성"}
                      </motion.button>
                      <motion.button whileTap={{ scale: 0.95 }} onClick={() => { setShowNewWs(false); setNewWsName(""); }}
                        className={btnCls("quiet", "flex-1", "sm")}>
                        취소
                      </motion.button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.button key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    onClick={() => setShowNewWs(true)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground">
                    <Plus className="w-3.5 h-3.5" />새 워크스페이스 추가
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </Dropdown>
        </div>
      </div>

      {/* 프로젝트 선택기 */}
      <div className={rail ? "px-2 pb-2" : "px-3 pb-2"}>
        <div className="relative">
          {rail ? (
            <button
              onClick={() => expandThen(() => { setProjectMenuOpen(true); setWsMenuOpen(false); setProfileOpen(false); })}
              title={`${currentProject?.name ?? "프로젝트 선택"} · 프로젝트 전환`}
              aria-label={`프로젝트: ${currentProject?.name ?? "선택 안 됨"} — 펼쳐서 전환`}
              className="mx-auto flex h-10 w-11 items-center justify-center rounded-xl text-violet-500 hover:bg-secondary transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          ) : (
          <button
            onClick={() => { setProjectMenuOpen(!projectMenuOpen); setWsMenuOpen(false); setProfileOpen(false); }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className="w-4 h-4 text-violet-500 shrink-0" />
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
              ) : (
                <span className="font-medium truncate">{currentProject?.name ?? "프로젝트 선택"}</span>
              )}
            </div>
            <motion.div animate={{ rotate: projectMenuOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            </motion.div>
          </button>
          )}

          <Dropdown open={projectMenuOpen} onClose={() => { setProjectMenuOpen(false); setShowNewProject(false); setNewProjectName(""); cancelRenameProject(); }}>
            <div className="max-h-[50dvh] overflow-y-auto p-1">
              <p className="px-3 py-1.5 text-[11px] font-medium text-muted-foreground uppercase tracking-wider">프로젝트</p>
              {projects.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">프로젝트가 없어요</p>
              ) : (
                projectRows.map(({ project, heading, key }) => (
                  <div key={key}>
                    {heading && <p title={heading} className="truncate px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{heading}</p>}
                    {editingProjectRow === key ? (
                      <div className="px-2 py-1.5 space-y-2">
                        <input
                          autoFocus
                          type="text"
                          value={editingProjectName}
                          onChange={(e) => setEditingProjectName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameProject();
                            if (e.key === "Escape") cancelRenameProject();
                          }}
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-violet-400"
                        />
                        <div className="flex gap-1.5">
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={handleRenameProject}
                            disabled={!editingProjectName.trim() || isRenamingProject}
                            className={btnCls("key", "flex-1", "sm")}
                          >
                            {isRenamingProject ? "저장 중..." : "이름 변경"}
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={cancelRenameProject}
                            className={btnCls("quiet", "flex-1", "sm")}
                          >
                            취소
                          </motion.button>
                        </div>
                      </div>
                    ) : (
                      <div className="group flex items-center gap-1 rounded-xl hover:bg-secondary transition-colors">
                        <button
                          onClick={() => { setCurrentProject(project); setProjectMenuOpen(false); }}
                          className="flex min-w-0 flex-1 items-center justify-between px-3 py-2 text-sm"
                        >
                          <span className="truncate">{project.name}</span>
                          {currentProject?.id === project.id && <Check className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
                        </button>
                        {canManageProjectMembers && workspace && (
                          <button
                            type="button"
                            onClick={() => {
                              setMemberProject({ id: project.id, name: project.name, workspaceId: workspace.id });
                              setProjectMenuOpen(false);
                            }}
                            className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                            aria-label={`${project.name} 멤버 관리`}
                          >
                            <Users className="size-3.5" /> 멤버
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startRenameProject(project, key)}
                          className="rounded-lg p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-background hover:text-foreground group-hover:opacity-100 focus:opacity-100"
                          aria-label={`${project.name} 이름 변경`}
                          title="프로젝트 이름 변경"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProject(project)}
                          className="mr-1 rounded-lg p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100 focus:opacity-100"
                          aria-label={`${project.name} 삭제`}
                          title="프로젝트 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="border-t border-border p-2">
              <AnimatePresence mode="wait">
                {showNewProject ? (
                  <motion.div key="input" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-2">
                    <input autoFocus type="text" placeholder="프로젝트 이름" value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleCreateProject(); if (e.key === "Escape") setShowNewProject(false); }}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-violet-400"
                    />
                    <div className="flex gap-1.5">
                      <motion.button whileTap={{ scale: 0.95 }} onClick={handleCreateProject} disabled={!newProjectName.trim() || isCreatingProject}
                        className={btnCls("key", "flex-1", "sm")}>
                        {isCreatingProject ? "생성 중..." : "생성"}
                      </motion.button>
                      <motion.button whileTap={{ scale: 0.95 }} onClick={() => { setShowNewProject(false); setNewProjectName(""); }}
                        className={btnCls("quiet", "flex-1", "sm")}>
                        취소
                      </motion.button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.button key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    onClick={() => { cancelRenameProject(); setShowNewProject(true); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground">
                    <Plus className="w-3.5 h-3.5" />새 프로젝트
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </Dropdown>
        </div>
      </div>

      {/* 검색 · 명령 팔레트 — 메뉴가 많아 키보드로 바로 가는 길을 하나 더 둔다 */}
      <div className={rail ? "px-2 pb-2" : "px-3 pb-2"}>
        <button
          type="button"
          onClick={() => { setMobileOpen(false); setPaletteOpen(true); }}
          title={rail ? `검색 (${paletteKey})` : undefined}
          aria-label={`메뉴·프로젝트 검색 (${paletteKey})`}
          aria-keyshortcuts="Meta+K Control+K"
          className={`flex w-full items-center gap-2.5 rounded-xl bg-secondary/60 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${rail ? "justify-center px-2" : "px-3"}`}
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden />
          {!rail && <>
            <span className="flex-1 text-left">검색</span>
            <kbd className="hidden rounded-md bg-background px-1.5 py-0.5 text-[10px] font-medium shadow-sm lg:inline">{paletteKey}</kbd>
          </>}
        </button>
      </div>

      {/* 네비게이션 — 일의 종류로 묶는다(개요·운영·마케팅·업무) */}
      <nav aria-label="메뉴" className={`flex-1 overflow-y-auto overflow-x-hidden pb-1 ${rail ? "px-2" : "px-3"}`}>
        {NAV_GROUPS.map((group, gi) => {
          const items = visibleNavItems.filter((item) => (item.group ?? "work") === group.id);
          if (items.length === 0) return null;
          return (
            <div key={group.id} role="group" aria-label={group.label} className={gi > 0 ? "mt-2.5" : "mt-0.5"}>
              {rail
                ? gi > 0 && <div className="mx-auto mb-2 h-px w-6 bg-border" aria-hidden />
                : <p className="px-3 pb-1 text-[11px] font-medium text-muted-foreground/80">{group.label}</p>}
              <div className="space-y-0.5">
                {items.map(({ href, icon: Icon, label, aliases }) => {
                  const isActive = isNavActive({ href, aliases }, pathname);
                  return (
                    <motion.div key={href} whileTap={{ scale: 0.96 }} className="relative">
                      {isActive && (
                        <motion.div
                          layoutId="nav-active-bg"
                          className="absolute inset-0 rounded-xl bg-violet-500/10"
                          transition={{ type: "spring", stiffness: 400, damping: 32 }}
                        />
                      )}
                      <Link href={href}
                        aria-current={isActive ? "page" : undefined}
                        title={rail ? label : undefined}
                        className={`relative flex items-center gap-3 py-1.5 rounded-xl text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${rail ? "justify-center px-2" : "px-3"} ${
                          isActive ? "text-violet-500 font-medium" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                        }`}
                      >
                        <motion.span
                          animate={{ scale: isActive ? 1.15 : 1 }}
                          transition={{ type: "spring", stiffness: 400, damping: 20 }}
                          className="shrink-0"
                        >
                          <Icon className="w-4 h-4" aria-hidden />
                        </motion.span>
                        <span className={rail ? "sr-only" : "truncate"}>{label}</span>
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* 관리자 · 설정 · 알림 · 테마 · 접기 */}
      <div className={`pb-2 pt-2 space-y-1 border-t border-border/60 ${rail ? "px-2" : "mx-3 px-0"}`}>
        {isSuperAdmin && (
          <Link
            href="/admin"
            title={rail ? "관리자" : undefined}
            aria-current={pathname === "/admin" ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-xl py-2 text-sm transition-colors ${rail ? "justify-center px-2" : "px-3"} ${
              pathname === "/admin"
                ? "bg-violet-500/10 text-violet-500 font-medium"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
            }`}
          >
            <ShieldCheck className="w-4 h-4" aria-hidden />
            <span className={rail ? "sr-only" : undefined}>관리자</span>
          </Link>
        )}
        <button type="button" onClick={() => setWsSettingsOpen(true)} title={rail ? "워크스페이스 설정" : undefined} className={`flex w-full items-center gap-2.5 rounded-xl py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${rail ? "justify-center px-2" : "px-3"}`}>
          <Settings className="w-4 h-4" aria-hidden /><span className={rail ? "sr-only" : undefined}>워크스페이스 설정</span>
        </button>
        <div className={rail ? "flex flex-col items-center gap-1" : "flex items-center gap-1"}>
          <NotificationPanel compact={rail} sidebarWidth={rail ? 72 : 248} />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setCollapsed()}
            title={rail ? "사이드바 펼치기 ( [ )" : "사이드바 접기 ( [ )"}
            aria-label={rail ? "사이드바 펼치기" : "사이드바 접기"}
            aria-keyshortcuts="["
            className="hidden lg:inline-flex p-2 rounded-xl text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {rail ? <PanelLeftOpen className="w-4 h-4" aria-hidden /> : <PanelLeftClose className="w-4 h-4" aria-hidden />}
          </button>
        </div>
      </div>

      {/* 하단 프로필 */}
      <div className={`pb-3 pt-1 ${rail ? "px-2" : "px-3"}`} ref={profileRef}>
        <div className="relative">
          {rail ? (
            <button
              onClick={() => expandThen(() => { setProfileOpen(true); setWsMenuOpen(false); setProjectMenuOpen(false); })}
              title={displayName || "내 계정"}
              aria-label={`내 계정: ${displayName || "이름 없음"} — 펼쳐서 메뉴 열기`}
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl hover:bg-secondary transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-500 text-xs font-bold">{initial}</span>
            </button>
          ) : (
          <button
            onClick={() => { setProfileOpen(!profileOpen); setWsMenuOpen(false); setProjectMenuOpen(false); }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-secondary transition-colors"
          >
            <div className="w-7 h-7 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-500 text-xs font-bold shrink-0">
              {initial}
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-sm font-medium truncate leading-tight">{userName || "내 계정"}</p>
              <p className="text-[11px] text-muted-foreground truncate">{userEmail}</p>
            </div>
            <motion.div animate={{ rotate: profileOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            </motion.div>
          </button>
          )}

          {/* 위쪽으로 열리는 드롭다운 */}
          <AnimatePresence>
            {profileOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-full left-0 right-0 mb-1 bg-background border border-border rounded-2xl shadow-lg z-50 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-border">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-500 text-sm font-bold shrink-0">
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{userName || "이름 없음"}</p>
                        <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
                      </div>
                    </div>
                  </div>
                  <div className="p-1 space-y-0.5">
                    <button
                      onClick={() => { setProfileOpen(false); setProfileSettingsOpen(true); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground hover:text-foreground">
                      <Settings className="w-3.5 h-3.5" />프로필 설정
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setNotifPrefsOpen(true); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground hover:text-foreground">
                      <NotificationSettingsIcon className="w-3.5 h-3.5" />알림 설정
                    </button>
                    {workspace && (workspace.role === "OWNER" || workspace.role === "ADMIN") && (
                      <button
                        onClick={() => { setProfileOpen(false); setApiTokensOpen(true); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground hover:text-foreground">
                        <ApiTokenIcon className="w-3.5 h-3.5" />API 토큰
                      </button>
                    )}
                  </div>
                  <div className="border-t border-border p-1">
                    <button onClick={handleSignOut}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-red-500/10 hover:text-red-500 text-sm text-muted-foreground transition-colors">
                      <LogOut className="w-3.5 h-3.5" />로그아웃
                    </button>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>
    </aside>

    {/* 모바일 floating 메뉴 버튼 — 콘텐츠 위에 떠 있음 (lg 미만) */}
    <button
      onClick={() => setMobileOpen(true)}
      aria-label="메뉴 열기"
      className={`lg:hidden fixed left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-6 py-3.5 rounded-full bg-violet-500 text-white text-sm font-semibold shadow-lg shadow-violet-500/40 active:scale-95 transition-all duration-300 ${fabHidden ? "translate-y-4 opacity-0 pointer-events-none" : "translate-y-0 opacity-100"}`}
      style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
    >
      <Menu className="w-4 h-4" /> 메뉴
    </button>

    <CommandPalette
      open={paletteOpen}
      onClose={() => setPaletteOpen(false)}
      items={visibleNavItems}
      onToggleSidebar={() => setCollapsed()}
      onOpenWorkspaceSettings={() => setWsSettingsOpen(true)}
    />
    <WorkspaceSettingsModal open={wsSettingsOpen} onClose={() => setWsSettingsOpen(false)} />
    {memberProject && canManageProjectMembers && memberProject.workspaceId === workspace?.id && (
      <ProjectMembersModal projectId={memberProject.id} projectName={memberProject.name} workspaceId={memberProject.workspaceId}
        onClose={() => setMemberProject(null)} />
    )}
    <ProfileSettingsModal open={profileSettingsOpen} onClose={() => setProfileSettingsOpen(false)} />
    {apiTokensOpen && workspace && (
      <ApiTokensModal workspaceId={workspace.id} projects={projects} onClose={() => setApiTokensOpen(false)} />
    )}
    {notifPrefsOpen && (
      <NotificationPrefsModal onClose={() => setNotifPrefsOpen(false)} />
    )}
</>
  );
}
