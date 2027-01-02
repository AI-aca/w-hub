// [저장]을 보낸 뒤 답을 받기 전에 화면을 옮기려 할 때(창이 아닌 카드 — 리포트 기간 · 새 학기 반 배정 · 평가·경보 기준).
//   고친 것이 있다고 묻지 않고 답을 기다린다("저장하는 중입니다…"). 저장되면 그대로 옮기고, 거절 · 끊김이면 머무른다(까닭은 그 카드가 알린다).
//   15초가 넘으면 그때 묻는다. 화면은 saveWait() 하나를 두고 보내기 앞에서 start(), 답을 받자마자 done(됐는가)을 부르고 guardLeave 의 saving 에 now 를 넘긴다.
import { html, type TemplateResult } from "lit-html";
import { after, toast } from "./ui";

/** 물음 글은 화면을 옮길 때의 말로 적는다. 로그아웃(now 없음)이면 여기 한 곳에서 로그아웃 말로 바꾼다. 글 앞쪽에는 사람이 쓴 값이 섞일 수 있어 마지막 '옮기면 · 옮겨도'만 */
export const wordsFor = (now: string | undefined, s: string): string => now !== undefined ? s
  : s.replace(/(?:다른 학생으로 )?옮기면(?![\s\S]*옮기면)/, "로그아웃하면").replace(/옮겨도(?![\s\S]*옮겨도)/, "로그아웃해도").replace(/옮기기$/, "로그아웃");

/** 화면을 옮기기 바로 앞(묻기 전 · 그리기 전): 본문에서 쓰던 글 칸을 떠나게 해, 그 저장이 앞 화면의 것(과정 · 학기 · 시험)으로 나가고 틀린 값은 떠나기 전에 빨간 칸이 되게 한다(틀110, 총괄 01-01).
 *  뒤로 가기는 칸을 떠나지 않은 채 옮긴다 — 두면 칸이 지워지면서 저장이 불리는데 그때는 화면 값이 이미 새 과정이고, 빨간 칸은 옮긴 뒤에 생겨 다른 화면에서 늦게 물었다.
 *  old = 떠나는 주소: 주소는 벌써 바뀌어 있으므로 칸을 떠나는 동안만 되돌려 둔다(칸의 처리가 부르는 다시 그리기가 새 화면을 먼저 그리지 않게) */
function leaveCell(old: string): void {
  const el = document.activeElement, now = location.hash;
  if (!(el instanceof HTMLElement && el.closest("main") && el.matches("textarea, input:not([type=checkbox], [type=radio])"))) return;
  history.replaceState(history.state, "", old);
  try { el.blur(); } finally { history.replaceState(history.state, "", now); }
}
/** 마지막으로 그린 화면의 주소(main.ts draw 가 적음) */
let shown = "";
export const shownAt = (): void => { shown = location.hash; };
export const shownHash = (): string => shown || location.hash;
/** 쓰던 칸을 먼저 떠나게 할 옮김인가: 화면이 바뀌거나, 뒤로 · 앞으로 가기면(? 뒤만 바뀌어도). 화면이 스스로 바꾼 조건(찾기 칸 …)이면 둔다. cur → at = 기록 칸 번호(dialog.ts).
 *  주소가 바뀌는 바로 그때(popstate)와 그 신호(hashchange) 두 번 부른다 — 신호는 조금 늦게 와서, 그 틈에 늦게 온 답이 새 화면을 먼저 그리면 쓰던 칸이 지워졌다(01-01, shell/fresh.ts 와 같은 틈) */
export function leaveFirst(old: string, cur: number, at: number | undefined): void {
  const path = (h: string) => h.split("?")[0];
  if (path(old) !== path(location.hash) || (at != null && at !== cur)) leaveCell(old);
}
/** 지금 새로 불러오면 잃는 것(쓰던 글 · 보내는 중인 저장)이 있는가 — 창을 닫을 때 화면마다 거는 경고(beforeunload)에 그대로 묻는다(새 목록을 따로 두지 않게) */
export const wouldLose = (): boolean => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
/** '저장됐는지 알 수 없습니다' 띠(net.ts)의 끝 글: 화면에 잃을 글이 있으면 [다시 불러오기]를 권하지 않는다 */
const LOOK = "저장됐는지 확인하려면 [다시 불러오기]를 누르세요.", KEPT = "쓴 글은 이 화면에 남아 있습니다. 같은 화면의 저장을 다시 눌러 주세요.";
export const unsureMsg = (msg: string): string => `저장됐는지 알 수 없습니다: ${msg} ${LOOK}`;
/** 띠를 띄운 뒤 화면이 실패를 다 받고 나서('저장하는 중' 표시가 풀린 뒤) 본다 */
export const keptWords = (band: HTMLElement): void => { const s = band.firstElementChild; if (s?.textContent?.endsWith(LOOK) && wouldLose()) s.textContent = s.textContent.slice(0, -LOOK.length) + KEPT; };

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

// ── 누른 화면을 떠났는가(할 일 142번): 단추를 누르거나 표에 붙여넣고 서버의 답을 기다리는 사이 화면을 옮기면, 늦게 온 답이 옮겨 간 화면 위에 확인 창을 띄웠다 ──
//   net.ts 가 누름 · 요청 · 답을 알려 주고, 확인 창(dialog.ts ask)이 묻기 전에 본다. 다른 창(openDialog · openChoice · 종이)은 여는 쪽이 leftScreen 한 줄로 고른다. 아는 것은 '누름을 처리하는 동안'과 '그 누름의 답을 받은 코드가 같은 차례 안에 하는 일'뿐이다
//   — 떠날 때 묻는 창 · 타이머 · 칸 저장처럼 누름에서 이어지지 않은 곳은 모르는 것으로 두고 막지 않는다.
/** at = 그 요청을 보낸 화면(? 뒤 조건은 빼고) · left = 기다리는 사이 떠남 · told = 묻지 않았다고 알림(실패 띠가 같은 일을 또 알리지 않게) */
export interface Press { at: string; left: boolean; told?: boolean }
let press: Press | null = null;
const pathNow = (): string => location.hash.split("?")[0];
const during = (p: Press | null): Press | null => { press = p; if (p) after(0, () => { if (press === p) press = null; }); return p; };
/** 사람이 눌렀다(붙여넣기도) */
export const pressOpen = (): void => { during({ at: pathNow(), left: false }); };
/** 다음 입력 · 화면 옮김이 왔다: 앞 누름에서 이어지는 일이 아니다. 막지 말아야 할 물음(사람이 넣은 값을 두고 묻는 것 — 막으면 그 값이 말없이 버려진다)은 ask() 앞에 이 한 줄을 부른다 */
export const pressEnd = (): void => { press = null; };
/** 요청을 보낸다: 누름에서 이어졌으면 지금 화면을 적어 둔다(누름의 처리가 스스로 화면을 옮긴 것은 떠난 것이 아니다) */
export const pressSent = (): Press | null => press && { at: pathNow(), left: press.left };
/** 그 답이 왔다 */
export const pressBack = (p: Press | null | undefined): Press | null => during(p ? { at: pathNow(), left: p.left || p.at !== pathNow() } : null);
/** 내 칸 저장이 끝나기를 기다린 뒤(cell_queue.ts mySaves) 앞 누름을 잇는다. 그 순간 다른 누름이 적혀 있어도 덮는다 — 옮겨 간 화면이 새로 받은 목록의 답이 '이 화면에서 누름'을 적어 두어, 떠난 화면의 확인 창이 떴다.
 *  덮인 누름의 물음은 막히지 않는다: 제 차례에 이미 끝났거나, 제 답이 올 때 다시 적는다 */
export const pressAgain = (p: Press | null): void => { if (p) pressBack(p); };
/** 묻지 않은 일의 이름: 확인 창의 제목. 단추 글이 기본 글(계속 · 확인)이 아니고 제목에 없으면 덧붙인다 — 제목이 까닭만 말하는 창이 있다('다른 분이 먼저 저장했습니다' · '그래도 저장') */
export const askName = (title: string, ok: string): string => (ok === "계속" || ok === "확인" || title.includes(ok) ? title : `${title} · ${ok}`);
/** 답을 기다린 뒤 창을 열기 바로 앞에 한 줄: if (leftScreen("save")) return; — 누른 화면을 떠났으면 true(창을 열지 않는다).
 *  "view" = 보기만 하는 창: 말없이 · "save" = 저장 · 삭제 · 보내기를 묻는 창: 하지 않았다고 알린다. 저장되지 않은 것이나 새로 만든 것을 알리는 창에는 쓰지 않는다(막으면 모르고 지나간다).
 *  name = 하려던 일의 이름(알림 맨 앞에 [이름]. 없으면 글만) — ask() 가 아닌 창은 여는 쪽이 적는다.
 *  답을 받은 코드가 이어서(타이머 없이) 부를 때만 안다 — 모르면 false 라 전처럼 열린다. ask() 는 안에서 이미 본다 */
export function leftScreen(kind: "view" | "save", name = ""): boolean {
  if (!press?.left) return false;
  if (kind === "save") { press.told = true; toast(`${name && `[${name}] `}화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.`, "warn", { away: true }); }
  return true;
}
