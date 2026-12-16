import { describe, expect, it } from "vitest";
import { contrastRatio, webinarTextOn } from "@/lib/color";
import { buildStkCss } from "@/lib/stk-css";

describe("public webinar contrast", () => {
  it.each([
    ["#ffffff", "#fff4df", "#f9fafb", "#ffed6b"],
    ["#ffffff", "#18181b", "#ffffff", "#ffed6b"],
    ["#121216", "#242430", "#111827", "#30205c"],
    ["#777777", "#767676", "#808080", "#7a7a7a"],
  ])("keeps text readable on canvas %s and card %s", (background, surface, text, accent) => {
    for (const ink of [webinarTextOn(background, text), webinarTextOn(background, text, 0.76), webinarTextOn(background, accent)]) {
      expect(contrastRatio(ink, background)).toBeGreaterThanOrEqual(4.5);
    }

    const css = buildStkCss(accent, text, surface);
    const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))![1];
    for (const name of ["text", "muted", "sub", "key-ink", "error-ink", "success-ink"]) {
      expect(contrastRatio(token(name), surface), name).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(token(name), token("card-2")), name).toBeGreaterThanOrEqual(4.5);
    }

    const buttonInk = css.match(/--on-key: var\(--webinar-on-accent, (#[a-f0-9]+)\)/)![1];
    expect(contrastRatio(buttonInk, accent)).toBeGreaterThanOrEqual(4.5);
  });
});
