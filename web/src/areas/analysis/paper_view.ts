// 분석(문항) 리포트·출제 통계 그리기: 화면용(.rs, 원본 renderReport 의 화면 카드) · 저장 그림용(rp-*, 원본 S.rpExport·statsImageHtml).
// 숫자·글자는 모두 계산 파일(shared/core/paper_calc)의 결과를 그대로 쓴다 — 여기서 새로 계산하지 않는다. 태그·class·글자는 원본과 같게 두어
// tests/e2e/paper_compare.spec.ts 가 원본 줄(tests/server 의 떼어 온 원본 파일)과 무작위 자료로 비교한다.
// 원형 그래프 범례 글자는 기본 글자색(문서 59 2-8: 원본은 범례 상자 이름 'dn' 이 ↓ 색 규칙과 겹쳐 연분홍으로 물들었음). 이 파일은 CSS 를 가져오지 않는다.
import { html, nothing, svg, type TemplateResult } from "lit-html";
import {
  colW, diffRank, FIELD_LABEL, palColor, type Panel, type Question, type ReportView, type StatsResult,
} from "../../shared/core/paper_calc";
import { fix1, pct1 } from "../../shared/core/round1";

/** 비율 그림 한 개(rpDonut L1553): 제목 + 원형 그래프 + 범례(이름·개수·%). 저장 그림은 원형 그래프, 종이와 화면은 같은 범례 줄을 가로 막대로(--w = 몫, --bar = 난이도 단계 색 — analysis.css) */
export function donutT(p: Panel, dOrder: string[]): TemplateResult {
  const color = (k: string, i: number) => (p.diff ? `var(--s${diffRank(k, dOrder)})` : palColor(k, i));
  const name = (k: string) => k; // 단원은 출제 통계와 같은 꼴 그대로("[중2] 수와 식 (22개정)" — 같은 이름이 학년·교육과정마다 있어 줄이지 않음, 걷기 (다) 총괄 판단)
  const tot = p.entries.reduce((t, e) => t + e[1], 0), C = 2 * Math.PI * 15.5;
  let off = 0;
  const segs = p.entries.map(([k, c], i) => {
    const len = c / (tot || 1) * C;
    const s = svg`<circle r="15.5" cx="21" cy="21" fill="none" style=${`stroke:${color(k, i)}`} stroke-width="6" stroke-dasharray=${`${len.toFixed(2)} ${(C - len).toFixed(2)}`} stroke-dashoffset=${(-off).toFixed(2)}/>`;
    off += len; return s;
  });
  return html`<h4 class="rp-sec">${p.label}</h4><div class="dn"><svg viewBox="0 0 42 42"><g transform="rotate(-90 21 21)"><circle r="15.5" cx="21" cy="21" fill="none" style="stroke:var(--ring)" stroke-width="6"/>${segs}</g><text x="21" y="21.2" text-anchor="middle" dominant-baseline="middle">${tot}</text></svg>
    <div class="lg">${p.entries.length ? p.entries.map(([k, c], i) => html`<span style=${`--w:${(c * 100 / (tot || 1)).toFixed(1)}%${p.diff ? `;--bar:${color(k, i)}` : ""}`}><i style=${`background:${color(k, i)}`}></i><em>${name(k)}</em><b>${c}</b><small>${Math.round(c * 100 / (tot || 1))}%</small></span>`)
      : html`<span style="color:var(--mute)">기록 없음</span>`}</div></div>`;
}

const dPill = (v: string, d: string[]) => (v ? html`<span class=${`pill d${diffRank(v, d)}`}>${v}</span>` : nothing);
const fPill = (q: Question) => (q.form ? html`<span class="pill f">${q.form}</span>` : nothing);
const gPill = (q: Question) => (q.qtype ? html`<span class="pill g">${q.qtype}</span>` : nothing);
/** 저장 그림·종이의 번호 칸: 숫자 번호는 원본 그대로 30px, 넉 자가 넘는 번호('서답형 1')가 있으면 한 줄에 들어갈 만큼 넓힌다(일부러 다름 — 원본은 옆 칸으로 넘침) */
const noW = (qs: Question[]) => qs.reduce((m, q) => (q.no.length > 3 ? Math.max(m, Math.min(96, Math.ceil([...q.no].reduce((n, ch) => n + (/[가-힣]/.test(ch) ? 10 : 6.5), 14)))) : m), 30);
const col = (w: number) => html`<col style=${`width:${w}px`}>`;

/** 리포트 머리 글자(시험 이름) */
export interface PaperHead { school: string; grade: number; sem: number; period: string; year: number; subject: string; center: string; comment: string; author: string }

/** 저장 그림용 리포트(원본 S.rpExport L1721): 머리·요약 4칸·도넛 3·문항 표·총평·바닥 */
export function reportExport(v: ReportView, qs: Question[], h: PaperHead): TemplateResult {
  const dk = v.dkey, d = v.dOrder, comment = h.comment.trim();
  const rows = !v.eng
    ? html`<colgroup>${col(noW(qs))}${col(colW(qs, dk, "난이도", 9, 30, 40, 110))}${col(colW(qs, "form", "형태", 9, 30, 40, 100))}${col(colW(qs, "qtype", "유형", 9, 30, 44, 120))}<col>${col(150)}</colgroup>
      <thead><tr><th class="no">No.</th><th>난이도</th><th>형태</th><th>유형</th><th>세부 내용</th><th>단원</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw">${gPill(q)}</td><td>${q.content}</td><td class="u">${q.unit}</td></tr>`)}</tbody>`
    : html`<colgroup>${col(noW(qs))}${col(colW(qs, dk, FIELD_LABEL[dk], 9, 30, 40, 130))}${col(colW(qs, "form", "형태", 9, 30, 40, 100))}${col(colW(qs, "source", "출처", 9.5, 14, 36, 130))}${col(colW(qs, "qtype", "유형", 9.5, 14, 36, 140))}<col></colgroup>
      <thead><tr><th class="no">No.</th><th>${FIELD_LABEL[dk]}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw u">${q.source}</td><td class="nw">${q.qtype}</td><td>${q.content}</td></tr>`)}</tbody>`;
  const kpis = html`<div class="rp-kpis">
    <div class="rp-kpi dark"><b>${v.n}<em>문항</em></b><span>총 문항 수</span></div>
    <div class="rp-kpi"><b style="font-size:var(--fs-s);line-height:1.5">${v.formTxt}</b><span>문항 형태</span></div>
    <div class="rp-kpi"><b>${v.pct}<em>%</em></b><span>${v.hardLabel} (${v.hard}문항)</span></div>
    <div class="rp-kpi"><b>${v.kinds}<em>개</em></b><span>${v.kindsLabel}</span></div></div>`;
  return html`
    <div class="rp-head">
      <div><div class="rp-title">${h.school} ${h.grade}학년 ${h.sem}학기 ${h.period}고사 분석 <small>(${h.year}학년도)</small></div>
        <div class="rp-tags"><span class="on">${h.subject}</span>${v.curTxt ? html`<span>${v.curTxt}</span>` : nothing}</div></div>
      <div class="rp-brand"><b>${h.center}</b><i>Exam Analysis Report</i></div>
    </div>
    ${v.n ? html`${kpis}<div class="rp-panels">${v.panels.map((p) => html`<div class="rp-panel">${donutT(p, d)}</div>`)}</div><div class="rp-body"><h4 class="rp-sec">문항별 분석</h4><div class="tbox"><table class="rp-q">${rows}</table></div></div>`
      : html`<p class="rp-empty">이 시험은 아직 입력된 문항이 없습니다.</p>`}
    ${comment ? html`<div class="rp-comment"><h4 class="rp-sec">총평</h4><p>${comment}</p>${h.author ? html`<div class="by">작성 <b>${h.author}</b></div>` : nothing}</div>` : nothing}
    <div class="rp-foot"><span>${h.center}</span><span>학교 내신분석 기록관리</span></div>`;
}

/** 화면용 리포트(원본 renderReport 의 화면 카드 L1699): 왼쪽 요약·도넛·총평 / 오른쪽 문항 표 */
// 일부러 다름(총괄 msg_14fc9f317c60, 대조표 53 문서): 화면 표의 짧은 열만 최소 폭을 넓힘 — 번호 52 → 72px, 난이도·형태·유형 최소 104px(영어 출처 96px). 세부 내용 열이 남는 폭을 다 가져가 짧은 칸이 왼쪽에 몰려 보이던 것. 저장 그림(reportExport)은 원본 그대로
// blank = 문항이 없을 때 원본의 한 줄 상자 대신 그릴 것(화면은 report.ts 가 넘김 — 갈 곳이 있는 상자). 안 넘기면 원본 그대로(대조 시험)
export function reportScreen(v: ReportView, qs: Question[], h: PaperHead, blank?: TemplateResult): TemplateResult {
  const dk = v.dkey, d = v.dOrder, comment = h.comment.trim();
  const c = (q: Question) => html`<td class="c">${q.content ? q.content : html`<span class="empty-c">-</span>`}</td>`;
  const srows = !v.eng
    ? html`<colgroup>${col(72)}${col(colW(qs, dk, "난이도", 12.5, 46, 104, 190))}${col(colW(qs, "form", "형태", 12.5, 46, 104, 160))}${col(colW(qs, "qtype", "유형", 12.5, 46, 104, 190))}${col(200)}<col></colgroup><thead><tr><th class="no">번호</th><th>난이도</th><th>형태</th><th>유형</th><th>단원</th><th>세부 내용</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw">${gPill(q)}</td><td class="u">${q.unit}</td>${c(q)}</tr>`)}</tbody>`
    : html`<colgroup>${col(72)}${col(colW(qs, dk, FIELD_LABEL[dk], 12.5, 46, 104, 200))}${col(colW(qs, "form", "형태", 12.5, 46, 104, 160))}${col(colW(qs, "source", "출처", 13.5, 26, 96, 180))}${col(colW(qs, "qtype", "유형", 13.5, 26, 104, 200))}<col></colgroup><thead><tr><th class="no">번호</th><th>${FIELD_LABEL[dk]}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>${qs.map((q) => html`<tr><td class="no">${q.no}</td><td class="nw">${dPill(q[dk], d)}</td><td class="nw">${fPill(q)}</td><td class="nw s">${q.source}</td><td class="nw">${q.qtype}</td>${c(q)}</tr>`)}</tbody>`;
  return html`<div class="rs">
    <div class="rs-head">
      <h2>${h.school} ${h.grade}학년 ${h.sem}학기 ${h.period}고사<small>${h.year}학년도</small></h2>
      <div class="rs-meta"><span class="tag on">${h.subject}</span>${v.curTxt ? html`<span class="tag">${v.curTxt}</span>` : nothing}<span class="muted" style="font-size:var(--fs-s)">${h.center}</span></div>
    </div>
    ${v.n ? html`<div class="rs-grid">
      <aside class="rs-left">
        <div class="rs-card rs-sum">
          <div class="big"><b>${v.n}</b><span>문항</span></div>
          <dl><div><dt>${v.hardLabel}</dt><dd>${v.pct}% <small>(${v.hard}문항)</small></dd></div>
            <div><dt>${v.kindsLabel}</dt><dd>${v.kinds}개</dd></div>
            <div><dt>문항 형태</dt><dd>${v.formTxt}</dd></div></dl>
        </div>
        <div class="rs-card rs-charts">${v.panels.map((p) => html`<div class="rs-ch">${donutT(p, d)}</div>`)}</div>
        ${comment ? html`<div class="rs-card rs-comment"><h3>총평</h3><p>${comment}</p>${h.author ? html`<div class="by">작성 ${h.author}</div>` : nothing}</div>` : nothing}
      </aside>
      <section class="rs-right">
        <div class="rs-card"><h3>문항별 분석 <small>${v.n}문항</small></h3><div class="rs-qwrap tbox"><table class="rs-q">${srows}</table></div></div>
      </section>
    </div>` : blank ?? html`<div class="rs-card">이 시험은 아직 입력된 문항이 없습니다.</div>`}
  </div>`;
}

/** 난이도(영어 고등은 변형 유무)를 적지 않은 문항이 있을 때만 그 분포 아래 한 줄: 분포의 %는 적은 문항만으로 나눈 값이라 화면(적지 않은 문항도 셈)과 다르다.
 *  셈은 원본 그대로, 글만 더함 — 일부러 다름(총괄 결정 12-25, 대조표 53 의 18-3) */
const baseLine = (p: Panel, total: number, what: string) => {
  const n = p.entries.reduce((t, e) => t + e[1], 0);
  return p.diff && n && n < total ? html`<p class="rp-base">${what} 적은 ${n}문항 기준(전체 ${total}문항)</p>` : nothing;
};

/** 출제 통계 저장 그림(원본 statsImageHtml L1803) */
export function statsImage(sv: { dkey: string; title: string; pct: number; hardN: number; hardLabel: string; kinds: number; kindsLabel: string; panels: Panel[]; dOrder: string[] },
  r: StatsResult, year: number, subject: string, center: string): TemplateResult {
  return html`
    <div class="rp-head">
      <div><div class="rp-title">${sv.title} <small>(${year}학년도)</small></div>
        <div class="rp-tags"><span class="on">${subject}</span><span>시험 ${r.exams}회분 분석</span></div></div>
      <div class="rp-brand"><b>${center}</b><i>Exam Statistics Report</i></div>
    </div>
    <div class="rp-kpis">
      <div class="rp-kpi dark"><b>${r.exams}<em>회</em></b><span>분석한 시험 수</span></div>
      <div class="rp-kpi"><b>${r.total}<em>문항</em></b><span>총 문항 수</span></div>
      <div class="rp-kpi"><b>${sv.pct}<em>%</em></b><span>${sv.hardLabel} (${sv.hardN}문항)</span></div>
      <div class="rp-kpi"><b>${sv.kinds}<em>개</em></b><span>${sv.kindsLabel}</span></div>
    </div>
    <div class="rp-panels two">${sv.panels.map((p) => html`<div class="rp-panel">${donutT(p, sv.dOrder)}${baseLine(p, r.total, sv.dkey === "variant" ? "변형 유무를" : "난이도를")}</div>`)}</div>
    <div class="rp-foot"><span>${center}</span><span>학교 내신분석 기록관리</span></div>`;
}

/** 출제 통계 화면 그래프 한 칸: 도넛(원본 Chart.js doughnut) 또는 가로 막대(bar). 범례 글자는 기본 글자색 */
export function statsChart(t: "doughnut" | "bar", data: [string, number][], total: number): TemplateResult {
  if (t === "bar") {
    const max = Math.max(1, ...data.map((e) => e[1]));
    return html`<div class="an-bars">${data.map(([k, c]) => html`<div><span title=${k}>${k}</span><i><em style=${`width:${Math.round(c * 100 / max)}%`}></em></i><b>${c}</b></div>`)}</div>`;
  }
  const C = 2 * Math.PI * 15.5, tot = data.reduce((a, e) => a + e[1], 0) || 1;
  let off = 0;
  const segs = data.map(([, c], i) => { const len = c / tot * C; const s = svg`<circle r="15.5" cx="21" cy="21" fill="none" stroke=${palColor("", i)} stroke-width="7" stroke-dasharray=${`${len.toFixed(2)} ${(C - len).toFixed(2)}`} stroke-dashoffset=${(-off).toFixed(2)}/>`; off += len; return s; });
  return html`<div class="an-donut"><svg viewBox="0 0 42 42" width="150" height="150" role="img"><g transform="rotate(-90 21 21)">${segs}</g></svg>
    <ul class="an-legend">${data.map(([k, c], i) => html`<li><i style=${`background:${palColor("", i)}`}></i><span>${k}</span><b>${c}</b><small>${fix1(pct1(c, total))}%</small></li>`)}</ul></div>`;
}
