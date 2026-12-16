"use client";

/**
 * 메뉴 화면 하니스 — **개발 환경 전용**(프로덕션 404).
 *
 * 등록·웨비나·대회·상세페이지·광고 성과의 목록 첫 화면을 로그인 없이 나란히 보려고, 목록 API 를
 * 빈 응답으로 가로채고 화면 본체는 그대로 태운다. `?menu=webinar` 처럼 고른다.
 */

import { notFound, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceProvider } from "@/contexts/workspace";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import CollectPage from "@/app/(app)/collect/page";
import WebinarPage from "@/app/(app)/webinar/page";
import CompetitionPage from "@/app/(app)/competition/page";
import DetailPagePage from "@/app/(app)/detail-page/page";
import AnalyticsPage from "@/app/(app)/analytics/page";

const WORKSPACE = { id: "ws-1", name: "엑스포럼", slug: "exporum", role: "OWNER" };
const PROJECTS = [{ id: "p-1", name: "2026 Korea Expo LA", workspaceId: "ws-1" }];
const MENUS = { collect: CollectPage, webinar: WebinarPage, competition: CompetitionPage, "detail-page": DetailPagePage, analytics: AnalyticsPage };

if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/workspace")) {
      return Promise.resolve(Response.json({ workspace: WORKSPACE, workspaces: [WORKSPACE], projects: PROJECTS, isSuperAdmin: false }));
    }
    if (url.includes("/api/")) return Promise.resolve(Response.json({}));
    return real(input, init);
  };
  try { localStorage.setItem("currentProjectId", "p-1"); } catch {}
}

function Menu() {
  const key = (useSearchParams().get("menu") ?? "collect") as keyof typeof MENUS;
  const Page = MENUS[key] ?? CollectPage;
  return <Page />;
}

export default function MenuHarnessPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <WorkspaceProvider>
      <ConfirmProvider>
        <main className="min-h-screen bg-background"><Suspense><Menu /></Suspense></main>
      </ConfirmProvider>
    </WorkspaceProvider>
  );
}
