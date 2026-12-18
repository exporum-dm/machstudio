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

type Body = Record<string, unknown> | null;

function mockApi(entries: WorkEntryDto[], me = "u1", onWrite?: (body: Body) => void) {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "GET") {
      return new Response(JSON.stringify({
        entries, members: [{ id: "u1", name: "나" }, { id: "u2", name: "동료" }], me, isAdmin: false,
      }), { status: 200 });
    }
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    onWrite?.(body);
    if (method === "PATCH") {
      const current = entries.find((e) => e.id === body?.id) ?? entries[0];
      return new Response(JSON.stringify({ entry: { ...current, ...body } }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }));
}

function pressKey(el: EventTarget, key: string, opts: Partial<KeyboardEventInit> = {}) {
  act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts })); });
}

/** React 가 제어하는 input 은 .value 를 직접 넣으면 onChange 가 뜨지 않는다. */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

async function renderTab(entries: WorkEntryDto[], me = "u1", onWrite?: (body: Body) => void) {
  mockApi(entries, me, onWrite);
  act(() => { root.render(<JournalTab workspaceId="ws" divisionId="d1" groups={groups} onGoGroups={() => {}} />); });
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
/**
   * 구글 독스처럼 **글자 자체가 링크**로 보여야 한다. 주소가 글에 그대로 드러나면
   * 좁은 칸이 주소에 잡아먹혀 무슨 일인지가 안 보인다.
   */
  it("링크가 걸린 줄은 글자 자체가 링크로 보이고 주소는 숨는다", async () => {
    await renderTab([entry({ content: "[사전등록 폼 수정](https://a.test/form) 완료" })]);
    const found = linksTo("https://a.test/form");
    expect(found.length).toBe(1);
    expect(found[0].textContent).toBe("사전등록 폼 수정");
    expect(found[0].target).toBe("_blank");
    expect(found[0].rel).toContain("noopener");
    // 주소도, 대괄호 문법도 화면에 안 보인다.
    expect(container.textContent).not.toContain("https://a.test/form");
    expect(container.textContent).not.toContain("](");
    expect(container.textContent).toContain("사전등록 폼 수정 완료");
    // 고치는 칸은 아직 안 떠 있다 — 누르면 나온다.
    expect(container.querySelector("textarea")).toBeNull();
  });

  /** 링크가 보이기만 하고 고칠 수 없으면 쓸 수 없다 — 글자를 누르면 그 자리부터 고쳐야 한다. */
  it("글자를 누르면 원문이 든 고치기 칸으로 바뀐다", async () => {
    await renderTab([entry({ content: "[폼 수정](https://a.test/form) 완료" })]);
    const span = [...container.querySelectorAll("span[data-seg]")].find((el) => el.textContent?.includes("완료"))!;
    act(() => { span.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); });
    const area = container.querySelector("textarea") as HTMLTextAreaElement;
    // 적은 글 그대로 저장돼 있다 — 링크는 그 문장의 일부다.
    expect(area.value).toBe("[폼 수정](https://a.test/form) 완료");
  });

  /**
   * 링크가 걸린 줄은 글자만 보여 주므로 포커스를 받을 textarea 가 없다. 그대로 두면
   * ↑↓ 로 그 줄까지 내려왔을 때 **이동이 멈춘다** — 키보드로만 쓰는 사람이 갇힌다.
   */
  it("↑↓ 로 링크 줄에 닿으면 고치기 칸이 열려 이동이 이어진다", async () => {
    await renderTab([
      entry({ id: "a", sortOrder: 1, content: "배너 교체" }),
      entry({ id: "b", sortOrder: 2, content: "[폼 수정](https://a.test/form)" }),
    ]);
    // 링크 줄은 처음엔 글자만 — textarea 는 위 줄 하나뿐이다.
    expect(container.querySelectorAll("textarea")).toHaveLength(1);
    const first = container.querySelector("textarea") as HTMLTextAreaElement;
    act(() => { first.focus(); });
    first.setSelectionRange(first.value.length, first.value.length);
    pressKey(first, "ArrowDown");
    await flush();
    const areas = [...container.querySelectorAll("textarea")] as HTMLTextAreaElement[];
    expect(areas.some((a) => a.value === "[폼 수정](https://a.test/form)")).toBe(true);
  });

  /** 링크 없는 줄까지 바꿔치기하면 한 번 더 눌러야 타이핑이 시작돼 일지가 느려진다. */
  it("링크 없는 줄은 종전대로 바로 타이핑되는 칸이다", async () => {
    await renderTab([entry({ content: "배너 교체" })]);
    const area = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(area.value).toBe("배너 교체");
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

  /**
   * 구글 독스처럼 **글자를 골라 Ctrl+K**. 이게 안 되면 사용자가 `[설명](주소)` 의 괄호를
   * 손으로 맞춰 적어야 한다 — 좁은 칸에서 제일 하기 싫은 일이다.
   */
  it("글자를 고르고 Ctrl+K 를 누르면 주소 칸이 뜨고, 넣으면 그 글자가 링크가 된다", async () => {
    const saved: string[] = [];
    await renderTab([entry({ content: "교박 배너 교체 완료" })], "u1", (body) => {
      if (typeof body?.content === "string") saved.push(body.content);
    });
    const area = container.querySelector("textarea") as HTMLTextAreaElement;
    act(() => { area.focus(); });
    area.setSelectionRange(3, 8);
    pressKey(area, "k", { ctrlKey: true });

    const input = container.querySelector('input[aria-label="링크 주소"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    // 고른 글자가 설명으로 보여야 한다 — 무엇에 링크를 거는지 확인하고 넣는다.
    expect(container.textContent).toContain("배너 교체");

    type(input, "https://a.test/b");
    pressKey(input, "Enter");
    await flush();

    expect(saved.at(-1)).toBe("교박 [배너 교체](https://a.test/b) 완료");
  });

  it("Esc 로 닫으면 글이 그대로다", async () => {
    const saved: string[] = [];
    await renderTab([entry({ content: "배너 교체" })], "u1", (body) => {
      if (typeof body?.content === "string") saved.push(body.content);
    });
    const area = container.querySelector("textarea") as HTMLTextAreaElement;
    act(() => { area.focus(); });
    area.setSelectionRange(0, 2);
    pressKey(area, "k", { ctrlKey: true });
    const input = container.querySelector('input[aria-label="링크 주소"]') as HTMLInputElement;
    pressKey(input, "Escape");
    await flush();
    expect(container.querySelector('input[aria-label="링크 주소"]')).toBeNull();
    expect(saved.filter((t) => t.includes("]("))).toEqual([]);
  });

  /** 눌러서 엉뚱한 데로 가면 안 된다 — 틀린 링크보다 글자 그대로가 낫다. */
  it("http·https 가 아니면 링크로 만들지 않는다", async () => {
    await renderTab([entry({ content: "[클릭](javascript:alert(1))" })]);
    expect(anchors().some((a) => a.getAttribute("href")?.startsWith("javascript:"))).toBe(false);
  });
});
