// 내신 › 성적 결과 화면의 그리기(글자·표·그래프). 숫자·글자는 모두 계산 파일(shared/core/naesin_calc)의 결과를 그대로 쓴다 —
// 여기서 새로 계산하지 않는다. 그래프는 SVG(외부 그래프 도구 없이, 4-C 와 같음). 원본(Chart.js)의 값·선 이름·색 순서를 따른다.
// 색: ↑·↓ 와 점수 칸 색은 그 표 칸(td)에만 'nr-' 로 시작하는 이름으로 건다 — 원본은 짧은 공용 이름(.up/.dn)이 원형 그래프 상자와 겹쳐
//     범례 글자가 물들었다(문서 59 2-8). 그래프 범례 글자는 기본 글자색.
// 이 파일은 CSS·그림 파일을 가져오지 않는다(원본 대조 시험이 브라우저 없이 불러 쓴다). 모양은 result.css.
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { type HonorGroup, type HonorText, type Series, type StatsView, type TableLine } from "../../../shared/core/naesin_calc";

/** 원본 그래프 색(RC L2604)과 점수 범위 원형 그래프 색(L2632) */
export const RC = ["#8b7cff", "#45d4c8", "#f472b6", "#60a5fa", "#e6c27a", "#a3e635", "#fb923c", "#c084fc", "#2dd4bf", "#f87171"];
const BAND_C = ["#f472b6", "#8b7cff", "#45d4c8", "#60a5fa", "#8b93a8"];
/** 센터 전체 점선: 원본은 어두운 배경의 밝은 회색(#e2e8f0) — W-HUB 는 흰 배경이라 진한 회색(같은 점선) */
const CENTER_C = "#475569";
const tone = (t: string) => (t === "full" ? "nr-s100" : t === "p90" ? "nr-s90" : "");

/** 원형 그래프(점수 범위 5구간) + 범례(구간 · 인원). 원본 Chart.js 도넛은 마우스를 올려야 인원이 보여 범례에 인원을 같이 적는다 */
export function donut(bands: [string, number][]): TemplateResult {
  const tot = bands.reduce((a, [, c]) => a + c, 0) || 1, C = 2 * Math.PI * 15.5;
  let off = 0;
  const segs = bands.map(([, c], i) => { const len = (c / tot) * C; const s = svg`<circle r="15.5" cx="21" cy="21" fill="none" stroke=${BAND_C[i]} stroke-width="7" stroke-dasharray=${`${len.toFixed(2)} ${(C - len).toFixed(2)}`} stroke-dashoffset=${(-off).toFixed(2)} transform="rotate(-90 21 21)"/>`; off += len; return s; });
  return html`<div class="nr-donut"><svg viewBox="0 0 42 42" width="190" height="190" role="img" aria-label="점수 범위 분포">${segs}</svg>
    <ul class="nr-legend">${bands.map(([b, c], i) => html`<li><i style=${`background:${BAND_C[i]}`}></i>${b} <b>${c}</b>명</li>`)}</ul></div>`;
}

/** 꺾은선 그래프(여러 선). y 는 0~100 점수 눈금 — 원본처럼 50~100 을 기본으로 보이고 더 낮은 값이 있으면 10 단위로 내려감(suggestedMin L2646) */
export function lines(labels: string[], sets: Series[], unit = ""): TemplateResult {
  const W = 760, H = 270, L = 40, R = 34, T = 14, B = 28; // R: 마지막 회차 이름(예: 26-1 중간)이 잘리지 않게
  const vals = sets.flatMap((s) => s.data).filter((v): v is number => v !== null);
  const lo = Math.min(50, ...vals.map((v) => Math.floor(v / 10) * 10)), hi = 100, span = hi - lo || 1;
  const x = (j: number) => L + (labels.length <= 1 ? (W - L - R) / 2 : ((W - L - R) * j) / (labels.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / span);
  const ticks = Array.from({ length: Math.round(span / 10) + 1 }, (_, i) => lo + i * 10);
  let ci = 0;
  const col = sets.map((s) => (s.center ? CENTER_C : RC[ci++ % RC.length]));
  const path = (d: (number | null)[]) => { let p = "", on = false; d.forEach((v, j) => { if (v === null) return; p += `${on ? "L" : "M"}${x(j).toFixed(1)} ${y(v).toFixed(1)} `; on = true; }); return p; }; // 빈 회차는 건너 이음(원본 spanGaps)
  return html`<div class="nr-line"><svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="추이 그래프">
      ${ticks.map((t) => svg`<line x1=${L} x2=${W - R} y1=${y(t)} y2=${y(t)} stroke="#eef0f3"/><text x=${L - 6} y=${y(t) + 4} text-anchor="end" font-size="11" fill="#8a919c">${t}${unit}</text>`)}
      ${labels.map((l, j) => svg`<text x=${x(j)} y=${H - 8} text-anchor="middle" font-size="11" fill="#4b5563">${l}</text>`)}
      ${sets.map((s, i) => svg`<path d=${path(s.data)} fill="none" stroke=${col[i]} stroke-width="2" stroke-dasharray=${s.center ? "6 4" : "none"}/>
        ${s.data.map((v, j) => (v === null ? nothing : svg`<circle cx=${x(j)} cy=${y(v)} r="3" fill=${col[i]}><title>${s.label} ${labels[j]}: ${v}${unit}</title></circle>`))}`)}
    </svg>
    <ul class="nr-legend">${sets.map((s, i) => html`<li><i class=${s.center ? "dash" : ""} style=${`background:${col[i]}`}></i>${s.label}</li>`)}</ul></div>`;
}

/** 통계(원본 rRenderStats): 머리 · 요약 5칸 · 점수 범위 · 학교·학년별 · 담당자별(관리만) */
export function statsBody(v: StatsView, subject: string, sub: string, admin: boolean): TemplateResult {
  const n = Number(v.kpi[0][0]);
  return html`<div class="nr-ptitle"><h2>${subject} 성적 통계</h2><span class="note">${sub}</span></div>
    <div class="kpis k5">${v.kpi.map(([b, s]) => html`<div class="kpi"><div class="v">${b}</div><div class="k">${s}</div></div>`)}</div>
    <div class="nr-grid2">
      <div class="card"><div class="ch"><h3>점수 범위 분포</h3></div><div class="cb">${n ? donut(v.bands) : html`<div class="note">응시 인원이 없습니다</div>`}</div></div>
      <div class="card"><div class="ch"><h3>학교·학년별</h3></div><div class="cb nr-scroll">${table(["학교", "학년", "응시", "평균", "만점", "90점 이상"], v.bySchool, "기록이 없습니다")}</div></div>
    </div>
    ${admin ? html`<div class="card nr-mt"><div class="ch"><h3>담당자별</h3><span class="note">관리 권한만 보임</span></div><div class="cb">${table(["담당자", "응시", "평균", "만점", "90점 이상"], v.byTeacher, "")}</div></div>` : nothing}`;
}

/** 표 하나(첫 칸 왼쪽 맞춤). 줄이 없으면 empty 글(빈 글이면 빈 표) */
export function table(head: string[], rows: string[][], empty: string): TemplateResult {
  return html`<div class="tbox"><table class="t nr-tbl"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.length ? rows.map((r) => html`<tr>${r.map((c, i) => html`<td class=${i ? "c" : "l"}>${c}</td>`)}</tr>`) : empty ? html`<tr><td colspan=${head.length} class="note c">${empty}</td></tr>` : nothing}</tbody></table></div>`;
}

/** 학생 × 회차 표(원본 L2694~L2703). 이름을 누르면 개인 추이 */
export function studentTable(labels: string[], ls: TableLine[], pick: (key: string) => void): TemplateResult {
  return html`<div class="tbox"><table class="t nr-tbl nr-st"><thead><tr><th>이름</th><th>학년</th>${labels.map((l) => html`<th>${l}</th>`)}<th>추이</th><th>직전 대비</th></tr></thead>
    <tbody>${ls.map((p) => html`<tr><td class="l"><a href="#" @click=${(e: Event) => { e.preventDefault(); pick(p.key); }}>${p.name}</a></td><td class="c">${p.grade}</td>
      ${p.cells.map((c) => html`<td class="c ${tone(c.tone)}">${c.text}</td>`)}
      <td class="c">${p.spark ? html`<svg width="70" height="20" aria-hidden="true"><polyline fill="none" stroke="#8b7cff" stroke-width="1.6" points=${p.spark}/></svg>` : nothing}</td>
      <td class="c ${p.diff.dir > 0 ? "nr-up" : p.diff.dir < 0 ? "nr-dn" : ""}">${p.diff.text}</td></tr>`)}</tbody></table></div>`;
}

/** 한 학생 회차표(원본 L2709~L2710) */
export function personTable(cells: string[][], tones: string[]): TemplateResult {
  const head = ["회차", "학년", "점수", "점수 범위", "같은 학교·학년 평균", "성취도", "등급", "상태", "담당자", "비고"];
  return html`<div class="tbox"><table class="t nr-tbl"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${cells.map((r, i) => html`<tr>${r.map((c, j) => html`<td class="${j === 9 ? "l" : "c"} ${j === 2 ? tone(tones[i]) : ""}">${c}</td>`)}</tr>`)}</tbody></table></div>`;
}

/** 명예의 전당 그림(원본 rHonorHtml 과 같은 구조·문구). wreath = 장식 그림 주소(data:), theme = light|dark */
/** page = 여러 쪽으로 나눠 저장할 때만 '1/3' (검수 L-2, 원본에는 없음) */
export function honorPaper(theme: string, t: HonorText, nm: string, groups: number, cols: [HonorGroup, [string, string, string][]][][], wreath: string, page = ""): TemplateResult {
  return html`<div class="hof ${theme}">
    <div class="t1">${t.t1}</div>
    <div class="wreath"><img src=${wreath} alt=""><div><div class="t2"><span class="a">${t.t2a}</span>${t.t2b}</div></div></div>
    <div class="ribbon"><span class="ln"></span><span class="bd">${t.t3}</span><span class="ln"></span></div>
    <div class="cols ${groups === 1 ? "one" : ""}">${cols.map((c) => html`<div>${c.map(([k, v]) => html`<div class="grp"><div class="gh">${k}</div>${v.map(([s, n, sc]) => html`<div class="gr"><span class=${[...s].length > 12 ? "s2" : ""}>${s}</span><span>${n}</span><span>${sc}</span></div>`)}</div>`)}</div>`)}</div>
    <div class="foot"><span>${nm}${page ? ` · ${page}` : ""}</span></div>
  </div>`;
}
