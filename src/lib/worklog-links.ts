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

/**
 * 한 조각. url 이 있으면 링크, 없으면 그냥 글자.
 *
 * start·end 는 **원문에서 이 조각이 차지한 자리**다. 화면에 보이는 글자(설명)와 원문
 * ("[설명](주소)")의 길이가 다르므로, 그려 둔 글을 눌러 그 자리에 커서를 두려면
 * 눌린 조각에서 원문 자리로 되짚을 수 있어야 한다.
 */
export interface WorkTextSegment {
  text: string;
  url?: string;
  start: number;
  end: number;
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
    if (hit.start > cursor) segments.push({ text: source.slice(cursor, hit.start), start: cursor, end: hit.start });
    segments.push({ text: hit.label, url: hit.url, start: hit.start, end: hit.end });
    cursor = hit.end;
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor), start: cursor, end: source.length });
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

/** 고를 글자 안에 이미 들어 있는 링크 — Ctrl+K 를 다시 누르면 주소를 고치고, 비우면 링크를 뗀다. */
export interface WorkLinkEdit {
  /** 링크로 만들 글자(= 보일 설명). 고른 게 없으면 빈 문자열. */
  label: string;
  /** 이미 링크면 그 주소 — 입력 칸에 채워 둔다. */
  url: string;
  /** 바꿔 넣을 자리 — 고른 영역을 링크 전체로 넓힌 결과일 수 있다. */
  start: number;
  end: number;
}

/**
 * 고른 영역을 보고 **무엇을 고칠지** 정한다.
 *
 * 구글 독스처럼: 글자를 고르고 Ctrl+K 를 누르면 그 글자가 링크가 된다. 이미 링크인 자리에서
 * 누르면(고른 게 없어도) 그 링크 전체를 집어 주소를 고치게 한다 — 안 그러면 사용자가
 * `[설명](주소)` 의 괄호를 손으로 정확히 골라야 한다.
 */
export function workLinkEditAt(text: string, selectionStart: number, selectionEnd: number): WorkLinkEdit {
  const source = String(text ?? "");
  const start = Math.max(0, Math.min(selectionStart, source.length));
  const end = Math.max(start, Math.min(selectionEnd, source.length));

  for (const match of source.matchAll(MARKDOWN)) {
    const from = match.index;
    const to = from + match[0].length;
    // 커서가 링크 안에 있거나, 고른 영역이 링크와 겹치면 그 링크를 고치는 것으로 본다.
    const touches = start === end ? start >= from && start <= to : start < to && end > from;
    if (!touches) continue;
    return { label: match[1].trim(), url: safeUrl(match[2]) || match[2].trim(), start: from, end: to };
  }

  // 고른 영역의 앞뒤 공백은 링크 밖에 남긴다 — 안 그러면 "A B C" 에서 " B " 를 고를 때
  // 양쪽 띄어쓰기가 링크 안으로 빨려 들어가 "A[B](주소)C" 가 된다.
  const raw = source.slice(start, end);
  const lead = raw.length - raw.replace(/^\s+/, "").length;
  const trail = raw.length - raw.replace(/\s+$/, "").length;
  return { label: raw.trim(), url: "", start: start + lead, end: end - trail };
}

/**
 * 링크를 넣은 글과, 넣은 뒤 커서가 갈 자리.
 *
 * - 주소를 비우면 링크를 뗀다(설명만 남는다) — 잘못 걸었을 때 되돌릴 길이 있어야 한다.
 * - 설명이 없으면(고른 게 없으면) 주소를 그대로 적는다. 맨 주소도 눌리니 그게 가장 짧은 길이다.
 */
export function applyWorkLink(
  text: string,
  edit: Pick<WorkLinkEdit, "label" | "start" | "end">,
  url: string,
): { text: string; caret: number } {
  const source = String(text ?? "");
  const label = edit.label.trim().replace(/[\[\]]/g, "").slice(0, MAX_LABEL);
  const safe = safeUrl(url);
  // 주소도 설명도 없으면 그대로 둔다 — 빈 주소로 확인을 눌렀다고 고른 글자가 지워지면 안 된다.
  if (!safe && !label) return { text: source, caret: edit.end };
  const replacement = !safe ? label : label ? `[${label}](${safe})` : safe;
  const head = source.slice(0, edit.start);
  const tail = source.slice(edit.end);
  return { text: head + replacement + tail, caret: head.length + replacement.length };
}
