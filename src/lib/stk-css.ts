import { contrastRatio, mixHexColors, WEBINAR_ACCENT_MIN_CONTRAST, webinarAccentText, webinarTextOn } from "@/lib/color";
import { webinarRadiusScale } from "@/lib/webinar-radius";

// 공개 화면과 임베드가 공유하는 STK 토큰과 기본 스타일.
export function buildStkCss(accent: string, text: string, surface: string, borderRadius?: string, accentTextColor?: string) {
  const rs = webinarRadiusScale(borderRadius);
  const ink = webinarTextOn(surface, text);
  // 보조 표면을 옅게 구분하되 경계 명도의 테마에서도 본문 대비를 유지한다.
  const candidate = mixHexColors(ink, surface, 0.05);
  const card2 = contrastRatio(ink, candidate) >= WEBINAR_ACCENT_MIN_CONTRAST ? candidate : surface;
  const cardInk = (preferred: string, weight = 1) => {
    const color = webinarTextOn(card2, preferred, weight);
    return contrastRatio(color, surface) >= WEBINAR_ACCENT_MIN_CONTRAST ? color : ink;
  };
  return `
.stk-live { --key: ${accent}; --on-key: var(--webinar-on-accent, ${webinarAccentText(accent, accentTextColor)}); --key-dim: color-mix(in srgb, ${accent} 12%, transparent); --key-border: color-mix(in srgb, ${accent} 36%, transparent);
  --text:${ink}; --muted:${cardInk(ink, 0.76)}; --sub:${cardInk(ink, 0.66)}; --key-ink:${cardInk(accent)}; --error-ink:${cardInk("#ef4444")}; --success-ink:${cardInk("#12b76a")};
  --card:${surface}; --card-2:${card2};
  --line:color-mix(in srgb, ${ink} 10%, transparent); --line-md:color-mix(in srgb, ${ink} 17%, transparent); --r-scale:${rs}; --radius-sm:${12 * rs}px; --radius:${20 * rs}px; --radius-lg:${28 * rs}px;
  --card-shadow:0 1px 3px rgba(0,0,0,0.05), 0 14px 34px -16px rgba(0,0,0,0.22);
  --btn-shadow:0 1px 2px rgba(0,0,0,0.05), 0 2px 5px -2px rgba(0,0,0,0.13);
  --btn-shadow-hover:0 2px 5px -1px rgba(0,0,0,0.10), 0 10px 20px -6px rgba(0,0,0,0.22);
  --btn-shadow-key:0 2px 8px -1px color-mix(in srgb, ${accent} 42%, transparent);
  width:100%; color:var(--text); -webkit-font-smoothing:antialiased; }
.stk-live * { box-sizing:border-box; }
.stk-live :is(button, a, input, textarea, select):focus-visible { outline:2px solid var(--key-ink); outline-offset:2px; }
.stk-live :is(input, textarea)::placeholder { color:var(--sub); opacity:1; }
.stk-live .live-inner { max-width:1280px; margin:0 auto; padding:56px 24px 96px; }
.stk-live .live-hero { text-align:center; margin-bottom:44px; }
.stk-live .live-badge { display:inline-flex; align-items:center; gap:8px; padding:8px 16px 8px 12px; border:1px solid var(--key-border); border-radius:999px; background:var(--key-dim); font-size:12px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase; margin-bottom:24px; }
.stk-live .live-dot { width:7px; height:7px; border-radius:50%; background:var(--key); animation:stkPulse 2s ease-in-out infinite; flex-shrink:0; }
@keyframes stkPulse { 0%,100%{ box-shadow:0 0 0 0 var(--key-border); } 60%{ box-shadow:0 0 0 9px transparent; } }
.stk-live .live-title { font-size:clamp(30px,4.2vw,52px); line-height:1.12; font-weight:900; letter-spacing:-0.045em; word-break:keep-all; color:var(--webinar-page-text, var(--text)); margin:0; }
.stk-live .live-desc { max-width:720px; margin:20px auto 0; color:var(--webinar-page-muted, var(--muted)); font-size:clamp(15px,1.7vw,18px); line-height:1.72; word-break:keep-all; white-space:pre-wrap; }
.stk-live .ag-wrap { margin-top:72px; padding-top:72px; border-top:1px solid var(--line); }
.stk-live .ag-head { text-align:center; margin-bottom:44px; }
.stk-live .ag-kicker { display:inline-flex; align-items:center; margin-bottom:16px; padding:8px 16px; border-radius:999px; border:1px solid var(--key-border); background:var(--key-dim); font-size:12px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase; }
.stk-live .ag-head h2 { font-size:clamp(28px,3.6vw,44px); line-height:1.1; font-weight:900; letter-spacing:-0.05em; color:var(--webinar-page-text, var(--text)); margin:0; }
.stk-live .ag-session { border-radius:var(--radius); background:var(--card); overflow:hidden; margin-bottom:14px; box-shadow:var(--card-shadow); transition:box-shadow .2s ease; }
.stk-live .ag-session:hover { box-shadow:0 0 0 1px var(--key-border), var(--card-shadow); }
.stk-live .ag-sess-head { display:grid; grid-template-columns:90px 1fr auto; gap:16px; align-items:start; padding:20px 24px; border-bottom:1px solid var(--line); }
.stk-live .ag-sess-num { font-size:11px; font-weight:900; letter-spacing:0.06em; text-transform:uppercase; color:var(--key-ink); padding-top:3px; }
.stk-live .ag-sess-title { font-size:15px; font-weight:750; line-height:1.42; color:var(--text); letter-spacing:-0.03em; word-break:keep-all; margin:0; }
.stk-live .ag-sess-time { font-size:12.5px; font-weight:600; color:var(--sub); white-space:nowrap; text-align:right; padding-top:3px; }
.stk-live .ag-sess-body { display:flex; gap:20px; padding:22px 24px; align-items:center; }
.stk-live .ag-avatar { flex-shrink:0; width:56px; height:56px; border-radius:50%; overflow:hidden; background:var(--key-dim); border:1px solid var(--key-border); display:flex; align-items:center; justify-content:center; font-size:20px; font-weight:800; color:var(--key-ink); }
.stk-live .ag-avatar img { width:100%; height:100%; object-fit:cover; object-position:top center; }
.stk-live .ag-speaker-desc { font-size:14px; line-height:1.66; color:var(--muted); margin-top:6px; word-break:keep-all; }
.stk-live .ag-speaker-name { font-size:15px; font-weight:750; color:var(--text); letter-spacing:-0.02em; }
.stk-live .ag-footer { text-align:center; padding-top:32px; font-size:13px; color:var(--webinar-page-muted, var(--muted)); }
@media (max-width:720px) {
  .stk-live .live-inner { padding:40px 18px 64px; }
  .stk-live .live-hero { text-align:left; }
  .stk-live .live-desc { margin-left:0; }
  .stk-live .ag-head { text-align:left; }
  .stk-live .ag-sess-head { grid-template-columns:1fr; gap:8px; padding:16px 18px; }
  .stk-live .ag-sess-time { text-align:left; }
  .stk-live .ag-sess-body { padding:16px 18px; }
}
`;
}
