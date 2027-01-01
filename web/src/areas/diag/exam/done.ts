// 응시 화면 ③ 제출 끝(잠금 화면): 점수·정답은 보이지 않는다(서버도 주지 않음). 할 수 있는 일은 [다음 응시자] 하나 —
//   누르면 이 PC 의 세션을 비우고 입장 코드 화면으로 돌아간다(고정 PC 를 다음 학생이 쓰게, 설계 Dg8 3-3). 그리기만 한다.
import { html, type TemplateResult } from "lit-html";
import { ANSWER_MAX } from "./answers";

export interface DoneState { name: string; title: string; auto: boolean; /** 한도를 넘어 앞부분만 제출된 문항 번호(시간이 끝난 자동 제출에서만) */ cut?: (number | string)[];
  /** 인터넷이 끊겼다가 시간이 끝난 뒤에 닿아 서버가 받지 않은 답(문항 번호 · 쓴 답) */ late?: { no: number | string; answer: string }[];
  /** 앞서 이미 제출된 시험이라 이번에 보낸 답이 쓰이지 않음: 그 뒤에 고친 답 · sure = 어느 [제출]에도 실리지 않은 것이 틀림없음 */ kept?: { rows: { no: number | string; answer: string }[]; sure: boolean } | null }
export interface DoneActions { next: () => void; download: () => void }

export function doneView(s: DoneState, on: DoneActions): TemplateResult {
  return html`<section class="dx-card dx-lock" aria-label="제출 끝">
    <h1 class="dx-h">제출했습니다</h1>
    <p>${s.name ? `${s.name} 학생, ` : ""}수고했습니다.${s.title ? ` (${s.title})` : ""}</p>
    ${s.kept ? "" : s.auto ? html`<p class="note">시험 시간이 끝나 ${s.late?.length ? "시간 안에 저장된 답으로" : "지금까지 쓴 답으로"} 제출했습니다.</p>` : ""}
    ${s.late?.length ? html`<div role="alert" data-testid="dx-late"><p class="dx-warn">인터넷이 끊긴 사이 시험 시간이 끝나 ${s.late.map((x) => `${x.no}번`).join(", ")} 답은 제출되지 않았습니다. 이 화면을 그대로 두고 손을 들어 선생님께 알려 주세요. [다음 응시자]를 누르면 아래 답이 화면에서 없어집니다.</p>
      <dl class="dx-late">${s.late.map((x) => html`<dt>${x.no}번에 쓴 답</dt><dd>${x.answer}</dd>`)}</dl></div>` : ""}
    ${s.kept ? html`<div role="alert" data-testid="dx-kept"><p class="dx-warn">앞서 [제출]을 눌렀을 때의 답으로 이미 제출되어 있습니다. 그 뒤에 고친 ${s.kept.rows.map((x) => `${x.no}번`).join(", ")} 답은 ${s.kept.sure ? "제출되지 않았습니다" : "제출되지 않았을 수 있습니다"}. 이 화면을 그대로 두고 손을 들어 선생님께 알려 주세요.</p>
      <p class="note">쓴 답 전체는 [답 파일 내려받기]로 이 PC 에 남길 수 있습니다. [다음 응시자]를 누르면 아래 답이 화면에서 없어집니다.</p>
      <dl class="dx-late">${s.kept.rows.map((x) => html`<dt>${x.no}번에 쓴 답</dt><dd>${x.answer}</dd>`)}</dl></div>` : ""}
    ${s.cut?.length ? html`<div role="alert" data-testid="dx-cut">${s.cut.map((no) => html`<p class="dx-warn">${no}번 답은 ${ANSWER_MAX.toLocaleString()}자를 넘어 앞 ${ANSWER_MAX.toLocaleString()}자까지만 제출되었습니다.</p>`)}
      <p class="note">쓴 글 전체는 [답 파일 내려받기]로 이 PC 에 남길 수 있습니다. [다음 응시자]를 누르면 없어지니, 먼저 내려받고 손을 들어 선생님께 알려 주세요.</p></div>` : ""}
    <p class="note">결과는 선생님이 확인한 뒤 알려 드립니다. 이 화면에서는 점수를 볼 수 없습니다.</p>
    <div class="dx-btns">${s.cut?.length || s.kept ? html`<button class="btn" data-testid="dx-cut-download" @click=${on.download}>답 파일 내려받기</button>` : ""}<button class="btn pri" @click=${on.next}>다음 응시자</button></div>
  </section>`;
}
