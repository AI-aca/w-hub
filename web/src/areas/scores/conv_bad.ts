// 모의고사 환산 비율이 잘못 저장돼 있을 때(예: 예전에 받아 둔 "1/0") — 환산 점수 · 석차 · 백분위를 셀 수 없어 비는 것을 '미응시'로 잘못 보이지 않게 알린다.
// 검사는 서버 저장과 같은 ratioOk(lib/mock_calc.ts). 계산(calc)도 이때는 환산 값을 비운다.
import { html, nothing, type TemplateResult } from "lit-html";
import { badRatios, type Calc } from "../../shared/core/mock_calc";

type Conv = { conv?: { math?: unknown; sci?: unknown } };
/** 잘못된 비율 글(없으면 빈 글) */
export function convBad(e: Conv): string {
  const bad = badRatios(e.conv);
  return bad.length ? `환산 비율이 잘못돼 있습니다(${bad.join(" · ")}). 그래서 환산 점수 · 석차 · 상위 %를 셀 수 없어 비어 있습니다(미응시가 아닙니다). [모의고사 설정]에서 1.2 나 2/3 처럼 0 보다 큰 수로 고쳐 주세요.` : "";
}
/** 환산 칸이 빈 까닭: 비율이 잘못됐으면 '비율 오류', 아니면 원래 글(미응시 등) */
export const convNa = (e: Conv, dash: string): string => (convBad(e) ? "비율 오류" : dash);
/** 그 칸(영역 · 과목 합 · 총점 · 환산)의 만점. 0 = 이 시험에 그 과목이 없음 */
const maxAt = (k: Calc, key: string): number => (key === "mt" ? k.max.mt : key === "st" ? k.max.st : key === "tot" ? k.max.tot : key === "conv" ? k.max.ct : (key[0] === "m" ? k.max.m : k.max.s)[Number(key.slice(1))] ?? 0);
/** 석차 · 상위 % 칸이 빈 까닭: 시험에 없는 과목이면 '-'(점수 · 만점 칸과 같게), 있는 과목을 안 봤으면 '미응시'(총괄 결정 01-01) */
export const emptyWhy = (e: Conv, k: Calc, key: string): string => { const bad = key === "conv" ? convNa(e, "") : ""; return bad || (maxAt(k, key) > 0 ? "미응시" : "-"); };
/** 화면 위 알림 줄 */
export function convBanner(e: Conv | null | undefined): TemplateResult | typeof nothing {
  const m = e ? convBad(e) : "";
  return m ? html`<div class="content" style="flex:0 0 auto;overflow:visible;padding-bottom:0"><div class="callout al-in" role="alert" data-testid="conv-bad" style="margin:0"><b>${m}</b></div></div>` : nothing;
}
