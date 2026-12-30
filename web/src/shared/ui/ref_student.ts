// 참고용 학생(외고·국제고 입시 — 작업공간 B): 자소서 · 면접(예상질문 · 공통과제 · 모의면접) · 합격 결과 · 문자 · 링크를 쓰지 않는다(옛 사이트와 같게).
//   서버도 같은 동작을 거절한다(lib/admission_work.ts mustManage). 생기부 보기 · 점수 · 학생 정보 고치기 · 참고 표시 풀기는 그대로. 이미 든 자료는 지우지 않는다.
//   입시 화면과 학생 화면이 같은 글을 쓰도록 한 곳에 둔다. 작업공간 A 는 이 규칙을 쓰지 않는다(지금처럼 자소서 칸 · 링크 · 문자만).
import { html, type TemplateResult } from "lit-html";
import { ask } from "./ui";

export const REF_MSG = "참고용 학생은 쓰지 않습니다";
/** 목록 칸: '-' (올리면 까닭) */
export const refDash = (): TemplateResult => html`<span class="note" data-ref title=${REF_MSG}>-</span>`;

/** '참고용 학생' 체크칸을 바꿀 때: 켤 때만 먼저 묻고(옛 사이트와 같음) 그만두면 체크를 되돌린다. need = 묻는 작업공간(B)인가 */
export const refPick = (need: boolean, set: (on: boolean) => void) => async (e: Event): Promise<void> => {
  const el = e.target as HTMLInputElement, on = el.checked;
  if (!on || !need) { set(on); return; }
  const yes = await ask("참고용 학생으로 표시", "참고용 학생은 자소서·면접(예상질문·공통과제·모의면접)·합격 결과·문자·링크를 쓰지 않습니다. 이미 있는 자료는 삭제하지 않고 그대로 둡니다. 생기부와 점수는 그대로 봅니다.", "참고용으로 표시");
  set(yes); el.checked = yes;
};
