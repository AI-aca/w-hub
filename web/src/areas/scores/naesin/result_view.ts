// 내신 › 성적 결과 화면의 그리기(글자·표·그래프). 숫자·글자는 모두 계산 파일(shared/core/naesin_calc)의 결과를 그대로 쓴다.
// 그래프는 차트 공용 부품(shared/ui/chart.ts, 화면_기준 4-8): 색 차례 --chart-1..6, 흑백에서도 선 모양·점 모양·조각 틈으로 구별, 축 값 표시.
// 이 파일은 CSS·그림 파일을 가져오지 않는다(원본 대조 시험이 브라우저 없이 불러 쓴다).
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { CHART_N, chartColor, chartDash, chartMark, chartSwatch, chartYAxis, donutSegs } from "../../../shared/ui/chart";
import { type Series, type StatsView, type TableLine } from "../../../shared/core/naesin_calc";
import { kpiGrid } from "../../../shared/ui/kpi";
import { duo } from "../../../shared/ui/duo";

/** 센터 평균 선: 마지막 색(회남색) + 긴 점선 + 빈 원 — 학생 선들과 모양으로도 갈린다 */
const CENTER_I = CHART_N - 1, CENTER_DASH = "6 4";
const tone = (t: string) => (t === "full" ? "nr-s100" : t === "p90" ? "nr-s90" : "");

/** 원형 그래프(점수 범위 5구간) + 범례(구간 · 인원) */
export function donut(bands: [string, number][]): TemplateResult {
  return html`<div class="nr-donut"><svg viewBox="0 0 42 42" width="190" height="190" role="img" aria-label="점수 범위 분포">${donutSegs(bands.map(([, c]) => c))}</svg>
    <ul class="nr-legend">${bands.map(([b, c], i) => html`<li>${chartSwatch({ i, kind: "dot" })}${b} <b>${c}</b>명</li>`)}</ul></div>`;
}

/** 꺾은선 그래프(여러 선). y 는 0~100 점수 눈금 */
export function lines(labels: string[], sets: Series[], unit = ""): TemplateResult {
  const W = 760, H = 270, L = 40, R = 34, T = 14, B = 28;
  const vals = sets.flatMap((s) => s.data).filter((v): v is number => v !== null);
  const lo = Math.min(50, ...vals.map((v) => Math.floor(v / 10) * 10)), hi = 100, span = hi - lo || 1;
  const x = (j: number) => L + (labels.length <= 1 ? (W - L - R) / 2 : ((W - L - R) * j) / (labels.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / span);
  const ticks = Array.from({ length: Math.round(span / 10) + 1 }, (_, i) => lo + i * 10);
  let ci = 0;
  const idx = sets.map((s) => (s.center ? CENTER_I : ci++ % (CHART_N - 1))); // 학생 선은 1~5번 색, 6번은 센터 평균
  const dash = (k: number) => (sets[k].center ? CENTER_DASH : chartDash(idx[k]));
  const path = (d: (number | null)[]) => { let p = "", on = false; d.forEach((v, j) => { if (v === null) return; p += `${on ? "L" : "M"}${x(j).toFixed(1)} ${y(v).toFixed(1)} `; on = true; }); return p; };
  return html`<div class="nr-line"><svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="추이 그래프">
      ${chartYAxis(ticks, y, L, W - R, (t) => `${t}${unit}`)}
      ${labels.map((l, j) => svg`<text x=${x(j)} y=${H - 8} text-anchor="middle" font-size="11" style="fill:var(--chart-text)">${l}</text>`)}
      ${sets.map((s, i) => svg`<path d=${path(s.data)} fill="none" style=${`stroke:${chartColor(idx[i])}`} stroke-width="2" stroke-dasharray=${dash(i) || "none"}/>
        ${s.data.map((v, j) => (v === null ? nothing : chartMark(s.center ? 4 : idx[i], x(j), y(v), 3, `${s.label} ${labels[j]}: ${v}${unit}`, chartColor(idx[i]))))}`)}
    </svg>
    <ul class="nr-legend">${sets.map((s, i) => html`<li>${chartSwatch({ i: s.center ? 4 : idx[i], kind: "line", color: chartColor(idx[i]), dash: dash(i) })}${s.label}</li>`)}</ul></div>`;
}

/** 통계(원본 rRenderStats): 요약 5칸(공용 kpiGrid) · 두 구역 나란히 6+6(왼쪽 표 둘 — 학교·학년별 · 담당자별(관리만), 오른쪽 점수 범위 — 칸이 적은 표가 폭 전체로 벌어지지 않게, 항목 117. 오른쪽 상자가 왼쪽 높이로 늘면 그래프는 상자 가운데) */
export function statsBody(v: StatsView, _subject: string, _sub: string, admin: boolean): TemplateResult {
  const n = Number(v.kpi[0][0]);
  return html`
    ${kpiGrid(v.kpi.map(([b, s]) => ({ k: s, v: b })), 5)}
    ${duo([
      html`<div class="card"><div class="ch"><h3>학교·학년별</h3></div><div class="cb nr-scroll">${table(["학교", "학년", "응시", "평균", "만점", "90점 이상"], v.bySchool, "기록이 없습니다")}</div></div>`,
      ...(admin ? [html`<div class="card"><div class="ch"><h3>담당자별</h3></div><div class="cb nr-scroll">${table(["담당자", "응시", "평균", "만점", "90점 이상"], v.byTeacher, "")}</div></div>`] : []),
    ], html`<div class="card" data-chart-box><div class="ch"><h3>점수 범위 분포</h3></div><div class="cb">${n ? donut(v.bands) : html`<div class="note">응시 인원이 없습니다</div>`}</div></div>`, "6+6")}`;
}

/** 표 하나(첫 칸 왼쪽 맞춤). 줄이 없으면 empty 글(빈 글이면 빈 표) */
export function table(head: string[], rows: string[][], empty: string): TemplateResult {
  return html`<div class="tbox"><table class="t nr-tbl"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.length ? rows.map((r) => html`<tr>${r.map((c, i) => html`<td class=${i ? "c" : "l"}>${c}</td>`)}</tr>`) : empty ? html`<tr><td colspan=${head.length} class="note c">${empty}</td></tr>` : nothing}</tbody></table></div>`;
}

/** 학생 × 회차 표(원본 L2694~L2703). 이름을 누르면 개인 추이, 옆 ↗ 로 학생 요약 옆 창 */
export function studentTable(labels: string[], ls: TableLine[], pick: (key: string) => void, stuHref?: (key: string) => string): TemplateResult {
  return html`<div class="tbox"><table class="t nr-tbl nr-st"><thead><tr><th>이름</th><th>학년</th>${labels.map((l) => html`<th>${l}</th>`)}<th>추이</th><th>직전 대비</th></tr></thead>
    <tbody>${ls.map((p) => {
      const u = stuHref?.(p.key) ?? "";
      return html`<tr><td class="l"><a href="#" @click=${(e: Event) => { e.preventDefault(); pick(p.key); }}>${p.name}</a>${u ? html` <a class="stu-go" data-name=${p.name} href=${u} data-sheet title=${`${p.name} 학생 요약`} aria-label=${`${p.name} 학생 요약`}>↗</a>` : nothing}</td><td class="c">${p.grade}</td>
        ${p.cells.map((c) => html`<td class="c ${tone(c.tone)}">${c.text}</td>`)}
        <td class="c">${p.spark ? html`<svg width="70" height="20" aria-hidden="true"><polyline fill="none" style="stroke:var(--chart-1)" stroke-width="1.6" points=${p.spark}/></svg>` : nothing}</td>
        <td class="c ${p.diff.dir > 0 ? "nr-up" : p.diff.dir < 0 ? "nr-dn" : ""}">${p.diff.text}</td></tr>`;
    })}</tbody></table></div>`;
}

/** 한 학생 회차표(원본 L2709~L2710) */
export function personTable(cells: string[][], tones: string[]): TemplateResult {
  const head = ["회차", "학년", "점수", "점수 범위", "같은 학교·학년 평균", "성취도", "등급", "상태", "담당자", "비고"];
  return html`<div class="tbox"><table class="t nr-tbl"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${cells.map((r, i) => html`<tr>${r.map((c, j) => html`<td class="${j === 9 ? "l" : "c"} ${j === 2 ? tone(tones[i]) : ""}" data-wrap=${j === 9 ? "" : nothing}>${c}</td>`)}</tr>`)}</tbody></table></div>`;
}

