// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JournalTab from "../JournalTab";
import { kstToday } from "@/lib/worklog";
import type { WorkEntryDto, WorkGroupDto } from "../types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const today = kstToday();
const groups: WorkGroupDto[] = [
  { id: "la", name: "LA", projectId: null, startDate: null, endDate: null, archived: false, sortOrder: 1, aliases: [] },
];

const entry = (over: Partial<WorkEntryDto> = {}): WorkEntryDto => ({
  id: "a", groupId: "la", authorId: "u1", authorName: "나", createdById: "u1", date: today, common: false,
  sortOrder: 1, category: "", content: "", status: "doing", result: "", note: "",
  createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z", ...over,
});

function mockApi(entries: WorkEntryDto[], me = "u1") {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") {
      return new Response(JSON.stringify({
        entries, members: [{ id: "u1", name: "나" }, { id: "u2", name: "동료" }], me, isAdmin: false,
      }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }));
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

async function renderTab(entries: WorkEntryDto[], me = "u1") {
  mockApi(entries, me);
  act(() => { root.render(<JournalTab workspaceId="ws" groups={groups} onGoGroups={() => {}} />); });
  await flush();
}

const anchors = () => [...container.querySelectorAll("a[href]")] as HTMLAnchorElement[];
const linksTo = (href: string) => anchors().filter((a) => a.href === href);

/**
 * 일지 줄은 **늘 고칠 수 있는 textarea** 다. 그래서 글자 안에 <a> 를 심을 수 없고,
 * 링크를 적어 둔 사람이 자기 주소를 복사해 주소창에 붙이는 일이 생긴다.
 * 내 칸이든 남의 칸이든 **한 번에 눌러서 갈 자리**가 있어야 한다.
 */
describe("업무일지 줄의 링크", () => {
  it("내가 고칠 수 있는 줄에도 누를 수 있는 링크가 남는다", async () => {
    await renderTab([entry({ content: "[사전등록 폼 수정](https://a.test/form) 완료" })]);
    const found = linksTo("https://a.test/form");
    expect(found.length).toBeGreaterThan(0);
    // 설명이 보여야 한다 — 긴 주소가 좁은 칸을 잡아먹으면 무슨 일인지 안 보인다.
    expect(found.some((a) => a.textContent?.includes("사전등록 폼 수정"))).toBe(true);
    expect(found.every((a) => a.target === "_blank" && a.rel.includes("noopener"))).toBe(true);
    // 적은 글 그대로 저장된다 — 링크는 그 문장의 일부다.
    const area = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(area.value).toBe("[사전등록 폼 수정](https://a.test/form) 완료");
  });

  /** 나간 사람이 적어 둔 줄처럼 고칠 수 없는 줄 — 거기선 글 안에서 바로 링크가 된다. */
  it("고칠 수 없는 줄은 글 안에서 바로 링크가 된다", async () => {
    await renderTab([entry({ authorId: "gone", authorName: "퇴사자", content: "[배너 교체](https://a.test/banner)" })], "u1");
    expect(container.querySelector("textarea")).toBeNull();
    const found = linksTo("https://a.test/banner");
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((a) => a.textContent === "배너 교체")).toBe(true);
  });

  it("결과·비고에 적은 링크도 함께 모인다", async () => {
    await renderTab([entry({ content: "배너 교체", result: "[시안](https://a.test/deck)", note: "https://b.test/sheet" })]);
    expect(linksTo("https://a.test/deck").length).toBeGreaterThan(0);
    expect(linksTo("https://b.test/sheet").length).toBeGreaterThan(0);
  });

  it("링크를 안 적은 줄에는 아무 것도 더 붙지 않는다", async () => {
    await renderTab([entry({ content: "배너 교체" })]);
    expect(anchors().filter((a) => /^https?:\/\/(a|b)\.test/.test(a.href))).toEqual([]);
  });

  /** 눌러서 엉뚱한 데로 가면 안 된다 — 틀린 링크보다 글자 그대로가 낫다. */
  it("http·https 가 아니면 링크로 만들지 않는다", async () => {
    await renderTab([entry({ content: "[클릭](javascript:alert(1))" })]);
    expect(anchors().some((a) => a.getAttribute("href")?.startsWith("javascript:"))).toBe(false);
  });
});
