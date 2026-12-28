// 내신 › 성적 결과 화면의 그리기(글자·표·그래프). 숫자·글자는 모두 계산 파일(shared/core/naesin_calc)의 결과를 그대로 쓴다.
// 그래프는 차트 공용 부품(shared/ui/chart.ts, 화면_기준 4-8): 색 차례 --chart-1..6, 흑백에서도 선 모양·점 모양·조각 틈으로 구별, 축 값 표시.
// 이 파일은 CSS·그림 파일을 가져오지 않는다(원본 대조 시험이 브라우저 없이 불러 쓴다).
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { CHART_N, chartColor, chartDash, chartMark, chartSwatch, chartYAxis, donutSegs } from "../../../shared/ui/chart";
import { type Series, type StatsView, type TableLine } from "../../../shared/core/naesin_calc";
import { duo } from "../../../shared/ui/duo";
import { pc, type Stat } from "../../../shared/core/naesin_calc";
import { narrowIdx } from "../../../shared/ui/table";
import { scoreSummary } from "./summary";

/** 센터 평균 선: 마지막 색(회남색) + 긴 점선 + 빈 원 — 학생 선들과 모양으로도 갈린다 */
const CENTER_I = CHART_N - 1, CENTER_DASH = "6 4";
const tone = (t: string) => (t === "full" ? "nr-s100" : t === "p90" ? "nr-s90" : "");

/** 점수 범위 색(만점 · 90점대 · 80점대 · 70점대 · 70점 미만): 남색 한 계열, 점수가 높을수록 진하고 70점 미만만 옅은 회색 — 그래프 조각 · 표 왼쪽 띠 · 막대가 같은 색(총괄 msg_5a3b30ffffed) */
const BAND_C = ["var(--brand-deep)", "var(--brand)", "var(--info)", "var(--chart-3)", "var(--brand-line)"];
const bandColor = (i: number) => BAND_C[Math.min(i, BAND_C.length - 1)];

/** 원형 그래프(점수 범위 5구간 — 무늬 없음) · 가운데 응시 인원. 범위 · 인원은 아래 표(bandTable) */
export function donut(bands: [string, number][], n: number): TemplateResult {
  return html`<div class="nr-donut"><svg viewBox="0 0 42 42" width="190" height="190" role="img" aria-label=${`점수 범위 분포(응시 ${n}명): ${bands.map(([b, c]) => `${b} ${c}명`).join(", ")}`}>${donutSegs(bands.map(([, c]) => c), { color: bandColor })}</svg><div class="nr-donut-mid" aria-hidden="true"><span>응시</span><b>${n}명</b></div></div>`;
}

/** 꺾은선 그래프(여러 선). y 는 0~100 점수 눈금 */
/** fill = 카드 한 장 폭을 혼자 쓰는 그래프(학생별 추이): 넓은 화면(1400 이상)에서는 그림 폭을 넓혀 카드 폭을 채우고 높이는 그대로(총괄 판정 msg_3b47c89607e6) */
export function lines(labels: string[], sets: Series[], unit = "", fill = false): TemplateResult {
  const wide = fill && window.innerWidth >= 1400;
  const W = wide ? 1300 : 760, H = 270, L = 52, R = 40, T = 14, B = 28; // 왼쪽 · 오른쪽 여백: 눈금 · 회차 글(14.5px — result.css)이 잘리지 않게
  const vals = sets.flatMap((s) => s.data).filter((v): v is number => v !== null);
  const lo = Math.min(50, ...vals.map((v) => Math.floor(v / 10) * 10)), hi = 100, span = hi - lo || 1;
  const x = (j: number) => L + (labels.length <= 1 ? (W - L - R) / 2 : ((W - L - R) * j) / (labels.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / span);
  const ticks = Array.from({ length: Math.round(span / 10) + 1 }, (_, i) => lo + i * 10);
  let ci = 0;
  const idx = sets.map((s) => (s.center ? CENTER_I : ci++ % (CHART_N - 1))); // 학생 선은 1~5번 색, 6번은 센터 평균
  const dash = (k: number) => (sets[k].center ? CENTER_DASH : chartDash(idx[k]));
  const path = (d: (number | null)[]) => { let p = "", on = false; d.forEach((v, j) => { if (v === null) return; p += `${on ? "L" : "M"}${x(j).toFixed(1)} ${y(v).toFixed(1)} `; on = true; }); return p; };
  return html`<div class="nr-line"><svg viewBox="0 0 ${W} ${H}" width="100%" height=${wide ? H : nothing} preserveAspectRatio="xMidYMid meet" role="img" aria-label="추이 그래프">
      ${chartYAxis(ticks, y, L, W - R, (t) => `${t}${unit}`)}
      ${labels.map((l, j) => svg`<text x=${x(j)} y=${H - 8} text-anchor="middle" font-size="11" style="fill:var(--chart-text)">${l}</text>`)}
      ${sets.map((s, i) => svg`<path d=${path(s.data)} fill="none" style=${`stroke:${chartColor(idx[i])}`} stroke-width="2" stroke-dasharray=${dash(i) || "none"}/>
        ${s.data.map((v, j) => (v === null ? nothing : chartMark(s.center ? 4 : idx[i], x(j), y(v), 3, `${s.label} ${labels[j]}: ${v}${unit}`, chartColor(idx[i]))))}`)}
    </svg>
    <ul class="nr-legend">${sets.map((s, i) => html`<li>${chartSwatch({ i: s.center ? 4 : idx[i], kind: "line", color: chartColor(idx[i]), dash: dash(i) })}${s.label}</li>`)}</ul></div>`;
}

/** 통계(원본 rRenderStats): 요약 줄(성적 입력과 같은 부품 — summary.ts) · 두 구역 나란히 6+6(왼쪽 표 둘 — 학교·학년별 · 담당자별(관리만),
 *  오른쪽 점수 범위 — 그래프 + 범위 · 인원 · 비율 표). 표는 상자 폭 그대로, 머리 줄이 상자 제목 바로 아래(.cb.flush) — 항목 117 총괄 결정 msg_2f64bae6bc24 */
export function statsBody(v: StatsView, st: Stat, admin: boolean, redraw: () => void = () => {}, go: TemplateResult | typeof nothing = nothing): TemplateResult {
  // none = 줄이 없을 때 표 아래 글(담당자별 — 머리 줄만 남아 잘린 표처럼 보이던 것. 표 안 줄은 원본 대조라 그대로)
  const card = (title: string, body: TemplateResult, none: TemplateResult | typeof nothing = nothing) => html`<div class="card"><div class="ch"><h3>${title}</h3></div><div class="cb flush">${body}${none}</div></div>`;
  return html`
    ${scoreSummary(st)}
    ${duo([
      card("학교·학년별", table(["학교", "학년", "응시", "평균", "만점", "90점 이상"], v.bySchool, "기록이 없습니다", { keys: ["학교", "응시", "평균"], redraw })),
      ...(admin ? [card("담당자별", table(["담당자", "응시", "평균", "만점", "90점 이상"], v.byTeacher, "", { keys: ["담당자", "응시", "평균"], redraw }), v.byTeacher.length ? nothing : html`<div class="note nr-none">기록이 없습니다</div>`)] : []),
    ], html`<div class="card" data-chart-box><div class="ch"><h3>점수 범위 분포</h3></div>${st.n ? html`<div class="cb nr-donut-c">${donut(v.bands, st.n)}</div><div class="cb flush">${bandTable(v.bands, st.n)}</div>` : html`<div class="empty blank"><p>응시 인원이 없습니다</p>${go}</div>`}</div>`, "6+6")}`;
}

/** 점수 범위 표: 범위(칸 왼쪽 띠 = 그래프 조각과 같은 색, 무늬 없음) · 인원 · 비율(한 칸에 % 와 가로 막대 — 막대 이름에 같은 값, 총괄 결정 msg_d8f5e1eff423) */
function bandTable(bands: [string, number][], n: number): TemplateResult {
  return html`<div class="tbox"><table class="t wide nr-tbl nr-band"><thead><tr><th>범위</th><th>인원</th><th>비율</th></tr></thead>
    <tbody>${bands.map(([b, c], i) => html`<tr><td class="l c nr-sw" style=${`--sw:${bandColor(i)}`}>${b}</td><td class="c">${c}</td>
      <td class="c"><div class="nr-rate"><span>${pc(c, n)}</span><svg viewBox="0 0 160 8" width="160" height="8" preserveAspectRatio="none" role="img" aria-label=${`비율 ${pc(c, n)}`}><rect width="160" height="8" rx="4" style="fill:var(--line2)"></rect><rect width=${n ? Math.round((c / n) * 160) : 0} height="8" rx="4" style=${`fill:${bandColor(i)}`}></rect></svg></div></td></tr>`)}</tbody></table></div>`;
}

/** 표 하나(첫 칸 왼쪽 맞춤). 줄이 없으면 empty 글(빈 글이면 빈 표) */
export function table(head: string[], rows: string[][], empty: string, narrow?: { keys: string[]; redraw: () => void }): TemplateResult {
  // narrow = 좁은 화면(767 아래)에서 앞에 둘 칸(머리 글자) — 그리는 차례 자체를 바꿈(공용 표 table.ts 와 같은 규칙 · Tab 차례도 같게)
  const ix = narrow ? narrowIdx(head, narrow.keys, narrow.redraw) : head.map((_, i) => i);
  return html`<div class="tbox"><table class="t nr-tbl" ?data-narrow=${!!narrow}><thead><tr>${ix.map((i) => html`<th>${head[i]}</th>`)}</tr></thead>
    <tbody>${rows.length ? rows.map((r) => html`<tr>${ix.map((i) => html`<td class=${i ? "c" : "l"}>${r[i]}</td>`)}</tr>`) : empty ? html`<tr><td colspan=${head.length} class="note c">${empty}</td></tr>` : nothing}</tbody></table></div>`;
}

/** 학생 × 회차 표(원본 L2694~L2703). 이름을 누르면 개인 추이(학생 요약은 개인 추이 머리의 이름 — 이름 링크 하나, 틀 기준 msg_29167e16f833) */
export function studentTable(labels: string[], ls: TableLine[], pick: (key: string) => void): TemplateResult {
  return html`<div class="tbox"><table class="t nr-tbl nr-st"><thead><tr><th>이름</th><th>학년</th>${labels.map((l) => html`<th>${l}</th>`)}<th>추이</th><th>직전 대비</th></tr></thead>
    <tbody>${ls.map((p) => {
      return html`<tr><td class="l"><a class="stu-name" href="#" @click=${(e: Event) => { e.preventDefault(); pick(p.key); }}>${p.name}</a>${p.sub ? html` <span class="note">${p.sub}</span>` : nothing}</td><td class="c">${p.grade}</td>
        ${p.cells.map((c) => html`<td class="c ${tone(c.tone)}">${c.text}</td>`)}
        <td class="c">${p.spark ? html`<svg width="70" height="20" aria-hidden="true"><polyline fill="none" style="stroke:var(--chart-1)" stroke-width="1.6" points=${p.spark}/></svg>` : nothing}</td>
        <td class="c ${p.diff.dir > 0 ? "nr-up" : p.diff.dir < 0 ? "nr-dn" : ""}">${p.diff.text}</td></tr>`;
    })}</tbody></table></div>`;
}

/** 한 학생 회차표(원본 L2709~L2710) */
export function personTable(cells: string[][], tones: string[]): TemplateResult {
  const head = ["회차", "학년", "점수", "점수 범위", "같은 학교·학년 평균", "성취도", "등급", "상태", "담당자", "비고"];
  return html`<div class="tbox"><table class="t many nr-tbl"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${cells.map((r, i) => html`<tr>${r.map((c, j) => html`<td class="${j === 9 ? "l" : "c"} ${j === 2 ? tone(tones[i]) : ""}" data-wrap=${j === 9 ? "" : nothing}>${c}</td>`)}</tr>`)}</tbody></table></div>`;
}

