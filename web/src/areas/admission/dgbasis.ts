// 진단 결과표 › 영역별 총평 · 산정 근거 · 성적 누락 알림(옛 과학고의 '점수 근거' 창에 있던 것을 학부모용 · 선생님용 종이에도 — 원장님 12-28).
//   값은 서버가 보기마다 고른 것만 온다: 학부모용 · 선생님용 = 탐색 범위와 생기부 문장, 관리자용 = 거기에 점수 · 배점 · 채점 기준.
//   쪽을 자르는 단위(report.ts pdfBytes)는 항목 상자가 아니라 그 안의 제목 · 줄이다 — 문장이 많은 항목이 한 쪽보다 길어도 줄 가운데가 잘리지 않게.
import { html, nothing, type TemplateResult } from "lit-html";
import { numText as nt } from "../../shared/core/numtext";
import { noTermList } from "./state";

export interface PaperItem { title: string; range: string; quote: unknown[]; score?: number; max?: number; desc?: string }

/** 영역별 총평 상자: 영역마다 새 문단 */
export const overallBox = (t: string): TemplateResult | typeof nothing => t
  ? html`<div class="dg-sub"><b>영역별 총평</b></div><div class="dg-sum" aria-label="영역별 총평">${t.split(/\s*(?=\[(?:진로적합성|인성|종합 총평)\])/).map((p) => html`<p>${p}</p>`)}</div>` : nothing;

/** 성적이 빠진 학기를 만점으로 셈했다는 알림(학부모용 첫 쪽 — 인쇄 · PDF 에도 나온다) */
export const missBox = (ts: string[] | undefined): TemplateResult | typeof nothing => ts?.length
  ? html`<div class="dg-miss" aria-label="성적 누락 안내"><b>성적이 없는 학기</b><br>${noTermList(ts)} 성적이 생기부에 없어 그 학기를 만점으로 셈한 점수입니다.</div>` : nothing;

/** 산정 근거 쪽 본문: 30항목마다 탐색 범위 + 생기부에서 뽑은 문장. fin = 3-1까지 진단 */
export function basisPart(items: PaperItem[], no: string, areas: readonly string[], fin: boolean): TemplateResult {
  const head = (q: string) => /^\[[^\]]*(?:학기|학년)\]/.test(q);
  const one = (c: PaperItem) => {
    const qs = c.quote.map(String);
    return html`<div class="dg-bs"><p class="dg-bt"><b>${c.title}</b>${c.max != null ? html`<span class="dg-w">${nt(c.score)} / ${nt(c.max)}점</span>` : nothing}</p>
      <p class="r">탐색 범위: ${c.range}</p>${c.desc ? html`<p class="r">채점 기준: ${c.desc}</p>` : nothing}
      ${qs.length ? html`<ul>${qs.map((q, i) => html`<li class=${head(q) ? "h" : ""}>${q}${head(q) && (i + 1 >= qs.length || head(qs[i + 1])) ? " 기재 내용 없음" : ""}</li>`)}</ul>` : html`<p class="r">기재 내용 없음</p>`}</div>`;
  };
  return html`<div class="dg-sec t0">${no} 산정 근거 <small>생기부에서 찾은 문장 · 고른 반영 학기 안의 기록</small></div>
    ${fin ? html`<p class="dg-muted">3학년의 창의적 체험활동 · 세부능력 및 특기사항 · 행동특성 및 종합의견은 원서를 내기 전에 모두 알 수 없어 반영하지 않은 점수입니다.</p>` : nothing}
    ${[[0, 12], [12, 18], [18, 30]].map(([a, b], i) => html`<div class="dg-sub"><b>영역 ${i + 1} · ${areas[i]}</b></div>${items.slice(a, b).map(one)}`)}`;
}
