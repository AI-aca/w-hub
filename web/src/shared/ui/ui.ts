// 공용 화면 조각: 알림, 대화상자, 날짜
import { html, type TemplateResult } from "lit-html";
// 창 부품은 dialog.ts 한곳(화면_기준 4-6). 옛 자리에서 부르던 화면이 그대로 쓰게 여기서도 내보낸다
export { ask, busyFlag, openChoice, openDialog, openHelp, openSheet, savingLeave } from "./dialog";
import { cssMs, dialogError, dialogSaid, dialogSaved, leaveDirty, placeToasts, raiseToasts, topDialog } from "./dialog";
import { saidIn } from "./dlgerr";
import { typing } from "./drafts";

/** 로그아웃·만료로 화면을 다시 불러올 때 그 직전 알림(만료·버린 칸)을 다시 불러온 뒤에도 보이게 잠시 이 창(sessionStorage)에 맡긴다 */
const HELD = "whub_held_toasts";
let holding = false;
export function holdToasts(): void { holding = true; }
export function replayToasts(): void {
  let a: [string, "" | "ok" | "bad"][] = [];
  try { a = JSON.parse(sessionStorage.getItem(HELD) ?? "[]"); sessionStorage.removeItem(HELD); } catch { /* 저장 불가 브라우저 */ }
  for (const [m, k] of a) toast(m, k);
}
/** 화면을 다시 불러온다(로그아웃·만료: 앞 사람이 보던 자료가 메모리에 남지 않게, 5-B 확인 검수 R-2). 창 닫기 경고는 건너뛴다 */
let leaving = false;
export const leavingPage = (): boolean => leaving;
export function reloadPage(): void { leaving = true; location.reload(); }
// 고친 창이 열린 채 · 칸에 글을 치던 채(drafts.ts typing) 새로 고침·탭 닫기: 브라우저 기본 물음(화면 안 이동은 dialog.ts 가 묻는다, #156 확인 검수 M-B)
if (typeof window !== "undefined") addEventListener("beforeunload", (e) => { if (!leaving && (leaveDirty() || typing())) { e.preventDefault(); e.returnValue = ""; } });

/** 알림(화면_기준 4-6): 상자 하나, 자리는 오른쪽 아래(좁은 화면은 아래 가운데). 창이 열려 있으면 상자가 맨 위 창 안으로 옮겨 붙는다(dialog.ts raiseToasts —
 *  읽히고 눌리게, 가득 창에서는 머리 줄 바로 아래) · 같은 알림이 이어 나면 하나로 합침 · 새 알림이 오면 1초 넘게 앞서 난 보통·성공 알림은 접음(앞 단계 알림이 쌓여 표·그림·창 글을
 *  가리지 않게 — 한 번에 함께 난 알림은 같이 보임, 다만 성공 알림(ok)끼리는 함께 나도 마지막 하나만(오래 걸린 저장 끝 알림 + 화면의 저장 알림) · 읽고 있는(마우스·커서가 있는) 알림, 실패 알림과 꼭 볼 알림(keep)은 남김) · 둘까지 보이고 넘으면 맨 위에 '외 n건'(가장 오래된 것부터 숨김, 앞 것이 빠지면 다시 보임) · 다른 화면으로 옮기면 옮기게 한 누름 앞에 난 보통·성공·실패 알림은 접음 ·
 *  보통 알림은 남는 시간(--toast-life) 뒤 사라지고 마우스를 올리거나 커서가 있으면 멈춤, 누르면 바로 접힘 · 실패 알림(bad)·꼭 볼 알림(keep)은 같은 화면에서는 [닫기]를 누를 때까지 남음,
 *  같은 알림은 한 화면에 하나(총괄 12-24): 창이 열려 있어 그 창의 오류 줄에 보인 실패, 본문이 같은 글을 이미 보이는 알림(role=alert)으로 말하고 있는 실패는 알림 상자에 또 띄우지 않음(단추가 있는 알림·꼭 볼 알림·away 는 늘 알림 상자에만) · 성공 알림(ok)은 맨 위 창의 '고친 것'을 지움(저장 뒤 거짓 물음 없게) · 움직임(--dur-*)은 app.css 변수 */
const TOAST_MAX = 2;
const toastTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
function dropToast(el: HTMLElement, now = false): void {
  clearTimeout(toastTimers.get(el));
  const box = el.parentElement;
  if (now) { el.remove(); restack(box); return; }
  if (el.classList.contains("out")) return;
  el.classList.add("out");
  const end = () => { el.remove(); restack(box); };
  el.addEventListener("animationend", end);
  setTimeout(end, cssMs("--dur-fast", 120) + 200);
}
/** 알림 덧붙임: away = 지금 열린 창과 상관없는 알림(창을 닫거나 옮긴 뒤 늦게 온 저장 결과 등) — 그 창의 오류 줄에 적지 않고 '고친 것' 표시도 건드리지 않는다.
 *  act = 알림 안 단추(예: 실패 알림 [다시 열기] · 한 명 등록 알림 [학생 화면 열기]). 누르면 알림을 닫고 부른다.
 *  성공·보통 알림에 단추가 있으면 누를 틈을 주려고 두 배 오래 보인다(올리거나 커서가 들어오면 멈춤은 같음 — 본문을 오래 가리지 않게 세 배에서 줄임).
 *  keep = 꼭 봐야 하는 알림(예: [되돌리기] 단추) — 새 알림·화면 옮김에 접히지 않고 시간이 지나도 남아 [닫기]까지 보인다 */
export interface ToastOpt { away?: boolean; act?: { label: string; run: () => void }; keep?: boolean }
export function toast(msg: string, kind: "" | "ok" | "warn" | "bad" = "", o: ToastOpt = {}): void {
  if (holding) { try { const a = JSON.parse(sessionStorage.getItem(HELD) ?? "[]") as unknown[]; a.push([msg, kind]); sessionStorage.setItem(HELD, JSON.stringify(a.slice(-5))); } catch { /* 저장 불가 브라우저 */ } }
  const box = document.getElementById("toasts");
  if (!box) return;
  // 단추가 있거나 꼭 볼 알림은 알림 상자에만, 그 밖의 실패는 창 안에 보였으면 거기에만
  if (kind === "bad" && !o.away && !o.act && !o.keep && dialogError(msg, (m) => toast(m, "bad"))) return;
  if ((kind === "ok" || kind === "warn") && !o.away) dialogSaved(); // warn = 저장은 됐지만 저장하는 동안 더 고친 것이 남음(typed_more.ts) — 누른 때의 값까지만 저장된 것으로
  if (!box.matches(":popover-open")) raiseToasts(); // 처음 한 번(맨 위 층에 올림)
  else placeToasts(); // 창 아래 단추 줄이 그 사이 움직였을 수 있어 자리만 다시 잼
  const live = [...box.querySelectorAll<HTMLElement>(".toast:not(.out)")];
  const last = live[live.length - 1];
  let el: HTMLElement;
  if (last && last.dataset.msg === msg && last.dataset.kind === kind) {
    // 같은 알림이 이어 나면 새로 쌓지 않고 남는 시간만 다시 센다(살짝 깜빡여 다시 났다는 것만 보인다)
    el = last;
    clearTimeout(toastTimers.get(el));
    el.classList.remove("again"); void el.offsetWidth; el.classList.add("again");
    el.dataset.at = String(Date.now());
  } else {
    el = document.createElement("div");
    el.className = "toast " + kind;
    el.dataset.kind = kind;
    el.dataset.msg = msg;
    el.dataset.at = String(Date.now());
    if (o.keep) el.dataset.keep = "1";
    const t = document.createElement("span");
    t.textContent = msg;
    el.appendChild(t);
    if (kind === "bad" || o.keep) {
      if (o.act) {
        const a = document.createElement("button"), act = o.act;
        a.type = "button"; a.className = "toast-act"; a.textContent = act.label;
        a.addEventListener("click", () => { dropToast(el); act.run(); });
        el.appendChild(a);
      }
      const x = document.createElement("button");
      x.type = "button"; x.className = "toast-x"; x.setAttribute("aria-label", "알림 닫기"); // 보이는 글 '닫기'는 CSS(::before) — 알림 글(textContent)에 섞이지 않게
      x.addEventListener("click", () => dropToast(el));
      el.appendChild(x);
    } else {
      if (o.act) {
        const a = document.createElement("button"), act = o.act;
        a.type = "button"; a.className = "toast-act"; a.textContent = act.label;
        a.addEventListener("click", () => { dropToast(el); act.run(); });
        el.appendChild(a); el.dataset.act = "1";
      }
      // 읽는 동안은 멈춤(마우스를 올리거나 커서가 들어오면), 떠나면 다시 센다 · 알림 글을 누르면 바로 접힘(가린 것을 곧바로 보게)
      el.addEventListener("click", (e) => { if (!(e.target as HTMLElement).closest(".toast-act")) dropToast(el); });
      el.addEventListener("mouseenter", () => clearTimeout(toastTimers.get(el)));
      el.addEventListener("focusin", () => clearTimeout(toastTimers.get(el)));
      el.addEventListener("mouseleave", () => armToast(el));
      el.addEventListener("focusout", () => armToast(el));
    }
    box.appendChild(el);
    for (const old of box.querySelectorAll<HTMLElement>(".toast.out")) dropToast(old, true);
    // 새 알림이 오면 앞 단계의 보통·성공 알림은 접는다(실패·꼭 볼 알림·방금 함께 난 알림은 남김)
    for (const old of live) if (stale(old) || (kind === "ok" && !o.keep && plainOk(old))) dropToast(old, true);
    restack(box);
    // 본문이 (곧 다시 그려) 같은 글을 스스로 보이면 이 알림은 거둔다 — 화면에 그려지기 전이라 번쩍이지 않는다
    if (kind === "bad" && !o.act && !o.keep) requestAnimationFrame(() => { if (el.isConnected && !topDialog() && saidIn(document, msg)) dropToast(el, true); });
  }
  armToast(el);
}
/** 실패 띠(net.ts)가 까닭 why 를 말하고 있다 → 같은 글만 적힌 실패 알림과 창 안 오류 줄은 거둔다(띠가 더 자세함: 저장됐는지 모름 · [다시 불러오기]).
 *  무엇이 실패했는지 앞에 적은 알림('합불 상태 저장 실패: …')은 띠에 없는 말이라 남긴다 */
export function bandSaid(why: string): void {
  dialogSaid(why);
  const box = document.getElementById("toasts");
  if (!box) return;
  for (const el of box.querySelectorAll<HTMLElement>(".toast.bad:not(.out):not([data-keep])")) if (!el.querySelector(".toast-act") && el.dataset.msg === why) dropToast(el, true);
}
/** 고른 알림만 접는다 — 저장이 되어 풀린 실패 알림(net.ts · 고르는 것은 net_lost.ts doneToasts) */
export function foldToasts(els: HTMLElement[]): void { for (const el of els) dropToast(el, true); }
/** 앞서 난 실패 알림 가운데 글이 prefix 로 시작하는 것을 접는다 — 다시 하기가 성공하면 '…하지 못했습니다' 알림이 성공 알림 옆에 남지 않게(항목 150 실제 AI 확인 12-22) */
export function clearToast(prefix: string, any = false): void {
  const box = typeof document !== "undefined" ? document.getElementById("toasts") : null;
  if (!box) return;
  for (const el of box.querySelectorAll<HTMLElement>(any ? ".toast:not(.out)" : ".toast.bad:not(.out)")) if ((el.dataset.msg ?? "").startsWith(prefix)) dropToast(el, true);
  restack(box);
}
/** 둘까지 보이고 나머지는 숨긴 채 맨 위 '외 n건' 한 줄로 묶는다. 맨 뒤(방금 난) 알림은 늘 보인다 — 실패 알림 둘이 남아 있어도 새 성공 알림이 숨지 않게(#280 CI naesin_ai 270).
 *  숨기는 차례(방금 난 것을 뺀 앞 알림 가운데): 오래된 보통·성공 알림 먼저, 그다음 오래된 실패·꼭 볼 알림(성공 알림이 실패 글·[되돌리기]를 가리지 않게).
 *  숨은 알림은 남는 시간을 세지 않는다(보인 뒤부터 셈) */
function restack(box: HTMLElement | null): void {
  if (!box) return;
  const live = [...box.querySelectorAll<HTMLElement>(":scope > .toast:not(.out):not(.more)")];
  const hide = Math.max(0, live.length - TOAST_MAX);
  const older = live.slice(0, -1);
  const off = new Set([...older.filter(folds), ...older.filter((x) => !folds(x))].slice(0, hide));
  live.forEach((el) => {
    const was = el.hidden;
    el.hidden = off.has(el);
    if (el.hidden) clearTimeout(toastTimers.get(el)); else if (was) armToast(el);
  });
  let more = box.querySelector<HTMLElement>(":scope > .toast.more");
  if (!hide) more?.remove();
  else {
    if (!more) { more = document.createElement("div"); more.className = "toast more"; box.prepend(more); }
    more.textContent = `외 ${hide}건`;
  }
  // 알림이 본문 맨 아래 누르는 것을 가리지 않게: 보이는 알림 높이만큼 본문 아래 여백(--toast-room, frame.css) — 굴려서 알림 위로 올릴 수 있게(총괄 msg_fba9a594d95d)
  const h = live.some((el) => !el.hidden) ? Math.ceil(box.getBoundingClientRect().height) + 8 : 0;
  document.documentElement.style.setProperty("--toast-room", `${h}px`);
}
/** 시간이 지나면 사라지고 새 알림·화면 옮김에 접히는 알림: 실패 알림·꼭 볼 알림(keep)이 아닌 것 */
const folds = (el: HTMLElement): boolean => el.dataset.kind !== "bad" && !el.dataset.keep;
/** 읽고 있는 알림(마우스가 올라가 있거나 커서가 안에 있음 — [학생 화면 열기] 등)은 접지 않는다(남는 시간도 멈춰 있음, 떠나면 다시 셈). 커서가 문서 맨 앞으로 떨어지지 않게 */
const reading = (el: HTMLElement): boolean => el.matches(":hover, :focus-within");
/** 새 알림이 오면 접을 알림: 접히는 알림 가운데 1초 넘게 앞서 났고 읽고 있지 않은 것(한 번에 함께 난 알림은 남김) */
const FRESH_MS = 1000;
/** 새 성공 알림이 오면 때와 상관없이 접을 앞 성공 알림: 초록 알림은 겹쳐 쌓지 않고 마지막 하나만(총괄 결정 12-24 — 8초 넘은 저장이 끝날 때 '기다리던 저장이 끝났습니다'와 화면의 '저장했습니다'가 같이 떴다). 단추가 있는 것 · 읽고 있는 것 · 꼭 볼 것은 남김 */
const plainOk = (el: HTMLElement): boolean => el.dataset.kind === "ok" && folds(el) && !el.dataset.act && !reading(el);
const stale = (el: HTMLElement): boolean => folds(el) && !reading(el) && Date.now() - Number(el.dataset.at ?? 0) > FRESH_MS;
/** 사람이 마지막으로 누르거나 자판을 친 때 — 화면을 옮길 때 그보다 먼저 난 알림만 접는다(옮기게 한 누름 앞의 알림 = 앞 화면 일의 알림).
 *  저장 알림 → 목록 다시 받기(느린 연결에서 1초 넘게) → 코드가 화면을 옮김 처럼 사람 손 없이 옮기면 알림은 옮긴 화면까지 간다 */
let lastInput = 0;
if (typeof addEventListener === "function") for (const t of ["pointerdown", "keydown"]) addEventListener(t, () => { lastInput = Date.now(); }, true);
/** 보통 알림의 남는 시간을 (다시) 센다. 실패 알림·꼭 볼 알림은 세지 않음([닫기]까지 남음) */
function armToast(el: HTMLElement): void {
  clearTimeout(toastTimers.get(el));
  if (!folds(el) || !el.isConnected || el.hidden) return;
  toastTimers.set(el, setTimeout(() => dropToast(el), cssMs("--toast-life", 2500) * (el.dataset.act ? 2 : 1)));
}
/** 다른 화면(주소의 # 경로, ? 앞)으로 옮기면 앞 화면의 보통·성공 알림과 실패 알림(빨간 알림)을 접는다(설정 화면의 알림이 통계 화면까지 남지 않게 —
 *  실패 알림도: 내신 설정의 '과목 이름을 입력하세요.'가 모의고사 화면까지 따라옴, 총괄 결정 msg_126b8d505133). 꼭 볼 알림(keep — [되돌리기] 등)은 남김.
 *  접는 것은 사람이 마지막으로 누르기(자판) 전에 난 알림뿐 — 누른 뒤에 난 알림(저장하고 목록으로 가기 등)은 옮긴 화면에서 보라고 낸 것이라 남긴다. 읽고 있는 알림도 남김.
 *  같은 화면의 조건(?…)만 바뀌면 그대로 */
const hashPath = (u: string): string => { try { return new URL(u).hash.split("?")[0]; } catch { return u; } };
if (typeof addEventListener === "function" && typeof document !== "undefined") addEventListener("hashchange", (e) => {
  if (hashPath(e.oldURL) === hashPath(e.newURL)) return;
  for (const el of document.querySelectorAll<HTMLElement>("#toasts > .toast:not(.out):not(.more)")) if (!el.dataset.keep && !reading(el) && Number(el.dataset.at ?? 0) < lastInput) dropToast(el, true);
});

/** 시간 제한 신호: ms 뒤에 끊는다(서버 호출 api() 가 쓴다). AbortSignal.timeout 은 Safari 15.x 에 없어
 *  모든 브라우저에서 같게 AbortController + setTimeout 으로 만든다. 끝나면 clear() 로 타이머를 지운다. */
export function timeoutSignal(ms: number): { signal: AbortSignal; clear: () => void; fired: () => boolean } {
  const c = new AbortController();
  let hit = false;
  const t = setTimeout(() => { hit = true; c.abort(); }, ms);
  return { signal: c.signal, clear: () => clearTimeout(t), fired: () => hit };
}

/** 주기 작업(공용 장치, 타이머는 이 파일에만): ms 마다 fn 을 부른다. fn 이 false 를 돌려주거나 stop() 하면 멈춘다. 앞 호출이 끝나기 전에는 다음을 부르지 않는다. */
const LOOPS = new Set<() => void>();
export function every(ms: number, fn: () => Promise<boolean | void> | boolean | void): () => void {
  let on = true, t: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { on = false; if (t) clearTimeout(t); LOOPS.delete(stop); };
  const tick = async () => {
    if (!on) return;
    let go: boolean | void = true;
    // fn 이 곧바로(첫 await 전에) 부르는 서버 요청은 '배경 확인'으로 센다 — 누른 사람이 기다리는 요청이 아니므로 불러오는 띠를 켜지 않는다(net.ts)
    loopDepth++;
    let p: ReturnType<typeof fn>;
    try { p = fn(); } catch { p = true; } finally { loopDepth--; }
    try { go = await p; } catch { /* 다음 차례에 다시 */ }
    if (on && go !== false) t = setTimeout(tick, ms); else stop();
  };
  LOOPS.add(stop);
  t = setTimeout(tick, ms);
  return stop;
}
let loopDepth = 0;
/** 지금 주기 작업(every) 안에서 부르는 중인지 — net.ts 가 배경 확인 요청을 가린다 */
export const inLoop = (): boolean => loopDepth > 0;
/** 주기 작업 밖에서 한 번 보내는 배경 확인(예: 화면에 들어오자마자 보내는 '함께 보는 중' 신호) — f 가 곧바로 부르는 요청을 every 안처럼 배경으로 센다.
 *  방금 누른 링크·단추의 요청으로 잡히지 않는다: 저장 동작인 신호가 누른 링크를 '바쁨(다시 누름 막음)'으로 만들어 다음 누름이 버려지던 것(항목 117 열람 내신 [성적 입력]) */
export function inBackground<T>(f: () => T): T {
  loopDepth++;
  try { return f(); } finally { loopDepth--; }
}
/** 한 번만 ms 뒤에 fn(공용 장치, 타이머는 이 파일에만). 돌려받은 함수로 취소한다 */
export function after(ms: number, fn: () => void): () => void {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
}
/** 돌고 있는 주기 작업을 모두 멈춘다 — 로그아웃·로그인 만료 때(5-B 검수 L-1: 로그인 화면 뒤에서 5초 확인이 401 을 계속 부르지 않게). 화면은 다시 들어올 때 스스로 다시 켠다 */
export function stopLoops(): void { for (const s of [...LOOPS]) s(); }
/** 그 손잡이의 주기 작업이 아직 도는지(stopLoops 로 멈췄으면 false) — 손잡이만 들고 '켜져 있다'고 믿지 않게(5-B 확인 검수 L-1′) */
export const loopAlive = (stop: (() => void) | null | undefined): boolean => !!stop && LOOPS.has(stop);

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// 날짜 모양은 하나: '2026-12-05 (토)'. 좁은 칸(표 머리 등)만 '12-05 (토)'. 시각이 붙으면 '2026-12-05 (토) 14:30'.
// 날짜 함수는 보통 띄어쓰기만 돌려준다(복사·내려받기·주소·검색에 특수 글자가 섞이지 않게). 줄바꿈 막기는 화면에 그릴 때만 nw·dt·dtcell 로.
const WDAY = ["일", "월", "화", "수", "목", "금", "토"];
const pad2 = (n: number) => String(n).padStart(2, "0");
/** 날짜만 있는 글('2026-12-05')은 그 날 그대로(시간대 때문에 하루 밀리지 않게) */
function toDate(v: unknown): Date | null {
  if (!v) return null;
  const s = String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function ymd(v: unknown): string {
  const d = toDate(v);
  return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} (${WDAY[d.getDay()]})` : "";
}
/** 좁은 칸용: '12-05 (토)' */
export function mdw(v: unknown): string {
  const d = toDate(v);
  return d ? `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} (${WDAY[d.getDay()]})` : "";
}
export function ymdhm(v: unknown): string {
  const d = toDate(v);
  return d ? `${ymd(v)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : "";
}
/** 시각만: '14:30' */
export function hm(v: unknown): string {
  const d = toDate(v);
  return d ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : "";
}
/** 표 칸(화면_기준 4-3): 짧은 글(날짜(요일)·이름표 등)을 한 줄로 묶는다. 크롬은 '2026-'·'단원·' 뒤에서도 줄을 나누므로 글자 규칙만으로는 못 막는다. */
export const nw = (s: string): TemplateResult | string => (s ? html`<span class="nw">${s}</span>` : s);
/** 표 칸의 날짜+시각: 날짜(요일) 한 줄 + 시각 한 줄까지만. 글자는 ymdhm 과 같다. */
export function dtcell(v: unknown): TemplateResult | string {
  const s = ymd(v);
  return s ? html`<span class="nw">${s}</span> <span class="nw">${hm(v)}</span>` : "";
}
/** 표 밖(숫자 카드·안내 줄 등): 글 속 날짜(2026-12-12·12-12)만 한 줄로 묶는다 — 날짜 뒤·요일 앞에서만 줄이 나뉠 수 있다. 글자는 그대로. */
export function dt(s: string): TemplateResult | string {
  if (!s) return s;
  const parts = s.split(/(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})/);
  return parts.length < 2 ? s : html`${parts.map((p, i) => (i % 2 ? html`<span class="nw">${p}</span>` : p))}`;
}

/** 누가 고쳤는지 보이기: 이름이 있으면 이름, 없으면 이메일 전체(앞부분만 잘라 'owner' 처럼 보이지 않게). 서버가 이름을 주지 않아도 내 이메일이면 내 이름. */
export function personName(email: string | null | undefined, name?: string | null, me?: { email: string; name: string }): string {
  if (name) return name;
  if (!email) return "";
  if (me && me.name && me.email === email) return me.name;
  return email;
}

