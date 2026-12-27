// 긴 안내 한 줄을 화면에 늘어놓지 않고 [설명]을 눌러(또는 키보드로) 펼쳐 보는 작은 풍선(항목 117 — 총괄 msg_cf40a2eaba08 · 짜임 글 Zj4Wq8Rt2Kp6Ym3).
//   글자 없는 단추(물음표 그림만)는 두지 않는다(틀 기준) — 누르는 곳은 글자 [설명]. 브라우저 기본 펼침(details)이라 스크립트 없이 열고 닫힌다.
import { html, type TemplateResult } from "lit-html";

/** 펼친 풍선이 창 오른쪽 끝을 넘으면 넘은 만큼 왼쪽으로 옮긴다(오른쪽 칸의 [설명] — 1280 에서 글이 잘려 읽을 수 없었다) */
function inside(e: Event): void {
  const d = e.target as HTMLDetailsElement, b = d.querySelector<HTMLElement>(".qtip-b");
  if (!b) return;
  b.style.left = "";
  if (!d.open) return;
  const over = b.getBoundingClientRect().right + 8 - document.documentElement.clientWidth;
  if (over > 0) b.style.left = `${-Math.ceil(over)}px`;
}

export function qtip(text: string | TemplateResult, label = "설명"): TemplateResult {
  return html`<details class="qtip" @toggle=${inside}><summary>${label}</summary><div class="qtip-b" role="note">${text}</div></details>`;
}
