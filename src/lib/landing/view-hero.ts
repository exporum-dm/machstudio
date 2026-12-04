/**
 * 히어로 + 좌측 목차 뷰 — 원본 랜딩 page.tsx 의 <section className="hero"> / <nav className="toc"> 을
 * 프레임워크 없이 그대로 옮긴 것. 클래스명·DOM 구조·접근성 속성은 1:1 유지가 목표(시각 회귀 0).
 *
 * 이 파일이 원본과 의도적으로 다른 두 지점:
 *  - 임베드에선 호스트 문서에 이미 <h1> 이 있다 → 히어로 제목만 h2 로 낮춘다(문서 개요 중복 방지).
 *    시각은 같아야 하므로 css.ts 의 히어로 제목 규칙에 h2 를 함께 걸어 두었다.
 *  - 섹션 앵커는 전부 m.sectionId() 를 통과시킨다. 한 페이지에 랜딩이 둘 붙어도 id 가 안 부딪히게.
 *
 * aria-current 갱신(스크롤 스파이)은 effects 담당이라 여기서 하지 않는다. 대신 스파이가 링크를
 * 찾을 수 있게 각 링크에 data-toc-id(= 실제 섹션 DOM id)를 달아 둔다.
 */

import { safeHttpUrl } from "@/lib/webinar-config";
import { cx, h, svg } from "@/lib/dom/h";
import type { LandingModel } from "./types";
import { IMAGE_PRESETS, transformedImageUrl } from "@/lib/webinar-image";

/**
 * h() 의 href 검증(safeHttpUrl)은 "절대 http(s) URL" 만 통과시킨다. 랜딩 링크는
 * "#lnd-about"(목차 앵커) · "/webinar/{slug}/live?view=signup"(단독 페이지 등록 링크)처럼
 * 상대 형태라 props 로 넘기면 href 속성이 통째로 사라진다 → 여기서만 따로 허용한다.
 * 허용: 프래그먼트(#...), 사이트 루트 상대경로(/...), http(s) 절대 URL.
 * 거부: //호스트(오프사이트 프로토콜 상대), javascript:·data: 등 나머지 전부.
 */
function setLinkHref(el: HTMLElement, url: string): void {
  const raw = (url ?? "").trim();
  if (!raw) return;
  if (raw.startsWith("#") || (raw.startsWith("/") && !raw.startsWith("//"))) {
    el.setAttribute("href", raw);
    return;
  }
  const safe = safeHttpUrl(raw);
  if (safe) el.setAttribute("href", safe);
}

/**
 * 목차 클릭 스크롤 — 문서 전역이 아니라 **넘겨받은 랜딩 루트 안에서만** 대상 섹션을 찾는다.
 * (document.getElementById 를 쓰면 한 호스트 문서에 랜딩이 둘 붙었을 때 남의 섹션으로 튄다.)
 */
export function scrollToSectionIn(root: HTMLElement | null, fullId: string): void {
  const selector =
    typeof CSS !== "undefined" && typeof CSS.escape === "function" ? `#${CSS.escape(fullId)}` : `[id="${fullId}"]`;
  const target = root ? root.querySelector<HTMLElement>(selector) : null;
  if (!target) return;
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** onNavigate 를 안 준 경우의 기본 동작 — 목차가 루트 안에 있다는 전제로 closest 로 루트를 찾는다. */
function scrollWithinRoot(from: HTMLElement, fullId: string): void {
  scrollToSectionIn(from.closest<HTMLElement>(".lnd"), fullId);
}

/**
 * reduced-motion 판정 — effects.ts 에 같은 함수(prefersReducedMotion)가 이미 있지만 export 되어
 * 있지 않고, 이 그룹은 effects.ts 를 고칠 권한이 없다(참고용 읽기 전용 파일). 로직만 그대로
 * 복제한다 — effects.ts 쪽이 export 되면 그때 import 로 바꿔 중복을 없앨 것.
 */
function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 히어로 배경 영상 — muted 는 속성만으로 자동재생이 막히는 브라우저가 있어 프로퍼티도 함께 세팅.
 * OS "동작 줄이기"(prefers-reduced-motion)가 켜져 있으면 자동재생·반복을 걸지 않는다 — 정지
 * 이미지처럼 보이도록 preload 를 metadata 로 낮추고, 방문자가 직접 재생할 수 있게 controls 를 켠다.
 */
function renderHeroVideo(url: string): HTMLElement {
  const reduceMotion = prefersReducedMotion();
  const video = reduceMotion
    ? h("video", { src: url, preload: "metadata", playsinline: "", muted: "", controls: "" })
    : h("video", { src: url, autoplay: "", muted: "", loop: "", playsinline: "" });
  (video as HTMLVideoElement).muted = true;
  return video;
}

/** 화살표 아이콘 — 원본 hero-cta 안의 인라인 svg 와 동일. */
function arrowIcon(): SVGElement {
  return svg(
    "svg",
    { viewBox: "0 0 24 24", "aria-hidden": "true" },
    svg("path", {
      d: "M5 12h13M13 6l6 6-6 6",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );
}

export function renderHero(m: LandingModel): HTMLElement {
  const media = m.lp.heroMedia;

  const mediaBox = h(
    "div",
    { class: cx("hero-media", media ? "has-media" : null), "aria-hidden": "true" },
    media
      ? media.type === "video"
        ? renderHeroVideo(media.url)
        : // 외부 임의 호스트 이미지(어드민 입력 URL) — normalize 단계에서 http(s) 만 통과
          h("img", { src: transformedImageUrl(media.url, IMAGE_PRESETS.heroBackground), alt: "", loading: "eager", fetchpriority: "high" })
      : null,
  );

  // 임베드에선 호스트에 이미 h1 이 있으므로 h2 로 낮춘다(클래스 없음 — 원본과 동일).
  const heading = h(
    m.embedded ? "h2" : "h1",
    null,
    m.titleLines.map((line) => h("span", null, line)),
  );

  const cta = h(
    "a",
    {
      class: "hero-cta",
      // 임베드는 호스트 문서 안이라 등록 페이지를 새 탭으로 연다
      target: m.embedded ? "_blank" : null,
      rel: m.embedded ? "noopener" : null,
      /**
       * 같은 페이지에 /w 로더가 있으면 그쪽 등록 폼 모달을 띄운다 — 페이지를 떠나지 않는다.
       * 폼을 새로 그리지 않고 로더 것을 쓰는 이유: 하단 배너가 이미 그 폼을 쓰고 있어
       * 한 페이지 안에서 두 벌이 갈리면 안 되고, UTM 봉투·허니팟·중복확인이 이미 붙어 있다.
       * 이벤트는 cancelable — 로더가 처리하면 preventDefault 로 알려 준다. 로더가 없으면
       * (단독 랜딩·어드민 미리보기) 아무도 처리하지 않으므로 href 링크 이동으로 그냥 폴백한다.
       * href 를 유지하는 이유: 새 탭으로 열기·JS 실패에서도 등록 경로가 살아 있어야 한다.
       *
       * detail.slug 를 함께 싣는다 — 파트너 페이지에 웨비나 A 의 랜딩과 웨비나 B 의 /w 로더가
       * 함께 붙어 있으면, slug 없는 이벤트는 로더가 무조건 자기(B) 폼을 열어 방문자가 A 로
       * 왔는데 B 에 등록되는 사고가 난다. 로더는 이 slug 가 자기 웨비나와 다르면 처리하지 않고
       * 그냥 반환하므로(webinar-loader-script.ts), 이 랜딩은 href 로 폴백해 올바른 웨비나로 간다.
       */
      onclick: (e: Event) => {
        // 상태가 등록중이 아닐 때(입장·종료·마감)는 손대지 않는다 — 링크가 알맞은 화면으로 보낸다.
        if (!m.statusInfo.canRegister) return;
        if (m.statusInfo.status === "ended" || m.statusInfo.status === "live" || m.statusInfo.entryOpen) return;
        // 보조 클릭(새 탭/다운로드 의도)은 그대로 링크에 맡긴다.
        const me = e as MouseEvent;
        if (me.metaKey || me.ctrlKey || me.shiftKey || me.altKey || me.button === 1) return;
        const req = new CustomEvent("machstudio:open-register", {
          detail: { slug: m.webinar.slug },
          cancelable: true,
          bubbles: true,
        });
        const handled = !document.dispatchEvent(req); // preventDefault 됐으면 처리된 것
        if (handled) e.preventDefault();
      },
    },
    h("span", null, m.ctaLabel), // 상태별 라벨(등록중이면 어드민 설정 ctaLabel)
    arrowIcon(),
  );
  setLinkHref(cta, m.registerUrl);

  return h(
    "section",
    { class: cx("hero", media ? "hero-has-media" : null), "aria-label": "웨비나 소개" },
    mediaBox,
    h(
      "div",
      { class: "lnd-hero-inner" },
      h(
        "div",
        { class: "hero-copy" },
        h("p", { class: "lnd-hero-eyebrow" }, m.brand),
        heading,
        m.subtitle ? h("p", { class: "hero-subtitle" }, m.subtitle) : null,
      ),
      // 일시 + 장소는 한 문단 두 줄 — CSS white-space:pre-line 이 줄바꿈을 살린다
      h("p", { class: "hero-meta" }, m.dateStr, "\n", m.venue),
      cta,
    ),
  );
}

/**
 * 좌측 세로 목차. 항목이 2개 미만이면(=이동할 곳이 사실상 없음) 렌더하지 않는다.
 *
 * 임베드에서도 만든다. 예전에 임베드에서 껐던 이유는 iframe 이었기 때문이다 —
 * position:fixed 가 iframe 뷰포트에 갇혀 호스트 화면 기준으로 뜰 수 없었다. 지금은 호스트 DOM 에
 * 직접 마운트하므로 fixed 가 네이티브로 동작한다. 다만 조상에 transform/filter 가 생기면
 * containing block 이 그쪽으로 넘어가 어긋나므로, 마운트가 목차를 body 직계 레이어로 포털한다
 * (createTocLayer). 그때 closest('.lnd') 는 레이어를 가리켜 섹션을 못 찾으니 반드시 onNavigate 로
 * 실제 콘텐츠 루트를 넘겨야 한다.
 */
export function renderToc(m: LandingModel, onNavigate?: (sectionId: string) => void): HTMLElement | null {
  if (m.tocItems.length < 2) return null;

  const nav = h("nav", { class: "toc", "aria-label": "섹션 목차" });

  for (const item of m.tocItems) {
    const fullId = m.sectionId(item.id);
    const link = h(
      "a",
      {
        class: "toc-link",
        // 스크롤 스파이(effects)가 aria-current 를 걸 대상을 찾는 열쇠 — 값은 실제 섹션 DOM id
        "data-toc-id": fullId,
        onclick: (e: Event) => {
          e.preventDefault();
          if (onNavigate) onNavigate(fullId);
          else scrollWithinRoot(nav, fullId);
        },
      },
      h("span", { class: "toc-mark", "aria-hidden": "true" }),
      h("span", null, item.label),
    );
    setLinkHref(link, `#${fullId}`);
    nav.appendChild(link);
  }

  return nav;
}
