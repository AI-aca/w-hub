// 저장하는 창 · 화면(저장하는 동안 칸을 잠그지 않음)에서 저장 중에 더 쓴 글 지키기(고칠 것 29번, 12-27):
//   저장이 끝났다고 창을 닫거나 새로 받은 값으로 칸을 덮으면, 누른 뒤에 쓴 글이 '저장했습니다'와 함께 물음 없이 사라졌다.
//   쓰는 법: 보내기 바로 앞에서 const more = typedMore(() => 칸의 값들) → 답을 받은 뒤 more() 가 참이면 닫지 않고(덮지 않고) 새 판 번호만 받아 두고 MORE 를 보인다.
import { html, nothing, type TemplateResult } from "lit-html";

export const MORE = "저장했습니다. 저장하는 동안 더 고친 내용은 아직 저장 전입니다. [저장]을 한 번 더 누르세요.";
/** 지금부터 값이 바뀌었는지 */
export function typedMore(now: () => unknown): () => boolean {
  const at = JSON.stringify(now());
  return () => JSON.stringify(now()) !== at;
}
/** 창 안의 알림 줄(더 고친 것이 남았을 때만) */
export const moreNote = (on: boolean): TemplateResult | typeof nothing => on ? html`<div class="callout al-in" role="status" data-testid="typed-more">${MORE}</div>` : nothing;
