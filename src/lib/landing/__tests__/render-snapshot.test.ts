// @vitest-environment jsdom
/**
 * 웨비나 랜딩 렌더 결과 고정 — **리팩터 안전망**.
 *
 * 공용 페이지 껍데기(src/lib/page/)를 뽑아내는 동안 웨비나 랜딩이 조용히 달라지는 것을
 * 막으려고 둔다. 등록자가 붙어 있는 실서비스이고, 스크롤 효과·배경 모드처럼 **눈으로 봐야
 * 아는** 종류라 단위 테스트로는 안 걸린다. 그래서 출력 자체를 통째로 못박는다.
 *
 * 스냅샷이 깨지면 둘 중 하나다:
 *   · 리팩터가 렌더를 바꿨다 → 되돌린다.
 *   · 의도한 디자인 변경이다 → 무엇이 바뀌었는지 확인하고 스냅샷을 갱신한다.
 * 확인 없이 `-u` 로 갱신하면 이 파일은 존재 이유를 잃는다.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { mountLanding } from "@/lib/landing/mount";
import { LANDING_CSS } from "@/lib/landing/css";
import type { LandingWebinar } from "@/lib/landing/types";

/** 모든 섹션을 켠 웨비나 — 한 섹션이라도 비면 그 부분의 회귀를 못 잡는다. */
function fixture(overrides: Partial<LandingWebinar> = {}): LandingWebinar {
  return {
    id: "wb-fixture",
    name: "스냅샷 웨비나",
    slug: "snapshot-webinar",
    description: "리팩터 안전망용 고정 데이터",
    liveStartAt: "2026-08-11T05:00:00.000Z",
    theme: { primaryColor: "#ff8500" },
    status: "registration",
    entryOpen: false,
    canRegister: true,
    sessions: [
      {
        id: "s1", number: 1, type: "opening", title: "여는 인사",
        speaker: null, startTime: "14:00", endTime: "14:05",
      },
      {
        id: "s2", number: 2, type: "session", title: "미국 시장에서 통하는 브랜드",
        speaker: "김기동", speakerCompany: "Bitree",
        speakerPhotoUrl: "https://example.com/p.jpg", logoUrl: "https://example.com/l.png",
        description: "본문", speakerBio: "약력",
        speakerHomepage: "https://example.com",
        speakerLinks: ["https://instagram.com/x"],
        startTime: "14:05", endTime: "14:35",
      },
      {
        id: "s3", number: 3, type: "break", title: "BREAK TIME",
        speaker: null, startTime: "14:35", endTime: "14:40",
      },
    ],
    config: {
      landingPage: {
        enabled: true,
        heroMedia: { type: "image", url: "https://example.com/hero.jpg" },
        brand: "K-BRAND LA",
        titleLines: ["K-BRAND LA", "LAUNCH WEBINAR"],
        subtitle: "우리 브랜드는 LA에서 통할까?",
        venue: "ONLINE LIVE",
        ctaLabel: "사전 등록하기",
        colors: { lightBg: "#f6f8ff", darkBg: "#06080d" },
        sectionBg: {
          hero: "dark", intro: "light", sessions: "dark", programs: "light",
          audience: "dark", highlights: "light", join: "dark", faq: "light", sponsors: "dark",
        },
        intro: { enabled: true, title: "미국 시장 진출 전 점검 포인트", body: "본문\n두 번째 줄" },
        sessions: { enabled: true, detailPopup: true },
        timetable: { enabled: true },
        audience: {
          enabled: true, title: "이런 분들께 추천합니다",
          items: [{ icon: "", title: "수출 담당자", description: "설명" }],
        },
        programs: { enabled: true, items: [{ icon: "", title: "프로그램", description: "설명" }] },
        highlights: { enabled: true, title: "혜택", items: [{ title: "자료 제공", description: "설명" }] },
        join: { enabled: true, steps: [{ title: "등록", description: "설명" }] },
        faq: { enabled: true, items: [{ category: "일반", question: "질문", answer: "답변" }] },
        sponsors: {
          enabled: true, title: "주최 및 후원",
          items: [{ tier: "주최", name: "코리아엑스포", logoUrl: "https://example.com/s.png", url: "https://example.com" }],
        },
      },
    },
    ...overrides,
  };
}

function render(webinar: LandingWebinar, opts: { embedded?: boolean; isPreview?: boolean; locale?: string } = {}): string {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  const handle = mountLanding({
    mount, webinar,
    embedded: opts.embedded ?? false,
    isPreview: opts.isPreview ?? false,
    origin: "https://example.test",
    locale: opts.locale,
  });
  const html = mount.innerHTML;
  handle.destroy();
  mount.remove();
  return html;
}

beforeAll(() => {
  // jsdom 에는 CSS.escape 가 없다(실제 브라우저에는 있다). 히어로 preload 가 이걸 쓰므로
  // 없으면 렌더 자체가 죽는다 — 제품 버그가 아니라 테스트 환경의 구멍이라 여기서 메운다.
  const cssObj = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS;
  const escape = (value: string) => value.split("\\").join("\\\\").split('"').join('\\"');
  if (!cssObj) (globalThis as { CSS?: unknown }).CSS = { escape };
  else if (!cssObj.escape) cssObj.escape = escape;
});

/** uid·랜덤 접두를 지워 실행 순서와 무관하게 비교 가능한 형태로 만든다. */
function stable(html: string): string {
  return html.replace(/lnd-u\d+/g, "lnd-uid").replace(/u\d+-/g, "uid-");
}

describe("웨비나 랜딩 렌더 — 리팩터 기준선", () => {
  it("단독 페이지 렌더가 그대로다", () => {
    expect(stable(render(fixture()))).toMatchSnapshot();
  });

  it("임베드 렌더가 그대로다", () => {
    expect(stable(render(fixture(), { embedded: true }))).toMatchSnapshot();
  });

  it("미리보기 렌더가 그대로다", () => {
    expect(stable(render(fixture(), { isPreview: true }))).toMatchSnapshot();
  });

  it("CSS 가 그대로다", () => {
    expect(LANDING_CSS).toMatchSnapshot();
  });

  it("영문 연사 정보는 세션 ID에 연결되고 랜딩에서만 영어로 치환된다", () => {
    const base = fixture();
    const webinar = fixture({
      sessions: [...base.sessions].reverse(),
      config: { ...base.config, sourceEnglish: { sessions: {
        s2: { title: "Doing Business in Los Angeles", speaker: "Gidong Kim", speakerBio: "Founder and CEO" },
      } } },
    });
    const english = render(webinar, { locale: "en" });
    expect(english).toContain("Doing Business in Los Angeles");
    expect(english).toContain("Gidong Kim");
    expect(english).toContain("View speaker details");
    expect(english).toContain("Bitree");
    expect(english).not.toContain("김기동");
    expect(render(webinar)).toContain("김기동");
  });

  it("시간 없는 모더레이터는 영문 프로필 카드에만 표시하고 제목 없는 클로징은 시간표에 표시한다", () => {
    const base = fixture();
    const moderator = {
      id: "moderator", number: 4, type: "moderator", title: "",
      speaker: "김기동", speakerCompany: "Bitree", startTime: "", endTime: "",
    };
    const closing = {
      id: "closing", number: 5, type: "closing", title: "",
      speaker: null, startTime: "14:40", endTime: "14:45",
    };
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const handle = mountLanding({
      mount,
      webinar: fixture({
        sessions: [moderator, closing],
        config: { ...base.config, sourceEnglish: { sessions: { moderator: { speaker: "Gidong Kim" } } } },
      }),
      locale: "en",
      embedded: false,
      isPreview: true,
    });
    try {
      const card = mount.querySelector<HTMLButtonElement>(".session-card")!;
      expect(card.getAttribute("aria-label")).toBe("Gidong Kim — View moderator details");
      expect(card.querySelector(".session-time")?.textContent).toBe("Moderator");
      expect(card.querySelector("h3")).toBeNull();
      expect(mount.querySelectorAll(".schedule-row")).toHaveLength(1);
      expect(mount.querySelector(".schedule-name")?.textContent).toBe("Closing");
      card.click();
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog?.querySelector("h3")?.textContent).toBe("Gidong Kim");
      expect(dialog?.querySelector(".lnd-modal-time")?.textContent).toBe("Moderator");
    } finally {
      handle.destroy();
      mount.remove();
      scrollTo.mockRestore();
    }
  });

  it("연사 상세를 닫으면 부드러운 스크롤 설정에서도 위치를 이동 없이 복원한다", () => {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const root = document.documentElement;
    const previousBehavior = root.style.scrollBehavior;
    const previousTop = root.scrollTop;
    root.style.scrollBehavior = "smooth";
    root.scrollTop = 900;
    const handle = mountLanding({ mount, webinar: fixture(), embedded: true, isPreview: false });
    try {
      const card = mount.querySelector<HTMLButtonElement>(".session-card")!;
      const focus = vi.spyOn(card, "focus");
      card.click();
      document.querySelector<HTMLButtonElement>("[data-ms-modal-close]")!.click();
      expect(scroll).toHaveBeenCalledOnce();
      expect(scroll).toHaveBeenCalledWith({ left: 0, top: 900, behavior: "instant" });
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(focus.mock.invocationCallOrder[0]).toBeGreaterThan(scroll.mock.invocationCallOrder[0]);
      expect(document.activeElement).toBe(card);
    } finally {
      handle.destroy();
      mount.remove();
      root.style.scrollBehavior = previousBehavior;
      root.scrollTop = previousTop;
      scroll.mockRestore();
    }
  });

  it("타임테이블 설명은 제목 바로 아래에 표시하고 번역과 공개 설정을 따른다", () => {
    const landingPage = {
      enabled: true,
      timetable: { enabled: true },
      sectionDescriptions: { timetable: "세션별 진행 시간입니다.", sessions: "  " },
      i18n: { en: { sectionDescriptions: { timetable: "Explore the session schedule." } } },
    };
    const webinar = fixture({ config: { landingPage } });
    const mount = document.createElement("div");
    mount.innerHTML = render(webinar, { embedded: true, locale: "en" });
    const description = mount.querySelector("h2 + .lnd-section-description");
    expect(description?.previousElementSibling?.textContent).toBe("Time Table");
    expect(description?.textContent).toBe("Explore the session schedule.");
    expect(mount.querySelectorAll(".lnd-section-description")).toHaveLength(1);
    expect(render(webinar)).toContain("세션별 진행 시간입니다.");
    const hidden = fixture({ config: { landingPage: { ...landingPage, timetable: { enabled: false } } } });
    expect(render(hidden)).not.toContain("lnd-section-description");
  });
});
