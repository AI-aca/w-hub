// 서버를 기다리는 동안·실패했을 때 무엇이 보이는지 사이트 전체에서 한 곳(docs/화면_기준.md 4-10).
//   api() 가 요청마다 begin() → done()/fail() 을 부른다. 화면 코드는 따로 부르지 않아도 된다.
//   · 단추에 묶이는 것은 그 단추의 누름이 직접 일으킨 요청뿐이다(아래 '누름의 요청'). 묶인 요청이 도는 동안 그 단추는 바쁜 모양(aria-busy)이고,
//     그 가운데 저장이 도는 동안만 다시 눌리지 않는다(같은 저장이 두 번 나가지 않게). 읽기는 바쁜 모양만 — 다시 누름을 막지 않는다. 누름을 버리는 것은 바쁜 모양인 단추뿐이다.
//     그 밖의 읽기 · 자동 저장(그리는 중에 시작한 읽기, 칸 저장, 창을 닫으며 다시 읽기 등)은 어느 단추도 바쁘게 하지 않는다.
//   · 0.2초 넘게 걸리면 본문 위에 불러오는 띠. 주소를 바꾼 때(메뉴·탭·조건)는 앞 자료를 옅게 하고 '없습니다' 같은 빈 상태 글을 가린다.
//   · 읽기·저장 가름은 동작 이름으로만 한다(누른 것이 링크·탭·고르기 칸·단추인지와 상관없이 — #161 확인 검수 N1). 이름 목록은 서버 동작 목록 한 곳
//     (tests/server/race_map.json 의 "읽기", 학생 링크의 읽기는 "학생_읽기")에서 빌드 때 이름만 뽑아 싣는다(web/vite.config.ts). 목록이 서버와 어긋나면 npm run check 의 write-race 가 실패한다.
//     목록에 없는 동작은 저장으로 다룬다(모르는 것을 읽기로 넘기지 않는다). 저장은 본문을 옅게 하지 않는다. 200 이라도 '저장 안 함'(충돌 등, api.ts notSaved)이면 성공 알림을 띄우지 않는다(N2).
//   · 8초 넘으면 읽기는 '오래 걸리고 있습니다' + [그만두기] [다시 시도]. [그만두기]는 읽기만 끊는다 — 그 사이 시작한 저장이 돌고 있으면 저장은 끝까지 기다리고,
//     안내에 '저장도 진행 중'을 적고 [다시 시도](새로 고침)는 주지 않는다(#161 세 번째 확인 검수 M1).
//     저장에는 [그만두기]를 주지 않는다 — 끊어도 서버는 이미 저장했을 수 있어 화면과 서버가 어긋난다(#161 검수 낮음 1).
//     '오래 걸리고 있습니다. 저장이 끝나는 대로 알립니다'만 보이고, 끝나면 알림. 끝내 실패하면 실패 띠에 '저장됐는지 확인하려면 [다시 불러오기]'.
//   · 누른 사람이 기다리던 요청이 실패했는데 화면이 아무것도 알리지 않았으면 실패 띠. 읽기는 [다시 시도](같은 주소를 다시 불러옴),
//     저장은 [닫기]만(새로 고침은 저장을 다시 하지 않고 쓰던 칸만 잃는다 — 낮음 2). 저장됐는지 모르는 실패(시간 넘김·연결 끊김·8초 넘긴 뒤의 500대)는 화면이 알렸어도 띠를 띄운다(보관했다가 다시 보내는 칸 저장은 빼고 — heldSave).
//   · 주기 확인(every 안에서 부른 요청)은 띠를 켜지 않고, 세 번 잇달아 실패할 때만 '연결이 끊겼습니다' 한 줄.
//   · 화면을 처음 그리는 요청(새로 고침·주소로 바로 들어옴 — 누름이 없음)도 주소를 바꾼 읽기(nav)와 같이 띠·8초 안내·실패 띠를 켠다(항목 117 #11:
//     시작 요청 config 가 12초 늦으면 12초 동안 빈 화면에 아무 표시가 없었다). 시작(initNet)부터 처음 조용해질 때(idle)까지의 요청이 그것이다.
//     로고 받기(brandGet)처럼 없어도 화면이 되는 받기(QUIET)는 그 때도 조용히 둔다.
//   · 창이 열려 있으면 이 자리(#net)가 맨 위 창 안, 머리 줄(제목·✕) 바로 아래에 붙는다 — 알림 상자와 같은 길(dialog.ts raiseToasts, 중간 1).
//   · 화면 읽기 프로그램: 8초 안내·연결 끊김은 처음부터 있는 빈 알림 자리(role=status)의 글만 바꿔 읽힌다(낮음 4). 실패 띠는 role=alert.
//   · 본문 자리는 로그인한 화면(main.main)과 학생 링크 화면(main.stu-main) 둘(낮음 3).
import { floatWithDialogs, placeToasts, topDialog } from "./dialog";
import { saidCount, shownSomewhere } from "./dlgerr";
import { acceptSave, type Band, declineSave, doneToasts, gotRead, gotSave, type Left, lostReads, lostSave, missRead, missSave, readAgain, readHandled, refuseSave, unbandAll, unbandReads, wentAway, whereOf } from "./net_lost";
import { onHere } from "./net_here"; import { keptWords, type Press, pressBack, pressEnd, pressOpen, pressSent, unsureMsg } from "./leave_wait";
import { after, bandSaid, foldToasts, inLoop, toast } from "./ui";

/** 읽기만 하는 서버 동작(이 밖은 저장으로 본다). 이름 목록만 빌드 때 web/vite.config.ts 가 tests/server/race_map.json 에서 뽑아 넣는다
 *  (목록 파일 전체를 공개 묶음에 싣지 않게 — #161 확인 검수 N5). vite 밖(노드에서 바로 부른 시험)에서는 빈 목록 = 모두 저장으로 본다 */
declare const __WHUB_READS__: string[] | undefined;
const READS: ReadonlySet<string> = new Set(typeof __WHUB_READS__ === "undefined" ? [] : __WHUB_READS__);
/** 읽기 동작인지(api.ts 가 같은 요청 합치기에서 '저장이 끝났는지'를 셀 때 쓴다) */
export const isReadAction = (action: string): boolean => READS.has(action);
export { failHere } from "./net_here";

/** 없어도 화면이 되는 받기 — 기다림·실패 표시를 켜지 않는다(로고: brand.ts 가 실패를 삼키고 글자 표시로 둔다) */
const QUIET: ReadonlySet<string> = new Set(["brandGet"]);
/** 누른 뒤 이 안에 시작한 요청이 그 누름의 요청이다 */
const ARM_MS = 1000;
/** 이보다 빨리 오면 띠를 켜지 않는다(번쩍이지 않게) */
const SHOW_MS = 200;
const LONG_MS = 8000;
/** 앞 요청이 끝나고 이어 부르는 요청(목록 → 자세히)을 같은 기다림으로 묶는 틈 */
const CHAIN_MS = 60;
const BG_FAILS = 3;

type Kind = "nav" | "press" | "quiet";
/** read = 읽기 동작(READS) · long = 8초 안내가 떠 있는 동안 기다린 요청(저장이 실패하면 '저장됐는지 모름'으로 본다. 400대 거절은 빼고) · held = 못 보내면 보관했다가 다시 보내는 칸 저장(heldSave) · all = 요청을 가르는 글(조용한 요청까지 — 붉은 알림을 거두는 데만 씀) · stopped = [그만두기]로 끊은 읽기(끊김이 돌아오기 전까지 8초 안내에서 셈하지 않음) */
interface Req { el: Element | null; kind: Kind; read: boolean; abort: () => void; long?: boolean; at: number; stopped?: boolean; block?: boolean; action?: string; id?: string; held?: boolean; all?: string; /** 누른 화면(leave_wait.ts) */ from?: Press | null; /** 보낸 때의 주소 */ sent?: string }
/** 동작마다 시작한 저장 수 — 실패 0.3초 뒤 확인 때 같은 저장을 그새 다시 시작했으면(다시 누름) 앞 실패의 띠를 띄우지 않는다(그 결과는 새 요청이 알린다). 읽기는 요청마다(net_lost.ts) */
const started = new Map<string, number>();
/** 저장 — 읽기·저장 가름은 누른 것의 종류(링크·탭·고르기 칸·단추)가 아니라 동작 이름으로만 한다(#161 확인 검수 N1).
 *  저장이면 본문을 옅게 하지 않고, 8초에 그만두기를 주지 않고, 끝나면 알리고, 결과를 모르는 실패엔 [다시 불러오기] */
const saving = (r: Req) => r.kind !== "quiet" && !r.read;
/** 방금 누른 것(1초) — 요청의 종류(띠 · 8초 안내 · 실패 띠)만 가른다. 단추를 바쁘게 하는 것은 아래 act 다 */
let armed: { el: Element | null; kind: Kind; at: number } | null = null;
const live = new Set<Req>();
/** 바쁜 요소 → 기다리는 그 누름의 요청 수. stop = 그 가운데 다시 누름을 막는 요청 수(저장). at = 그 요소가 바빠진 때.
 *  읽기는 바쁜 모양만 — 빨리 두 번 넘기기 · 받는 중에 다시 누르기를 막지 않는다(두 번 연 창 · 두 번 부른 일은 화면이 스스로 막는다: busyFlag 등) */
const busyEls = new Map<Element, { n: number; stop: number; at: number }>();
let lastKind: Kind = "press", lastEnd = -1, lastSave = false;
/** 누름의 요청 — 단추에 묶는 요청은 이 둘뿐이다(12-23 총괄: 상관없는 읽기 · 저장이 단추를 바쁘게 해 누름이 버려진 일이 하루 네 번 — PR 371 · 377 · 378 · 387).
 *   · 곧바로: 그 단추의 click(고르기 칸 · 체크 칸은 change, 링크 · 탭은 이어 오는 hashchange)을 처리하는 동안과 그 끝의 microtask 에서 시작한 요청.
 *     확인 창의 [확인]처럼 다른 단추의 누름으로 이어지면 그 단추의 누름이다.
 *   · 이어서: 그 누름의 요청이 끝나고, 그 답을 받은 코드가 같은 차례(microtask) 안에 부른 요청(저장 → 다시 읽기, 읽기 → 저장).
 *  창은 다음 차례(after 0)에 닫힌다 — 1초 창(armed)이 아니므로, 누른 뒤 타이머 · 칸 떠남 · 다른 응답으로 시작한 요청은 묶이지 않는다 */
let act: { el: Element; kind: Kind } | null = null;
function openAct(el: Element, kind: Kind): void {
  const a = act = { el, kind };
  after(0, () => { if (act === a) act = null; });
}
const pressKind = (el: Element): Kind => el.matches("a[href^='#'], [role=tab], select") || el.closest(".cond, nav, .snav, .tabs") ? "nav" : "press";
/** 시작(initNet)부터 처음 조용해질 때(idle)까지 — 그 사이 누름 없이 시작한 요청은 화면을 처음 그리는 요청이다(nav) */
let booting = false;
let cancelShow: (() => void) | null = null, cancelLong: (() => void) | null = null, cancelIdle: (() => void) | null = null;
let bgFails = 0; const looks = new Set<() => void>(); // looks = 막 난 실패(0.3초 안)마다 '그 글이 지금 보이는가'를 적는 것 — 누를 때와 주소가 바뀔 때(화면이 새로 그려지기 전) 부른다
const now = () => performance.now();

const PRESS = "button, a[href], [role=tab], [role=button], summary, select, input[type=checkbox], input[type=radio]";
function arm(target: EventTarget | null, kind?: Kind): void {
  const el = target instanceof Element ? target.closest(PRESS) : null;
  // 누름 대상이 아닌 곳(글 칸 등)을 누르면 앞 누름은 끝난 것 — 그 뒤 1초 안에 나간 저장이 앞 누름의 종류(띠 · 실패 띠)를 얻지 않는다(아래 input 듣기와 같은 까닭)
  if (!el && !kind) { armed = null; return; }
  armed = { el, kind: kind ?? (el ? pressKind(el) : "press"), at: now() };
}

/** f 안에서 (동기로) 시작한 요청을 조용한 요청으로 — 방금 누름·이어받기(앞 읽기 사슬) 모두 무시. 누른 곳이 스스로 기다림·실패를 보이는 조용한 읽기일 때(main.ts 학생 요약 옆 창: 이름의 '여는 중' + 실패 알림 한 줄).
 *  그 요청은 띠·본문 옅게·8초 안내·실패 띠를 켜지 않는다(#204 검수 5 — 누름만 지우면 앞 읽기가 막 끝났을 때 이어받기로 실패 띠가 났다) */
let hush = false;
/** 글 칸(누름 대상이 아닌 칸)의 change 를 처리하는 동안 — 그 처리에서 나간 요청은 방금 누른 단추의 종류(띠 · 8초 안내 · 실패 띠)를 얻지 않는다.
 *  글 칸을 고친 채 다른 단추를 누르면 pointerdown(그 단추 무장) → 글 칸 blur → change 차례다(항목 116: 검색 칸을 고친 채 [전체 고르기]).
 *  단추를 바쁘게 하는지는 이것과 상관없이 act(누름의 요청)로만 가른다 */
let fieldChange = false;
export function quietly<T>(f: () => T): T {
  armed = null; hush = true;
  try { return f(); } finally { hush = false; }
}
/** f 안에서 (동기로) 시작한 요청을 누른 칸에 묶지 않는다 — 종류(띠 · 8초 안내 · 실패 띠)는 그대로, 그 칸만 바쁜 모양(aria-busy · 옅게)을 얻지 않는다.
 *  칸 저장(cell_queue): 고르기 칸 · 체크 칸을 바꾼 저장이 그 칸에 묶여 저장 뒤 다시 읽기가 끝날 때까지 그 칸만 옅게 보이던 것(주간 기록 출결 '출석' 진하기).
 *  quietly 와 달리 오래 걸리면 '저장이 끝나는 대로 알립니다'와 끝 알림은 그대로 난다(tests/e2e/net_state.spec.ts N1) */
let loose = false;
export function unbound<T>(f: () => T): T {
  loose = true;
  try { return f(); } finally { loose = false; }
}

/** unbound 에 더해, 못 보내면 보관했다가 다시 보내는 칸 저장(cell_queue)의 연결 끊김 · 시간 넘김 · 서버 오류에는 실패 띠를 띄우지 않는다 — 칸 저장이 스스로 알리고, 띠의 [다시 불러오기]는 보관한 값을 잃게 한다 */
let holding = false;
export function heldSave<T>(f: () => T): T { holding = true; try { return unbound(f); } finally { holding = false; } }

/** 요청 하나를 시작할 때(api.ts). action = 서버 동작 이름. 돌려받은 값을 done/fail 에 넘긴다. null = 배경 확인. key = 요청 하나를 가르는 글(api.ts 의 합치기 열쇠 — 같은 읽기를 반마다 · 학생마다 불러도 따로 셈).
 *  asRead = 서버 동작이 아니지만 읽기로 친다(shell/views.ts 화면 코드 받기 — 새로 고침 뒤 · 메뉴에 처음 들어갈 때 띠·8초 안내가 서버 읽기와 같게) */
export function begin(abort: () => void, action = "", asRead = false, key = ""): Req | null { const r = inLoop() ? null : start(abort, action, asRead, key); if (r) r.from = pressSent(); return r; }
function start(abort: () => void, action: string, asRead: boolean, key: string): Req {
  const t = now(), read = asRead || READS.has(action), id = key || action;
  if (read) readAgain(id); else started.set(action, (started.get(action) ?? 0) + 1);
  if (hush || fieldChange || QUIET.has(action)) return { el: null, kind: "quiet", read, abort, at: t, all: id };
  // 종류(띠 · 8초 안내 · 실패 띠): 방금 누른 것(1초) → 이어받기 → 처음 그리기. 단추를 바쁘게 하는지와는 따로 가른다(아래 act)
  let r: Req | null = null;
  if (armed && t - armed.at < ARM_MS) { r = { el: null, kind: armed.kind, read, abort, at: t }; lastSave = false; }
  // 이어받기(누른 뒤 이어지는 요청): 읽기는 이어받는다. 저장은 앞 사슬에 저장이 있었을 때만 — 누름과 상관없는 칸 저장이 우연히 60ms 안에 시작했다고
  //   누름의 종류(띠·8초 안내·실패 띠)를 얻지 않게(#161 두 번째 확인 검수 그 밖 2)
  else if ((live.size || t - lastEnd < CHAIN_MS) && (read || lastSave)) r = { el: null, kind: lastKind, read, abort, at: t };
  // 화면을 처음 그리는 요청(새로 고침·주소로 바로 들어옴): 주소를 바꾼 읽기와 같이 띠·8초 안내·실패 띠(#11)
  else if (booting) r = { el: null, kind: "nav", read, abort, at: t };
  // 누름의 요청(곧바로 · 이어서)만 그 단추에 묶는다. 다시 누름 막기는 저장만 — 읽기는 바쁜 모양만(누르며 그린 아래 칸 읽기 · 저장 뒤 다시 읽기가
  //   도는 동안 다시 누른 것이 버려지던 것: [뒤 학생 ▶] tests/e2e/print_next.spec.ts · [학기에 잇기] tests/e2e/mock_share_walk.spec.ts)
  const a = loose ? null : act;
  if (a) {
    r = { ...(r ?? { read, abort, at: t }), el: a.el, kind: a.kind };
    r.block = saving(r);
  }
  if (r) { r.action = action; r.id = id; r.all = id; r.held = holding; r.sent = location.hash; }
  if (!r) return { el: null, kind: "quiet", read, abort, at: t, action, id, all: id }; // 누름과 상관없는 요청(칸 저장 등): 띠·실패 띠를 켜지 않는다(그 부품이 스스로 알린다 — cell_queue 의 [다시 보내기])
  live.add(r);
  lastKind = r.kind; if (saving(r)) lastSave = true;
  if (r.el) {
    const b = busyEls.get(r.el) ?? { n: 0, stop: 0, at: t };
    b.n++; if (r.block) b.stop++;
    busyEls.set(r.el, b); r.el.setAttribute("aria-busy", "true");
  }
  cancelIdle?.(); cancelIdle = null;
  if (!cancelShow && !ui.bar) cancelShow = after(SHOW_MS, showBar);
  if (!cancelLong) cancelLong = after(LONG_MS, showLong);
  return r;
}

function release(r: Req | null): void {
  if (!r || !live.delete(r)) return;
  const b = r.el ? busyEls.get(r.el) : undefined;
  if (b && r.block) b.stop--; // 막는 요청이 끝나면 이어받은 읽기가 남아 있어도 다시 누를 수 있다
  if (r.el && !(b && --b.n > 0)) { busyEls.delete(r.el); r.el.removeAttribute("aria-busy"); }
  // 그 답을 받은 코드가 같은 차례 안에 부르는 요청은 이 누름의 요청이다(저장 → 다시 읽기 · 읽기 → 저장). 단추가 사라졌으면 잇지 않는다
  if (r.el?.isConnected) openAct(r.el, r.kind);
  if (live.size) return;
  lastEnd = now();
  cancelIdle?.();
  cancelIdle = after(CHAIN_MS, () => { cancelIdle = null; if (!live.size) idle(); });
}
function idle(): void {
  booting = false;
  cancelShow?.(); cancelShow = null; cancelLong?.(); cancelLong = null;
  if (ui.long) say("");
  ui.bar?.remove(); ui.bar = null; ui.long?.remove(); ui.long = null;
  const m = mainEl();
  m?.removeAttribute("aria-busy"); m?.removeAttribute("data-net");
  place();
  for (const f of quietWaits.splice(0)) f();
}

/** 화면의 요청이 모두 끝나 조용해지면 한 번 fn — 화면 코드 미리 받기(shell/views.ts)가 첫 화면 자료와 연결을 나눠 쓰지 않게.
 *  지금 조용하면(도는 요청 없음 · 시작 중 아님) 곧바로 */
const quietWaits: (() => void)[] = [];
export function whenQuiet(fn: () => void): void {
  if (!live.size && !booting) fn();
  else quietWaits.push(fn);
}

/** 저장이 도는 중인가 — 화면을 다시 불러오기 전에(main.ts dropStale). 읽기는 끊겨도 잃는 것이 없다 */
export const savesLive = (): boolean => [...live].some(saving);
/** unsaved = 200 이지만 서버가 저장하지 않았다고 답함(api.ts notSaved — 충돌 등). 그때는 성공 알림을 띄우지 않는다(N2: 성공 알림은 창의 '고친 것' 표시도 지운다) · known = 앞서 답을 못 받은 저장이 어떻게 됐는지까지 아는 답(api.ts lookedUp) · loop = 화면 안 반복(ui.ts every)이 저절로 보낸 요청(r 이 null)의 열쇠와 시작한 때(left = 답이 알린 안 넣은 칸) — 띠는 켜지 않지만, 앞서 답을 못 받은 저장이 풀렸으면 그 띠는 거둔다(진단 응시: 시간이 끝나 저절로 다시 제출된 뒤에도 붉은 줄이 남던 것) */
export function done(r: Req | null, unsaved = false, known = !unsaved, loop?: { id: string; at: number; left?: Left }): void { pressBack(r?.from);
  if (!r?.read) { if (!unsaved) landed(r?.all ?? loop?.id ?? "", r?.at ?? loop?.at ?? 0, loop?.left); else if (r) declineSave(r.all ?? ""); } if (r === null) { if (loop && known && gotSave(loop.id, loop.at, loop.left).includes(bandId)) settle(); if (bgFails) { bgFails = 0; ui.conn?.remove(); ui.conn = null; say(""); place(); } return; }
  release(r);
  // 같은 저장이 다시 성공했거나, 못 받은 그 읽기(같은 동작 · 같은 내용)를 그 뒤에 다시 불러 받았으면 그 띠를 거둔다. 다른 저장 · 다른 반이나 학생을 부른 같은 이름의 읽기의 성공은 거두지 않는다 — 그 실패는 아직 풀리지 않았다(총괄 12-31). 못 받은 읽기가 더 있으면 띠는 남는다(settle)
  if (r.read) { if (gotRead(r.id ?? "", r.at) && bandWhy) settle(); }
  else if (known && gotSave(r.id ?? "", r.at, loop?.left).includes(bandId) || !unsaved && ui.band && r.kind !== "quiet" && bandOf === r.action) settle();
  // 8초 안내('저장이 끝나는 대로 알립니다')를 본 저장이 끝났으면 알린다. 읽기가 아직 돌면 안내를 읽기 글([그만두기] [다시 시도])로 바꾼다(그 밖 1)
  if (saving(r) && r.long && ![...live].some((x) => saving(x) && x.long)) {
    if (!unsaved) toast("기다리던 저장이 끝났습니다.", "ok");
    if (live.size && ui.long) { ui.long.remove(); ui.long = null; showLong(); }
  }
}

/** 실패: 화면이 스스로 알렸는지(실패 알림·본문·창 안 오류 줄에 그 글이 보이는지) 잠깐 뒤 보고, 아무것도 없으면 실패 띠.
 *  code = api.ts 의 오류 종류(cancel 그만두기 · timeout 60초 · network 연결 · 그 밖 서버 답). 누름이 저장됐는지 모르게 끝났으면(8초를 넘겼어도 400대는 분명한 거절이라 아님 — 152번) 화면이 알렸어도 띠([다시 불러오기]). sent = 거절이지만 '답을 못 받은 앞 저장'이 들어간 것은 서버가 확인함(resend.ts sameAsSent) — 그 앞 저장의 띠만 거둔다. 다른 저장의 띠는 둔다 */
export function fail(r: Req | null, msg: string, code = "", status = 0, sent = false): void { const p = pressBack(r?.from);
  if (r === null) { if (++bgFails === BG_FAILS) showConn(); return; }
  release(r); if (sent && !r.read && gotSave(r.id ?? "", r.at).includes(bandId)) settle();
  if (!r.read) refuseSave(r.all ?? "", msg, status === 0 || status >= 500 || code === "bad_body"); if (code === "cancel" || r.kind === "quiet") return;
  if (r.held && (code === "timeout" || code === "network" || status >= 500)) return; // 칸 저장이 보관하고 스스로 알린다(heldSave)
  const hash = location.hash, kind: Band = !r.read ? "write" : r.kind === "nav" ? "nav" : "read";
  const miss = r.read && r.id ? missRead(r.id, msg, kind) : null;
  const unsure = saving(r) && (!!r.long && !(status >= 400 && status < 500) || code === "timeout" || code === "network"), lost = unsure ? missSave(r.id ?? "", msg, r.sent) : null;
  // 화면이 실패에 새 창으로 답했으면(덮어쓰기 확인 등 — 409) 화면이 알린 것으로 본다
  const dlg = topDialog(), seq = started.get(r.action ?? "");
  // 그 글을 보고 곧바로(0.3초 안) 다음 단추를 눌러 화면이 글을 바꾼 것도 화면이 알린 것이다 — 누르는 순간 보이던 글이면 띠로 또 알리지 않는다(계정 창: 저장이 거절되자마자 [삭제] → 창 안 붉은 안내가 둘. admin.spec 흔들림, CI 82e4a50f)
  let seen = false; const look = () => { seen ||= shownSomewhere(msg); };
  document.addEventListener("click", look, true); looks.add(look);
  after(300, () => {
    document.removeEventListener("click", look, true); looks.delete(look);
    if (r.read && location.hash !== hash || lost?.ok || (p?.told && !unsure)) return; // 저장은 주소가 바뀌어도 알린다 — 화면이 조건이나 첫 학기 · 시험을 스스로 바꿔 적는 사이 난 거절이 말없이 지나가지 않게. lost.ok = 0.3초 안에 바로 그 저장이 다시 성공함
    if (!unsure && (miss ? miss.again : started.get(r.action ?? "") !== seq)) return; // 그새 같은 요청을 다시 시작함(다시 누름) — 화면이 새 요청 때문에 앞 안내를 지웠을 수 있다
    if (topDialog() !== dlg && topDialog() !== null) return;
    if (unsure || !(seen || shownSomewhere(msg))) { if (miss) miss.band = true; if (lost) lost.band = true; showBand(msg, kind, lost?.id, r.sent); if (!r.read && !unsure) bandOf = r.action ?? ""; }
  });
}
/** 화면이 이 실패를 알고 다른 화면으로 이어 갔다(예: 입시 주소의 센터 밖 학생 403 → 예전 입시 학생 화면 — students/state.ts) — 실패한 것이 아니므로 실패 띠를 띄우지 않는다. api() 가 던진 오류를 받은 자리(catch)에서 곧바로 부른다. '같은 요청을 다시 시작함'과 같은 길로 0.3초 뒤 확인을 거둔다 */
export const failHandled = (action: string): void => { started.set(action, (started.get(action) ?? 0) + 1); readHandled(action); };

// ── 그리기(본문 위 고정 자리 하나: 불러오는 띠 · 오래 걸림 · 실패 띠 · 연결 끊김) ──
const ui: { box: HTMLElement | null; say: HTMLElement | null; bar: HTMLElement | null; long: HTMLElement | null; band: HTMLElement | null; conn: HTMLElement | null } = { box: null, say: null, bar: null, long: null, band: null, conn: null };
/** 본문: 로그인한 화면 main.main · 학생 링크 화면 main.stu-main */
const mainEl = () => document.querySelector<HTMLElement>("main.main, main.stu-main");
function box(): HTMLElement {
  if (ui.box?.isConnected) return ui.box;
  const b = document.createElement("div");
  b.id = "net";
  // 읽기 프로그램용 알림 자리: 처음부터 비어 있게 두고 글만 바꾼다(새로 넣은 live 영역은 읽히지 않는 프로그램이 많다)
  const s = document.createElement("div");
  s.className = "net-say"; s.setAttribute("role", "status"); s.setAttribute("aria-live", "polite");
  b.appendChild(s); ui.say = s;
  document.body.appendChild(b);
  ui.box = b;
  floatWithDialogs(b, place); // 창이 열리고 닫힐 때 맨 위 창 안 ↔ 본문으로 옮겨 붙음(알림 상자와 같은 길)
  return b;
}
function say(text: string): void { if (ui.say) ui.say.textContent = text; }
/** 자리: 창이 열려 있으면 그 창의 머리 줄(제목·✕) 바로 아래·창 폭, 창 안 내용은 그 높이만큼 내린다(--net-h).
 *  아니면 본문(main)의 왼쪽 끝·폭(위 띠가 없는 학생 링크 화면은 맨 위), 띠가 본문 머리를 가리지 않게 본문을 그 높이만큼 내린다(학생 링크 화면은 본문 위의 이름 줄 · 메뉴까지 든 .stu-wrap 째 — 두 줄 띠가 메뉴를 덮어 눌리지 않았다) */
function place(): void {
  const m = mainEl(), b = ui.box;
  if (!b) return; if (bandAt && bandAt !== location.hash) { ui.band?.firstElementChild?.prepend("앞서 보낸 저장입니다. "); bandAt = ""; } // 저장의 띠가 보낸 화면을 떠난 뒤에 뜨거나, 뜬 뒤 주소가 바뀌고 남음: 지금 화면의 일로 읽히지 않게
  const shown = !!(ui.band || ui.long || ui.conn);
  const d = topDialog();
  if (d && b.parentElement === d) {
    // 폭을 먼저 맞춰 띠 높이를 재고, 그 높이를 창에 준 뒤 자리를 다시 잰다(#161 확인 검수 N3):
    // 가운데 창은 길어지면 위로 올라가므로, 높이를 주기 전에 잰 자리에 두면 띠가 오류 줄·첫 줄을 가린다
    //   높이는 소수점까지 재어 올림(offsetHeight 는 반올림이라 0.5px 모자라 첫 줄을 1px 가린 일 — CI b2cdb44), 자리도 반올림하지 않는다
    b.style.width = `${d.getBoundingClientRect().width}px`;
    d.style.setProperty("--net-h", shown ? `${Math.ceil(b.getBoundingClientRect().height)}px` : "0px");
    const r = d.getBoundingClientRect(), head = d.querySelector(":scope > .dh");
    b.style.top = `${head ? head.getBoundingClientRect().bottom : r.top}px`;
    b.style.left = `${r.left}px`; b.style.width = `${r.width}px`;
    placeToasts(); // 가득 창(좁은 화면)의 알림은 이 띠 아래로 — 알림이 띠를 덮지 않게
    return;
  }
  b.style.top = document.querySelector("header.top") ? "" : "0px";
  if (m) {
    const r = m.getBoundingClientRect();
    b.style.left = `${r.left}px`; b.style.width = `${r.width}px`;
    (m.closest<HTMLElement>(".stu-wrap") ?? m).style.paddingTop = shown ? `${Math.ceil(b.getBoundingClientRect().height)}px` : "";
  } else { b.style.left = "0px"; b.style.width = "100%"; } // 본문이 아직 없음(시작 화면): 맨 위 온 폭
}
function btn(label: string, fn: () => void): HTMLButtonElement {
  const x = document.createElement("button");
  x.type = "button"; x.className = "btn sm"; x.textContent = label;
  x.addEventListener("click", fn);
  return x;
}
function line(cls: string, role: string, text: string, ...btns: HTMLButtonElement[]): HTMLElement {
  const d = document.createElement("div");
  d.className = cls; if (role) d.setAttribute("role", role);
  const s = document.createElement("span"); s.textContent = text; d.appendChild(s);
  for (const x of btns) d.appendChild(x);
  return d;
}
function showBar(): void {
  cancelShow = null;
  if (!live.size) return;
  const b = box();
  if (!ui.bar) {
    const bar = document.createElement("div");
    bar.className = "net-bar"; bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "불러오는 중");
    b.prepend(bar); ui.bar = bar;
  }
  const m = mainEl();
  m?.setAttribute("aria-busy", "true");
  // 앞 자료를 옅게 하는 것은 주소를 바꾼 읽기만(고르기 칸으로 바꾼 저장은 본문을 옅게 하지 않는다 — N1)
  if ([...live].some((r) => r.kind === "nav" && r.read)) m?.setAttribute("data-net", "load");
  place();
}
function showLong(): void {
  cancelLong = null;
  const act = [...live].filter((r) => !r.stopped);
  if (!act.length || ui.long) return;
  // 8초는 요청마다 센다(사슬의 첫 요청부터가 아니라): 지금 8초를 넘긴 요청이 없으면 가장 오래된 요청이 8초가 되는 때로 미룬다(그 밖 2)
  const t = now(), oldest = Math.min(...act.map((r) => r.at));
  if (t - oldest < LONG_MS - 5) { cancelLong = after(LONG_MS - (t - oldest), showLong); return; }
  const slow = act.filter((r) => t - r.at >= LONG_MS - 5);
  for (const r of slow) r.long = true;
  // 저장이 섞여 있으면 그만두기를 주지 않는다 — 끊어도 서버에는 저장됐을 수 있다
  const w = slow.some(saving);
  // 느린 것은 읽기뿐이어도 그 사이 시작한 저장이 돌 수 있다: [그만두기]는 읽기만 끊고(저장은 끝까지 기다려 알린다), 안내에 저장이 도는 중임을 같이 적는다.
  //   [다시 시도](새로 고침)는 그 저장의 결과를 잃게 하므로 저장이 도는 동안은 주지 않는다(#161 세 번째 확인 검수 M1)
  const sv = act.some(saving);
  const text = w ? "오래 걸리고 있습니다. 저장이 끝나는 대로 알립니다."
    : sv ? "오래 걸리고 있습니다. 서버 응답을 기다리는 중입니다. 저장도 진행 중입니다([그만두기]는 불러오기만 멈추고 저장은 끝까지 기다립니다)."
    : "오래 걸리고 있습니다. 서버 응답을 기다리는 중입니다.";
  const stop = btn("그만두기", () => {
    for (const r of [...live]) if (!saving(r)) { r.stopped = true; r.abort(); }
    // 남은 저장이 있으면 안내를 저장 기준으로 다시 띄운다(8초가 된 저장은 '저장이 끝나는 대로 알립니다' → 끝나면 알림)
    ui.long?.remove(); ui.long = null; say("");
    cancelLong?.(); cancelLong = null;
    if ([...live].some(saving)) cancelLong = after(0, showLong);
    place();
  });
  ui.long = w ? line("net-long", "", text)
    : sv ? line("net-long", "", text, stop)
    : line("net-long", "", text, stop, btn("다시 시도", () => location.reload()));
  box().appendChild(ui.long);
  say(text);
  place();
}
/** 지금 띠의 저장 동작 이름('저장됐는지 모름'이면 비움) — 같은 저장이 성공하면 거둔다(done). bandId = '저장됐는지 모름' 띠의 요청(net_lost.ts) — 바로 그 저장이 다시(또는 그 열쇠를 들고 고쳐서) 성공해야 거둔다. bandWhy = 읽기 띠의 까닭 글(화면 안 failHere 가 같은 글을 보이면 거둔다) */
let bandOf = "", bandWhy = "", bandId = "", /** 띠가 뜬 때의 주소(저장의 띠만 — 보낸 화면이 아니면 보낸 주소). 지금 주소와 다르면 앞말을 붙이고 비운다(place) */ bandAt = ""; const landed = (id: string, at: number, left?: Left): void => { if (acceptSave(id, at, left)) foldToasts(doneToasts()); }; // landed = 저장이 됨 → 그 저장의 앞 실패 알림(오른쪽 아래)을 거둔다
function dropBand(): void { unbandAll(); ui.band?.remove(); ui.band = null; bandOf = bandWhy = bandId = bandAt = ""; place(); }
/** 띠의 실패 하나가 풀림: 됐는지 모르는 저장이 더 있으면 그 글로, 띠로 알린 못 받은 읽기가 더 있으면 띠를 두고(글이 풀린 것이면 남은 것의 글로), 없으면 거둔다 */
function settle(): void {
  const w = lostSave(); if (w) return showBand(w.msg, "write", w.id, w.hash); const left = lostReads().filter((x) => x.band), x = left.at(-1); if (!x) dropBand(); else if (!left.some((y) => y.msg === bandWhy)) showBand(x.msg, x.kind);
}
/** 화면 안 실패 표시(net_here.ts failHere)가 msg 를 말하기 시작함 → 같은 까닭의 읽기 띠를 거둔다(틀138). 같은 글로 못 받은 읽기가 더 있으면(보인 자리 < 못 받은 읽기) 둔다 */
onHere((msg) => {
  const same = lostReads().filter((x) => x.msg === msg);
  if (!ui.band || bandWhy !== msg || saidCount(document, msg) < Math.max(1, same.length)) return;
  for (const x of same) x.band = false; settle();
});
function showBand(msg: string, kind: Band, unsure = "", at = location.hash): void {
  ui.band?.remove(); bandOf = ""; bandId = unsure; bandWhy = kind === "write" ? "" : msg; bandAt = kind !== "write" ? "" : whereOf(at) === whereOf(location.hash) ? location.hash : at;
  const m = mainEl();
  const old = kind === "nav" && !!m && !m.querySelector(".loading") && m.innerText.trim().length > 40;
  const close = btn("닫기", dropBand);
  ui.band = kind !== "write"
    ? line("net-band", "alert", `${old ? "새로 불러오지 못했습니다(지금 보이는 것은 앞 자료입니다)" : "불러오지 못했습니다"}: ${msg}`, btn("다시 시도", () => location.reload()), close)
    : unsure
      ? line("net-band", "alert", unsureMsg(msg), btn("다시 불러오기", () => location.reload()), close)
      : line("net-band", "alert", `서버가 처리하지 못했습니다: ${msg}`, close);
  box().appendChild(ui.band);
  bandSaid(msg); place(); // bandSaid: 같은 글이 알림·창 안 오류 줄에도 있으면 띠 하나만
  if (unsure) { const b = ui.band; after(0, () => { keptWords(b); place(); }); }
}
function showConn(): void {
  if (ui.conn) return;
  const text = "서버와 연결이 끊겼습니다. 저절로 다시 확인하고 있습니다.";
  ui.conn = line("net-conn", "", text);
  box().appendChild(ui.conn);
  say(text);
  place();
}

/** 시작할 때 한 번(main.ts). 화면 그리기(hashchange)보다 먼저 듣도록 가장 먼저 부른다 */
export function initNet(): void {
  booting = true;
  // 사람의 다음 입력(누름 · 키 · 글 쓰기 · 글 칸 바꿈)이 오면 앞 누름의 창(act)은 닫힌 것이다. 창은 다음 차례(after 0)에 닫히는데, 바쁜 PC 에서는 브라우저가
  //   입력을 타이머보다 먼저 처리해 [+ 1문항]을 누른 직후 새 줄에 써서 떠난 저장이 [+ 1문항]에 묶여 단추가 5초 넘게 바빴다(CI 51143242536 analysis.spec:258)
  document.addEventListener("pointerdown", (e) => { fieldChange = false; act = null; pressEnd(); arm(e.target); }, true);
  document.addEventListener("keydown", (e) => { fieldChange = false; act = null; pressEnd(); if (e.key === "Enter" || e.key === " ") arm(e.target); }, true); document.addEventListener("paste", pressOpen, true);
  document.addEventListener("change", (e) => {
    const el = e.target instanceof Element ? e.target.closest(PRESS) : null;
    if (el) { arm(el); openAct(el, pressKind(el)); pressOpen(); return; }
    act = null; pressEnd(); fieldChange = true; // 끝은 아래 window 듣기(그 칸의 change 처리가 모두 끝난 뒤). 전파를 멈춘 처리가 있으면 다음 누름·키에서 푼다
  }, true);
  window.addEventListener("change", () => { fieldChange = false; });
  // 글 칸에 글을 쓰면 앞 누름은 끝난 것: [+ 1문항]을 누르고 1초 안에 새 줄에 써서 칸을 떠난 저장이 [+ 1문항] 누름의 종류(띠 · 실패 띠)를 얻지 않는다.
  //   (그 저장이 단추를 바쁘게 하지 않는 것은 act 가 지킨다 — 12-22 분석 화면 '새 줄 연속 입력'.) 고르기 칸·체크 칸(누름 대상)은 그 자체가 누름이라 그대로 둔다(change 에서 무장)
  document.addEventListener("input", (e) => { if (!(e.target instanceof Element && e.target.closest(PRESS))) { armed = null; act = null; } }, true);
  // 바쁜 단추를 또 누르면 막는다(같은 저장이 두 번 나가지 않게 — 같은 내용의 요청 합치기는 api.ts). 막는 것은 그 단추의 누름이 일으킨 저장이
  //   도는 동안뿐이고, 그동안 단추는 늘 바쁜 모양이다(누름을 말없이 버리지 않는다 — app.css [aria-busy=true]).
  //   막지 않으면 이 click 을 처리하는 동안이 그 단추의 누름 창이다(capture 가 가장 먼저 듣는다)
  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target.closest("[aria-busy=true]") : null;
    const b = t ? busyEls.get(t) : undefined;
    if (b && b.stop > 0) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const el = e.target instanceof Element ? e.target.closest(PRESS) : null;
    if (el) openAct(el, pressKind(el)); pressOpen();
  }, true);
  window.addEventListener("hashchange", (e) => { for (const f of looks) f(); pressEnd();
    if (!armed || now() - armed.at > ARM_MS) armed = { el: null, kind: "nav", at: now() };
    else {
      armed.kind = "nav";
      // 링크 · 탭을 눌러 주소가 바뀐 것: 화면을 그리며 곧바로 부르는 읽기가 그 누름의 요청(누른 링크가 바쁜 모양 — 길잡이라 다시 누름은 막지 않는다).
      //   hashchange 는 click 뒤 따로 오는 차례라 click 의 누름 창이 이미 닫혀 있다. 화면 그리기보다 먼저 듣는다(initNet 이 가장 먼저 불림)
      if (armed.el?.isConnected) { openAct(armed.el, "nav"); pressOpen(); }
    }
    if (wentAway(e)) dropBand(); else { unbandReads(); if (bandWhy) settle(); else place(); }
  });
  window.addEventListener("resize", place);
}
