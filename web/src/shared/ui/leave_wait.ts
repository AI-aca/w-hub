// [저장]을 보낸 뒤 답을 받기 전에 화면을 옮기려 할 때(창이 아닌 카드 — 리포트 기간 · 새 학기 반 배정 · 평가·경보 기준).
//   고친 것이 있다고 묻지 않고 답을 기다린다("저장하는 중입니다…"). 저장되면 그대로 옮기고, 거절 · 끊김이면 머무른다(까닭은 그 카드가 알린다).
//   15초가 넘으면 그때 묻는다. 화면은 saveWait() 하나를 두고 보내기 앞에서 start(), 답을 받자마자 done(됐는가)을 부르고 guardLeave 의 saving 에 now 를 넘긴다.
import { html, type TemplateResult } from "lit-html";
import { after } from "./ui";

/** 물음 글은 화면을 옮길 때의 말로 적는다. 로그아웃(now 없음)이면 여기 한 곳에서 로그아웃 말로 바꾼다. 글 앞쪽에는 사람이 쓴 값이 섞일 수 있어 마지막 '옮기면 · 옮겨도'만 */
export const wordsFor = (now: string | undefined, s: string): string => now !== undefined ? s
  : s.replace(/(?:다른 학생으로 )?옮기면(?![\s\S]*옮기면)/, "로그아웃하면").replace(/옮겨도(?![\s\S]*옮겨도)/, "로그아웃해도").replace(/옮기기$/, "로그아웃");

const SHOW = 300, LONG = 15_000;
export interface SaveWait {
  /** 보내는 중이면 답을 기다리는 약속(true = 저장됨), 아니면 null */
  now: () => Promise<boolean> | null;
  /** 보내기 바로 앞에서 부른다. 돌려준 것은 답을 받은 때 한 번(뒤의 다시 읽기는 기다리지 않게) */
  start: () => (ok: boolean) => void;
  /** [그래도 옮기기] 뒤: 이 저장을 더 기다리지 않는다(같은 옮기기를 또 막지 않게) */
  drop: () => void;
}
export function saveWait(): SaveWait {
  let p: Promise<boolean> | null = null;
  return { now: () => p, drop: () => { p = null; }, start: () => {
    let end!: (ok: boolean) => void;
    const mine = p = new Promise<boolean>((f) => { end = f; });
    return (ok) => { if (p === mine) p = null; end(ok); };
  } };
}

type Open = (title: string, body: (close: () => void) => TemplateResult, opt: { size: "s"; leave: null; onClose: () => void }) => { close: () => void };
/** 답을 기다린다. out = 로그아웃(글만 다름) · saved = 저장됨 · force = 답 없이 옮기기 · stay = 머무르기(거절 · 끊김 포함). open = 공용 고르기 창(dialog.ts openChoice) */
function waitSave(ps: Promise<boolean>[], open: Open, out: boolean): Promise<"saved" | "force" | "stay"> {
  return new Promise((resolve) => {
    let over = false, box: { close: () => void } | null = null;
    const fin = (r: "saved" | "force" | "stay") => { if (over) return; over = true; off1(); off2(); box?.close(); resolve(r); };
    /** 창을 바꿔 띄운다. 어떤 길로 닫아도(Esc · X · 바깥 누름) 머무르기 */
    const show = (title: string, msg: string, force: boolean) => {
      const was = box; box = null; was?.close();
      const me = box = open(title, (close) => html`<div class="db" role="status">${msg}</div><div class="df"><div class="sp"></div>
        ${force ? html`<button class="btn" @click=${() => { fin("force"); }}>${out ? "그래도 로그아웃" : "그래도 옮기기"}</button>` : ""}<button class="btn pri" @click=${close}>머무르기</button></div>`,
      { size: "s", leave: null, onClose: () => { if (box === me) fin("stay"); } });
    };
    const off1 = after(SHOW, () => show("저장하는 중입니다…", out ? "저장이 끝나면 로그아웃합니다." : "저장이 끝나면 화면을 옮깁니다.", false));
    const off2 = after(LONG, () => show(out ? "로그아웃할까요?" : "화면을 옮길까요?", `저장을 보냈지만 답을 아직 받지 못했습니다. ${out ? "로그아웃하면" : "옮기면"} 저장됐는지 이 화면에서 확인할 수 없습니다.`, true));
    void Promise.all(ps).then((xs) => fin(xs.every(Boolean) ? "saved" : "stay"));
  });
}

interface Held { saving?: () => Promise<boolean> | null; discard: (now?: string) => void }
/** 옮겨도 되는가: 보내는 중인 저장이 있으면 답을 기다린 뒤, 남은 것이 있을 때만 묻는다. gs · left = 그때그때 다시 본 것(기다리는 사이 저장되어 물을 것이 없어질 수 있음) */
export async function leaveOk(open: Open, gs: () => Held[], left: () => boolean, question: () => Promise<boolean>, now?: string): Promise<boolean> {
  const wait = gs().filter((g) => g.saving?.());
  if (wait.length) {
    const r = await waitSave(wait.map((g) => g.saving!()!), open, now === undefined);
    if (r === "stay") return false;
    if (r === "force") for (const g of wait) g.discard(now);
    if (!left()) return true;
  }
  if (!await question()) return false;
  for (const g of gs()) g.discard(now);
  return true;
}
