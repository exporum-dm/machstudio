import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, onAccentColor, WHITE_KEEP_MIN } from "@/lib/color";

/**
 * 키컬러 위에 **흰 글자를 박아 두지 못하게** 막는다.
 *
 * 운영자가 고르는 키컬러에는 형광 연두·노랑도 들어온다. 그 위에 흰 글자를 쓰면 대비가
 * 1.1~1.4:1 이라 글자가 사라진다 — 2026-12 THE MINT 웨비나 대기 화면의 "사전등록하기"
 * 버튼이 정확히 그랬다. `onAccentColor` 가 이미 그 판단을 하는데, 같은 파일 안에서도
 * 어떤 버튼은 그걸 쓰고 어떤 버튼은 `text-white` 가 박힌 채 남아 있었다.
 *
 * 그래서 사람이 매번 기억하는 대신 여기서 센다: 시청자 화면에서 키컬러를 배경으로 쓰는
 * 줄 근처에 흰 글자 지정이 있으면 실패한다.
 */
const VIEWER_DIRS = [
  "src/app/webinar",      // 랜딩·대기·시청·종료
  "src/app/q",            // 만족도 조사
  "src/app/register",     // 등록 폼
  "src/app/show",         // 발표 화면
  "src/app/creator-portal", "src/app/creator-show",
  "src/components/webinar", "src/components/survey", "src/components/creator",
];
/**
 * 배경을 키컬러로 칠하는 줄. 인라인 style 뿐 아니라 Tailwind 임의값
 * (`bg-[var(--acc)]`)도 본다 — 설문 화면이 그 표기를 쓴다.
 */
const ACCENT_BG = /background(?:Color)?:\s*(accent|onAccent|var\(--(?:key|[\w-]*acc[\w-]*)\))|bg-\[var\(--[\w-]*acc[\w-]*\)\]/;
/** 흰 글자를 못 박는 표현들. */
const HARD_WHITE = /\btext-white\b|color:\s*["'`]?#(?:fff|ffffff)\b|color:\s*["'`]?white\b/i;
/** 배경 줄과 글자색 줄이 떨어져 있어도 같은 요소로 보는 간격. */
const NEAR = 4;

function sourceFiles(dir: string): string[] {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

describe("키컬러 위 글자 대비", () => {
  it("형광 키컬러에서는 흰 글자 대신 진한 글자를 고른다", () => {
    // 사고를 냈던 색들 — 흰 글자의 대비가 전부 WHITE_KEEP_MIN 아래다.
    for (const neon of ["#d4f85a", "#39ff14", "#00ff00", "#00ffff", "#ffff00"]) {
      expect(contrastRatio("#ffffff", neon)).toBeLessThan(WHITE_KEEP_MIN);
      expect(contrastRatio(onAccentColor(neon), neon)).toBeGreaterThan(WHITE_KEEP_MIN);
    }
    // 브랜드 색은 흰 글자를 유지한다 — 대비를 올리려면 글자가 아니라 배경을 낮춰야 한다.
    for (const brand of ["#ff8500", "#6d28d9", "#1d4ed8"]) {
      expect(contrastRatio(onAccentColor(brand), brand)).toBeGreaterThanOrEqual(WHITE_KEEP_MIN);
    }
  });

  it("시청자 화면에 키컬러 배경 + 흰 글자가 박혀 있지 않다", () => {
    const offenders: string[] = [];
    for (const dir of VIEWER_DIRS) {
      for (const file of sourceFiles(dir)) {
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          if (!ACCENT_BG.test(line)) return;
          // 같은 줄이나 바로 앞뒤에 흰 글자 지정이 있으면 키컬러가 밝을 때 글자가 사라진다.
          const from = Math.max(0, index - NEAR);
          const near = lines.slice(from, index + NEAR + 1);
          const hit = near.findIndex((candidate) => HARD_WHITE.test(candidate));
          if (hit >= 0) offenders.push(`${file}:${from + hit + 1} — ${near[hit].trim()}`);
        });
      }
    }

    expect(
      offenders,
      "키컬러 배경에는 onAccentColor(accent) 로 글자색을 정하세요 — 형광 키컬러에서 흰 글자는 사라집니다.",
    ).toEqual([]);
  });
});
