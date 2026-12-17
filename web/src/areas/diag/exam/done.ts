// 응시 화면 ③ 제출 끝(잠금 화면): 점수·정답은 보이지 않는다(서버도 주지 않음). 할 수 있는 일은 [다음 응시자] 하나 —
//   누르면 이 PC 의 세션을 비우고 입장 코드 화면으로 돌아간다(고정 PC 를 다음 학생이 쓰게, 설계 Dg8 3-3). 그리기만 한다.
import { html, type TemplateResult } from "lit-html";

export interface DoneState { name: string; title: string; auto: boolean }
export interface DoneActions { next: () => void }

export function doneView(s: DoneState, on: DoneActions): TemplateResult {
  return html`<section class="dx-card dx-lock" aria-label="제출 끝">
    <h1 class="dx-h">제출했습니다</h1>
    <p>${s.name ? `${s.name} 학생, ` : ""}수고했습니다.${s.title ? ` (${s.title})` : ""}</p>
    ${s.auto ? html`<p class="note">시험 시간이 끝나 지금까지 쓴 답으로 제출했습니다.</p>` : ""}
    <p class="note">결과는 선생님이 확인한 뒤 알려 드립니다. 이 화면에서는 점수를 볼 수 없습니다.</p>
    <div class="dx-btns"><button class="btn pri" @click=${on.next}>다음 응시자</button></div>
  </section>`;
}
