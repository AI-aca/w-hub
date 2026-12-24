// 온라인 진단 › 성적표 종이(보기 창 = 인쇄 = PDF 같은 틀). report.ts 가 목록·보기 창을, report_below.ts 가 종이 아래 고르기·고치기를 맡는다.
//   자료 · 상태 = report_data.ts, 부품 = report_parts.ts, 모양 = report.css.
//   평균 보이기(원본 setReportAvgMode 6393): 모두 = 전체 평균 + 학급 평균 · 전체만 · 학급만(학급 평균이 없으면 전체 평균). 그래프·표가 같이 바뀐다.
//   전체 평균·백분위 = 이 시험지를 본 전체 학생 기준(원본과 같음 — 목록의 연도·학년 고르기와 무관). 학급 평균 = 고른 학급(또는 최저학급)의 학급 평균 설정·기록.
//   문항이 없는 영역(만점 0)은 표·그래프에서 뺀다(원장님 12-24).
//   성적표 배너(원본 'Report Banner' 4852·인쇄 9731-9789): 관리 › 로고의 banner 자리에 올린 그림을 종이 끝 오른쪽에, 인쇄에서는 쪽마다 오른쪽 아래(아래 여백을 쪽마다 비워 둠 — 내용과 겹치지 않게, diag.css).
//     올린 것이 없으면 아무것도 붙이지 않는다(빈자리·깨진 그림 없음).
//   쪽: 기본 2쪽 · 최대 3쪽(원장님 12-24). 첫 쪽 = 성적(왼쪽 요약 기둥 + 그래프 · 표), 둘째 쪽부터 = 글(종합 → 영역별 평 → 기타사항) · 문항별 정답표.
//     글이 짧으면(isShort) 균형도 · 난이도를 둘째 쪽으로 옮기고 글자를 키워 두 쪽을 고르게 채운다. 조금 넘치거나 3쪽을 넘으면 줄 사이를 좁힌다(fitPages — 인쇄 직전에 잼). 글을 자르거나 빼지는 않는다.
//     상자(.dr-c · .dr-say · .dr-qt)는 쪽 사이에서 갈리지 않는다(상자 하나가 한 쪽보다 길 때만 줄 사이에서 이어짐). 쪽 머리의 이름 · 쪽 번호는 공용 틀(paper.ts flowPages).
import { html, nothing, type TemplateResult } from "lit-html";
import { logo } from "../../shared/core/brand";
import { paperSheet } from "../../shared/ui/paper";
import { ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { wsName } from "../../shell/app";
import { GRADE_KO } from "./common";
import { lines, pctText, type Rep, totalLine, V } from "./report_data";
import { balance, columns, diffs, hasDiffs, legend, note, questionTable, ring, says, sectionTable, totalBars } from "./report_parts";
import "./report.css";

/** 성취 단계 일곱(diag_calc levelOf 와 같은 말), 높은 것부터 */
const STEPS = ["매우 우수", "우수", "다소 우수", "일반 또는 평범", "다소 부족", "부족", "많이 부족"];

/** 둘째 쪽에 갈 것이 반 쪽이 안 되는지(대강: 글 한 줄 = 50자 · 20px, 정답표 두 영역 = 100px). 가로 종이는 첫 쪽이 넓어 옮기지 않는다 */
function isShort(r: Rep, banner: boolean): boolean {
  if (V.land) return false;
  const text = r.comments.reduce((n, c) => n + (c.body ? c.body.split("\n").reduce((k, x) => k + Math.ceil(x.length / 50) || 1, 0) * 20 + 24 : 0), 0);
  const q = V.qtable && r.items.length ? 30 + lines(r).reduce((n, l) => n + Math.ceil(r.items.filter((x) => x.section === l.key).length / 10) * 50, 0) : 0;
  return text + q + lines(r).length * 36 < (lines(r).length < 3 ? 560 : 480) - (banner ? 120 : 0); // 영역이 셋 이상이면 균형도도 함께 옮겨 가므로 자리가 더 든다
}

/** 인쇄 직전(printPapers after): 첫 쪽을 성적으로 채우고 글을 둘째 쪽부터 놓는다.
 *  쪽 안쪽 높이 = A4 - 쪽 여백(위 14 · 아래 12mm, paper.ts flowPages) - 배너 자리(diag.css 32mm). 10px 은 글꼴 차이 여유 */
export function fitPages(root: HTMLElement): void {
  for (const p of root.querySelectorAll<HTMLElement>(".paper.dr-sheet")) {
    const grid = p.querySelector<HTMLElement>(".dr-grid"), rest = p.querySelector<HTMLElement>(".dr-rest");
    if (!grid || !rest?.childElementCount) continue;
    const mm = (v: number) => (v * 96) / 25.4;
    const page = Math.floor(mm((p.classList.contains("land") ? 210 : 297) - 26 - (p.classList.contains("has-bn") ? 32 : 0)) - 10);
    const head = grid.getBoundingClientRect().top - p.getBoundingClientRect().top - parseFloat(getComputedStyle(p).paddingTop);
    grid.style.minHeight = `${Math.floor(page - head)}px`;
    const tall = () => rest.getBoundingClientRect().height;
    let h = tall();
    // 다음 쪽에 몇 줄만 남거나 글이 두 쪽(모두 3쪽)을 넘으면 줄 사이를 좁혀 본다. 좁혀도 그대로 넘치는 조금 긴 글은 도로 넓게
    if ((h > page && h < page * 1.25) || h > page * 1.9) {
      p.classList.add("dr-tight");
      h = tall();
      if (h > page && h < page * 1.25) { p.classList.remove("dr-tight"); h = tall(); }
    }
    const q = rest.querySelector<HTMLElement>(".dr-qs"), qh = q?.getBoundingClientRect().height ?? 0;
    if (h > page && h < page * 1.7 && h - qh > page * 0.55 && h - qh <= page) { // 정답표를 셋째 쪽에 통째로(표 한 줄만 넘어가지 않게). 칸을 키우고 영역마다 한 줄 전체를 써서 쪽을 채우되, 한 쪽을 넘으면 도로 나란히 · 작게
      q?.classList.add("dr-next", "dr-roomy", "dr-wide");
      for (const c of ["dr-wide", "dr-roomy"]) if (q && q.getBoundingClientRect().height > page) q.classList.remove(c);
    } else if (h <= page && h > page * 0.55) rest.style.minHeight = `${page}px`; // 거의 찬 쪽은 묶음 사이를 고르게 벌려 끝까지
  }
}

export function sheet(app: App, r: Rep): TemplateResult {
  const a = r.attempt;
  const info = [a.taker_name, a.grade, a.class_name, a.test_date ? ymd(a.test_date) : ""].filter(Boolean).join(" · ");
  const cmp = r.chosen ? ` · 비교 학급: ${r.lowest ? "최저학급" : r.chosen}` : "";
  const bn = logo(app.ws, "banner");
  const t = totalLine(r), few = lines(r).length < 3, land = V.land, short = isShort(r, !!bn);
  const duo = html`<div class="dr-duo">${few ? nothing : html`<div class="dr-k dr-pic dr-ch-bal"><h4>영역별 균형도 <small>정답률 %</small></h4>${balance(r, short ? 290 : land ? 236 : 220)}</div>`}
          ${hasDiffs(r) ? html`<div class="dr-k dr-dfs"><h4>난이도별</h4>${diffs(r)}</div>` : nothing}</div>`;
  const base = html`<p class="dr-note" data-testid="diag-report-pop">백분위·전체 평균은 이 시험지를 본 전체 학생 ${r.overall.population}명 기준${r.recommend ? ` · 추천 학급: ${r.recommend}` : ""}${cmp}</p>`;
  const body = html`${a.grade_status !== "confirmed" ? html`<p class="dr-warn">채점 확정 전(${GRADE_KO[a.grade_status] ?? a.grade_status}) 점수입니다.</p>` : nothing}
    <div class=${`dr${(few || short) && !land ? " dr-few" : ""}`}><div class="dr-grid">
      <div class="dr-side"><div class="dr-kpi">${ring(r, 164)}<div class="dr-big"><span>전체 백분위</span> <b>${pctText(t.pct)}</b> <span>${r.overall.label}</span></div></div>
        <div class="dr-k"><h4>성취 단계</h4><ol class="dr-lad">${STEPS.map((n) => html`<li class=${n === t.level ? "dr-on" : ""}>${n}</li>`)}</ol></div>
        <div class="dr-k"><h4>총점 비교</h4>${totalBars(r)}</div>${base}</div>
      <div class="dr-main"><div class="dr-k dr-pic dr-ch-sec"><h4 class="dr-hl">영역별 점수 비교 ${legend(r)}</h4>${columns(r, 476, land ? 230 : short ? (few ? 560 : 400) : few ? 330 : 230)}</div>
        <div class="dr-k dr-tabs"><h4>영역별 점수</h4>${sectionTable(r)}</div>
        ${short ? nothing : duo}</div></div>
      <div class="dr-rest">${short ? duo : nothing}${note(r, "overall", "종합 코멘트")}${says(r)}${note(r, "note", "기타사항")}${V.qtable ? questionTable(r, few && short) : nothing}</div></div>
    ${bn ? html`<img class="dr-bn" src=${bn.url} alt="" data-testid="diag-report-banner">` : nothing}`;
  return paperSheet({ ws: app.ws, org: wsName(app), title: `${a.paper_title} 성적표`, info }, body, { page: 1, pages: 1, cls: `dr-sheet flow${bn ? " has-bn" : ""}`, land });
}
