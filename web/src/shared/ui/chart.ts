// 차트 공용 부품(docs/화면_기준.md 4-8 '차트'): 화면·종이 그래프가 같이 쓴다. CSS 파일을 가져오지 않는다(원본 대조 시험이 브라우저 없이 불러 씀).
//   색 차례 = print.css --chart-1..6(남색 · 금색 · 중간 파랑 · 구리 · 옅은 회청 · 회남색 — 밝기를 벌려 흑백에서도 구별)
//   흑백 구별 = 밝기 + 선 모양(chartDash) · 점 모양(chartMark) · 막대 무늬(chartPatterns·chartBar). 축 값은 늘 보인다(chartYAxis).
import { html, nothing, svg, type SVGTemplateResult, type TemplateResult } from "lit-html";

/** 차트 색 수(print.css --chart-1..6). 더 많으면 색은 되풀이되고 선 모양·무늬가 갈래를 가른다 */
export const CHART_N = 6;
export const chartColor = (i: number): string => `var(--chart-${(i % CHART_N) + 1})`;
const DASH = ["", "7 4", "2 3", "9 3 2 3", "4 4", "1 3", "12 4", "6 2 2 2"];
/** 선 모양(흑백 구별): 0 실선 · 1 긴 점선 · 2 점 · 3 점선+점 … */
export const chartDash = (i: number): string => DASH[i % DASH.length];
/** 점 모양(흑백 구별): 원 · 네모 · 세모 · 마름모 · 빈 원 · 빈 네모 · 거꾸로 세모 · 가위표 · 빈 세모 */
export function chartMark(i: number, x: number, y: number, r = 4, title?: string, color?: string): SVGTemplateResult {
  const c = color ?? chartColor(i), k = i % 9, t = title ? svg`<title>${title}</title>` : nothing;
  const st = (fill: boolean) => `fill:${fill ? c : "var(--p-paper)"};stroke:${c}`;
  if (k === 1) return svg`<rect x=${x - r} y=${y - r} width=${2 * r} height=${2 * r} style=${st(true)}>${t}</rect>`;
  if (k === 2) return svg`<path d=${`M${x},${y - r - 1} L${x + r + 1},${y + r} L${x - r - 1},${y + r} Z`} style=${st(true)}>${t}</path>`;
  if (k === 3) return svg`<path d=${`M${x},${y - r - 1} L${x + r + 1},${y} L${x},${y + r + 1} L${x - r - 1},${y} Z`} style=${st(true)}>${t}</path>`;
  if (k === 4) return svg`<circle cx=${x} cy=${y} r=${r} stroke-width="2" style=${st(false)}>${t}</circle>`;
  if (k === 5) return svg`<rect x=${x - r} y=${y - r} width=${2 * r} height=${2 * r} stroke-width="2" style=${st(false)}>${t}</rect>`;
  if (k === 6) return svg`<path d=${`M${x},${y + r + 1} L${x + r + 1},${y - r} L${x - r - 1},${y - r} Z`} style=${st(true)}>${t}</path>`;
  if (k === 7) return svg`<path d=${`M${x - r},${y - r} L${x + r},${y + r} M${x + r},${y - r} L${x - r},${y + r}`} stroke-width="2.5" style=${st(false)}>${t}</path>`;
  if (k === 8) return svg`<path d=${`M${x},${y - r - 2} L${x + r + 2},${y + r} L${x - r - 2},${y + r} Z`} stroke-width="2" style=${st(false)}>${t}</path>`;
  return svg`<circle cx=${x} cy=${y} r=${r} style=${st(true)}>${t}</circle>`;
}
/** 한 그림에 선이 여럿일 때(내신 학교별 점수 변화 = 학교 8곳 + 센터 전체) 선마다 쓰는 색 · 선 모양 · 점 모양의 짝.
 *  색은 다섯을 되풀이하지만 선 모양과 점 모양은 여덟이 모두 달라, 색이 없어도(흑백 인쇄 · 색을 잘 못 가리는 사람) 갈린다. 마지막 색과 빈 원은 센터 전체 것 */
const LINES: [dash: string, mark: number][] = [["", 0], ["10 4", 1], ["2 3", 2], ["10 3 2 3", 3], ["18 5", 5], ["10 3 2 3 2 3", 6], ["1 6", 7], ["18 4 4 4", 8]];
export const LINE_N = LINES.length;
export interface LineLook { color: string; dash: string; mark: number }
export const chartLine = (i: number): LineLook => ({ color: chartColor(i % (CHART_N - 1)), dash: LINES[i % LINE_N][0], mark: LINES[i % LINE_N][1] });
export const CENTER_LINE: LineLook = { color: chartColor(CHART_N - 1), dash: "6 4", mark: 4 };
/** 위 짝의 범례 견본 — 긴 선 모양까지 보이게 선 견본(26)보다 길다 */
export const lineSwatch = (l: LineLook): TemplateResult => html`<svg class="chart-sw" width="60" height="12" aria-hidden="true"><line x1="1" x2="59" y1="6" y2="6" stroke-width="2" stroke-dasharray=${l.dash || "none"} style=${`stroke:${l.color}`}></line>${chartMark(l.mark, 30, 6, 3, undefined, l.color)}</svg>`;
let defSeq = 0;
/** 막대 무늬 묶음(그 차트 하나에만 쓰는 이름표). 0 번 갈래는 무늬 없음(꽉 찬 색) */
export function chartPatterns(): { id: string; defs: SVGTemplateResult } {
  const id = `chp${++defSeq}`;
  const line = (d: string) => svg`<path d=${d} style="stroke:var(--p-paper)" stroke-width="1.6"></path>`;
  const pats = [
    svg``,
    line("M-1,1 l2,-2 M0,6 l6,-6 M5,7 l2,-2"),
    svg`<circle cx="3" cy="3" r="1.3" style="fill:var(--p-paper)"></circle>`,
    line("M0,0 L6,6 M6,0 L0,6"),
    line("M0,3 H6"),
    line("M3,0 V6"),
  ];
  return { id, defs: svg`<defs>${pats.map((p, i) => i ? svg`<pattern id=${`${id}-${i}`} width="6" height="6" patternUnits="userSpaceOnUse">${p}</pattern>` : nothing)}</defs>` };
}
/** 막대 하나: 색 + (1번 갈래부터) 흰 무늬를 겹친다 */
export function chartBar(pid: string, i: number, x: number, y: number, w: number, h: number, title?: string, color?: string): SVGTemplateResult {
  const k = i % 6, t = title ? svg`<title>${title}</title>` : nothing;
  return svg`<rect x=${x} y=${y} width=${w} height=${h} style=${`fill:${color ?? chartColor(i)}`}>${t}</rect>${k ? svg`<rect x=${x} y=${y} width=${w} height=${h} fill=${`url(#${pid}-${k})`} pointer-events="none"></rect>` : nothing}`;
}
/** 보기 좋은 눈금(lo~hi 를 n 칸 안팎으로). 마지막 눈금은 hi 이상(예: 0~12 → 0 · 5 · 10 · 15) — 끝 눈금이 hi 보다 작으면 큰 막대가 그림 위로 넘쳐 숫자가 잘린다 */
export function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) {
    out.push(Math.round(v * 1e6) / 1e6);
    if (v >= hi - step * 1e-9) break;
  }
  return out;
}
/** 세로축: 눈금 줄 + 값(늘 보임) */
export function chartYAxis(ticks: number[], y: (v: number) => number, x0: number, x1: number | string, fmt: (v: number) => string = String): SVGTemplateResult {
  return svg`${ticks.map((t) => svg`<line x1=${x0} x2=${x1} y1=${y(t)} y2=${y(t)} style="stroke:var(--chart-grid)" stroke-width="1"></line>
    <text x=${x0 - 6} y=${y(t) + 4} text-anchor="end" font-size="10" style="fill:var(--chart-text)">${fmt(t)}</text>`)}`;
}
export interface LegendItem { label: string; i: number; kind: "line" | "bar" | "dot"; color?: string; dash?: string }
/** 범례 견본 하나: 선(선 모양 + 점 모양) · 막대(색 + 무늬) · 점(원형 그래프 조각, 색 + 무늬) */
export function chartSwatch(it: Omit<LegendItem, "label">): TemplateResult {
  const p = chartPatterns();
  return html`<svg class="chart-sw" width="26" height="12" aria-hidden="true">${it.kind === "line"
    ? svg`<line x1="1" x2="25" y1="6" y2="6" stroke-width="2" stroke-dasharray=${it.dash ?? chartDash(it.i)} style=${`stroke:${it.color ?? chartColor(it.i)}`}></line>${chartMark(it.i, 13, 6, 3, undefined, it.color)}`
    : svg`${p.defs}${chartBar(p.id, it.i, it.kind === "dot" ? 7 : 4, 1, it.kind === "dot" ? 12 : 18, 10, undefined, it.color)}`}</svg>`;
}
/** 범례 줄 */
export function chartLegend(items: LegendItem[]): TemplateResult {
  return html`<div class="chart-lg">${items.map((it) => html`<span>${chartSwatch(it)}${it.label}</span>`)}</div>`;
}
/** 원형(도넛) 그래프 조각들: 반지름 r, 두께 w, 42×42 판 가운데. 조각 사이를 흰 틈으로 갈라 흑백에서도 경계가 보인다 */
export function donutSegs(vals: number[], o: { r?: number; w?: number; color?: (i: number) => string; num?: boolean } = {}): SVGTemplateResult {
  const r = o.r ?? 15.5, w = o.w ?? 7, C = 2 * Math.PI * r, tot = vals.reduce((a, b) => a + b, 0) || 1, many = vals.filter((v) => v > 0).length > 1;
  let off = 0;
  return svg`${vals.map((v, i) => {
    const len = (v / tot) * C, gap = many && len > 1 ? 0.6 : 0;
    const s = svg`<circle r=${r} cx="21" cy="21" fill="none" style=${`stroke:${o.color ? o.color(i) : chartColor(i)}`} stroke-width=${w}
      stroke-dasharray=${`${Math.max(0, len - gap).toFixed(2)} ${(C - len + gap).toFixed(2)}`} stroke-dashoffset=${(-off).toFixed(2)} transform="rotate(-90 21 21)"></circle>`;
    // 조각이 색 수(6)보다 많으면 색이 되풀이되므로 조각에 목록과 같은 번호를 적는다(아주 얇은 조각은 글자가 넘쳐 목록 차례로만)
    const a = ((off + len / 2) / C) * 2 * Math.PI, no = o.num && len / C >= 0.04 ? svg`<text x=${(21 + r * Math.sin(a)).toFixed(2)} y=${(21 - r * Math.cos(a) + 1.1).toFixed(2)} text-anchor="middle" font-size="3.2" font-weight="700" style="fill:var(--p-paper);stroke:var(--chart-1);stroke-width:.5;paint-order:stroke">${i + 1}</text>` : nothing;
    off += len; return svg`${s}${no}`; })}`;
}

/** 추이 그래프를 그리는 가장 적은 회차 수 — 그보다 적으면 표만(점 몇 개뿐인 넓은 판, 원장님 결정 12-22 8번). 내신 추이 · 모의고사 성적 추이가 같이 쓴다 */
export const MIN_TREND = 3;
export const trendFew = (n: number): string => `회차가 ${MIN_TREND}개 이상이면 그래프가 함께 나옵니다(지금 ${n}회).`;
