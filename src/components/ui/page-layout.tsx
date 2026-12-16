"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, Plus, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Field, FINISH, R, SELECTED, Surface, btnCls } from "./primitives";
import { useWorkspace } from "@/contexts/workspace";

export function PageHeader({ title, description, context, actions, back }: {
  title: ReactNode;
  description?: ReactNode;
  context?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return <header className="flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0 flex-1">
      {back && <Link href={back.href} className="mb-2 inline-flex items-center gap-1.5 rounded text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{back.label}</Link>}
      {context && <p className="mb-1 text-xs text-muted-foreground">{context}</p>}
      <h1 className="text-2xl font-semibold tracking-tight text-pretty">{title}</h1>
      {description && <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>;
}

/**
 * ── 메뉴 안 화면의 표준 골격 ───────────────────────────────────────────────
 *
 * 메뉴마다 목록·상세 화면의 머리글을 손으로 짜다 보니 뒤로가기 글자 크기, 제목 크기(xl/2xl),
 * 상태 배지 크기, 버튼 모양·이름("폼 만들기"/"웨비나 추가"/"대회 만들기")이 제각각이었다.
 * 한 사이트 안에서는 "뭐가 어디 있겠지" 가 예상돼야 하므로 자리를 고정한다:
 *
 *   목록 화면   PageHeader(제목·설명 | 보조 버튼 … [+ 새 ○○])  →  CreatePanel(열렸을 때)  →  ListSearch  →  목록
 *   상세 화면   DetailHeader(← ○○ 목록 / 제목 + 상태 / 메타 | 보조 버튼 … 주요 버튼 ⋯)  →  PageTabs  →  탭 내용
 *
 * 버튼 위계: 주요 1개(btnCls("key"), 맨 오른쪽) · 보조(btnCls("ghost")) · 위험은 ⋯ 메뉴 안으로.
 */

/** 목록 화면의 "새로 만들기" — 문구는 늘 「새 ○○」, 자리는 늘 머리글 오른쪽 끝. */
export function NewButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={onClick} disabled={disabled} className={btnCls("key")}>
    <Plus className="h-4 w-4" aria-hidden />{label}
  </motion.button>;
}

/**
 * 목록 화면에서 "새 ○○" 를 누르면 머리글 바로 아래 열리는 입력 면. 메뉴마다 보라 틴트·회색 테두리·
 * 가운데 모달로 갈려 있던 것을 한 모양으로. 열고 닫는 애니메이션은 부르는 쪽의 AnimatePresence 가 맡는다.
 */
export function CreatePanel({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
    <Surface as="section" aria-label={title} className="p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {description && <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>}
      <div className="mt-4">{children}</div>
    </Surface>
  </motion.div>;
}

/**
 * 상세 화면 머리글. `title` 이 문자열이면 h1 로 감싸고, 그 자리에서 이름을 고치는 화면은 자기 필드를 넘긴다.
 * `status` 는 Chip 으로, `meta` 는 날짜·주소·개수 같은 한 줄 부가 정보, `actions` 는 오른쪽 버튼 묶음.
 */
export function DetailHeader({ back, title, status, meta, actions }: {
  back: { href: string; label: string };
  title: ReactNode;
  status?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return <header>
    <Link href={back.href} className="mb-2 inline-flex items-center gap-1.5 rounded text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{back.label}</Link>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {typeof title === "string" ? <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight">{title}</h1> : title}
          {status}
        </div>
        {meta && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </header>;
}

export function PageTabs<T extends string>({ label, value, onChange, options, className = "", sticky = true }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { id: T; label: string; icon?: LucideIcon; badge?: ReactNode }[];
  className?: string;
  sticky?: boolean;
}) {
  return <nav aria-label={label} className={`${sticky ? "sticky top-0 z-20" : ""} -mx-1 flex gap-1 overflow-x-auto bg-background/95 px-1 py-2 backdrop-blur ${className}`}>
    {options.map(({ id, label: text, icon: Icon, badge }) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${R.control} ${value === id ? SELECTED : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}>
      {Icon && <Icon className="h-4 w-4" aria-hidden />}<span>{text}</span>{badge != null && <> <span className="rounded-full bg-secondary px-1.5 text-[11px] tabular-nums text-foreground">{badge}</span></>}
    </button>)}
  </nav>;
}

function AreaLinks({ label, links }: { label: string; links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return <nav aria-label={label} className="flex flex-wrap gap-1 print:hidden">
    {links.map((link) => <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} className={`${R.control} px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${pathname === link.href ? SELECTED : `${FINISH.s2} text-muted-foreground hover:bg-secondary hover:text-foreground`}`}>{link.label}</Link>)}
  </nav>;
}

export function ListSearch({ value, onChange, label, count }: { value: string; onChange: (value: string) => void; label: string; count: number }) {
  return <div className="flex flex-wrap items-center gap-3">
    <label className="relative min-w-48 flex-1"><span className="sr-only">{label}</span><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Field type="search" data-list-search aria-keyshortcuts="/" value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === "Escape" && value) { e.preventDefault(); onChange(""); } }} placeholder="이름으로 검색" className="pl-9 pr-9" /><kbd aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground lg:block">/</kbd></label>
    <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{count.toLocaleString()}개</span>
  </div>;
}

export function WebsiteNavigation() {
  const { expoHomepageEnabled } = useWorkspace();
  return <AreaLinks label="웹사이트 유형" links={[{ href: "/detail-page", label: "상세페이지" }, ...(expoHomepageEnabled ? [{ href: "/homepage", label: "홈페이지" }] : [])]} />;
}
