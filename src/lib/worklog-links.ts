/**
 * 업무일지 줄 안의 링크.
 *
 * 일지 한 줄은 좁다. 긴 주소를 그대로 붙이면 줄이 주소에 잡아먹혀 **무슨 일인지**가 안 보인다.
 * 그래서 두 가지를 다 받는다:
 *
 *   - `[사전등록 폼 수정](https://...)` — 설명이 보이고, 눌러서 바로 간다.
 *   - `https://...` — 그냥 붙여 넣은 주소도 눌리게 한다. 가장 흔한 동작이라 막지 않는다.
 *
 * 저장은 **적은 글 그대로**다. 별도 컬럼을 두지 않는 이유: 링크는 그 문장의 일부이지
 * 줄에 매달린 속성이 아니다. 줄을 지우거나 옮기면 링크도 같이 가야 하고, 엑셀·주간보고로
 * 나갈 때는 설명만 남아야 한다(plainWorkText).
 *
 * http·https 만 링크로 본다 — javascript: 같은 건 그냥 글자로 남는다.
 */

/** 한 조각. url 이 있으면 링크, 없으면 그냥 글자. */
export interface WorkTextSegment {
  text: string;
  url?: string;
}

export interface WorkLink {
  label: string;
  url: string;
}

const MAX_LABEL = 120;
const MAX_URL = 2000;
/** `[설명](주소)` — 설명에 ] 와 줄바꿈은 못 들어온다. */
const MARKDOWN = /\[([^\]\n]{1,120})\]\(\s*(https?:\/\/[^\s)]{1,2000})\s*\)/g;
/** 맨 주소. 괄호·따옴표는 주소 밖으로 본다 — 문장 안에 끼어 있어도 끊어 읽으려고. */
const BARE = /https?:\/\/[^\s<>()[\]"'`]{1,2000}/g;
/** 주소 끝에 붙은 문장 부호는 주소가 아니다 — "...kr/pre-registration." 의 마지막 점. */
const TRAILING = /[.,;:!?)\]}>"'·]+$/;

function safeUrl(raw: string): string {
  const trimmed = raw.trim().replace(TRAILING, "");
  if (!trimmed || trimmed.length > MAX_URL) return "";
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? trimmed : "";
  } catch {
    return "";
  }
}

/** 주소에서 눈에 보일 만한 짧은 이름 — 맨 주소를 칩으로 보여줄 때 쓴다. */
export function workLinkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * 줄을 글자와 링크 조각으로 쪼갠다. 그리는 쪽은 url 이 있는 조각만 <a> 로 감싸면 된다.
 *
 * `[설명](주소)` 를 먼저 찾는 이유: 맨 주소를 먼저 집으면 설명 안의 주소까지 따로 링크가 되어
 * `[설명](주소)` 가 두 번 링크된 이상한 모양이 된다.
 */
export function parseWorkText(text: string): WorkTextSegment[] {
  const source = String(text ?? "");
  if (!source) return [];

  type Hit = { start: number; end: number; label: string; url: string };
  const hits: Hit[] = [];

  for (const match of source.matchAll(MARKDOWN)) {
    const url = safeUrl(match[2]);
    // 주소가 쓸 수 없는 것이면 링크로 만들지 않는다 — 적은 글자가 그대로 남는 게 맞다.
    if (!url) continue;
    hits.push({
      start: match.index,
      end: match.index + match[0].length,
      label: match[1].trim().slice(0, MAX_LABEL) || workLinkHost(url),
      url,
    });
  }

  for (const match of source.matchAll(BARE)) {
    const start = match.index;
    const end = start + match[0].length;
    if (hits.some((hit) => start < hit.end && end > hit.start)) continue;
    const url = safeUrl(match[0]);
    if (!url) continue;
    hits.push({ start, end: start + url.length, label: url, url });
  }

  hits.sort((a, b) => a.start - b.start);

  const segments: WorkTextSegment[] = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start > cursor) segments.push({ text: source.slice(cursor, hit.start) });
    segments.push({ text: hit.label, url: hit.url });
    cursor = hit.end;
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor) });
  return segments;
}

/** 그 줄에 달린 링크들. 같은 주소는 한 번만 — 설명과 주소를 둘 다 적는 사람이 있다. */
export function workTextLinks(...texts: Array<string | null | undefined>): WorkLink[] {
  const seen = new Set<string>();
  const links: WorkLink[] = [];
  for (const text of texts) {
    for (const segment of parseWorkText(text ?? "")) {
      if (!segment.url || seen.has(segment.url)) continue;
      seen.add(segment.url);
      links.push({ label: segment.text === segment.url ? workLinkHost(segment.url) : segment.text, url: segment.url });
    }
  }
  return links;
}

/**
 * 링크 문법을 걷어낸 글. 주간 보고 초안과 엑셀은 **회사로 나가는 글**이라
 * `[설명](주소)` 가 그대로 찍히면 안 된다 — 설명만 남긴다.
 * 맨 주소는 손대지 않는다: 산출물 주소가 그 줄의 내용인 경우가 많다.
 */
export function plainWorkText(text: string): string {
  return parseWorkText(text).map((segment) => segment.text).join("");
}
