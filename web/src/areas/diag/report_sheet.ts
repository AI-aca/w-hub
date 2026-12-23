// 온라인 진단 › 성적표 종이(보기 창 = 인쇄 = PDF 같은 틀). report.ts 가 목록·보기 창을, report_below.ts 가 종이 아래 고르기·고치기를 맡는다.
//   종이 차례(원본 renderReportCard 9081 의 차례를 따름): 총점·백분위·단계 → 총점 비교 · 영역별 점수 비교(막대) → 영역별 균형도(거미줄) + 영역 표 →
//   난이도 표 → (고르면) 문항별 정답표(원본 toggleAllQuestionDetail 9302 — 영역마다 10칸씩 번호·난이도·O/△/X) → 코멘트(종합·영역·기타사항).
//   평균 보이기(원본 setReportAvgMode 6393): 모두 = 전체 평균 + 학급 평균 · 전체만 · 학급만(학급 평균이 없으면 전체 평균). 그래프·표가 같이 바뀐다.
//   전체 평균·백분위 = 이 시험지를 본 전체 학생 기준(원본과 같음 — 목록의 연도·학년 고르기와 무관). 학급 평균 = 고른 학급(또는 최저학급)의 학급 평균 설정·기록.
//   문항이 없는 영역(만점 0)은 그래프에서 빼고 표에서는 '-'.
//   성적표 배너(원본 'Report Banner' 4852·인쇄 9731-9789): 관리 › 로고의 banner 자리에 올린 그림을 종이 끝 오른쪽에, 인쇄에서는 쪽마다 오른쪽 아래(아래 여백을 쪽마다 비워 둠 — 내용과 겹치지 않게, diag.css).
//     올린 것이 없으면 아무것도 붙이지 않는다(빈자리·깨진 그림 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { logo } from "../../shared/core/brand";
import { type AvgSet, SECTIONS } from "../../shared/core/diag_calc";
import { paperSheet } from "../../shared/ui/paper";
import { ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { wsName } from "../../shell/app";
import { groupBars, radar, type Series } from "./charts";
import { GRADE_KO, pt, score } from "./common";

export interface Comment { kind: string; section: string; body: string; source: string; ver: number }
export interface Item { no: number; section: string; difficulty: string; score: number | null; max: number; correct: boolean | null }
export interface Rep {
  attempt: { id: number; paper_title: string; taker_name: string; grade: string; class_name: string; grade_status: string; total: number | null; max: number | null; test_date: string | null; is_overtime: boolean; ver: number };
  overall: { pct: number; level: string; label: string; population: number };
  sections: { key: string; ko: string; s: number; m: number; pct: number; level: string }[];
  difficulties: { key: string; s: number; m: number }[];
  recommend: string | null; chosen: string; classes: string[]; class_avg: AvgSet | null; all_avg: AvgSet; lowest: boolean; comments: Comment[]; items: Item[];
}
export type AvgMode = "all" | "overall" | "class";
/** 성적표 화면 상태(보기 창을 닫아도 남는 고르기): 평균 보이기 · 최저학급 · 가로 인쇄 · 문항별 정답표 */
export const V = { mode: "all" as AvgMode, lowest: false, land: false, qtable: false };

export const commentOf = (r: Rep, kind: string, section = "") => r.comments.find((c) => c.kind === kind && c.section === section);
const pctText = (p: number) => `상위 ${pt(Math.round(p * 10) / 10)}%`;
const r1 = (v: number | null | undefined) => (v == null ? null : Math.round(v * 10) / 10);
/** 정답률 % — 표와 같은 정수(균형도·표가 같은 수를 보이게) */
const rate = (s: number, m: number) => (m ? Math.round((s / m) * 100) : 0);
/** 표·그래프에 보일 평균 갈래(학급만인데 학급 평균이 없으면 전체 평균 — 원본 updateSectionHeaders) */
export function avgCols(r: Rep): { all: boolean; cls: boolean } {
  const has = !!r.class_avg;
  if (V.mode === "overall") return { all: true, cls: false };
  if (V.mode === "class") return { all: !has, cls: has };
  return { all: true, cls: has };
}
/** 학급 평균 이름(표 머리·범례) */
const clsLabel = (r: Rep) => (r.lowest ? "최저학급 평균" : "학급 평균");

/** 그래프 셋: 총점 비교 · 영역별 점수 비교 · 영역별 균형도 */
function charts(r: Rep): TemplateResult {
  const a = r.attempt, act = r.sections.filter((s) => s.m > 0), c = avgCols(r), ca = r.class_avg;
  const ser: Series[] = [{ label: "개인 점수", i: 0 }, ...(c.all ? [{ label: "전체 평균", i: 2 }] : []), ...(c.cls ? [{ label: clsLabel(r), i: 1 }] : []), { label: "만점", i: 4 }];
  const row = (me: number | null, all: number | null | undefined, cl: number | null | undefined, max: number | null) =>
    [me, ...(c.all ? [r1(all)] : []), ...(c.cls ? [r1(cl)] : []), max];
  const total = groupBars(["총점"], ser, [row(a.total, r.all_avg.total, ca?.total, a.max)], { max: a.max ?? undefined, label: "총점 비교", h: 200 });
  const secs = groupBars(act.map((s) => s.ko), ser, act.map((s) => row(s.s, r.all_avg[s.key as keyof AvgSet], ca?.[s.key as keyof AvgSet], s.m)), { label: "영역별 점수 비교", h: 200 });
  const rs = [{ label: "개인 정답률", i: 0, vals: act.map((s) => rate(s.s, s.m)) },
    ...(c.all ? [{ label: "전체 평균", i: 2, vals: act.map((s) => rate(r.all_avg[s.key as keyof AvgSet] ?? 0, s.m)) }] : []),
    ...(c.cls && ca ? [{ label: clsLabel(r), i: 1, vals: act.map((s) => rate(ca[s.key as keyof AvgSet] ?? 0, s.m)) }] : [])];
  // 세로: 총점|영역 막대 / 균형도|영역표 · 가로: 그래프 셋을 한 줄에, 영역표는 아래 넓게(한 쪽에 들게 — diag.css .dr-charts)
  return html`<div class="dr-charts">
    <div class="dr-ch dr-ch-total"><h4>총점 비교</h4>${total}</div>
    <div class="dr-ch dr-ch-sec"><h4>영역별 점수 비교</h4>${secs}</div>
    <div class="dr-ch dr-ch-bal"><h4>영역별 균형도 <small>(정답률 %)</small></h4>${radar(act.map((s) => s.ko), rs, "영역별 균형도")}</div>
    <div class="dr-ch dr-ch-tab">${sectionTable(r)}</div></div>`;
}

function sectionTable(r: Rep): TemplateResult {
  const a = r.attempt, c = avgCols(r), ca = r.class_avg;
  const av = (v: number | null | undefined, m: number) => (m && v != null ? pt(r1(v)) : "-");
  return html`<h4>영역별</h4><div class="tbox"><table class="t"><thead><tr><th class="l">영역</th><th>점수</th><th>정답률</th><th>백분위</th><th>단계</th>
      ${c.all ? html`<th>전체 평균</th>` : nothing}${c.cls ? html`<th>${clsLabel(r)}</th>` : nothing}</tr></thead><tbody>
    ${r.sections.map((s) => html`<tr><td class="l">${s.ko}</td><td>${pt(s.s)} / ${pt(s.m)}</td><td>${s.m ? `${Math.round((s.s / s.m) * 100)}%` : "-"}</td>
      <td>${s.m ? pctText(s.pct) : "-"}</td><td>${s.m ? s.level : "-"}</td>
      ${c.all ? html`<td>${av(r.all_avg[s.key as keyof AvgSet], s.m)}</td>` : nothing}${c.cls ? html`<td>${av(ca?.[s.key as keyof AvgSet], s.m)}</td>` : nothing}</tr>`)}
    <tr><td class="l"><b>합계</b></td><td><b>${score(a.total, a.max)}</b></td><td>${a.max ? `${Math.round(((a.total ?? 0) / a.max) * 100)}%` : "-"}</td><td>${pctText(r.overall.pct)}</td><td>${r.overall.level}</td>
      ${c.all ? html`<td>${av(r.all_avg.total, 1)}</td>` : nothing}${c.cls ? html`<td>${av(ca?.total, 1)}</td>` : nothing}</tr></tbody></table></div>`;
}

/** 원본 mark()(script.js 9324) 차례 그대로: 정답 표시 O → 부분 점수 △ → 오답 표시 X → 만점 O → 0점 X → 그 밖 △.
 *  일부러 다름: 점수가 아직 없는 문항(AI 채점 실패·채점 전)은 '-'. 원본은 빈 점수를 0 으로 읽어 X 로 보였다 — W-HUB 에는 '아직 채점 안 함'이 따로 있어 틀림과 가른다 */
const mark = (q: Item): string => {
  if (q.score == null) return "-";
  if (q.correct === true) return "O";
  if (q.score > 0 && q.max > 0 && q.score < q.max) return "△";
  if (q.correct === false) return "X";
  if (q.max > 0 && q.score === q.max) return "O";
  if (q.max > 0 && q.score === 0) return "X";
  return "△";
};
/** 문항별 정답표: 영역마다 10칸씩 */
function questionTable(r: Rep): TemplateResult {
  if (!r.items.length) return html`<h4>문항별 정답표</h4><p class="dr-note">영역별 점수만 넣은 기록이라 문항별 정답표가 없습니다.</p>`;
  // 제목은 첫 영역 묶음 안에(쪽 끝에 제목만 남지 않게 — .dr-qt 는 쪽에서 갈리지 않음)
  const head = html`<h4>문항별 정답표 <small>O 맞음 · △ 부분 점수 · X 틀림</small></h4>`;
  return html`${r.sections.filter((s) => r.items.some((q) => q.section === s.key)).map((s, si) => {
    const qs = r.items.filter((q) => q.section === s.key), rows: Item[][] = [];
    for (let i = 0; i < qs.length; i += 10) rows.push(qs.slice(i, i + 10));
    return html`<div class="dr-qt">${si ? nothing : head}<b>${s.ko}</b>${rows.map((g) => html`<div class="tbox"><table class="t dr-qg"><tbody>
      <tr class="dr-qn">${g.map((q) => html`<th>${q.no}</th>`)}${Array.from({ length: 10 - g.length }, () => html`<th></th>`)}</tr>
      <tr>${g.map((q) => html`<td class="dr-qd">${q.difficulty || "-"}</td>`)}${Array.from({ length: 10 - g.length }, () => html`<td></td>`)}</tr>
      <tr>${g.map((q) => html`<td class=${`dr-qm m-${mark(q) === "O" ? "o" : mark(q) === "X" ? "x" : "p"}`}>${mark(q)}</td>`)}${Array.from({ length: 10 - g.length }, () => html`<td></td>`)}</tr>
    </tbody></table></div>`)}</div>`;
  })}`;
}

export function sheet(app: App, r: Rep): TemplateResult {
  const a = r.attempt;
  const info = [a.taker_name, a.grade, a.class_name, a.test_date ? ymd(a.test_date) : ""].filter(Boolean).join(" · ");
  const cmp = r.chosen ? ` · 비교 학급: ${r.lowest ? "최저학급" : r.chosen}` : "";
  const bn = logo(app.ws, "banner");
  const body = html`<div class="dr">
    ${a.grade_status !== "confirmed" ? html`<p class="dr-warn">채점 확정 전(${GRADE_KO[a.grade_status] ?? a.grade_status}) 점수입니다.</p>` : nothing}
    <div class="dr-kpi"><div><span>총점</span><b>${score(a.total, a.max)}</b></div><div><span>전체 백분위</span><b>${pctText(r.overall.pct)}</b></div>
      <div><span>성취 단계</span><b>${r.overall.level}</b></div><div><span>위치</span><b>${r.overall.label}</b></div></div>
    <p class="dr-note" data-testid="diag-report-pop">백분위·전체 평균은 이 시험지를 본 전체 학생 ${r.overall.population}명 기준${r.recommend ? ` · 추천 학급: ${r.recommend}` : ""}${cmp}</p>
    ${charts(r)}
    <h4>난이도별</h4>
    <div class="tbox"><table class="t"><thead><tr>${r.difficulties.map((d) => html`<th>${d.key}</th>`)}</tr></thead>
      <tbody><tr>${r.difficulties.map((d) => html`<td>${d.m ? `${pt(d.s)} / ${pt(d.m)}` : "-"}</td>`)}</tr></tbody></table></div>
    ${V.qtable ? questionTable(r) : nothing}
    <h4>코멘트</h4>
    <div class="dr-c"><b>종합</b><p>${commentOf(r, "overall")?.body || "-"}</p></div>
    ${SECTIONS.map((k) => { const c = commentOf(r, "section", k), s = r.sections.find((x) => x.key === k); return c?.body ? html`<div class="dr-c"><b>${s?.ko ?? k}</b><p>${c.body}</p></div>` : nothing; })}
    ${commentOf(r, "note")?.body ? html`<div class="dr-c"><b>기타사항</b><p>${commentOf(r, "note")!.body}</p></div>` : nothing}
    ${bn ? html`<img class="dr-bn" src=${bn.url} alt="" data-testid="diag-report-banner">` : nothing}
  </div>`;
  return paperSheet({ ws: app.ws, org: wsName(app), title: `${a.paper_title} 성적표`, info }, body, { page: 1, pages: 1, cls: `dr-sheet flow${bn ? " has-bn" : ""}`, land: V.land });
}
