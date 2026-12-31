// 같은 알림은 한 화면에 하나(화면_기준 4-6, 총괄 12-24): 창 안에 이미 보인 글을 오른쪽 아래 알림으로 또 띄우지 않는다.
//   이 파일은 (1) 어떤 글이 지금 '보이는' 알림(role=alert)에 이미 있는지, (2) 창 안 오류 줄(.dlg-err)을 맡는다. 부르는 곳: dialog.ts(창) · ui.ts(알림).
import { after } from "./ui";

/** 지금 화면에 보이는가 — 굴려서 밖으로 나간 것은 보이지 않는 것으로 친다(그 글을 믿고 다른 알림을 끄면 아무 데도 안 보임) */
function inView(el: Element): boolean {
  if (!el.getClientRects().length) return false;
  const r = el.getBoundingClientRect();
  let top = 0, bottom = innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === "visible") continue;
    const b = p.getBoundingClientRect();
    top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom);
  }
  return Math.min(r.bottom, bottom) - Math.max(r.top, top) >= Math.min(r.height, 16);
}
/** root 안의 보이는 알림(role=alert)이 이 글을 이미 말하고 있는가. 알림 상자(#toasts)와 실패 띠(#net — 스스로 겹친 것을 거둠, net.ts)는 세지 않는다 */
export const saidIn = (root: ParentNode, msg: string, skip: Element | null = null): boolean => saidCount(root, msg, skip) > 0;
/** 그런 알림의 수 */
export const saidCount = (root: ParentNode, msg: string, skip: Element | null = null): number =>
  [...root.querySelectorAll("[role=alert]")].filter((x) => x !== skip && !x.closest("#toasts, #net") && (x.textContent ?? "").includes(msg) && inView(x)).length;

/** 이보다 빨리 사라지면 읽지 못한 것으로 친다 */
const READ_MS = 1000;
/** 칸을 치는 중에 온 실패 글은 이만큼은 남긴다(다음 글자를 치자마자 지워져 못 보는 일이 없게) */
const KEEP_MS = 3000;

export interface ErrRow {
  /** 글을 적는다. 창 안에 보이면 true(오류 줄이나 본문의 같은 글). lost = 읽을 틈 없이 창이 닫히면 그 글로 부를 것 */
  set: (msg: string, lost: (msg: string) => void) => boolean;
  /** 본문을 다시 그린 뒤: 본문이 같은 글을 스스로 보이면 오류 줄은 숨긴다 */
  show: () => void;
  /** 다시 고치기 시작함(soft = 칸을 침) · 단추를 누름 → 앞 실패 글을 지운다 */
  clear: (soft?: boolean) => void;
  /** 실패 띠(#net)가 까닭 why 를 말함 → 같은 까닭의 오류 줄은 거둔다(앞에 '저장하지 못했습니다: '가 붙은 것도 — 띠의 '저장됐는지 알 수 없습니다'가 맞는 말). 다른 글과 같이 보이면 똑같은 글 한 줄만 */
  said: (why: string) => void;
  /** 창이 닫힘 */
  closed: () => void;
}
export function errRow(d: HTMLElement): ErrRow {
  let msgs: string[] = [], at = 0, lost: (msg: string) => void = () => {}, gen = 0;
  const show = () => {
    const el = d.querySelector<HTMLElement>(":scope > .dlg-err");
    if (!el) return;
    // 창 본문이 같은 글을 이미 자기 알림(role=alert)으로 보이고 있으면 오류 줄은 숨긴다(같은 글 두 번). 숨었거나 굴려서 안 보이는 본문 알림은 세지 않는다 — 둘 다 안 보이지 않게(확인 검수 L-A)
    const on = msgs.length > 0 && !msgs.every((m) => saidIn(d, m, el));
    el.textContent = msgs.join("\n"); el.hidden = !on;
    if (on) el.setAttribute("role", "alert"); else el.removeAttribute("role"); // 비어 있거나 숨길 때는 알림 자리로 세지 않게(화면 읽기·시험)
  };
  const wipe = () => { gen++; if (msgs.length) { msgs = []; show(); } };
  return {
    show,
    set: (msg, onLost) => {
      // 한꺼번에(1초 안) 난 다른 실패는 줄을 바꿔 같이 보인다 — 알림이 쌓이던 것처럼 앞 글을 잃지 않게
      msgs = msgs.length && Date.now() - at < READ_MS ? [...msgs.filter((m) => m !== msg), msg] : [msg];
      at = Date.now(); lost = onLost; gen++;
      show();
      requestAnimationFrame(show); // 본문은 실패 뒤에 다시 그려진다
      const el = d.querySelector(":scope > .dlg-err");
      return !!el && el.getClientRects().length > 0 || saidIn(d, msg, el);
    },
    clear: (soft = false) => {
      const left = KEEP_MS - (Date.now() - at), g = gen;
      if (!msgs.length) return;
      if (soft && left > 0) after(left, () => { if (g === gen) wipe(); }); else wipe();
    },
    said: (why) => {
      if (!why || !msgs.length) return;
      if (msgs.every((m) => m.endsWith(why))) wipe();
      else if (msgs.includes(why)) { msgs = msgs.filter((m) => m !== why); show(); } // 여러 줄이 같이 보일 때는 그 글 한 줄만(두 칸이 함께 한도를 넘겼다가 하나만 줄임)
    },
    closed: () => { const l = msgs; msgs = []; gen++; if (Date.now() - at < READ_MS) for (const m of l) lost(m); },
  };
}

/** 화면(알림 · 본문 · 창 · 시작 틀)이 이 실패 글을 이미 보이고 있는가 — 공용 실패 띠를 겹치지 않게(net.ts fail) */
export function shownSomewhere(msg: string): boolean {
  const key = msg.slice(0, 24);
  // .gatepage = 시작·로그인 틀(시작 요청이 실패하면 그 화면이 까닭과 [다시 시도]를 보인다 — 띠를 겹치지 않게)
  for (const el of document.querySelectorAll<HTMLElement>("#toasts .toast.bad, main, dialog[open], .gatepage")) if (el.innerText.includes(key)) return true;
  return false;
}
