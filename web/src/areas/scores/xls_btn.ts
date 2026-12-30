// 모의고사 결과 화면(종합성적 · 두 시험 합산 · 비교 · 순위별 정리)의 [엑셀로 내보내기]: 다른 메뉴처럼 화면 머리의 보통 단추 하나.
//   보이는 차례 그대로 내보내야 해서 만드는 일은 표를 그린 쪽이 넘기고(putXls), 머리는 그것을 단추로 그린다(view.ts — 본문을 먼저 그림). 내보낼 표가 없으면 단추도 없다.
import { html, nothing, type TemplateResult } from "lit-html";

const X = { run: null as (() => void) | null, why: "" };
/** 화면을 그리기 시작할 때 비운다(앞 화면의 것이 남지 않게) */
export const clearXls = (): void => { X.run = null; X.why = ""; };
/** why = 지금 누를 수 없는 까닭(단추를 끄고 마우스를 올리면 보임) */
export const putXls = (run: () => void, why = ""): void => { X.run = run; X.why = why; };
export const xlsBtn = (): TemplateResult | typeof nothing => (X.run ? html`<button class="btn" ?disabled=${!!X.why} title=${X.why || nothing} @click=${X.run}>엑셀로 내보내기</button>` : nothing);
