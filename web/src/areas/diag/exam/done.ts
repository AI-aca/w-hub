// 응시 화면 ③ 제출 끝(잠금 화면): 점수·정답은 보이지 않는다(서버도 주지 않음). 할 수 있는 일은 [다음 응시자] 하나 —
//   누르면 이 PC 의 세션을 비우고 입장 코드 화면으로 돌아간다(고정 PC 를 다음 학생이 쓰게, 설계 Dg8 3-3). 그리기만 한다.
import { html, type TemplateResult } from "lit-html";
import { ANSWER_MAX } from "./answers";

export interface DoneState { name: string; title: string; auto: boolean; /** 한도를 넘어 앞부분만 제출된 문항 번호(시간이 끝난 자동 제출에서만) */ cut?: (number | string)[] }
export interface DoneActions { next: () => void; download: () => void }

export function doneView(s: DoneState, on: DoneActions): TemplateResult {
  return html`<section class="dx-card dx-lock" aria-label="제출 끝">
    <h1 class="dx-h">제출했습니다</h1>
    <p>${s.name ? `${s.name} 학생, ` : ""}수고했습니다.${s.title ? ` (${s.title})` : ""}</p>
    ${s.auto ? html`<p class="note">시험 시간이 끝나 지금까지 쓴 답으로 제출했습니다.</p>` : ""}
    ${s.cut?.length ? html`<div role="alert" data-testid="dx-cut">${s.cut.map((no) => html`<p class="dx-warn">${no}번 답은 ${ANSWER_MAX.toLocaleString()}자를 넘어 앞 ${ANSWER_MAX.toLocaleString()}자까지만 제출되었습니다.</p>`)}
      <p class="note">쓴 글 전체는 [답 파일 내려받기]로 이 PC 에 남길 수 있습니다. [다음 응시자]를 누르면 없어지니, 먼저 내려받고 손을 들어 선생님께 알려 주세요.</p></div>` : ""}
    <p class="note">결과는 선생님이 확인한 뒤 알려 드립니다. 이 화면에서는 점수를 볼 수 없습니다.</p>
    <div class="dx-btns">${s.cut?.length ? html`<button class="btn" data-testid="dx-cut-download" @click=${on.download}>답 파일 내려받기</button>` : ""}<button class="btn pri" @click=${on.next}>다음 응시자</button></div>
  </section>`;
}
