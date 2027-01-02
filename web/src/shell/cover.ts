// 덮개(틀377, 총괄 결정 01-02): 다른 탭에서 로그아웃하거나 다른 계정으로 로그인했는데 이 탭에 저장하지 않은 글이 있을 때. 글은 버리지 않되 화면의 학생 자료는 가리고 창 하나만 보인다.
//   닫기 단추가 없고 Esc · 바깥 누름 · 뒤로 가기로 닫혀도 다시 뜬다. 앞 분이 다시 로그인하면 main.ts 가 걷는다(uncover).
import { html } from "lit-html";
import { topDialog } from "../shared/ui/dialog";
import { errMsg, openChoice } from "../shared/ui/ui";

/** title · text = 무슨 일인지 · who = 이 화면을 연 분 · drop = 글을 버리는 단추 · google = 이 상자에 구글 로그인 단추를 그린다 */
export interface Cover { title: string; text: string; who: string; drop: string; onDrop: () => void; google: (el: HTMLElement) => Promise<void> }
let now: Cover | null = null, box: { close: () => void; redraw: () => void; el: Element | null } | null = null, pick = false, said = "";

function open(): void {
  const was = box, c = now!;
  box = null; was?.close();
  const h = openChoice(c.title, () => html`<div class="db"><p>${c.text}</p>
      ${pick ? html`<p class="note">${c.who} 계정으로 로그인해 주세요.</p><div class="cover-g"></div>` : ""}<p class="cover-say" role="alert">${said}</p></div>
    <div class="df"><button class="btn" @click=${() => c.onDrop()}>${c.drop}</button>${pick ? "" : html`<button class="btn pri" @click=${login}>앞 계정으로 다시 로그인해 이어 쓰기</button>`}</div>`,
  { size: "m", leave: null, onClose: () => { if (box?.close === h.close && now) open(); } });
  box = { ...h, el: topDialog() };
  box.el?.classList.add("cover");
  if (pick) button();
}
function button(): void { const el = box?.el?.querySelector<HTMLElement>(".cover-g"); if (el && now) now.google(el).catch((e: unknown) => coverSay(errMsg(e))); }
function login(): void { pick = true; said = ""; box?.redraw(); button(); }

/** 덮는다. 이미 덮여 있으면 글이 바뀌었을 때만 다시 그리고, 다른 창이 위에 떴으면 맨 위로 올린다 */
export function cover(c: Cover): void {
  const same = now?.title === c.title;
  if (!same) { pick = false; said = ""; }
  now = c;
  document.documentElement.classList.add("covered");
  if (!same || !box || topDialog() !== box.el) open();
}
/** 덮개 안에 까닭 한 줄 */
export function coverSay(msg: string): void { said = msg; box?.redraw(); }
export function uncover(): void {
  now = null; document.documentElement.classList.remove("covered");
  const was = box; box = null; was?.close();
}
