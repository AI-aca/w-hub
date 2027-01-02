// 공용 창 부품(화면_기준 4-6): 가운데 창(openDialog) · 옆 창(openSheet) · 확인 창(ask).
// 셋 다 같은 규칙: [닫기]·Esc·바깥 누르기·아래 줄 [취소]로 닫힘 — 창 안 입력 칸을 고쳤으면 먼저 묻는다(화면이 dirty 를 넘기면 그것이 앞선다),
// 커서는 창 안에만, 닫으면 연 단추로 커서가 돌아감, 뒤 화면은 안 움직임, 화면(주소의 경로)을 옮기면 닫힘,
// 좁은 화면(767 이하)은 화면 가득, 움직임은 변수(--dur-*·--ease-*). 창 위에 겹칠 수 있는 것은 확인 창(ask)과 고르기 창(openChoice — 단추로 고르는 확인 창)뿐이다(뼈대 9절).
// 알림(toast) 상자는 하나: 창이 열려 있으면 맨 위 창 안으로 옮겨 붙고(창 밖은 비활성이라 거기 두면 읽히지도 눌리지도 않음), 창이 닫히면 본문으로 돌아간다.
// 기다림·실패 자리(#net, shared/ui/net.ts — 불러오는 띠·8초 안내·실패 띠)도 같은 길(raiseToasts)로 맨 위 창 안에 붙는다(#161 검수 중간 1).
// 실패 알림은 그 창의 오류 줄에만 적는다(오른쪽 아래 알림과 겹치지 않게 — dlgerr.ts, 총괄 12-24). 고친 창이 열린 채 화면을 옮기려 하면 옮기기 전에 묻는다(확인 검수 M-B).
import { watchBelow } from "./dialog_below";
import { html, nothing, render, type TemplateResult } from "lit-html";
import { logo } from "../core/brand";
import { onlyHere, parseRoute, replaceHash } from "../core/route";
import { type ErrRow, errRow } from "./dlgerr";
import { leaveFirst, leaveOk, pressLeft, shownHash, wordsFor } from "./leave_wait"; import { toast } from "./ui";

export type DialogSize = "s" | "m" | "l";
export interface DialogOpt {
  /** 창 크기: s 작음(확인·짧은 안내) · m 보통(입력 한 묶음, 기본) · l 큼(표·사용법) */
  size?: DialogSize;
  /** 고친 것이 있는지(있으면 닫을 때 ask() 로 묻는다). 넘기지 않으면 창이 스스로 본다: 열린 뒤 본문의 입력 칸·고르기 칸·체크 칸이 바뀌었고
   *  그 칸이 아직 창 안에 있으면 고친 것(찾기 칸 type=search·data-nodirty 는 빼고). 저장 뒤 닫기(close)는 묻지 않는다 */
  dirty?: () => boolean;
  /** 머리 줄 단추(제목 오른쪽). 주면 ✕ 대신 [닫기] 글자 단추(출력물 보기 창) */
  tools?: () => TemplateResult;
  /** 머리에 그 작업공간의 출력물 로고(사용 안내 창, 화면_기준 4-9) */
  logo?: boolean;
  /** 창에 붙일 class */
  className?: string;
  /** Esc 를 창보다 먼저 받을 것이 창 안에 펼쳐져 있으면 그것만 접고 true(사용 안내의 크게 본 그림). 없으면 false — 그때 창이 닫힌다 */
  escFirst?: () => boolean;
  /** 닫힌 뒤(어떤 길로 닫혀도 한 번) */
  onClose?: () => void;
  /** 주소가 바뀔 때 닫기를 화면이 스스로 한다(출력물 보기 창 — 사람이 닫았는지 주소로 닫혔는지를 화면이 가려야 해서). 없으면 경로가 바뀌면 닫힘 */
  ownRoute?: boolean;
  /** 지금 닫거나 옮기면 따로 물을 글(예: 저장 응답을 기다리는 중 — '옮겨도 저장은 끝까지 됩니다'). 함수가 null 을 주면 보통 물음(고친 것이 있을 때만).
   *  꼭 넘긴다(빠뜨리면 타입 오류 — 항목 117): 서버에 저장하는 창은 savingLeave(바쁨 값), 서버에 쓰지 않는 창(보기·고르기·사용법·닫은 뒤 저장)은 null.
   *  잣대는 '닫으면 사람이 잃는 것이 있는가'. 바쁨은 서버 응답을 받을 때까지만(뒤의 다시 읽기·확인 창은 빼고).
   *  칸 저장 줄(class/log.ts cellSave)로 쓰는 옆 창(평가 대시보드 학생 상세·반 총평)은 null: 창을 닫은 뒤 실패해도 알림·화면 머리 저장 표시([저장 안 됨] 다시 보내기)·충돌 창이
   *  창 없이 보이고, 못 보낸 값은 줄에 보관되어 잃지 않는다. 쓰는 중이라 아직 보내지 않은 글은 dirty 로 묻는다 */
  leave: Leave;
  /** 저장 응답을 기다리는 동안(참) 본문(.db)의 칸을 잠근다 — 저장이 끝나면 닫히는 창에서 그사이 쓴 글이 '저장했습니다'와 함께 사라지지 않게(고칠 것 34번). 아래 줄 단추는 그대로 */
  lock?: () => boolean;
}
/** 창의 닫기·옮기기 물음. null = 따로 묻지 않음(서버에 쓰지 않는 창) */
export type Leave = ((how: "close" | "move") => LeaveAsk | null) | null;
/** 창이 스스로 정하는 닫기·옮기기 물음(제목은 공용 — 닫을까요?·화면을 옮길까요?) */
export interface LeaveAsk { msg: string; go: string; stay: string }
/** 저장하는 창의 leave(공용 글): 저장 응답을 기다리는 동안(busy) 닫거나 옮기면 '저장은 끝까지 됩니다'라고 묻는다. 기다리지 않을 때는 보통 물음 */
export const savingLeave = (busy: () => boolean) => (how: "close" | "move"): LeaveAsk | null => (busy()
  ? { msg: `저장하는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 저장은 끝까지 됩니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null);
/** 바쁨 값이 따로 없는 저장 창의 바쁨: run(redraw, 보내기) 동안 busy. leave: savingLeave(() => b.busy) · 저장·삭제 단추 ?disabled=${b.busy}.
 *  fn 이 sent() 를 부르면 그때 바쁨을 끈다(서버 응답을 받은 뒤의 다시 읽기 동안은 '저장 중'이 아님). 이미 바쁘면 새로 보내지 않고 undefined(겹친 요청 막기) */
export function busyFlag(): { busy: boolean; run: <T>(redraw: () => void, fn: (sent: () => void) => Promise<T>) => Promise<T | undefined> } {
  const b = { busy: false, run: async <T>(redraw: () => void, fn: (sent: () => void) => Promise<T>): Promise<T | undefined> => {
    if (b.busy) return undefined;
    b.busy = true; redraw();
    try { return await fn(() => { b.busy = false; }); } finally { b.busy = false; redraw(); }
  } };
  return b;
}
/** body 에 넘기는 것: close(바로 닫기 — 저장 뒤 등), redraw(다시 그리기), cancel(사람이 닫기 — 바뀐 것이 있으면 묻는다) */
export type DialogBody = (close: () => void, redraw: () => void, cancel: () => void) => TemplateResult;
export interface DialogHandle { close: () => void; redraw: () => void; cancel: () => void }

/** 열린 창(연 차례) — 뒤 화면 멈춤·알림 자리·Esc 는 늘 이 목록에서 계산한다(켜고 끄는 셈이 어긋나 멈춤이 남지 않게 — #156 검수 H-1) */
interface Live { d: HTMLDialogElement; cancel: () => void; close: () => void; err: ErrRow | null; clean: () => void; dirty: () => boolean; plain: boolean; sheet: boolean; leave: Leave; keep?: (now: string) => boolean; escFirst?: () => boolean }
const OPEN: Live[] = [];
const top = (): Live | undefined => OPEN[OPEN.length - 1];
function sync(): void {
  for (let i = OPEN.length - 1; i >= 0; i--) if (!OPEN[i].d.isConnected) OPEN.splice(i, 1);
  document.documentElement.classList.toggle("dlg-open", OPEN.length > 0);
  document.documentElement.classList.toggle("dlg-full", !!top() && !top()!.d.classList.contains("confirm"));
  raiseToasts();
}
/** 알림 상자(#toasts, 하나)를 붙일 곳: 맨 위 창이 있으면 그 창 안(뒤 — lit 이 그리는 곳 밖), 없으면 본문 끝.
 *  창 안에 있어야 창이 열린 동안에도 화면 읽기 프로그램이 읽고 [알림 닫기]가 눌린다(창 밖은 비활성). 상자는 popover(맨 위 층)라 창 안에서도 화면 기준 자리에 그려진다.
 *  가득 창(좁은 화면)에서는 창 머리 줄(제목·✕) 바로 아래에 뜬다(--toast-top) — 머리 줄·아래 단추 줄을 가리지 않게 */
export function raiseToasts(): void {
  if (typeof document === "undefined") return;
  const t = top();
  const host = t ? t.d : document.body;
  // 함께 붙는 상자(#net): 창이 열린 동안만 맨 위 층(popover — 닫힌 popover 는 보이지 않으므로 창이 없으면 속성을 떼고 본문의 보통 자리로). 알림 상자보다 먼저 올려 알림이 위에 오게
  for (const f of FLOATS) {
    if (f.el.parentElement !== host) host.appendChild(f.el);
    if (typeof f.el.showPopover === "function") {
      if (f.el.matches(":popover-open")) f.el.hidePopover();
      if (t) { f.el.setAttribute("popover", "manual"); f.el.showPopover(); } else f.el.removeAttribute("popover");
    }
    f.placed?.();
  }
  const box = document.getElementById("toasts");
  if (!box) return;
  if (box.parentElement !== host) host.appendChild(box);
  placeToasts();
  if (typeof box.showPopover !== "function") return;
  if (box.matches(":popover-open")) box.hidePopover();
  box.showPopover();
}
/** 알림 상자와 같은 규칙으로 맨 위 창 안에 붙을 상자(한 번 등록). placed = 옮긴 뒤 자리를 다시 잴 함수(그 상자의 몫) */
const FLOATS: { el: HTMLElement; placed?: () => void }[] = [];
export function floatWithDialogs(el: HTMLElement, placed?: () => void): void {
  if (!FLOATS.some((f) => f.el === el)) FLOATS.push({ el, placed });
  raiseToasts();
}
/** 지금 맨 위 창(없으면 null) — 함께 붙는 상자가 자리를 잴 때 */
export const topDialog = (): HTMLDialogElement | null => top()?.d ?? null;
/** 창이 열려 있을 때 알림 자리를 잰다: 가득 창(좁은 화면)은 머리 줄 바로 아래(--toast-top), 그 밖의 창·옆 창은 아래 단추 줄(.df) 바로 위(--toast-bottom)
 *  — 긴 창에서 실패 알림이 [저장]·[취소]를 덮지 않게(#156 확인 검수 중간 1).
 *  가득 창은 같이 붙은 상자(#net 의 띠·8초 안내)가 보이면 그 아래 — 알림이 실패 띠를 덮지 않게(#161 390 시험). 그 상자의 높이가 바뀌면(net.ts place) 다시 부른다. 알림이 날 때·창이 열리고 닫힐 때·화면 크기가 바뀔 때 다시 잰다 */
export function placeToasts(): void {
  const box = typeof document === "undefined" ? null : document.getElementById("toasts");
  if (!box) return;
  const t = top();
  const head = t?.d.querySelector(":scope > .dh");
  if (t && head) {
    let y = head.getBoundingClientRect().bottom;
    for (const f of FLOATS) if (f.el.parentElement === t.d) { const r = f.el.getBoundingClientRect(); if (r.height > 0) y = Math.max(y, r.bottom); }
    box.style.setProperty("--toast-top", `${Math.round(y) + 8}px`);
  } else box.style.removeProperty("--toast-top");
  const foot = t ? [...t.d.querySelectorAll<HTMLElement>(".df")].find((x) => x.closest("dialog") === t.d && x.getClientRects().length > 0) : undefined;
  if (foot) box.style.setProperty("--toast-bottom", `${Math.max(0, Math.round(innerHeight - foot.getBoundingClientRect().top)) + 8}px`); else box.style.removeProperty("--toast-bottom");
}
if (typeof addEventListener === "function") addEventListener("resize", placeToasts);
/** 맨 위 창의 오류 줄에 글을 적는다. toast(…, "bad") 가 부른다 — 창을 여는 화면마다 오류 자리를 따로 만들지 않게.
 *  창 안에 보였으면 true(그러면 오른쪽 아래 알림은 띄우지 않는다). 창이 없거나 확인 창(답하면 곧 닫힘)이면 false. lost = 읽을 틈 없이 창이 닫힐 때 부름 */
export const dialogError = (msg: string, lost: (msg: string) => void): boolean => top()?.err?.set(msg, lost) ?? false;
/** 실패 띠(net.ts)가 까닭 why 를 말함 → 맨 위 창의 같은 까닭 오류 줄은 거둔다 */
export const dialogSaid = (why: string): void => top()?.err?.said(why);
/** 열린 창 가운데 고친 것이 있는지(새로 고침·탭 닫기 물음) */
export const dialogDirty = (): boolean => OPEN.some((x) => x.dirty());
/** 맨 위 창의 '고친 것' 표시를 지운다(저장 성공 — toast(…, "ok") 가 부른다. 저장 뒤 창을 열어 둔 채 닫을 때 거짓으로 묻지 않게, 확인 검수 L-B). 지우는 것은 그 창에서 단추·Enter 로 보낸 그때의 값뿐(낮음 3) */
export function dialogSaved(): void { top()?.clean(); }
const pathOf = (h: string) => h.split("?")[0];
const hashOf = (url: string) => { const i = url.indexOf("#"); return i < 0 ? "" : url.slice(i); };
/** 주소가 old → now 로 바뀔 때 닫히는 창: 가운데 창은 화면(경로)이 바뀔 때, 옆 창은 주소가 바뀌면 늘(그 옆 창이 keep 으로 '이 주소면 그대로'라 한 주소는 빼고) */
const closing = (old: string, now: string) => OPEN.filter((x) => (x.sheet ? old !== now && !x.keep?.(now) : x.plain && pathOf(old) !== pathOf(now)));
/** 화면 본문의 '고친 것'(창이 아닌 칸 — 예: 입시 설정의 AI 지시문). leaves(old, now) = 이 주소 바뀜에서 고친 것이 사라지는가 · discard = [버리고 옮기기] 때 상태를 버림 · msg = 물음 글.
 *  saving = [저장]을 보내고 답을 기다리는 중이면 그 약속(leave_wait.ts saveWait — discard 뒤에는 null). 주면 묻지 않고 답을 기다린다.
 *  discard · msg 의 now = 옮겨 갈 주소(로그아웃이면 없음 — 모두 사라짐): 그 옮김에서 사라지는 것만 적고 버린다 */
export interface LeaveGuard { dirty: () => boolean; leaves: (old: string, now: string) => boolean; discard: (now?: string) => void; msg: string | ((now?: string) => string); saving?: () => Promise<boolean> | null }
const GUARDS: LeaveGuard[] = [];
const held = (g: LeaveGuard): boolean => g.dirty() || !!g.saving?.();
const guardMsg = (gs: LeaveGuard[], now?: string): string | undefined => gs.map((g) => wordsFor(now, typeof g.msg === "string" ? g.msg : g.msg(now))).join(" ") || undefined;
/** 화면이 '떠날 때 묻기'를 한 곳(여기)에 맡긴다(#163 확인 검수 N4 — 화면마다 같은 hashchange 를 베끼지 않게) */
export function guardLeave(g: LeaveGuard): void { GUARDS.push(g); }
const DLG_MSG = "창에서 고친 내용이 저장되지 않았습니다. 옮기면 고친 내용이 없어집니다.";
/** 고친 것이 있는가(열린 창 + 화면 본문) — 새로 고침·탭 닫기·로그아웃 */
export const leaveDirty = (): boolean => dialogDirty() || GUARDS.some(held) || !!leaveAsk(OPEN);
/** 열린 창 가운데 스스로 물을 글이 있는 첫 창의 글 */
const leaveAsk = (xs: Live[]): LeaveAsk | null => xs.map((x) => x.leave?.("move") ?? null).find(Boolean) ?? null;
/** 이 사이트를 떠날 때(로그아웃): 고친 것이 있으면 '로그아웃할까요?'. [버리고 로그아웃]이면 고친 것을 버리고 true */
export async function askLeave(): Promise<boolean> {
  if (!leaveDirty()) return true;
  const gs = () => GUARDS.filter(held);
  return leaveOk(openChoice, gs, leaveDirty, () => askMove(gs(), leaveAsk(OPEN)));
}
/** 주소를 바꾸지 않고(조건만 바꿔 적는 keepQ 등) 화면 안에서 old → now 로 옮기려 할 때: 그 바뀜으로 사라질 고친 것(guardLeave)이 있으면 같은 물음.
 *  [버리고 옮기기]면 그 고친 것을 버리고 true, [머무르기]면 false(부른 쪽이 고르기를 되돌린다). hashchange 를 거치지 않는 고르기(예: 온라인 진단 시험지 칸)용 */
export async function askLeaveFor(old: string, now: string, title = "화면을 옮길까요?"): Promise<boolean> {
  const gs = () => GUARDS.filter((g) => held(g) && g.leaves(old, now));
  return !gs().length || leaveOk(openChoice, gs, () => gs().length > 0, () => ask(title, guardMsg(gs(), now)!, "버리고 옮기기", "머무르기"), now);
}
const askMove = (gs: LeaveGuard[], la: LeaveAsk | null, now?: string): Promise<boolean> =>
  ask(now === undefined ? "로그아웃할까요?" : "화면을 옮길까요?", la ? wordsFor(now, la.msg) : guardMsg(gs, now) ?? wordsFor(now, DLG_MSG), wordsFor(now, la?.go ?? "버리고 옮기기"), la?.stay ?? "머무르기");
let leaving = false;
// 기록 칸 번호(history.state.wIdx): 화면을 못 옮기게 되돌릴 때 링크 이동이면 뒤로 한 칸, 뒤로·앞으로 가기면 온 만큼 반대로 — 기록이 꼬이지 않게(#163 확인 검수 N2)
//   주소를 바꿔 적는 곳은 route.ts replaceHash 로(번호를 지우지 않음 — 검수 L1). 되돌리는 중 표시(reverting)는 되돌아갈 주소이고, 그 주소로 온 이동만 되돌림으로 친다(되돌림이 안 일어나도 표시가 남아 다음 이동을 묻지 않고 넘기지 않게)
let cur = 0, reverting: string | null = null;
const idxOf = (): number | undefined => (history.state as { wIdx?: number } | null)?.wIdx;
const stamp = (i: number) => { history.replaceState({ ...(history.state ?? {}), wIdx: i }, ""); cur = i; };
if (typeof window !== "undefined") {
  if (idxOf() == null) stamp(0); else cur = idxOf()!; addEventListener("popstate", () => leaveFirst(shownHash(), cur, idxOf()));
  // Esc 는 브라우저에 맡기지 않고 여기서(closedby=none): 고친 것이 있으면 몇 번을 눌러도 묻는다. 커서가 창 밖(본문)에 있어도 맨 위 창이 받는다.
  //   한글 조합 중의 Esc 는 조합 취소로 두고 창은 그대로(isComposing)
  addEventListener("keydown", (e) => { const t = top(); if (e.key === "Escape" && t && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (!t.escFirst?.()) t.cancel(); } }, true);
  // 화면(경로)을 옮기면 창을 닫는다(주소의 ? 뒤만 바뀌는 것은 같은 화면, 옆 창은 주소가 바뀌면 늘). 이 듣기는 화면(main.ts)보다 먼저 걸려 있다(모듈을 먼저 읽음).
  //   닫힐 창이나 화면 본문(guardLeave)에 고친 것이 있으면(뒤로 가기·주소 이동·링크) 화면을 옮기지 않고 기록을 되돌린 뒤 묻는다 — [머무르기]면 창과 고친 글이 그대로,
  //   [버리고 옮기기]면 고친 것을 버리고 그 주소로 간다. 새로 고침·탭 닫기는 브라우저 기본 물음(ui.ts 의 beforeunload 가 leaveDirty 를 본다)
  let here = onlyHere(); // 되돌려 머무른 화면. 답을 기다리는 사이 묻지 않는 다른 화면으로 옮겼으면 끌고 가지 않는다
  addEventListener("hashchange", (e) => {
    // 되돌린 이동: 화면은 그대로 다시 그린다(main.ts — 그새 다른 화면이 먼저 그려졌어도 원래 화면으로, N3)
    if (reverting !== null) {
      const back = location.hash === reverting;
      reverting = null;
      if (back) { cur = idxOf() ?? cur; here = onlyHere(); return; }
    }
    const old = hashOf(e.oldURL), now = location.hash, at = idxOf();
    leaveFirst(old, cur, at);
    for (const x of OPEN) if (x.sheet && old !== now && x.keep?.(now) && (x.dirty() || x.leave?.("move"))) console.error("keep 으로 남는 옆 창에 고친 것·저장 중이 있습니다 — keep 은 고친 칸이 남지 않는 옆 창에만 씁니다");
    const shut = closing(old, now), gs = () => GUARDS.filter((g) => held(g) && g.leaves(old, now));
    const left = () => closing(old, now).some((x) => x.dirty()) || !!gs().length || !!leaveAsk(closing(old, now));
    if (!left()) { if (at == null) stamp(cur + 1); else cur = at; for (const x of shut.reverse()) x.close(); return; }
    e.stopImmediatePropagation();
    // 되돌리는 걸음: 링크로 새로 쌓인 칸이면 뒤로 한 칸, 뒤로·앞으로 가기면 온 만큼 반대로, 같은 칸을 바꿔 적었으면(replaceHash) 그 칸의 주소만 되돌림
    const r = at == null ? -1 : cur - at;
    if (r === 0) { history.replaceState(history.state, "", old); here = onlyHere(); } else { reverting = old; history.go(r); }
    if (leaving) return;
    leaving = true;
    void leaveOk(openChoice, gs, left, () => askMove(gs(), leaveAsk(closing(old, now)), now), now).then((go) => {
      leaving = false;
      if (go) here(() => {
        for (const x of closing(old, now).reverse()) x.close();
        if (at == null) location.hash = now; else if (r === 0) replaceHash(now); else history.go(-r);
      });
    });
  });
}

/** CSS 변수의 시간(예: '200ms')을 ms 숫자로 */
export const cssMs = (name: string, dflt: number): number => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : v.endsWith("s") ? n * 1000 : n) : dflt;
};
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 닫힐 때의 움직임: 창은 바로 없애고(시험·다음 창이 옛 창을 잡지 않게) 같은 자리에 빈 판만 잠깐 남겨 사라지게 한다.
 *  '움직임 줄이기'면 판을 만들지 않는다. 시간·곡선은 변수(--dur-*·--ease-in) */
function ghost(d: HTMLDialogElement, sheet: boolean): void {
  const r = d.getBoundingClientRect();
  if (!r.width || reduced() || !("animate" in Element.prototype)) return;
  const g = document.createElement("div");
  g.className = "dlg-ghost" + (sheet ? " sheet" : "");
  g.setAttribute("aria-hidden", "true");
  g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  document.body.appendChild(g);
  const ease = getComputedStyle(document.documentElement).getPropertyValue("--ease-in").trim() || "ease-in";
  const frames = sheet ? [{ transform: "translateX(0)" }, { transform: "translateX(100%)" }] : [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.98)" }];
  const an = g.animate(frames, { duration: cssMs(sheet ? "--dur-mid" : "--dur-fast", 150), easing: ease, fill: "forwards" });
  void an.finished.then(() => g.remove(), () => g.remove());
}

/** 창 위에 보통 창을 여는가(뼈대 9절 — 겹쳐도 되는 것은 확인 창·고르기 창뿐). 화면 코드가 규칙을 어기면 개발 중 오류로 알린다(시험 로그에 남음) */
const stackBad = (kind: "dialog" | "sheet", opt: { confirm?: boolean; choice?: boolean }): boolean => kind === "dialog" && !opt.confirm && !opt.choice && OPEN.some((x) => !x.sheet && x.d.isConnected);
function mount(kind: "dialog" | "sheet", title: string, head: () => TemplateResult, body: DialogBody, opt: DialogOpt & SheetOnly & { confirm?: boolean; choice?: boolean; className?: string; onClose?: () => void }): DialogHandle & { el: HTMLDialogElement } {
  // 같은 제목의 보통 창 · 옆 창이 이미 열려 있으면 또 열지 않는다(열린 창이 그대로 맨 위). 읽기를 기다린 뒤 여는 단추를 빨리 두 번 누르면
  //   (읽기는 다시 누름을 막지 않는다 — net.ts) 두 읽기가 끝날 때마다 같은 창이 하나씩 열려 겹쳤다(PR 389 보고 흠 1 — 합격 사례 원본 ·
  //   바꾼 글자 보기 · 합격자 근거 · 시험지 원문 보기). 창이 열려 있는 동안 뒤 화면은 눌리지 않으므로(모달) 같은 제목의 두 번째 열기는 그 겹친 누름뿐이다.
  //   확인 창 · 고르기 창은 빼고(답을 기다리는 약속이 있어 열지 않으면 끝나지 않는다). 돌려주는 손잡이는 아무 일도 하지 않는다(열린 창은 처음 연 쪽 것)
  if (!opt.confirm && !opt.choice) {
    const same = OPEN.find((x) => x.sheet === (kind === "sheet") && x.d.isConnected && x.d.getAttribute("aria-label") === title);
    if (same) return { el: same.d, close: () => {}, redraw: () => {}, cancel: () => {} };
  }
  if (stackBad(kind, opt)) console.error(`창 위에 보통 창을 열었습니다(${title}) — 겹쳐도 되는 것은 확인 창(ask)·고르기 창(openChoice)뿐입니다`);
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const d = document.createElement("dialog");
  d.className = [kind === "sheet" ? "sheet" : "dlg size-" + (opt.size ?? "m"), opt.confirm || opt.choice ? "confirm" : "", opt.className ?? ""].filter(Boolean).join(" ");
  d.setAttribute("aria-label", title);
  d.setAttribute("closedby", "none"); // 브라우저가 Esc 로 직접 닫지 않게(Esc 는 위 keydown 에서 cancel)
  // lit 은 이 표 앞까지만 그린다 — 창이 열린 동안 뒤에 붙는 알림 상자(raiseToasts)를 다시 그릴 때 지우지 않게
  const end = document.createComment("dlg-end");
  d.appendChild(end);
  document.body.appendChild(d);
  // 창 크기가 바뀌면(다시 그림·결과 화면 등) 아래 단추 줄이 움직이므로 알림 자리를 다시 잰다(맨 위 창일 때만)
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (top()?.d === d) placeToasts(); }) : null;
  ro?.observe(d);
  const below = watchBelow(d);
  let shut = false, q: Live | undefined; // q = 이 창이 띄운 '닫을까요?' 물음 — 저장이 끝나 창이 닫히면 함께 닫는다(남으면 없는 창을 묻는다, 총괄 01-01)
  const er = errRow(d);
  const close = () => {
    if (shut) return;
    shut = true; q?.close();
    ro?.disconnect();
    below.stop();
    const i = OPEN.findIndex((x) => x.d === d);
    if (i >= 0) OPEN.splice(i, 1);
    sync(); // 목록에서 뺀 뒤 알림 상자를 다음 창이나 본문으로 먼저 옮기고(창과 같이 없어지지 않게)
    ghost(d, kind === "sheet");
    d.remove();
    if (d.open) d.close();
    opt.onClose?.();
    er.closed();
    const back = opt.returnTo?.() ?? opener;
    if (back?.isConnected) back.focus({ preventScroll: true });
  };
  // 고친 칸(열린 뒤 바뀐 본문 입력 칸). 그 칸이 다시 그려져 없어졌으면(저장 뒤 '끝' 화면 등), 손대기 전 값으로 돌아갔으면 고친 것으로 치지 않는다.
  //   손대기 전 값은 커서가 들어오거나 누를 때 적어 둔다(못 적은 칸은 바뀐 것으로 친다). 저장이 성공하면(clean) 누른 그때의 값을 손대기 전 값으로 삼는다(확인 검수 L-B·낮음 3)
  const touched = new Set<Element>();
  const before = new Map<Element, string>();
  const valOf = (x: Element) => (x instanceof HTMLInputElement && (x.type === "checkbox" || x.type === "radio") ? String(x.checked) : (x as HTMLInputElement).value);
  const isField = (t: EventTarget | null): t is Element => t instanceof Element && t.matches("input,select,textarea") && !t.matches("[type=search],[data-nodirty]") && !!t.closest(".db");
  const snap = (e: Event) => { if (isField(e.target) && !before.has(e.target)) before.set(e.target, valOf(e.target)); };
  d.addEventListener("focusin", snap, true);
  d.addEventListener("pointerdown", snap, true);
  const isDirty = () => (opt.dirty ? opt.dirty() : [...touched].some((x) => x.isConnected && d.contains(x) && (!before.has(x) || valOf(x) !== before.get(x))));
  // 저장 성공(성공 알림)이면 '고친 것'을 지우되, 이 창에서 단추를 누르거나 칸에서 Enter 를 친 그때의 값만 저장된 것으로 친다 — 창과 상관없는 성공 알림(다른 곳 자동 저장 등)이 이 창의 고친 글을 지우지 않게, 누른 뒤 더 고친 칸은 그대로 고친 것(#156 확인 검수 낮음 3)
  let sent: Map<Element, string> | null = null;
  const mark = () => { er.clear(); sent = new Map([...touched].map((x) => [x, valOf(x)])); };
  const clean = () => { if (!sent) return; for (const [x, v] of sent) before.set(x, v); sent = null; };
  let asking = false, done = false; // done = 묻는 사이 저장이 됨(성공 알림). 보내는 것도 고친 것도 남지 않았으면 물음을 거둔다 — 저장 뒤에도 열려 있는 창(요청 답글)에서 끝난 저장을 계속 묻지 않게(총괄 01-01)
  const quit = () => { if (asking && done && !opt.leave?.("close") && !isDirty()) q?.close(); };
  const cancel = () => {
    if (shut || asking) return;
    const la = opt.leave?.("close") ?? null;
    if (!la && !isDirty()) { close(); return; }
    asking = true; done = false;
    void ask("닫을까요?", la?.msg ?? "고친 내용이 저장되지 않았습니다. 닫으면 고친 내용이 없어집니다.", la?.go ?? "버리고 닫기", la?.stay ?? "취소").then((y) => { asking = false; if (y) close(); }); q = top(); if (q) q.clean = () => { clean(); done = true; quit(); };
  };
  // 오류 줄은 본문을 다시 그리지 않고 글만 바꾼다(다시 그리면 live() 로 묶인 칸이 저장된 값으로 되돌아가 사람이 쓴 글이 없어짐 — 총평 3000자 넘김 등)
  const redraw = () => { if (!shut) { render(html`${head()}<div class="dlg-err" hidden></div>${body(close, redraw, cancel)}`, d, { renderBefore: end }); if (opt.lock) d.querySelector(".db")?.toggleAttribute("inert", opt.lock()); er.show(); below.look(); quit(); } };
  const onEdit = (e: Event) => {
    const t = e.target;
    if (isField(t)) touched.add(t);
    er.clear(true); // 다시 고치기 시작하면 앞 실패 글은 지움
  };
  d.addEventListener("input", onEdit, true);
  d.addEventListener("change", onEdit, true);
  // 다른 길로 닫혀도(다른 브라우저의 Esc·코드의 close()) 정리는 한곳(close)에서
  d.addEventListener("cancel", (e) => { e.preventDefault(); cancel(); });
  d.addEventListener("close", () => { if (!shut) close(); });
  // 아래 줄 [취소] = 사람이 닫기: 고친 것이 있으면 화면의 취소(바로 닫기)보다 먼저 묻는다(확인 창 자신의 [취소]는 그대로)
  d.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("button") : null;
    if (b && !b.closest(".dh") && b.textContent?.trim() !== "취소") mark();
    if (!opt.confirm && b && b.closest(".df") && b.textContent?.trim() === "취소" && isDirty()) { e.stopPropagation(); e.preventDefault(); cancel(); }
  }, true);
  // 커서 가두기: 창 안 마지막 칸에서 Tab 이면 첫 칸으로, 첫 칸에서 Shift+Tab 이면 마지막 칸으로(브라우저 주소 칸으로 빠지지 않게)
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && isField(e.target)) mark(); }, true);
  d.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hasAttribute("disabled") && x.getClientRects().length > 0);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || !d.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !d.contains(at))) { e.preventDefault(); first.focus(); }
  });
  // 바깥(어두운 바탕) 누르기: 누름과 뗌이 둘 다 바탕일 때만(창 안 글을 끌어 고르다 바깥에서 뗀 것은 닫지 않는다). 고친 것이 있으면 묻는다(모든 창 같은 규칙). 저장하는 동안(lock) 막아 둔 본문을 누르면 창 자신을 누른 것으로 오므로 자리로 가른다 — 창 네모 안이면 바깥이 아니다(저장 단추 두 번 누르기, 총괄 01-01)
  let downOut = false; const out = (e: MouseEvent) => { const r = d.getBoundingClientRect(); return e.target === d && !(e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom); };
  d.addEventListener("pointerdown", (e) => { downOut = out(e); });
  d.addEventListener("click", (e) => { if (out(e) && downOut) cancel(); downOut = false; });
  redraw();
  d.showModal();
  OPEN.push({ d, cancel, close, err: opt.confirm ? null : er, clean, dirty: isDirty, plain: kind === "dialog" && !opt.confirm && !opt.ownRoute, sheet: kind === "sheet", leave: opt.leave, keep: opt.keep, escFirst: opt.escFirst });
  sync();
  // 처음 커서: 본문의 첫 입력 칸(없으면 브라우저 기본 = 창 안 첫 단추)
  d.querySelector<HTMLElement>(".db :is(input:not([type=checkbox]):not([disabled]),select:not([disabled]),textarea:not([disabled]))")?.focus();
  return { el: d, close, redraw, cancel };
}

const FOCUSABLE = "a[href],button,input,select,textarea,[tabindex]:not([tabindex=\"-1\"])";
const closeBtn = (cancel: () => void) => html`<button class="btn sm dlg-x" @click=${cancel} aria-label="닫기">✕</button>`;

/** 가운데 창 하나를 띄운다. body 는 열려 있는 동안 redraw() 로 다시 그린다.
 *  body 는 <div class="db">(본문 — 이것만 스크롤) 와 <div class="df">(아래 줄 — 주 단추 하나는 오른쪽 끝) 를 그린다. */
export function openDialog(title: string, body: DialogBody, opt: DialogOpt): DialogHandle {
  let h: DialogHandle | null = null;
  const lg = opt.logo ? logo(parseRoute().ws, "doc") : null;
  const m = mount("dialog", title, () => html`<div class="dh">${lg ? html`<img class="dlg-logo" src=${lg.url} alt="">` : nothing}<h2>${title}</h2><div class="sp"></div>${opt.tools
    ? html`${opt.tools()}<button class="btn" @click=${() => h?.cancel()}>닫기</button>` : closeBtn(() => h?.cancel())}</div>`, body, opt);
  h = m;
  return { close: m.close, redraw: m.redraw, cancel: m.cancel };
}

/** 고르기 창: 단추로 고르기만 하는 확인 창(다른 분이 먼저 바꿈 · 이 회차만/같이 · 배경 고르기 등). 확인 창과 같은 종류라 다른 창 위에 겹쳐도 되고
 *  좁은 화면에서도 가득 채우지 않는다. 확인 창과 달리 화면(경로)을 옮기면 닫힌다(보통 창과 같음). 크기는 보통이 기본(두 값을 나란히 보이는 창이 있어서) */
export function openChoice(title: string, body: DialogBody, opt: { size?: DialogSize; onClose?: () => void; leave: Leave }): DialogHandle {
  let h: DialogHandle | null = null;
  const m = mount("dialog", title, () => html`<div class="dh"><h2>${title}</h2><div class="sp"></div>${closeBtn(() => h?.cancel())}</div>`, body, { ...opt, choice: true });
  h = m;
  return { close: m.close, redraw: m.redraw, cancel: m.cancel };
}

/** 사용 안내 창: 큰 창 + 머리에 그 작업공간의 출력물 로고(있을 때). 읽기만 하는 창이라 leave 는 null(저장하는 창은 openDialog 로) */
export const openHelp = (title: string, body: DialogBody, escFirst?: () => boolean): DialogHandle => openDialog(title, body, { size: "l", logo: true, leave: null, escFirst });

/** 옆 창만 받는 것 */
interface SheetOnly {
  /** 주소가 now 로 바뀌어도 닫지 않을 때 true — 주소가 곧 '연 줄'인 옆 창(평가 대시보드 학생 상세: …/dash/<반>/<학생>). 내용은 화면이 redraw 로 바꿔 그린다 */
  keep?: (now: string) => boolean;
  //   keep 으로 남는 주소 바뀜은 고친 것·저장 중 물음을 건너뛴다 — 고친 칸이 남는 옆 창에는 쓰지 않는다(쓰면 개발 중 오류로 알림)
  /** 닫은 뒤 커서를 돌려줄 곳(없거나 화면에 없으면 연 단추). 주소로 바로 열린 옆 창은 연 단추가 없어서 */
  returnTo?: () => HTMLElement | null;
}
/** 옆 창(오른쪽에서 나옴, 폭 하나). head 는 제목 아래 작은 글(subtitle — 다시 그릴 때마다 새로)까지. 주소가 바뀌면 닫는다(keep 이 true 인 주소는 빼고) */
export function openSheet(title: string, body: DialogBody, opt: SheetOnly & Pick<DialogOpt, "dirty" | "leave" | "lock" | "onClose" | "className"> & { subtitle?: () => TemplateResult | string }): DialogHandle {
  let h: DialogHandle | null = null;
  // 제목 아래 작은 글은 창의 설명(aria-describedby — 열 때 같이 읽힘)이고, 내용이 바뀌면(학생 넘기기 등) 화면 읽기 프로그램이 알린다(aria-live)
  const sid = `sheet-sub-${++askSeq}`;
  const m = mount("sheet", title, () => html`<div class="dh"><div><h2>${title}</h2>${opt.subtitle ? html`<div class="note" id=${sid} aria-live="polite">${opt.subtitle()}</div>` : ""}</div>
    <div class="sp"></div>${closeBtn(() => h?.cancel())}</div>`, body, opt);
  if (opt.subtitle && !m.el.hasAttribute("aria-describedby")) m.el.setAttribute("aria-describedby", sid); // 이미 열린 같은 옆 창을 돌려받았으면 그 창의 것을 그대로
  h = { close: m.close, redraw: m.redraw, cancel: m.cancel }; // 주소가 바뀌면 닫기는 위 hashchange 한곳(고친 것이 있으면 먼저 묻는다)
  return h;
}

/** 확인 창(브라우저 confirm 대신). 다른 창 위에 겹칠 수 있는 유일한 창.
 *  msg 는 글자 또는 화면 조각(날짜처럼 가운데서 꺾이면 안 되는 값을 nw 로 감쌀 때 — 항목 117). 단추를 누른 화면을 떠난 뒤에 온 답이면 묻지 않고 [취소]로 답한다(할 일 142번) */
export function ask(title: string, msg: string | TemplateResult, okLabel = "확인", cancelLabel = "취소"): Promise<boolean> {
  if (pressLeft()) { toast("화면을 옮기셔서 묻지 않았습니다. 삭제 · 저장하지 않았습니다.", "warn", { away: true }); return Promise.resolve(false); }
  return new Promise((resolve) => {
    let done = false; const fin = (v: boolean) => { if (!done) { done = true; resolve(v); } };
    const id = `dlg-msg-${++askSeq}`;
    const m = mount("dialog", title, () => html`<div class="dh"><h2>${title}</h2><div class="sp"></div>${closeBtn(() => { fin(false); m.close(); })}</div>`,
      (close) => html`<div class="db" id=${id}>${msg}</div>
      <div class="df"><button class="btn" @click=${() => { fin(false); close(); }}>${cancelLabel}</button>
      <button class="btn pri" @click=${() => { fin(true); close(); }}>${okLabel}</button></div>`, { size: "s", confirm: true, onClose: () => fin(false), leave: null });
    m.el.setAttribute("aria-describedby", id); // 화면 읽기 프로그램이 제목과 함께 본문 설명도 읽게(#156 검수 L-4)
  });
}
let askSeq = 0;
