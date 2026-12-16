import {
  LayoutDashboard, BarChart3, Database, Video, Trophy, Newspaper, FileText, NotebookPen, Wrench, CalendarDays, UsersRound, Layers,
} from "lucide-react";

/**
 * 사이드바와 명령 팔레트(⌘K)가 **같은 목록**을 쓴다 — 메뉴를 하나 추가하면 두 곳에 함께 나타난다.
 *
 * `capability` 가 붙은 항목은 **서버가 준비됐다고 답할 때만** 그린다.
 *
 * 준비되지 않은 항목을 회색으로 두거나 눌리는 빈 항목으로 남기지 않는다 — 눌렀는데
 * 아무 일도 안 일어나는 메뉴는 고장으로 읽히고, 아직 공개 전인 기능의 존재를 알릴
 * 이유도 없다. **아예 없다.**
 */
export interface NavItem {
  href: string;
  icon: typeof LayoutDashboard;
  label: string;
  /** 사이드바 묶음. 열한 개를 한 줄로 늘어놓으면 훑기 어렵다 — 일의 종류로 나눈다. 없으면 맨 끝 「업무」. */
  group?: NavGroupId;
  capability?: "expoHomepage";
  /** 이 메뉴로 묶인 예전 주소 — 그 주소에 있어도 이 메뉴가 켜져 보인다(도구 = UTM 빌더·미디어). */
  aliases?: string[];
  /** 명령 팔레트 검색어 — 메뉴 이름에 없지만 사람들이 찾을 때 치는 말(탭 이름·영문·옛 이름). */
  keywords?: string[];
}

export type NavGroupId = "overview" | "operate" | "marketing" | "work";

export const NAV_GROUPS: readonly { id: NavGroupId; label: string }[] = [
  { id: "overview", label: "개요" },
  { id: "operate", label: "운영" },
  { id: "marketing", label: "마케팅" },
  { id: "work", label: "업무" },
];

export const navItems: NavItem[] = [
  { href: "/dashboard", icon: LayoutDashboard, label: "대시보드", group: "overview", keywords: ["dashboard", "현황", "홈"] },
  { href: "/summary-dashboard", icon: Layers, label: "요약 대시보드", group: "overview", keywords: ["summary", "전체", "프로젝트 비교", "퍼널"] },
  { href: "/collect", icon: Database, label: "등록", group: "operate", keywords: ["collect", "사전등록", "폼", "참관객", "등록자", "체크인"] },
  { href: "/creators", icon: UsersRound, label: "크리에이터 관리", group: "operate", keywords: ["creator", "인플루언서"] },
  { href: "/webinar", icon: Video, label: "웨비나", group: "operate", keywords: ["webinar", "라이브", "세션"] },
  { href: "/competition", icon: Trophy, label: "대회", group: "operate", keywords: ["competition", "콘테스트", "투표"] },
  { href: "/analytics", icon: BarChart3, label: "광고 성과", group: "marketing", keywords: ["analytics", "ads", "메타", "구글", "캠페인"] },
  { href: "/detail-page", icon: FileText, label: "웹사이트", group: "marketing", aliases: ["/homepage"], keywords: ["상세페이지", "홈페이지", "랜딩", "website"] },
  { href: "/brief", icon: Newspaper, label: "홍보실", group: "marketing", keywords: ["brief", "보도자료", "PR", "기사"] },
  { href: "/content-calendar", icon: CalendarDays, label: "콘텐츠 캘린더", group: "marketing", keywords: ["calendar", "일정", "SNS"] },
  { href: "/worklog", icon: NotebookPen, label: "업무일지", group: "work", keywords: ["worklog", "할 일", "todo", "업무"] },
  // UTM 빌더·미디어·이벤트 택소노미를 한 메뉴의 탭으로(2026-10-17). 예전 주소도 그대로 열린다.
  { href: "/tools", icon: Wrench, label: "도구", group: "work", aliases: ["/utm-builder", "/media"], keywords: ["utm", "미디어", "이미지", "택소노미", "tools"] },
];

/**
 * 준비되지 않은 기능의 항목은 **배열에서 빠진다.**
 *
 * 그려 놓고 `disabled` 로 두면 눌렀는데 아무 일도 안 일어나는 메뉴가 되고, 그건
 * 고장으로 읽힌다. 그리고 아직 공개 전인 기능의 존재를 브라우저에 알릴 이유도 없다.
 *
 * 판정값은 **서버가 prop 으로 내려 준다** — 이 파일은 준비 상태를 스스로 조회하지 않는다.
 */
export function filterNavItems(
  items: readonly NavItem[],
  flags: { expoHomepageEnabled: boolean },
): NavItem[] {
  return items.filter((item) => item.capability !== "expoHomepage" || flags.expoHomepageEnabled);
}

/** 지금 주소가 이 메뉴(또는 그 예전 주소) 아래인가. */
export function isNavActive(item: Pick<NavItem, "href" | "aliases">, pathname: string): boolean {
  return [item.href, ...(item.aliases ?? [])].some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/**
 * 명령 팔레트 검색. 공백으로 나눈 낱말이 **모두** 이름·검색어 어딘가에 있어야 맞는다
 * (대소문자·띄어쓰기 무시). 이름 앞부분이 맞으면 위로 올린다.
 */
export function matchScore(query: string, label: string, keywords: readonly string[] = []): number {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean).map(norm);
  if (terms.length === 0) return 1;
  const name = norm(label);
  const hay = [name, ...keywords.map(norm)];
  if (!terms.every((t) => hay.some((h) => h.includes(t)))) return 0;
  return name.startsWith(terms[0]) ? 3 : name.includes(terms[0]) ? 2 : 1;
}
