// 분석(문항) 리포트 · 출제 통계 그리기: 화면(.rs) 과 종이(rp-*). [보기·인쇄] · [이미지로 저장] · [PDF로 저장]은 모두 이 종이 하나를 쓴다(paper_export.ts 가 장으로 나눔).
// 숫자 · 글자는 모두 계산 파일(shared/core/paper_calc)의 결과를 그대로 쓴다. 구역 이름 · 원형 그래프 · 색 · %는 화면과 종이가 같은 함수(donutT)로 그려 갈라지지 않는다(원장님 12-29).
// 원본과 견줌: tests/e2e/paper_compare.spec.ts(숫자 · 글자는 차이 0, 일부러 다르게 한 것은 대조표 53 의 18-3). 이 파일은 CSS 를 가져오지 않는다.
import { html, nothing, svg, type TemplateResult } from "lit-html";
import { cleanUnit, colW, diffRank, FIELD_LABEL, type Panel, publicContent, type Question, type ReportView, type StatsResult, type StatsView } from "../../shared/core/paper_calc";
import { josa } from "../../shared/core/josa";
import { noPicText } from "../../shared/core/nopic";

/** 원형 그래프 조각 색(결과지 색 한 벌, print.css — 남색 · 녹색에 연노랑). 난이도(변형 유무)는 단계 색 --s0..4 로 표의 알약과 같은 색 */
const SLICE = ["navy-3", "green-3", "yellow-3", "navy-5", "green-2", "yellow-2", "navy-2", "green-1", "navy-4"];
const sliceColor = (k: string, i: number): string => `var(--p-${k === "그 외" ? "gray-3" : SLICE[i % SLICE.length]})`;
/** 적지 않은 문항이 있을 때만 그래프 아래 한 줄: %는 적은 문항만으로 나눈 값(대조표 53 의 18-3) */
const baseLine = (p: Panel, total: number) => {
  const n = p.entries.reduce((t, e) => t + e[1], 0);
  return n && n < total ? html`<p class="rp-base">${josa(p.label.replace(/ (분포|구성)$/, ""), "을")} 적은 ${n}문항 기준(전체 ${total}문항)</p>` : nothing;
};

/** 단원을 보이는 이름: 학년 머리 [중2] 와 (22개정) 을 뗀다(원본 cleanUnit). 줄이면 다른 단원과 이름이 같아지는 것만 저장된 이름 그대로 — 같은 이름이 나란히 나오면 가를 수 없다(할 일 27번).
 *  all = 그 그림 · 표에 나오는 단원 전부. 저장된 값 · 고르기 칸 · 셈은 그대로 */
export function unitNames(all: string[]): (k: string) => string {
  const by = new Map<string, number>();
  for (const k of new Set(all)) by.set(cleanUnit(k), (by.get(cleanUnit(k)) ?? 0) + 1);
  return (k) => (by.get(cleanUnit(k))! > 1 ? k : cleanUnit(k));
}
const nameIn = (p: Panel): (k: string) => string => (p.clean ? unitNames([...p.entries, ...p.rest].map(([k]) => k)) : (k) => k);

/** 비율 그림 한 개(rpDonut L1553): 제목 + 원형 그래프 + 목록(이름 · 개수 · %) */
export function donutT(p: Panel, dOrder: string[], total: number): TemplateResult {
  const color = (k: string, i: number) => (p.diff ? `var(--s${diffRank(k, dOrder)})` : sliceColor(k, i));
  const tot = p.entries.reduce((t, e) => t + e[1], 0), C = 2 * Math.PI * 15.5, name = nameIn(p);
  let off = 0;
  const segs = p.entries.map(([k, c], i) => {
    const len = c / (tot || 1) * C;
    const s = svg`<circle r="15.5" cx="21" cy="21" fill="none" style=${`stroke:${color(k, i)}`} stroke-width="6" stroke-dasharray=${`${len.toFixed(2)} ${(C - len).toFixed(2)}`} stroke-dashoffset=${(-off).toFixed(2)}/>`;
    off += len; return s;
  });
  return html`<h4 class="rp-sec">${p.label}</h4><div class="dn"><svg viewBox="0 0 42 42"><g transform="rotate(-90 21 21)"><circle r="15.5" cx="21" cy="21" fill="none" style="stroke:var(--ring)" stroke-width="6"/>${segs}</g><text x="21" y="21.2" text-anchor="middle" dominant-baseline="middle">${tot}</text></svg>
    <div class="lg">${p.entries.length ? p.entries.map(([k, c], i) => html`<span><i style=${`background:${color(k, i)}`}></i><em>${name(k)}</em><b>${c}</b><small>${Math.round(c * 100 / (tot || 1))}%</small></span>`)
      : html`<span style="color:var(--mute)">기록 없음</span>`}</div></div>${baseLine(p, total)}`;
}

/** '그 외'로 묶인 항목 전부(이름 · 문항 수 · % — 원형 그래프와 같은 수로 나눔). 화면 · 종이 · 저장 그림이 같은 부품. 종이는 줄(.rl, 세 항목씩) 사이에서 장을 나눈다 */
const REST_COLS = 3;
export const restLines = (ps: Panel[]): number => ps.reduce((t, p) => t + Math.ceil(p.rest.length / REST_COLS), 0);
export function restT(ps: Panel[], [from, to]: [number, number] = [0, restLines(ps)]): TemplateResult {
  let at = 0;
  return html`${ps.map((p) => {
    const tot = p.entries.reduce((t, e) => t + e[1], 0), name = nameIn(p), start = at, lines: Panel["rest"][] = [];
    for (let i = 0; i < p.rest.length; i += REST_COLS) { if (at >= from && at < to) lines.push(p.rest.slice(i, i + REST_COLS)); at++; }
    return lines.length ? html`<section class="rp-rest"><h5>${p.label} — 그 외 ${p.rest.length}개${start < from ? " (이어짐)" : ""}</h5><div class="rr">${lines.map((l) => html`<div class="rl">${l.map(([k, c]) => html`<span><em>${name(k)}</em><b>${c}</b><small>${Math.round(c * 100 / (tot || 1))}%</small></span>`)}</div>`)}</div></section>` : nothing;
  })}`;
}

const dPill = (v: string, d: string[]) => (v ? html`<span class=${`pill d${diffRank(v, d)}`}>${v}</span>` : nothing);
const fPill = (q: Question) => (q.form ? html`<span class="pill f">${q.form}</span>` : nothing);
const gPill = (q: Question) => (q.qtype ? html`<span class="pill g">${q.qtype}</span>` : nothing);
/** 종이의 번호 칸: 숫자 번호는 원본 그대로 30px, 넉 자가 넘는 번호('서답형 1')가 있으면 한 줄에 들어갈 만큼 넓힌다(일부러 다름 — 원본은 옆 칸으로 넘침) */
const noW = (qs: Question[]) => qs.reduce((m, q) => (q.no.length > 3 ? Math.max(m, Math.min(96, Math.ceil([...q.no].reduce((n, ch) => n + (/[가-힣]/.test(ch) ? 10 : 6.5), 14)))) : m), 30);
const col = (w: number) => html`<col style=${`width:${w}px`}>`;

/** 리포트 머리 글자(시험 이름) */
export interface PaperHead { school: string; grade: number; sem: number; period: string; year: number; subject: string; center: string; comment: string; author: string }

/** 종이 한 장에 담을 몫(paper_export.ts 가 높이를 재어 나눔): 첫 장인지 · '그 외' 줄 · 문항 줄 [부터, 앞까지] · 총평 글(more = 앞 장에서 이어짐) */
export interface PaperPart { first: boolean; rest: [number, number]; rows: [number, number]; comment: string; more: boolean }
export const wholePart = (qs: Question[], comment: string): PaperPart => ({ first: true, rest: [0, Infinity], rows: [0, qs.length], comment: noPicText(comment).trim(), more: false });

/** 종이용 리포트(원본 S.rpExport L1721): 시험 이름 · 요약 4칸 · 원형 그래프 3 · 문항 표 · 총평. 머리(로고 · 기관) · 꼬리는 공용 종이(paperSheet)가 그린다 */
export function reportPaper(v: ReportView, qs: Question[], h: PaperHead, part: PaperPart = wholePart(qs, h.comment)): TemplateResult {
  const dk = v.dkey, d = v.dOrder, [a, b] = part.rows, list = qs.slice(a, b), unit = unitNames(qs.map((q) => q.unit));
  const rows = !v.eng
    ? html`<colgroup>${col(noW(qs))}${col(colW(qs, dk, "난이도", 9, 30, 40, 110))}${col(colW(qs, "form", "형태", 9, 30, 40, 100))}${col(colW(qs, "qtype", "유형", 9, 30, 44, 120))}${col(150)}<col></colgroup>
      <thead><tr><th class="no">번호</th><th>난이도</th><th>형태</th><th>유형</th><th>단원</th><th>세부 내용</th></tr></thead><tbody>${list.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw">${gPill(q)}</td><td class="u">${unit(q.unit)}</td><td>${publicContent(q.content)}</td></tr>`)}</tbody>`
    : html`<colgroup>${col(noW(qs))}${col(colW(qs, dk, FIELD_LABEL[dk], 9, 30, 40, 130))}${col(colW(qs, "form", "형태", 9, 30, 40, 100))}${col(colW(qs, "source", "출처", 9.5, 14, 36, 130))}${col(colW(qs, "qtype", "유형", 9.5, 14, 36, 140))}<col></colgroup>
      <thead><tr><th class="no">번호</th><th>${FIELD_LABEL[dk]}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>${list.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw u">${q.source}</td><td class="nw">${q.qtype}</td><td>${publicContent(q.content)}</td></tr>`)}</tbody>`;
  return html`${part.first ? html`
    <div class="rp-head"><div class="rp-title">${h.school} ${h.grade}학년 ${h.sem}학기 ${h.period}고사 분석 <small>(${h.year}학년도)</small></div>
      <div class="rp-tags"><span class="on">${h.subject}</span>${v.curTxt ? html`<span>${v.curTxt}</span>` : nothing}</div></div>
    <div class="rp-kpis">
      <div class="rp-kpi"><b>${v.n}<em>문항</em></b><span>총 문항 수</span></div>
      <div class="rp-kpi"><b class="txt">${v.formTxt}</b><span>문항 형태</span></div>
      <div class="rp-kpi"><b>${v.pct}<em>%</em></b><span>${v.hardLabel} (${v.hard}문항)</span></div>
      <div class="rp-kpi"><b>${v.kinds}<em>개</em></b><span>${v.kindsLabel}</span></div></div>
    <div class="rp-panels">${v.panels.map((p) => html`<div class="rp-panel">${donutT(p, d, v.n)}</div>`)}</div>` : nothing}
    ${restT(v.panels, part.rest)}
    ${b > a ? html`<div class="rp-body"><h4 class="rp-sec">문항별 분석${a ? " (이어짐)" : ""}</h4><div class="tbox"><table class="rp-q">${rows}</table></div></div>` : nothing}
    ${part.comment ? html`<div class="rp-comment"><h4 class="rp-sec">총평${part.more ? " (이어짐)" : ""}</h4><p>${part.comment}</p></div>` : nothing}`;
}

/** 화면용 리포트(원본 renderReport 의 화면 카드 L1699): 왼쪽 요약·도넛·총평 / 오른쪽 문항 표 */
// 일부러 다름(총괄 msg_14fc9f317c60, 대조표 53 문서): 화면 표의 짧은 열만 최소 폭을 넓힘 — 번호 52 → 72px, 난이도·형태·유형 최소 104px(영어 출처 96px). 세부 내용 열이 남는 폭을 다 가져가 짧은 칸이 왼쪽에 몰려 보이던 것. 종이(reportPaper)는 원본 그대로
// blank = 문항이 없을 때 원본의 한 줄 상자 대신 그릴 것(화면은 report.ts 가 넘김 — 갈 곳이 있는 상자). 안 넘기면 원본 그대로(대조 시험)
export function reportScreen(v: ReportView, qs: Question[], h: PaperHead, blank?: TemplateResult): TemplateResult {
  const dk = v.dkey, d = v.dOrder, comment = noPicText(h.comment).trim(), unit = unitNames(qs.map((q) => q.unit));
  const c = (q: Question) => html`<td class="c">${publicContent(q.content) || html`<span class="empty-c">-</span>`}</td>`;
  const srows = !v.eng
    ? html`<colgroup>${col(72)}${col(colW(qs, dk, "난이도", 12.5, 46, 104, 190))}${col(colW(qs, "form", "형태", 12.5, 46, 104, 160))}${col(colW(qs, "qtype", "유형", 12.5, 46, 104, 190))}${col(200)}<col></colgroup><thead><tr><th class="no">번호</th><th>난이도</th><th>형태</th><th>유형</th><th>단원</th><th>세부 내용</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw">${gPill(q)}</td><td class="u">${unit(q.unit)}</td>${c(q)}</tr>`)}</tbody>`
    : html`<colgroup>${col(72)}${col(colW(qs, dk, FIELD_LABEL[dk], 12.5, 46, 104, 200))}${col(colW(qs, "form", "형태", 12.5, 46, 104, 160))}${col(colW(qs, "source", "출처", 13.5, 26, 96, 180))}${col(colW(qs, "qtype", "유형", 13.5, 26, 104, 200))}<col></colgroup><thead><tr><th class="no">번호</th><th>${FIELD_LABEL[dk]}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw s">${q.source}</td><td class="nw">${q.qtype}</td>${c(q)}</tr>`)}</tbody>`;
  return html`<div class="rs">
    <div class="rs-head">
      <h2>${h.school} ${h.grade}학년 ${h.sem}학기 ${h.period}고사<small>${h.year}학년도</small></h2>
      <div class="rs-meta"><span class="tag on">${h.subject}</span>${v.curTxt ? html`<span class="tag">${v.curTxt}</span>` : nothing}<span class="muted" style="font-size:var(--fs-s)">${h.center}</span></div>
    </div>
    ${v.n ? html`<div class="rs-grid">
      <aside class="rs-left">
        <div class="rs-card rs-sum">
          <div class="big"><b>${v.n}<em>문항</em></b><span>총 문항 수</span></div>
          <dl><div><dt>문항 형태</dt><dd>${v.formTxt.split(" · ").map((x, i, a) => html`${i ? " " : ""}<span>${x}${i < a.length - 1 ? " ·" : ""}</span>`)}</dd></div>
            <div><dt>${v.hardLabel}</dt><dd>${v.pct}% <small>(${v.hard}문항)</small></dd></div>
            <div><dt>${v.kindsLabel}</dt><dd>${v.kinds}개</dd></div></dl>
        </div>
        <div class="rs-card rs-charts">${v.panels.map((p) => html`<div class="rs-ch">${donutT(p, d, v.n)}${restT([p])}</div>`)}</div>
        ${comment ? html`<div class="rs-card rs-comment"><h3>총평</h3><p>${comment}</p>${h.author ? html`<div class="by">작성 ${h.author}</div>` : nothing}</div>` : nothing}
      </aside>
      <section class="rs-right">
        <div class="rs-card"><h3>문항별 분석 <small>${v.n}문항</small></h3><div class="rs-qwrap tbox"><table class="rs-q">${srows}</table></div></div>
      </section>
    </div>` : blank ?? html`<div class="rs-card">이 시험은 아직 입력된 문항이 없습니다.</div>`}
  </div>`;
}

/** 출제 통계의 요약 네 칸(화면 · 종이 같은 이름 · 차례) */
export const statsKpis = (sv: StatsView, r: StatsResult): [string, string, string][] => [
  ["분석한 시험 수", String(r.exams), "회"], ["총 문항 수", String(r.total), "문항"], [`${sv.hardLabel} (${sv.hardN}문항)`, String(sv.pct), "%"], [sv.kindsLabel, String(sv.kinds), "개"]];
/** 출제 통계의 원형 그래프 네 칸(화면 · 종이 같은 이름 · 차례 · 색) */
export const statsPanels = (sv: StatsView, r: StatsResult): TemplateResult => html`<div class="rp-panels two">${sv.panels.map((p) => html`<div class="rp-panel">${donutT(p, sv.dOrder, r.total)}</div>`)}</div>`;

/** 종이용 출제 통계(원본 statsImageHtml L1803). '그 외' 목록이 길면 다음 장으로 이어진다 */
export const statsPaper = (sv: StatsView, r: StatsResult, year: number, subject: string, part: PaperPart = wholePart([], "")): TemplateResult => html`${part.first ? html`
    <div class="rp-head"><div class="rp-title">${sv.title} <small>(${year}학년도)</small></div>
      <div class="rp-tags"><span class="on">${subject}</span><span>시험 ${r.exams}회분 분석</span></div></div>
    <div class="rp-kpis">${statsKpis(sv, r).map(([k, n, u]) => html`<div class="rp-kpi"><b>${n}<em>${u}</em></b><span>${k}</span></div>`)}</div>
    ${statsPanels(sv, r)}` : nothing}
    ${restT(sv.panels, part.rest)}`;
