// 온라인 진단 그래프(SVG) — 성적표(총점 비교 · 영역별 점수 비교 · 영역별 균형도)와 통계(학급별 평균 · 학생 수 비율 · 문항 분포)가 같이 쓴다.
//   원본(옛 진단 script.js renderTotalChart 9371 · renderSectionsBarChart 9401 · renderRadarChart 9806 · 학생 통계 10421~10560 · renderStatDoughnut 10736)의
//   그래프 종류·값만 따르고 모양은 차트 공용 부품(shared/ui/chart.ts: 색 차례 --chart-1..6 · 막대 무늬 · 점 모양 · 축 값 · 범례 · 도넛 조각)으로 그린다.
//   흑백 인쇄에서도 갈래가 보이게 막대는 무늬, 선은 선 모양·점 모양으로 가른다.
import { html, svg, type TemplateResult } from "lit-html";
import { fix1, pct1 } from "../../shared/core/round1";
import { chartBar, chartColor, chartDash, chartLegend, chartMark, chartPatterns, chartYAxis, donutSegs, niceTicks } from "../../shared/ui/chart";

const INK = "var(--chart-text)";
const f1 = (v: number): string => (Number.isInteger(v) ? String(v) : fix1(v));

/** 갈래 하나(막대 묶음의 한 색): label = 범례 이름, i = 색·무늬 차례 */
export interface Series { label: string; i: number }

/** 세로 막대 묶음: groups = 가로 칸(예: 총점 · 영역), vals[칸][갈래] (null = 그 칸에 값 없음). max = 세로축 끝(없으면 값에 맞춤).
 *  그림 너비는 칸·갈래 수에 맞추고 늘리지 않는다(좁은 칸에서만 줄어듦) — 넓은 그림을 좁은 카드에 줄여 넣으면 글자가 7px 아래로 작아진다.
 *  int = 수 세기(세로축 값을 정수만) */
export function groupBars(groups: string[], series: Series[], vals: (number | null)[][], o: { max?: number; label: string; h?: number; int?: boolean }): TemplateResult {
  if (!groups.length || !series.length) return html`<p class="note">그릴 값이 없습니다.</p>`;
  const pl = 40, pr = 8, pt = 20, pb = 26, H = o.h ?? 220;
  const W = Math.min(640, Math.max(200, pl + pr + groups.length * Math.max(64, series.length * 24 + 16)));
  const all = vals.flat().filter((v): v is number => v != null);
  const ticks = niceTicks(0, Math.max(o.max ?? 0, ...all, o.int ? 4 : 1), 4).filter((t) => !o.int || Number.isInteger(t)), top = ticks[ticks.length - 1];
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / top);
  const band = (W - pl - pr) / groups.length, bw = Math.min(34, (band * 0.8) / series.length);
  const p = chartPatterns();
  return html`${chartLegend(series.map((s) => ({ label: s.label, i: s.i, kind: "bar" as const })))}
    <svg class="dx-chart" viewBox="0 0 ${W} ${H}" width=${W} height=${H} role="img" aria-label=${o.label}>${p.defs}
    ${chartYAxis(ticks, y, pl, W - pr, f1)}
    ${groups.map((g, gi) => {
      const x0 = pl + band * gi + (band - bw * series.length) / 2;
      return svg`${series.map((s, si) => {
        const v = vals[gi]?.[si];
        if (v == null) return svg``;
        const x = x0 + bw * si, h = Math.max(0, y(0) - y(v));
        return svg`${chartBar(p.id, s.i, x + 1, y(v), bw - 2, h, `${g} ${s.label} ${f1(v)}`)}
          <text x=${x + bw / 2} y=${y(v) - 4} text-anchor="middle" font-size="10" font-weight="700" style=${`fill:${INK}`}>${f1(v)}</text>`;
      })}<text x=${pl + band * gi + band / 2} y=${H - 8} text-anchor="middle" font-size="11" style=${`fill:${INK}`}>${g}</text>`;
    })}
  </svg>`;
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

/** 가로 막대(학급별 평균 점수 — 큰 것부터) */
export function hBars(items: { label: string; v: number }[], label: string, unit = "점"): TemplateResult {
  if (!items.length) return html`<p class="note">그릴 값이 없습니다.</p>`;
  const W = 420, row = 30, pl = 96, pr = 56, H = items.length * row + 8;
  const top = Math.max(1, ...items.map((x) => x.v)), x = (v: number) => pl + ((W - pl - pr) * v) / top;
  const p = chartPatterns();
  return html`<svg class="dx-chart" viewBox="0 0 ${W} ${H}" width=${W} height=${H} role="img" aria-label=${label}>${p.defs}
    ${items.map((it, k) => svg`<text x=${pl - 8} y=${k * row + 20} text-anchor="end" font-size="11" style=${`fill:${INK}`}>${it.label}</text>
      ${chartBar(p.id, k, pl, k * row + 6, Math.max(0, x(it.v) - pl), 18, `${it.label} ${f1(it.v)}${unit}`)}
      <text x=${x(it.v) + 6} y=${k * row + 20} font-size="11" font-weight="700" style=${`fill:${INK}`}>${f1(it.v)}${unit}</text>`)}
  </svg>`;
}

/** 도넛(비율) + 옆 목록(이름 · 수 · %). 원본 renderStatDoughnut 의 조각 안 숫자 대신 목록에 수와 % 를 늘 보인다 */
export function donut(items: { label: string; n: number }[], label: string, unit = "개"): TemplateResult {
  const tot = items.reduce((a, b) => a + b.n, 0);
  if (!tot) return html`<p class="note">그릴 값이 없습니다.</p>`;
  return html`<div class="dx-donut"><svg viewBox="0 0 42 42" width="140" height="140" role="img" aria-label=${label}>${donutSegs(items.map((x) => x.n))}
      <text x="21" y="23" text-anchor="middle" font-size="5" font-weight="700" style=${`fill:${INK}`}>${tot}${unit}</text></svg>
    <ul>${items.map((it, i) => html`<li><i style=${`background:${chartColor(i)}`}></i><span>${it.label}</span><b>${it.n}${unit}</b><small>${fix1(pct1(it.n, tot))}%</small></li>`)}</ul></div>`;
}
