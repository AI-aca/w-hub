// 온라인 진단 그래프(SVG) — 성적표(총점 비교 · 영역별 점수 비교 · 영역별 균형도)와 통계(학급별 평균 · 학생 수 비율 · 문항 분포)가 같이 쓴다.
//   원본(옛 진단 script.js renderTotalChart 9371 · renderSectionsBarChart 9401 · renderRadarChart 9806 · 학생 통계 10421~10560 · renderStatDoughnut 10736)의
//   그래프 종류·값만 따르고 모양은 차트 공용 부품(shared/ui/chart.ts: 색 차례 --chart-1..6 · 막대 무늬 · 점 모양 · 축 값 · 범례 · 도넛 조각)으로 그린다.
//   흑백에서도 갈래가 보이게 막대는 밝기(짙은 남색 · 옅은 만점), 선은 선 모양·점 모양으로 가른다.
import { html, svg, type TemplateResult } from "lit-html";
import { fix1, pct1 } from "../../shared/core/round1";
import { CHART_N, chartColor, chartDash, chartLegend, chartMark, chartYAxis, donutSegs, niceTicks } from "../../shared/ui/chart";

const INK = "var(--chart-text)";
const f1 = (v: number): string => (Number.isInteger(v) ? String(v) : fix1(v));

/** 갈래 하나(막대 묶음의 한 색): label = 범례 이름, i = 색 차례, full = 견줄 바탕인 만점(성적표 만점 칸과 같은 무늬 없는 옅은 남색) */
export interface Series { label: string; i: number; full?: boolean }
const FULL = "var(--p-full)";

/** 세로 막대 묶음: groups = 가로 칸(예: 총점 · 영역), vals[칸][갈래] (null = 그 칸에 값 없음). max = 세로축 끝(없으면 값에 맞춤).
 *  그림은 카드 폭을 다 쓴다: viewBox 로 늘리면 글자까지 커지므로 가로 자리만 % 로 두고 글자·높이는 px 그대로. 칸이 많아 카드보다 넓으면 옆으로 굴린다.
 *  int = 수 세기(세로축 값을 정수만) */
export function groupBars(groups: string[], series: Series[], vals: (number | null)[][], o: { max?: number; label: string; h?: number; int?: boolean }): TemplateResult {
  if (!groups.length || !series.length) return html`<p class="note">그릴 값이 없습니다.</p>`;
  const pt = 20, pb = 26, H = o.h ?? 220, n = groups.length, S = series.length;
  const all = vals.flat().filter((v): v is number => v != null);
  const ticks = niceTicks(0, Math.max(o.max ?? 0, ...all, o.int ? 4 : 1), 4).filter((t) => !o.int || Number.isInteger(t)), top = ticks[ticks.length - 1];
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / top);
  const bw = `min(56px, ${80 / S}%)`; // 막대 하나: 칸의 80% 를 갈래가 나누되 56px 까지
  const color = (s: Series) => (s.full ? FULL : chartColor(s.i));
  return html`${chartLegend(series.map((s) => ({ label: s.label, i: s.full ? 0 : s.i, color: color(s), kind: "bar" as const })))}
    <div class="dx-fit" style="padding-left:40px"><svg height=${H} style=${`min-width:${n * Math.max(52, S * 24 + 4)}px`} role="img" aria-label=${o.label}>
    ${chartYAxis(ticks, y, 0, "100%", f1)}
    ${groups.map((g, gi) => svg`<svg x=${`${(gi * 100) / n}%`} width=${`${100 / n}%`} overflow="visible">${series.map((s, si) => {
      const v = vals[gi]?.[si], k = si - S / 2; // k = 칸 가운데에서 막대 몇 개만큼 떨어졌나
      return v == null ? svg`` : svg`<rect y=${y(v)} height=${Math.max(0, y(0) - y(v))} style=${`x:calc(50% + ${k} * ${bw} + 1px);width:calc(${bw} - 2px);fill:${color(s)}${s.full ? ";stroke:var(--p-line)" : ""}`}><title>${`${g} ${s.label} ${f1(v)}`}</title></rect>
        <text x="50%" y=${y(v) - 4} text-anchor="middle" font-size="10" font-weight="700" style=${`fill:${INK};transform:translateX(calc(${k + 0.5} * ${bw}))`}>${f1(v)}</text>`;
    })}<text x="50%" y=${H - 8} text-anchor="middle" font-size="11" style=${`fill:${INK}`}>${g}</text></svg>`)}
  </svg></div>`;
}

/** 영역별 균형도(거미줄): axes = 영역 이름, series 마다 0~100(정답률 %). 셋 아래 영역이면 그리지 않는다(원본과 같음) */
export function radar(axes: string[], series: (Series & { vals: number[] })[], label: string): TemplateResult {
  if (axes.length < 3) return html`<p class="note">영역이 셋 이상일 때 균형도를 그립니다.</p>`;
  const S = 300, c = S / 2, R = 96, n = axes.length;
  const pos = (k: number, v: number, free = false) => { // free = 100 을 넘는 자리(축 이름)
    const a = -Math.PI / 2 + (2 * Math.PI * k) / n, r = (R * (free ? v : Math.max(0, Math.min(100, v)))) / 100;
    return [c + r * Math.cos(a), c + r * Math.sin(a)] as const;
  };
  const ring = (v: number) => axes.map((_, k) => pos(k, v).join(",")).join(" ");
  return html`${chartLegend(series.map((s) => ({ label: s.label, i: s.i, kind: "line" as const })))}
    <svg class="dx-radar" viewBox="0 0 ${S} ${S}" width=${S} height=${S} role="img" aria-label=${label}>
    ${[25, 50, 75, 100].map((v) => svg`<polygon points=${ring(v)} fill="none" style="stroke:var(--chart-grid)" stroke-width="1"></polygon>
      <text x=${c + 4} y=${c - (R * v) / 100 + 11} font-size="9" style=${`fill:${INK}`}>${v}</text>`)}
    ${axes.map((a, k) => {
      // 이름은 축 끝 바깥에, 왼쪽 축은 끝을·오른쪽 축은 처음을 맞춰 점·그림과 겹치지 않게
      const [x, yy] = pos(k, 100), [lx, ly] = pos(k, 112, true), dx = (lx - c) / R, dy = (ly - c) / R;
      const anchor = dx > 0.3 ? "start" : dx < -0.3 ? "end" : "middle", by = dy < -0.3 ? ly - 2 : dy > 0.3 ? ly + 11 : ly + 4;
      return svg`<line x1=${c} y1=${c} x2=${x} y2=${yy} style="stroke:var(--chart-grid)" stroke-width="1"></line>
        <text x=${lx} y=${by} text-anchor=${anchor} font-size="11" font-weight="700" style=${`fill:${INK}`}>${a}</text>`;
    })}
    ${series.map((s) => svg`<polygon points=${s.vals.map((v, k) => pos(k, v).join(",")).join(" ")} fill="none" style=${`stroke:${chartColor(s.i)}`}
        stroke-width="2" stroke-dasharray=${chartDash(s.i)}></polygon>
      ${s.vals.map((v, k) => { const [x, yy] = pos(k, v); return chartMark(s.i, x, yy, 3.5, `${axes[k]} ${s.label} ${f1(v)}%`); })}`)}
  </svg>`;
}

/** 가로 막대(학급별 평균 점수 — 큰 것부터). 카드 폭을 다 쓴다. 갈래가 하나(평균)라 색도 하나 — 어느 학급인지는 왼쪽 글자가 말한다 */
export function hBars(items: { label: string; v: number }[], label: string, unit = "점"): TemplateResult {
  if (!items.length) return html`<p class="note">그릴 값이 없습니다.</p>`;
  const row = 30, top = Math.max(1, ...items.map((x) => x.v));
  const w = (v: number) => `(100% - 56px) * ${Math.max(0, v) / top}`; // 56px = 막대 끝 숫자 자리
  return html`<div class="dx-fit" style="padding-left:96px"><svg height=${items.length * row + 8} style="min-width:140px" role="img" aria-label=${label}>
    ${items.map((it, k) => svg`<text x="-8" y=${k * row + 20} text-anchor="end" font-size="11" style=${`fill:${INK}`}>${it.label}</text>
      <rect y=${k * row + 6} height="18" style=${`width:calc(${w(it.v)});fill:${chartColor(0)}`}><title>${`${it.label} ${f1(it.v)}${unit}`}</title></rect>
      <text x="6" y=${k * row + 20} font-size="11" font-weight="700" style=${`fill:${INK};transform:translateX(calc(${w(it.v)}))`}>${f1(it.v)}${unit}</text>`)}
  </svg></div>`;
}

/** 도넛(비율) + 옆 목록(이름 · 수 · %). 갈래가 색 수(6)보다 많으면(학급이 여럿) 조각과 목록에 같은 번호를 적어 색이 되풀이돼도 갈린다. 원본 renderStatDoughnut 의 조각 안 숫자 대신 목록에 수와 % 를 늘 보인다 */
export function donut(items: { label: string; n: number }[], label: string, unit = "개"): TemplateResult {
  const tot = items.reduce((a, b) => a + b.n, 0);
  if (!tot) return html`<p class="note">그릴 값이 없습니다.</p>`;
  const num = items.length > CHART_N;
  return html`<div class="dx-donut"><svg viewBox="0 0 42 42" width="140" height="140" role="img" aria-label=${label}>${donutSegs(items.map((x) => x.n), { num })}
      <text x="21" y="23" text-anchor="middle" font-size="5" font-weight="700" style=${`fill:${INK}`}>${tot}${unit}</text></svg>
    <ul>${items.map((it, i) => html`<li><i style=${`background:${chartColor(i)}`}></i><span>${num ? `${i + 1}. ` : ""}${it.label}</span><b>${it.n}${unit}</b><small>${fix1(pct1(it.n, tot))}%</small></li>`)}</ul></div>`;
}
