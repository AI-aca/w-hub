// 온라인 진단 › 성적표 시안 셋(원장님이 고르시면 하나만 남기고 이 고르기를 지운다). 부품 = report_parts.ts, 모양 = report.css.
//   가 = 남색 요약 띠 + 왼쪽 표 · 오른쪽 그래프  나 = 큰 숫자와 백분위 자 + 영역마다 겹침 막대 한 줄(표 · 그래프 · 평이 하나)  다 = 왼쪽 요약 기둥 + 오른쪽 본문
import { html, nothing, type TemplateResult } from "lit-html";
import { pt } from "./common";
import { type Draft, lines, pctText, type Rep, totalLine, V } from "./report_data";
import { balance, barTable, columns, comments, diffs, hasDiffs, legend, questionTable, ring, says, sectionTable, totalBars } from "./report_parts";

type Body = (r: Rep, note: TemplateResult) => TemplateResult;
const qt = (r: Rep) => (V.qtable ? questionTable(r) : nothing);
const diffBox = (r: Rep) => (hasDiffs(r) ? html`<div class="dr-k"><h4>난이도별</h4>${diffs(r)}</div>` : nothing);

const a: Body = (r, note) => {
  const t = totalLine(r), few = lines(r).length < 3;
  return html`<div class="dr-top"><div class="dr-kpi"><div class="dr-big"><span>총점</span> <b>${pt(t.s)} <small>/ ${pt(t.m)}</small></b></div>
      <div class="dr-big"><span>전체 백분위</span> <b>${pctText(t.pct)}</b> <em>성취 단계 · ${t.level}</em></div>${totalBars(r)}</div>
    ${note}</div>
    <div class="dr-two"><div class="dr-col"><div><h4>영역별 점수</h4>${sectionTable(r)}</div>${diffBox(r)}</div>
      <div class="dr-k dr-pic"><h4>${few ? "영역별 점수 비교" : html`영역별 균형도 <small>정답률 %</small>`}</h4>${legend(r, few)}${few ? columns(r, 296, 310) : balance(r, 236)}</div></div>
    <div class="dr-k"><h4>영역별 한 줄 평</h4>${says(r)}</div>${qt(r)}${comments(r)}`;
};

/** 백분위 자의 일곱 단계(diag_calc levelOf 의 경계) — 왼쪽 = 낮음, 오른쪽 = 높음 */
const STEPS: [number, number, string][] = [[85, 100, "많이 부족"], [70, 85, "부족"], [55, 70, "다소 부족"], [35, 55, "일반 또는 평범"], [20, 35, "다소 우수"], [10, 20, "우수"], [0, 10, "매우 우수"]];
const b: Body = (r, note) => {
  const t = totalLine(r);
  return html`<div class="dr-top"><div class="dr-kpi"><div class="dr-big"><span>총점</span> <b>${pt(t.s)} <small>/ ${pt(t.m)}</small></b></div>
      <div class="dr-big"><span>전체 백분위</span> <b>${pctText(t.pct)}</b></div>
      <div class="dr-rule"><h5>성취 단계</h5><div class="dr-pin" style=${`left:${100 - t.pct}%`}></div><ol>${STEPS.map(([lo, hi, n]) => html`<li class=${n === t.level ? "dr-on" : ""} style=${`flex-grow:${hi - lo}`}>${n}</li>`)}</ol>
        <p><span>낮음</span><span>높음</span></p></div></div>
    ${note}</div>
    <div><h4 class="dr-hl">영역별 결과 ${legend(r)}</h4>${barTable(r)}</div>
    ${diffBox(r)}${qt(r)}${comments(r)}`;
};

const c: Body = (r, note) => {
  const t = totalLine(r);
  return html`<div class="dr-side"><div class="dr-kpi">${ring(r, 164)}<div class="dr-big"><span>전체 백분위</span> <b>${pctText(t.pct)}</b></div></div>
      <div class="dr-k"><h4>성취 단계</h4><ol class="dr-lad">${[...STEPS].reverse().map(([, , n]) => html`<li class=${n === t.level ? "dr-on" : ""}>${n}</li>`)}</ol></div>
      <div><h4>총점 비교</h4>${totalBars(r)}</div>${diffBox(r)}${note}</div>
    <div class="dr-main"><div class="dr-k dr-pic"><h4 class="dr-hl">영역별 점수 비교 ${legend(r)}</h4>${columns(r, 476, lines(r).length < 3 ? 300 : 230)}</div>
      <div><h4>영역별 점수</h4>${sectionTable(r)}</div>
      <div class="dr-k"><h4>영역별 한 줄 평</h4>${says(r)}</div>${qt(r)}${comments(r)}</div>`;
};
export const DRAFTS: { k: Draft; label: string; body: Body }[] = [{ k: "a", label: "시안 가", body: a }, { k: "b", label: "시안 나", body: b }, { k: "c", label: "시안 다", body: c }];
export const draftBody: Body = (r, note) => (DRAFTS.find((d) => d.k === V.draft) ?? DRAFTS[0]).body(r, note);
