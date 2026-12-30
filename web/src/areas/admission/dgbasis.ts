// 진단 결과표 › 영역별 총평 · 성적 누락 알림(원장님 12-28). 30개 항목의 산정 근거는 결과표에 넣지 않는다 — [점수 근거] 탭에서만 본다(원장님 12-29).
import { html, nothing, type TemplateResult } from "lit-html";
import { noTermList } from "./state";

/** 영역별 총평 상자: 영역마다 새 문단 */
export const overallBox = (t: string): TemplateResult | typeof nothing => t
  ? html`<div class="dg-sub"><b>영역별 총평</b></div><div class="dg-sum" aria-label="영역별 총평">${t.split(/\s*(?=\[(?:진로적합성|인성|종합 총평)\])/).map((p) => html`<p>${p}</p>`)}</div>` : nothing;

/** 성적이 빠진 학기를 만점으로 셈했다는 알림(학부모용 첫 쪽 — 인쇄 · PDF 에도 나온다) */
export const missBox = (ts: string[] | undefined): TemplateResult | typeof nothing => ts?.length
  ? html`<div class="dg-miss" aria-label="성적 누락 안내"><b>성적이 없는 학기</b><br>${noTermList(ts)} 성적이 생기부에 없어 그 학기를 만점으로 셈한 점수입니다.</div>` : nothing;
