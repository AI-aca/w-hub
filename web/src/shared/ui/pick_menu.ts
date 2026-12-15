// 공용 펼침 목록 부품 하나: 단추(지금 고른 것 + 펼침 표시 ▾)를 누르면 아래에 목록이 열리고 하나를 고른다.
//   키보드: 단추에서 Enter·Space·↓ = 열고 지금 것에 초점 · 목록에서 ↑↓·Home·End = 옮김, Enter·Space = 고름, Esc = 닫고 단추로, Tab = 닫음.
//   목록 밖을 누르면 닫힌다. 단추 글이 길면 단추 안에서 말줄임(전체 이름은 title 과 목록에). 모양은 app.css .pickm.
//   처음 쓰는 곳: 위 띠 작업공간 바꾸기(좁은 폭에서 접었을 때, shell/layout.ts).
import { html, nothing, type TemplateResult } from "lit-html";

export interface PickItem { key: string; label: string }
export interface PickMenu {
  /** 화면 안에서 겹치지 않는 이름(목록 id 에 씀) */ id: string;
  /** 무엇을 고르는지(읽기 프로그램용, 예: '작업공간 바꾸기') */ name: string;
  items: PickItem[];
  /** 지금 고른 것의 key */ on: string;
  onPick: (key: string) => void;
  redraw: () => void;
  cls?: string;
}

let openId = "";
let redrawOpen: (() => void) | null = null;
const close = () => { if (!openId) return; openId = ""; const r = redrawOpen; redrawOpen = null; r?.(); };
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => { if (openId && !(e.target as Element | null)?.closest?.(`[data-pickm="${openId}"]`)) close(); }, true);
}

const items = (id: string) => [...document.querySelectorAll<HTMLButtonElement>(`#${id}-list [role=menuitemradio]`)];
// 목록이 이미 그려져 있으면 바로 옮긴다(곧이어 누른 Enter 가 옮긴 것을 고르도록). 막 연 참이면 그려진 뒤에.
function focusItem(id: string, which: "on" | "first" | "last" | number): void {
  const go = (): boolean => {
    const all = items(id);
    if (!all.length) return false;
    const i = which === "on" ? Math.max(0, all.findIndex((b) => b.getAttribute("aria-checked") === "true")) : which === "first" ? 0 : which === "last" ? all.length - 1 : (which + all.length) % all.length;
    all[i].focus();
    return true;
  };
  if (!go()) requestAnimationFrame(go);
}

export function pickMenu(o: PickMenu): TemplateResult {
  const open = openId === o.id;
  const cur = o.items.find((i) => i.key === o.on) ?? o.items[0];
  const show = () => { openId = o.id; redrawOpen = o.redraw; o.redraw(); focusItem(o.id, "on"); };
  const btnKey = (e: KeyboardEvent) => { if (["ArrowDown", "Enter", " "].includes(e.key)) { e.preventDefault(); if (!open) show(); else focusItem(o.id, "on"); } };
  const toBtn = () => { close(); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`#${o.id}-btn`)?.focus()); };
  const listKey = (e: KeyboardEvent) => {
    const all = items(o.id), i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") { e.preventDefault(); focusItem(o.id, i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusItem(o.id, i - 1); }
    else if (e.key === "Home") { e.preventDefault(); focusItem(o.id, "first"); }
    else if (e.key === "End") { e.preventDefault(); focusItem(o.id, "last"); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toBtn(); }
    else if (e.key === "Tab") close();
  };
  const pick = (k: string) => { toBtn(); if (k !== o.on) o.onPick(k); };
  return html`<div class="pickm ${o.cls ?? ""}" data-pickm=${o.id}>
    <button id=${`${o.id}-btn`} class="pickm-btn" aria-haspopup="menu" aria-expanded=${open ? "true" : "false"} aria-controls=${`${o.id}-list`}
      aria-label=${`${o.name}: ${cur?.label ?? ""}`} title=${cur?.label ?? ""} @click=${() => (open ? close() : show())} @keydown=${btnKey}>
      <span class="pickm-v">${cur?.label ?? ""}</span><i aria-hidden="true">▾</i></button>
    ${open ? html`<div id=${`${o.id}-list`} class="pickm-list" role="menu" aria-label=${o.name} @keydown=${listKey}>${o.items.map((i) => html`
      <button role="menuitemradio" aria-checked=${i.key === o.on ? "true" : "false"} tabindex="-1" @click=${() => pick(i.key)}>${i.label}</button>`)}</div>` : nothing}
  </div>`;
}
