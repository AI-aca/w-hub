// 내신 요약 줄(성적 입력 · 성적 통계가 같이 씀 — 항목 117 총괄 결정 msg_2f64bae6bc24 ②: 같은 정보는 같은 모양).
//   응시 · 평균 · 만점 · 90점 이상 네 칸(이름 옆 값 + 오른쪽 덧글), 최고 · 최저는 평균 칸 덧글. 겉모양은 frame.css .kpi-strip
import { html, type TemplateResult } from "lit-html";
import { f1, pc, type Stat } from "../../../shared/core/naesin_calc";
import { kpiGrid } from "../../../shared/ui/kpi";

/** % 가 무엇 중의 비율인지 같이(응시가 없으면 -) */
const rate = (a: number, n: number): string => (n ? `응시한 학생의 ${pc(a, n)}` : pc(a, n));

export function scoreSummary(st: Stat): TemplateResult {
  return html`<div class="kpi-strip">${kpiGrid([
    { k: "응시", v: html`${st.n}<small>명</small>`, s: `빼고 셈한 학생 ${st.all - st.n}명(미응시 · 휴회 등)` },
    { k: "평균", v: html`${f1(st.avg)}<small>점</small>`, s: html`<span class="nw">최고 ${f1(st.max)}</span> · <span class="nw">최저 ${f1(st.min)}</span>` }, // 좁으면 가운뎃점 뒤에서만 두 줄로(최저와 점수가 갈리지 않게)
    { k: "만점", v: html`${st.full}<small>명</small>`, s: rate(st.full, st.n) },
    { k: "90점 이상", v: html`${st.p90}<small>명</small>`, s: rate(st.p90, st.n) },
  ])}</div>`;
}
