"use client";

/**
 * 앱 셸 하니스 — **개발 환경 전용**(프로덕션 404).
 *
 * 사이드바·명령 팔레트·접힘 레일은 로그인 뒤 `(app)` 레이아웃에서만 보인다. 그 셸을 로그인 없이
 * 보려고 WorkspaceProvider 가 읽는 목록 API 만 가로채고, 사이드바와 메인 영역 **본체는 그대로** 태운다.
 * 메인에는 대시보드 하니스와 같은 모양의 데이터를 그린다.
 */

import { notFound } from "next/navigation";
import { WorkspaceProvider } from "@/contexts/workspace";
import { Sidebar } from "@/components/layout/sidebar";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import OverviewHarness from "../overview-harness/page";

const WORKSPACE = { id: "ws-1", name: "엑스포럼", slug: "exporum", role: "OWNER" };
const PROJECTS = [
  { id: "p-1", name: "2026 Korea Expo LA", workspaceId: "ws-1" },
  { id: "p-2", name: "2027 교육박람회", workspaceId: "ws-1" },
  { id: "p-3", name: "Korea Expo Tokyo", workspaceId: "ws-1" },
];

// 모듈을 읽을 때 한 번 — WorkspaceProvider 의 첫 요청보다 먼저 서야 한다.
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  const real = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/api/workspace")) {
        return Promise.resolve(Response.json({ workspace: WORKSPACE, workspaces: [WORKSPACE], projects: PROJECTS, isSuperAdmin: false }));
      }
      if (url.includes("/api/notifications")) return Promise.resolve(Response.json({ notifications: [], unread: 0 }));
      return real(input, init);
    };
}

export default function ShellHarnessPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <WorkspaceProvider>
      <ConfirmProvider>
        <div className="flex h-screen bg-muted">
          <Sidebar expoHomepageEnabled={false} />
          <main className="app-main flex-1 overflow-y-auto bg-background rounded-2xl shadow-sm mt-16 mb-2 mx-2 pb-24 lg:pb-0 lg:mt-2 lg:mr-2 lg:ml-64">
            <OverviewHarness />
          </main>
        </div>
      </ConfirmProvider>
    </WorkspaceProvider>
  );
}
