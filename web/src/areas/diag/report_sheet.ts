// 온라인 진단 › 성적표 종이(보기 창 = 인쇄 = PDF 같은 틀). report.ts 가 목록·보기 창을, report_below.ts 가 종이 아래 고르기·고치기를 맡는다.
//   자료 · 상태 = report_data.ts, 부품 = report_parts.ts, 시안(임시) = report_draft.ts, 모양 = report.css.
//   평균 보이기(원본 setReportAvgMode 6393): 모두 = 전체 평균 + 학급 평균 · 전체만 · 학급만(학급 평균이 없으면 전체 평균). 그래프·표가 같이 바뀐다.
//   전체 평균·백분위 = 이 시험지를 본 전체 학생 기준(원본과 같음 — 목록의 연도·학년 고르기와 무관). 학급 평균 = 고른 학급(또는 최저학급)의 학급 평균 설정·기록.
//   문항이 없는 영역(만점 0)은 표·그래프에서 뺀다(원장님 12-24).
//   성적표 배너(원본 'Report Banner' 4852·인쇄 9731-9789): 관리 › 로고의 banner 자리에 올린 그림을 종이 끝 오른쪽에, 인쇄에서는 쪽마다 오른쪽 아래(아래 여백을 쪽마다 비워 둠 — 내용과 겹치지 않게, diag.css).
//     올린 것이 없으면 아무것도 붙이지 않는다(빈자리·깨진 그림 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { logo } from "../../shared/core/brand";
import { paperSheet } from "../../shared/ui/paper";
import { ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { wsName } from "../../shell/app";
import { GRADE_KO } from "./common";
import { lines, type Rep, V } from "./report_data";
import { draftBody } from "./report_draft";
import "./report.css";

export function sheet(app: App, r: Rep): TemplateResult {
  const a = r.attempt;
  const info = [a.taker_name, a.grade, a.class_name, a.test_date ? ymd(a.test_date) : ""].filter(Boolean).join(" · ");
  const cmp = r.chosen ? ` · 비교 학급: ${r.lowest ? "최저학급" : r.chosen}` : "";
  const bn = logo(app.ws, "banner");
  const note = html`<p class="dr-note" data-testid="diag-report-pop">백분위·전체 평균은 이 시험지를 본 전체 학생 ${r.overall.population}명 기준${r.recommend ? ` · 추천 학급: ${r.recommend}` : ""}${cmp}</p>`;
  const body = html`${a.grade_status !== "confirmed" ? html`<p class="dr-warn">채점 확정 전(${GRADE_KO[a.grade_status] ?? a.grade_status}) 점수입니다.</p>` : nothing}
    <div class=${`dr d-${V.draft}${lines(r).length < 3 ? " dr-few" : ""}`}>${draftBody(r, note)}</div>
    ${bn ? html`<img class="dr-bn" src=${bn.url} alt="" data-testid="diag-report-banner">` : nothing}`;
  return paperSheet({ ws: app.ws, org: wsName(app), title: `${a.paper_title} 성적표`, info }, body, { page: 1, pages: 1, cls: `dr-sheet flow${bn ? " has-bn" : ""}`, land: V.land });
}
