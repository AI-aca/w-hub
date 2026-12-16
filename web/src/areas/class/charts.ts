// 평가 대시보드·학생 리포트 그래프(SVG). 차트 공용 부품(shared/ui/paper.ts chart*, 화면_기준 4-8)을 쓴다:
// 색 차례 --chart-1..6(학생 = 1 남색, 반 평균 = 2 금색, 안전선 = 4 구리), 흑백 인쇄에서도 선 모양(실선·긴 점선·점선)·점 모양(원·네모)·막대 무늬로 구별, 축 값 표시.
// 범례·끝값 표시, 마우스를 올리면 값. SVG 는 속성 대신 style 로 칠한다(var() 는 style 에서만 확실히 먹음).
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { chartColor, chartDash, chartLegend, chartMark, chartYAxis } from "../../shared/ui/chart";
import { type EvRow, type EvStats, type EvSubject, f1 } from "./evaltext";
import { EV } from "../../shared/core/class_words";

/** 갈래 번호(색·선 모양·점 모양 차례): 학생 0 · 반 평균 1 · 안전선 3 */
const ME = 0, AV = 1, CUT = 3;
const STU = chartColor(ME), AVG = chartColor(AV), INK2 = "var(--chart-text)", MUTE = "var(--chart-text)";

/** 안전선(커트라인) = 구리 점선. 학생 1지망 그룹의 회차별 값. 이번 기간 칸 = 옅은 바탕(색 없이도 끝값·회차로 읽힘) */
const CUTC = chartColor(CUT), BAND = "var(--cht-band)";
/** 범례는 값이 있는 갈래만(학생 기록이 없으면 '학생'을 빼고 그림 아래 한 줄로 알림) */
const legend3 = (me: boolean, av: boolean, cut: boolean) => chartLegend([...(me ? [{ label: "학생", i: ME, kind: "line" as const }] : []), ...(av ? [{ label: "반 평균", i: AV, kind: "line" as const }] : []), ...(cut ? [{ label: "1지망 안전선", i: CUT, kind: "line" as const, dash: "2 4" }] : [])]);

export interface TrendOpts { cut?: { round: number; value: number }[]; from?: number; to?: number }
interface Pt { m: number; v: number }

/** 실전특강 평가 종합(200점) 추이: 학생·반 평균·(있으면) 1지망 안전선. to = 이 회차까지만, from = 이 회차부터 이번 기간으로 칠함 */
export function trendChart(r: EvRow, st: EvStats, o: TrendOpts = {}): TemplateResult {
  const rounds = [...new Set([...Object.keys(st.round).map(Number), ...r.trend.map((t) => t.round)])].filter((m) => o.to == null || m <= o.to).sort((a, b) => a - b);
  return drawTrend(r.name, rounds, r.trend.filter((t) => rounds.includes(t.round)).map((t) => ({ m: t.round, v: t.comp })),
    rounds.filter((m) => st.round[m]).map((m) => ({ m, v: st.round[m].comp })), (o.cut ?? []).filter((c) => rounds.includes(c.round)).map((c) => ({ m: c.round, v: c.value })), o.from);
}
/** 서버가 이미 골라 준 계열로 그리기(리포트) */
export function trendFromSeries(name: string, c: { rounds: number[]; from: number; me: { round: number; comp: number }[]; avg: { round: number; comp: number }[]; cut: { round: number; value: number }[] }): TemplateResult {
  return drawTrend(name, c.rounds, c.me.map((t) => ({ m: t.round, v: t.comp })), c.avg.map((t) => ({ m: t.round, v: t.comp })), c.cut.map((t) => ({ m: t.round, v: t.value })), c.from);
}

function drawTrend(name: string, rounds: number[], me: Pt[], av: Pt[], cut: Pt[], hiFrom?: number): TemplateResult {
  if (!rounds.length) return html`<div class="empty">${EV} 기록이 없습니다. 같은 회차에 수학·과학 원점수와 만점이 있어야 종합이 나옵니다(본 과목만 더함).</div>`;
  const W = 560, H = 240, pl = 40, pr = 84, pt = 18, pb = 30;
  const vals = [...me.map((t) => t.v), ...av.map((t) => t.v), ...cut.map((t) => t.v)];
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 10) / 20) * 20), hi = Math.min(200, Math.ceil((Math.max(...vals) + 10) / 20) * 20);
  const y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / Math.max(1, hi - lo));
  const x = (m: number) => pl + (W - pl - pr) * (rounds.length > 1 ? rounds.indexOf(m) / (rounds.length - 1) : 0.5);
  const ticks: number[] = []; for (let v = lo; v <= hi; v += 20) ticks.push(v);
  const line = (pts: Pt[], c: string, dash = "") => pts.length ? svg`<polyline fill="none" style=${`stroke:${c}`} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray=${dash} points=${pts.map((p) => `${x(p.m)},${y(p.v)}`).join(" ")}></polyline>` : svg``;
  const dots = (pts: Pt[], i: number, who: string) => pts.map((p) => chartMark(i, x(p.m), y(p.v), 4.5, `${who} ${p.m}회차 ${f1(p.v)}점`));
  const end = (pts: Pt[], label: string, dy: number) => pts.length ? svg`<text x=${x(pts[pts.length - 1].m) + 9} y=${y(pts[pts.length - 1].v) + dy} font-size="11" style=${`fill:${INK2}`} font-weight="700">${label} ${f1(pts[pts.length - 1].v)}</text>` : svg``;
  const meLast = me.at(-1)?.v ?? 0, avLast = av.at(-1)?.v ?? 0;
  const band = hiFrom != null && hiFrom > rounds[0] ? svg`<rect x=${x(hiFrom) - 16} y=${pt - 10} width=${x(rounds[rounds.length - 1]) - x(hiFrom) + 32} height=${H - pt - pb + 10} rx="8" style=${`fill:${BAND}`}></rect>` : svg``;
  return html`${legend3(me.length > 0, av.length > 0, cut.length > 0)}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label=${`${EV} 종합 추이(200점)`}>
    ${band}
    ${chartYAxis(ticks, y, pl, W - pr + 10)}
    ${rounds.map((m) => svg`<text x=${x(m)} y=${H - 10} text-anchor="middle" font-size="11" style=${`fill:${MUTE}`}>${m}회</text>`)}
    ${line(cut, CUTC, "2 4")}${cut.length === 1 ? dots(cut, CUT, "1지망 안전선") : svg``}${cut.length ? svg`<text x=${x(cut[cut.length - 1].m) + 9} y=${y(cut[cut.length - 1].v) + 4} font-size="10.5" style=${`fill:${CUTC}`}>안전선 ${f1(cut[cut.length - 1].v)}</text>` : svg``}
    ${line(av, AVG, chartDash(AV))}${line(me, STU)}${dots(av, AV, "반 평균")}${dots(me, ME, name)}
    ${end(me, "학생", meLast >= avLast ? -6 : 14)}${end(av, "평균", meLast >= avLast ? 14 : -6)}
  </svg>${me.length ? nothing : html`<p class="note chart-none">이 학생의 ${EV} 기록이 아직 없습니다(반 평균만 보입니다).</p>`}`;
}

/** 과목별 종합(막대) + 반 평균(가로 눈금) */
export function subjectBars(r: EvRow, st: EvStats, subjects: EvSubject[]): TemplateResult {
  return barsChart(subjects.filter((s) => r.sub[s.id] != null).map((s) => ({ name: s.name, v: r.sub[s.id], avg: st.sub[s.id] ?? null })));
}
/** 서버가 골라 준 과목별 값으로 그리기(리포트·대시보드 공용) */
export function barsChart(items: { name: string; v: number; avg: number | null }[]): TemplateResult {
  const subs = items;
  if (!subs.length) return html`<div class="empty">과목 기록이 없습니다.</div>`;
  const W = 560, H = 220, pl = 32, pb = 26, pt = 18, band = (W - pl - 8) / subs.length, bw = Math.min(24, band * 0.5);
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / 100);
  return html`${chartLegend([{ label: "학생", i: ME, kind: "bar" }, { label: "반 평균", i: AV, kind: "line", dash: "" }])}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="과목별 종합 점수">
    ${chartYAxis([0, 25, 50, 75, 100], y, pl, W - 6)}
    ${subs.map((s, i) => {
      const cx = pl + band * i + band / 2, v = s.v, a = s.avg;
      const top = y(v), h = Math.max(0, y(0) - top), rr = Math.min(4, h);
      return svg`<path d=${`M${cx - bw / 2},${y(0)} V${top + rr} Q${cx - bw / 2},${top} ${cx - bw / 2 + rr},${top} H${cx + bw / 2 - rr} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + rr} V${y(0)} Z`}
          style=${`fill:${STU}`}><title>${s.name} ${f1(v)}점 · 반 평균 ${f1(a)}</title></path>
        ${a != null ? svg`<line x1=${cx - bw / 2 - 6} x2=${cx + bw / 2 + 6} y1=${y(a)} y2=${y(a)} style=${`stroke:${AVG}`} stroke-width="2" stroke-linecap="round"><title>${s.name} 반 평균 ${f1(a)}</title></line>` : svg``}
        <text x=${cx} y=${Math.min(top, a != null ? y(a) : top) - 6} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${INK2}`}>${v.toFixed(0)}</text>
        <text x=${cx} y=${H - 8} text-anchor="middle" font-size="11" style=${`fill:${INK2}`}>${s.name}</text>`;
    })}
  </svg>`;
}
