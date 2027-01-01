// 학생별 성적 추이 표·그래프 값 — 원본 viewTrend(L1507~L1524 표, L1535~L1541 그래프 값)를 같은 구조·같은 글자로 옮겼다.
// 다른 점(D-01, 일부러 다름): 원본은 시험마다 '이름+센터'가 같은 줄을 한 학생으로 묶었고, W-HUB 는 명부 학생 번호로 묶는다(이름·센터를 시험마다 다르게 써도 한 사람).
// 반·센터 추이(원본에 없음, 새로 만듦): 그 반·센터 학생만으로 계산 파일을 다시 돌린 평균(성적표 학년 평균과 같은 방법 — 원본 avgList 의 학년 평균 L1556).
// 인원(일부러 다름, 총괄 결정 12-25): 석차 뒤 인원 · 석차 그래프 눈금 = 그 값(환산 · 총점 · 수학 · 과학)이 있는 학생 수(옆 백분위의 분모), 무리의 인원 = 점수가 하나라도 있는 학생 수(scoredN). 원본은 둘 다 응시 줄 수.
// 숫자는 모두 계산 파일(mock_calc). 원본과 같은지는 tests/e2e/mock_compare.spec.ts 가 무작위 자료로 본다.
import { html, svg, type TemplateResult } from "lit-html";
import { chartColor, chartMark, chartYAxis } from "../../shared/ui/chart";
import { type Avgs, calc, type Calc, f1, fp, isNum, type MockExam, type Num, scoredN } from "../../shared/core/mock_calc";
import { round1 } from "../../shared/core/round1";
import { convNa, hasItems } from "./conv_bad";
import { labelSpots, textW } from "./trend_label";

export interface TExam { id: number; round: number; title: string; ex: MockExam; k: Calc; idx: Map<string, number> }
/** na = 환산 칸이 빈 까닭(비율이 잘못된 시험이면 '비율 오류') */
/** off = 그 시험에 문항이 하나도 없는 칸(TG 의 이름) */
export interface TRow { round: number; k: Calc; i: number; na: string; off: string[] }
export const TG: [string, string, (k: Calc) => number][] = [["conv", "환산 총점", (k) => k.max.ct], ["tot", "총점", (k) => k.max.tot], ["mt", "수학", (k) => k.max.mt], ["st", "과학", (k) => k.max.st]];

/** 한 학생(명부 학생 번호)의 시험별 줄 — 그 학년도 시험 중 응시한 시험만(원본 L1517) */
export const trendRows = (data: TExam[], sid: string): TRow[] =>
  data.map((d) => { const i = d.idx.get(sid) ?? -1; return i < 0 ? null : { round: d.round, k: d.k, i, na: convNa(d.ex.config, ""), off: TG.map((x) => x[0]).filter((g) => !hasItems(d.ex.config, g)) }; }).filter((x): x is TRow => !!x);

const cell = (r: TRow, g: string) => { const c = r.k.cols[g]; return g === "conv" && r.na && !isNum(c.v[r.i]) ? html`<td class="num muted">-</td><td class="num muted">${r.na}</td><td class="num muted">${r.na}</td>` : c.v[r.i] == null ? html`<td class="num muted">${r.off.includes(g) ? "-" : "미응시"}</td><td class="num muted">-</td><td class="num muted">-</td>` : html`<td class="num big">${f1(c.v[r.i])}</td><td class="num">${c.rk[r.i]} <span class="muted">/ ${c.n}</span></td><td class="num">${fp(c.pct[r.i])}</td>`; };
/** 추이 표(원본 L1521~L1524) */
export function trendTable(rows: TRow[]): TemplateResult {
  return html`<div class="gridwrap tbox" style="margin-bottom:16px"><table class="t mk-tr" aria-label="학생 성적 추이"><thead>
      <tr><th rowspan="2">차수</th>${TG.map(([, l]) => html`<th colspan="3" class="grp">${l}</th>`)}</tr>
      <tr class="r2">${TG.map(() => html`<th class="num">점수</th><th class="num">석차</th><th class="num">상위 %</th>`)}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => html`<tr><td class="l"><b>${r.round}차</b></td>${TG.map(([g]) => cell(r, g))}</tr>`) : html`<tr><td colspan="13" class="empty">응시 기록이 없습니다.</td></tr>`}</tbody></table></div>`;
}

/** 그래프 값(원본 L1535~L1537·L1541): 점수 = 점수(0~만점), 석차 = 석차(1~그 값이 있는 학생이 가장 많은 차수의 인원, 위가 1등), 백분위 = ×100 소수 1자리(0~100, 위가 상위) */
export function trendChart(rows: TRow[], g: string, t: string): { raw: Num[]; maxY: number; fmt: (y: number) => string } {
  const gi = TG.find((x) => x[0] === g)!;
  const raw = rows.map((r) => { const c = r.k.cols[g]; return t === "점수" ? c.v[r.i] : t === "석차" ? c.rk[r.i] : (isNum(c.pct[r.i]) ? round1(c.pct[r.i]! * 100) : null); });
  const maxY = t === "점수" ? Math.max(...rows.map((r) => gi[2](r.k))) : t === "석차" ? Math.max(1, ...rows.map((r) => r.k.cols[g].n)) : 100;
  const fmt = (y: number) => (t === "점수" ? f1(y) : t === "석차" ? y + "등" : y.toFixed(1) + "%");
  return { raw, maxY, fmt };
}

/** 값마다 차트 갈래 번호(차트 공용 부품 shared/ui/chart.ts — 색 --chart-n · 점 모양): 환산 1 남색 · 총점 3 중간 파랑 · 수학 4 구리 · 과학 6 회남색 */
const IDX: Record<string, number> = { conv: 0, tot: 2, mt: 3, st: 5 };
/** 값 글자(13px 굵게)의 폭: 글꼴이 넓은 PC 에서는 어림값보다 넓어 선이 글자에 닿았다 — 그 PC 의 글꼴로 재어 더 넓은 쪽을 쓴다(01-01) */
let pen: CanvasRenderingContext2D | null = null;
function valW(t: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return textW(t);
  pen.font = `700 13px ${getComputedStyle(document.body).fontFamily}`;
  return Math.max(textW(t), pen.measureText(t).width);
}
/** 꺾은선 그래프(SVG). reverse = 위가 작은 값(석차·백분위). 값이 없는 차수는 선을 끊는다(원본 spanGaps false). i = 갈래 번호(lineIdx) */
export function lineSvg(labels: string[], raw: Num[], lo: number, hi: number, reverse: boolean, fmt: (y: number) => string, i: number): TemplateResult {
  const color = chartColor(i);
  // IN = 첫 점을 눈금 줄 안쪽으로 띄우는 폭 — 첫 회차의 값 글자(100.0%)와 회차 이름이 왼쪽 눈금 숫자와 겹치지 않게. W = 폭 1280 의 카드 안쪽 폭(글자가 줄지 않게 — 화면의 가장 작은 글자 13px)
  const W = 286, H = 190, L = 40, R = 26, T = 24, B = 22, IN = 22;
  const span = hi - lo || 1;
  const x = (j: number) => L + IN + (labels.length <= 1 ? (W - L - IN - R) / 2 : ((W - L - IN - R) * j) / (labels.length - 1));
  const y = (v: number) => { const f = (v - lo) / span; return T + (H - T - B) * (reverse ? f : 1 - f); };
  const segs: string[] = [];
  let cur = "";
  raw.forEach((v, j) => { if (v == null) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${x(j).toFixed(1)} ${y(v).toFixed(1)} `; });
  if (cur) segs.push(cur);
  const ticks = [lo, lo + span / 2, hi];
  const at = raw.map((v, j) => (v == null ? null : { x: x(j), y: y(v) })), text = raw.map((v) => (v == null ? "" : fmt(v)));
  const spots = labelSpots(at, text, { x0: L - 2, x1: W - 1, y0: 1, y1: H - 17 }, valW); // 선이 값 글자를 지나가지 않는 자리(trend_label.ts)
  return svg`<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
    ${chartYAxis(ticks, y, L + 1, W - R, (t) => String(Math.round(t * 10) / 10))}
    ${labels.map((l, j) => svg`<text x=${x(j)} y=${H - 6} text-anchor="middle" class="tr-lab">${l}</text>`)}
    ${segs.map((d) => svg`<path d=${d} fill="none" stroke-width="2" style=${`stroke:${color}`}/>`)}
    ${raw.map((v, j) => (v == null ? null : svg`${chartMark(i, x(j), y(v), 4)}<text x=${spots[j]!.x} y=${spots[j]!.y} text-anchor="middle" class="tr-val">${text[j]}</text>`))}
  </svg>`;
}
export const lineIdx = (g: string): number => IDX[g] ?? 0;

/** 반·센터 평균: 그 무리 학생만으로 계산 파일을 다시 돌린 평균(A)과 인원(N = 점수가 하나라도 있는 학생 수). 무리에 학생이 없으면 null */
export function groupAvg(ex: MockExam, take: (j: number) => boolean): { A: Avgs; N: number } | null {
  const students = ex.students.filter((s, j) => s.name && take(j));
  if (!students.length) return null;
  const kg = calc({ ...ex, students });
  return { A: kg.A, N: scoredN(kg) };
}
/** 평균 값 고르기: 환산 = 환산 평균(ct), 총점 = 총 평균, 수학·과학 = 과목 평균(영역 평균의 합, C-10) */
export const avgPick = (A: Avgs, g: string): Num => (g === "conv" ? A.ct : g === "tot" ? A.tot : g === "mt" ? A.mt : A.st);
