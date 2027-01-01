// 평가 대시보드·학생 리포트 그래프(SVG). 차트 공용 부품(shared/ui/paper.ts chart*, 화면_기준 4-8)을 쓴다:
// 색 차례 --chart-1..6(학생 = 1 남색, 반 평균 = 2 금색, 안전선 = 4 구리), 흑백 인쇄에서도 선 모양(실선·긴 점선·점선)·점 모양(원·네모)·막대 무늬로 구별, 축 값 표시.
// 범례·끝값 표시, 마우스를 올리면 값. SVG 는 속성 대신 style 로 칠한다(var() 는 style 에서만 확실히 먹음).
import { html, nothing, render, svg, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { chartColor, chartDash, chartLegend, chartMark, chartYAxis } from "../../shared/ui/chart";
import { R9 } from "../../shared/core/round1";
import { type EvRow, type EvStats, type EvSubject, f1 } from "./evaltext";
import { EV } from "../../shared/core/class_words";
import { FULL, fullShort } from "../../shared/core/mock_full";

/** 갈래 번호(색·선 모양·점 모양 차례): 학생 0 · 반 평균 1 · 안전선 3 */
const ME = 0, AV = 1, CUT = 3;
const STU = chartColor(ME), AVG = chartColor(AV), INK2 = "var(--chart-text)", MUTE = "var(--chart-text)";

/** 안전선(커트라인) = 구리 점선. 학생 1지망 그룹의 회차별 값. 이번 기간 칸 = 옅은 바탕(색 없이도 끝값·회차로 읽힘) */
const CUTC = chartColor(CUT), BAND = "var(--cht-band)";
/** 범례는 값이 있는 갈래만(학생 기록이 없으면 '학생'을 빼고 그림 아래 한 줄로 알림) */
const legend3 = (me: boolean, av: boolean, cut: boolean, cutName = "안전선") => chartLegend([...(me ? [{ label: "학생", i: ME, kind: "line" as const }] : []), ...(av ? [{ label: "반 평균", i: AV, kind: "line" as const }] : []), ...(cut ? [{ label: `1지망 ${cutName}`, i: CUT, kind: "line" as const, dash: "2 4" }] : [])]);

/** 그림의 원래 폭. 종이(학생 리포트)는 늘 이 폭으로 그린다 */
const WIDE = 560;
/** 화면 그림: 칸이 원래 폭보다 좁으면 칸 폭으로 그린다 — 줄여 보이면 눈금 글자가 7px 로 작아졌다(1280 에서 칸 약 400px). 칸이 넓으면 전과 같다.
 *  need = 회차 · 과목 이름이 서로 붙지 않는 폭. 칸이 이보다 좁으면 이 폭으로 그려 조금만 줄인다 */
const DRAW = new WeakMap<Element, (w: number) => TemplateResult>();
const paint = (el: Element): void => { const d = DRAW.get(el), w = el.clientWidth; if (d) render(d(w ? Math.min(WIDE, w) : WIDE), el as HTMLElement); };
const boxes = typeof ResizeObserver === "function" ? new ResizeObserver((l) => requestAnimationFrame(() => l.forEach((x) => { if (x.target.isConnected) paint(x.target); }))) : null;
const fitted = (need: number, d: (w: number) => TemplateResult): TemplateResult => html`<div ${ref((el) => { if (el) { DRAW.set(el, (w) => d(Math.min(WIDE, Math.max(need, w)))); paint(el); boxes?.observe(el); } })}></div>`;

export interface TrendOpts { /** 합격선의 이름(화면 = 합격선, 종이 = 안전선 그대로) */ cutName?: string; cut?: { round: number; value: number }[]; from?: number; to?: number; /** 회차 → 환산 만점(없으면 200) */ full?: (m: number) => number }
interface Pt { m: number; v: number }

/** 실전특강 평가 종합(200점) 추이: 학생·반 평균·(있으면) 1지망 안전선. to = 이 회차까지만, from = 이 회차부터 이번 기간으로 칠함 */
export function trendChart(r: EvRow, st: EvStats, o: TrendOpts = {}): TemplateResult {
  const rounds = [...new Set([...Object.keys(st.round).map(Number), ...r.trend.map((t) => t.round)])].filter((m) => o.to == null || m <= o.to).sort((a, b) => a - b);
  return fitted(124 + 27 * (rounds.length - 1), (w) => drawTrend(r.name, rounds, r.trend.filter((t) => rounds.includes(t.round)).map((t) => ({ m: t.round, v: t.comp })),
    rounds.filter((m) => st.round[m]).map((m) => ({ m, v: st.round[m].comp })), (o.cut ?? []).filter((c) => rounds.includes(c.round)).map((c) => ({ m: c.round, v: c.value })), o.from, undefined, [], o.cutName, o.full, w));
}
/** 서버가 이미 골라 준 계열로 그리기(리포트) */
/** rn: 가로축 회차 이름(11월 진단 '11월 1차' — 없으면 'n회') */
/** gap: 이 학생이 빈 회(결시 · 휴회 · 뺌) — 그 자리에 글자로 적는다 */
export function trendFromSeries(name: string, c: { rounds: number[]; from: number; me: { round: number; comp: number }[]; avg: { round: number; comp: number }[]; cut: { round: number; value: number }[]; gap?: { round: number; t: string }[]; full?: Record<number, number> }, rn?: (m: number) => string): TemplateResult {
  if (!c.rounds.length) return html`<div class="empty">${EV} 기록이 없습니다.</div>`; // 학부모께 가는 종이라 입력 방법은 적지 않는다
  return drawTrend(name, c.rounds, c.me.map((t) => ({ m: t.round, v: t.comp })), c.avg.map((t) => ({ m: t.round, v: t.comp })), c.cut.map((t) => ({ m: t.round, v: t.value })), c.from, rn, c.gap, undefined, (m) => c.full?.[m] ?? FULL);
}

/** 학생 선 조각: 가로축에서 바로 이웃한 회끼리만 잇는다 — 사이에 빈 회(결시 · 휴회 · 뺌)가 있으면 선을 끊는다(총괄 결정 12-23 3) */
function runs(pts: Pt[], rounds: number[]): Pt[][] {
  const out: Pt[][] = [];
  for (const p of pts) {
    const cur = out.at(-1), prev = cur?.at(-1);
    if (cur && prev && rounds.indexOf(p.m) === rounds.indexOf(prev.m) + 1) cur.push(p); else out.push([p]);
  }
  return out;
}

function drawTrend(name: string, rounds: number[], me: Pt[], av: Pt[], cut: Pt[], hiFrom?: number, rn?: (m: number) => string, gap: { round: number; t: string }[] = [], cutName = "안전선", full: (m: number) => number = () => FULL, W = WIDE): TemplateResult {
  const RN = rn ?? ((m: number) => `${m}회`);
  if (!rounds.length) return html`<div class="empty">${EV} 기록이 없습니다. 같은 회차에 수학·과학 원점수와 만점이 있어야 종합이 나옵니다(안 본 과목은 0점으로 셈).</div>`;
  const H = 240, pl = 40, pr = 84, pt = 18, pb = 30;
  const vals = [...me.map((t) => t.v), ...av.map((t) => t.v), ...cut.map((t) => t.v)];
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 10) / 20) * 20), top = Math.max(...vals), hi = Math.min(Math.max(FULL, Math.ceil(top / 20) * 20), Math.ceil((top + 10) / 20) * 20); // 만점이 200 을 넘는 회의 값도 그림 안에
  const y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / Math.max(1, hi - lo));
  const x = (m: number) => pl + (W - pl - pr) * (rounds.length > 1 ? rounds.indexOf(m) / (rounds.length - 1) : 0.5);
  const ticks: number[] = []; for (let v = lo; v <= hi; v += 20) ticks.push(v);
  const line = (pts: Pt[], c: string, dash = "") => pts.length ? svg`<polyline fill="none" style=${`stroke:${c}`} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray=${dash} points=${pts.map((p) => `${x(p.m)},${y(p.v)}`).join(" ")}></polyline>` : svg``;
  const dots = (pts: Pt[], i: number, who: string) => pts.map((p) => chartMark(i, x(p.m), y(p.v), 4.5, `${who} ${rn ? RN(p.m) : `${p.m}회`} ${f1(p.v)}점`));
  const meLast = me.at(-1)?.v ?? 0, avLast = av.at(-1)?.v ?? 0;
  // 끝 글자(학생·평균·안전선): 값이 가까우면 겹치므로 위에서부터 12px 이상 벌린다
  const labs = [
    ...(me.length ? [{ pts: me, y: y(meLast) + (meLast >= avLast ? -6 : 14), t: `학생 ${f1(meLast)}`, c: INK2, fs: 11, b: "700" }] : []),
    ...(av.length ? [{ pts: av, y: y(avLast) + (meLast >= avLast ? 14 : -6), t: `평균 ${f1(avLast)}`, c: INK2, fs: 11, b: "700" }] : []),
    ...(cut.length ? [{ pts: cut, y: y(cut[cut.length - 1].v) + 4, t: `${cutName} ${f1(cut[cut.length - 1].v)}`, c: `var(--chart-cut-ink,${CUTC})`, fs: 10.5, b: "400" }] : []),
  ].sort((a, b) => a.y - b.y);
  labs.forEach((l, i) => { if (i && l.y - labs[i - 1].y < 12) l.y = labs[i - 1].y + 12; });
  const ends = labs.map((l) => svg`<text x=${x(l.pts[l.pts.length - 1].m) + 9} y=${l.y} font-size=${l.fs} style=${`fill:${l.c}`} font-weight=${l.b}>${l.t}</text>`);
  const band = hiFrom != null && hiFrom > rounds[0] ? svg`<rect x=${x(hiFrom) - 16} y=${pt - 10} width=${x(rounds[rounds.length - 1]) - x(hiFrom) + 32} height=${H - pt - pb + 10} rx="8" style=${`fill:${BAND}`}></rect>` : svg``;
  return html`${legend3(me.length > 0, av.length > 0, cut.length > 0, cutName)}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label=${`${EV} 종합 추이(${fullShort(rounds, full, "점")})`}>
    ${band}
    ${chartYAxis(ticks, y, pl, W - pr + 10)}
    ${rounds.map((m) => svg`<text x=${x(m)} y=${H - 10} text-anchor="middle" font-size="11" style=${`fill:${MUTE}`}>${RN(m)}</text>`)}
    ${line(cut, CUTC, "2 4")}${cut.length === 1 ? dots(cut, CUT, `1지망 ${cutName}`) : svg``}
    ${line(av, AVG, chartDash(AV))}${runs(me, rounds).map((p) => line(p, STU))}${dots(av, AV, "반 평균")}${dots(me, ME, name)}
    ${gap.filter((g) => rounds.includes(g.round)).map((g) => svg`<text class="tr-gap" x=${x(g.round)} y=${H - pb - 6} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${STU}`}>${g.t}<title>${`${g.t}: ${name} ${rn ? RN(g.round) : `${g.round}회`}(점수 없음)`}</title></text>`)}
    ${ends}
  </svg>${me.length ? nothing : html`<p class="note chart-none">이 학생의 ${EV} 기록이 아직 없습니다(반 평균만 보입니다).</p>`}`;
}

/** 과목별 종합(막대) + 반 평균(가로 눈금) */
export function subjectBars(r: EvRow, st: EvStats, subjects: EvSubject[]): TemplateResult {
  const items = subjects.filter((s) => r.sub[s.id] != null).map((s) => ({ name: s.name, v: r.sub[s.id], avg: st.sub[s.id] ?? null }));
  return fitted(40 + items.length * (Math.max(0, ...items.map((x) => x.name.length)) * 11 + 4), (w) => barsChart(items, w));
}
function barsChart(items: { name: string; v: number; avg: number | null }[], W: number): TemplateResult {
  const subs = items;
  if (!subs.length) return html`<div class="empty">과목 기록이 없습니다.</div>`;
  const H = 220, pl = 32, pb = 26, pt = 18, band = (W - pl - 8) / subs.length, bw = Math.min(24, band * 0.5);
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / 100);
  return html`${chartLegend([{ label: "학생", i: ME, kind: "bar" }, { label: "반 평균", i: AV, kind: "line", dash: "" }])}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="과목별 종합 점수">
    ${chartYAxis([0, 25, 50, 75, 100], y, pl, W - 6)}
    ${subs.map((s, i) => {
      const cx = pl + band * i + band / 2, v = s.v, a = s.avg;
      const top = y(v), h = Math.max(0, y(0) - top), rr = Math.min(4, h);
      return svg`<path d=${`M${cx - bw / 2},${y(0)} V${top + rr} Q${cx - bw / 2},${top} ${cx - bw / 2 + rr},${top} H${cx + bw / 2 - rr} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + rr} V${y(0)} Z`}
          style=${`fill:${STU}`}><title>${s.name} ${f1(v)}점 · 반 평균 ${f1(a)}</title></path>
        ${a != null ? svg`<line x1=${cx - bw / 2 - 6} x2=${cx + bw / 2 + 6} y1=${y(a)} y2=${y(a)} style=${`stroke:${AVG}`} stroke-width="2" stroke-linecap="round"><title>${s.name} 반 평균 ${f1(a)}</title></line>` : svg``}
        <text x=${cx} y=${Math.min(top, a != null ? y(a) : top) - 6} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${INK2}`}>${R9(v).toFixed(0)}</text>
        <text x=${cx} y=${H - 8} text-anchor="middle" font-size="11" style=${`fill:${INK2}`}>${s.name}</text>`;
    })}
  </svg>`;
}

/** 종이 리포트의 과목별 그림: 진단 성적표 · 모의고사 결과표와 같은 모양 — 과목마다 옅은 만점(100) 틀 안에 학생 · 반 평균 막대 */
export function frameBars(items: { name: string; v: number; avg: number | null }[]): TemplateResult {
  if (!items.length) return html`<div class="empty">과목 기록이 없습니다.</div>`;
  const W = 560, H = 210, top = 18, bot = 22, h = H - top - bot, base = top + h, band = W / items.length, bw = Math.min(34, band * 0.34), box = bw * 2 + 12;
  const n0 = (v: number) => R9(v).toFixed(0), sw = (c: string, t: string) => html`<span><i class=${c}></i>${t}</span>`;
  return html`<div class="rp-lg">${sw("me", "학생")}${sw("av", "반 평균")}${sw("full", "만점 100")}</div><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="과목별 종합 점수">
    ${items.map((s, i) => {
      const cx = band * i + band / 2, x0 = cx - box / 2;
      const bar = (v: number, k: number, c: string, who: string) => {
        const bh = (h * Math.max(0, Math.min(100, v))) / 100, x = x0 + 6 + bw * k, inside = bh > h - 16;
        return svg`<rect x=${x + 1} y=${base - bh} width=${bw - 2} height=${bh} rx=${Math.min(3, bh / 2)} style=${`fill:${c}`}><title>${s.name} ${who} ${f1(v)}</title></rect>
          <text x=${x + bw / 2} y=${inside ? base - bh + 14 : base - bh - 4} text-anchor="middle" font-size="11" font-weight="700" style=${`fill:${inside && !k ? "var(--p-on-main)" : "var(--p-ink)"}`}>${n0(v)}</text>`;
      };
      return svg`<rect x=${x0} y=${top} width=${box} height=${h} rx="4" style="fill:var(--p-full);stroke:var(--p-line)"></rect>${bar(s.v, 0, "var(--p-me)", "학생")}${s.avg == null ? nothing : bar(s.avg, 1, "var(--p-avg-grp)", "반 평균")}
        <line x1=${x0} x2=${x0 + box} y1=${base} y2=${base} style="stroke:var(--p-main)"></line>
        <text x=${cx} y=${H - 5} text-anchor="middle" font-size="12" font-weight="700" style="fill:var(--p-ink)">${s.name}</text>`;
    })}</svg>`;
}
