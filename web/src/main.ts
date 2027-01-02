// W-HUB 시작점: 로그인 확인 → 뼈대 → 주소(#/작업공간/메뉴/…)에 맞는 화면
import "./shared/styles/app.css";
import "./shared/styles/frame.css"; // 공용 틀(항목 117): 위 띠·머리·고르는 칸 줄·단추·카드·표 겉모양 한 벌 — app.css 다음
import "./shared/styles/paper.css"; // 출력물 공용 틀·인쇄 규칙·차트 색(화면_기준 4-8)
import "./shell/styles"; // 영역 CSS 전부(나눠 받는 화면 코드와 달리 처음에 한 번에, 정해진 차례로)
import { html, render } from "lit-html";
import { api, ApiError, askUser, ended, setExpiredHandler, token } from "./shared/core/api";
import { googleSignOut, renderGoogleButton } from "./shared/core/google";
import { href, legacyRoute, parseRoute, replaceHash, type Route, routeHash } from "./shared/core/route";
import { isStuId, stuTabOf } from "./shared/core/sturoute";
import { isAdmMenu } from "./shared/core/admroute";
import { setCurrentWs } from "./shared/core/ws";
import type { MeResp } from "./shared/core/types";
import { after, errMsg, holdToasts, leavingPage, reloadPage, replayToasts, stopLoops, toast } from "./shared/ui/ui";
import { initNet, quietly, savesLive } from "./shared/ui/net";
import { shownAt, wouldLose } from "./shared/ui/leave_wait";
import { watchStickHeads } from "./shared/ui/stickhead";
import { watchGridFit } from "./shared/ui/fit";
import { watchNumbers } from "./shared/ui/numguard";
import { watchDates } from "./shared/ui/dateguard";
import { watchLengths } from "./shared/ui/lenguard";
import { watchMiniTip } from "./shell/minitip";
import type { App } from "./shell/app";
import { can, seenCenters } from "./shell/app";
import { setSoleCenter } from "./shared/ui/table";
import { stuSlot, visibleStudents } from "./shell/stuslot";
import { studentSheet } from "./shell/studentreg";
import { renderGate } from "./shell/gate";
import { cover, coverSay, uncover } from "./shell/cover";
import { type LoginResp, stopPendingWatch, watchPending } from "./shell/pendwatch";
import { stopNoareaWatch, tellAccessChange, watchAccess, watchNoarea } from "./shell/permwatch";
import { layout, visibleMenus, watchMore } from "./shell/layout";
import { MENUS } from "./shared/core/menu";
import { menuDenied } from "./shell/denied";
import { resetHome } from "./areas/home/view";
import { countMove } from "./shell/fresh";
import { hasView, loadFailed, loadingView, onViewLoaded, viewOf, warmViews } from "./shell/views";
import { applyIcon, loadBrand, onBrand } from "./shared/core/brand";

const root = document.getElementById("app")!;
// 위쪽 띠 메뉴 키 → 화면은 shell/views.ts(홈 말고는 처음 들어갈 때 불러옴). 옛 메뉴 키(scores·analysis·calendar·bank)는 legacyRoute 가 새 자리로 옮긴다.
const WS_KEY = "whub_ws";

let clientId = "";
let app: App | null = null;

/** 로그인 화면은 같은 상태면 한 번만 그린다(5-B 검수 L-1: 만료 알림·로그인 단추가 거듭 생기지 않게) */
let gateKey = "";
let lastGate: Parameters<typeof renderGate>[1] | null = null;
let recheck: (() => void) | null = null;
function gate(st: Parameters<typeof renderGate>[1]): void {
  if (st.kind !== "pending") { stopPendingWatch(); recheck = null; } // 대기 화면을 떠나면 다시 확인을 멈춘다(D1)
  // 맡은 업무 없음 화면도 30초마다 스스로 확인해 영역이 생기면 다시 로그인 없이 들어간다(총괄 결정 12-23). 다른 화면으로 가면 멈춘다
  if (st.kind === "noarea") watchNoarea(() => { start().catch((e: unknown) => gate({ kind: "error", msg: errMsg(e) })); });
  else stopNoareaWatch();
  app = null;
  lastGate = st;
  const k = JSON.stringify(st);
  if (k === gateKey) return;
  gateKey = k;
  renderGate(root, st, clientId, onCredential, () => { if (st.kind === "noarea") { void logout(); return; } googleSignOut(); gate({ kind: "login" }); },
    () => recheck?.());
}

/** 로그인 단추를 누른 차례. 답이 늦은 사이 다른 계정으로 다시 누르면 마지막에 누른 계정만 쓴다(늦게 온 앞 계정의 답이 뒤 계정을 덮었다). opening = 로그인한 계정으로 화면을 여는 중 */
let loginN = 0, opening = 0;
/** failedN = 로그인에 실패한 차례(그 앞에 고른 계정으로는 들어가지 않는다) · entered = 이 창에서 고른 계정의 로그인 값(다른 창에서 한 로그인은 지우지 않게) */
let failedN = 0, entered = "";
const enter = async (tk: string): Promise<void> => {
  const n = loginN;
  entered = tk; token.set(tk); opening++;
  try { await start(() => failedN <= n); } finally { opening--; }
};
async function onCredential(credential: string): Promise<void> {
  const n = ++loginN;
  // 이 계정으로 들어가지 못함(실패 · 대기 · 차단): 앞서 고른 계정의 로그인 값이 남아 있으면 지운다(새로 고칠 때 앞 계정으로 열렸다)
  const dropFirst = (): void => { if (entered && token.get() === entered) token.clear(); };
  let r: LoginResp;
  try { r = await api<LoginResp>("login", { credential }); } catch (e) {
    if (n !== loginN || (e instanceof ApiError && e.code === "pending")) return;
    failedN = n; // 앞 계정으로 화면을 여는 중이었으면 그 답이 와도 열지 않고 로그인 화면에 남는다
    if (app && !savesLive() && !wouldLose()) { endSession(errMsg(e)); return; } // 앞 계정으로 이미 열렸으면 로그인 화면으로(쓰던 글이 있으면 그대로 두고 알리기만)
    if (!app) { dropFirst(); if (lastGate?.kind === "noarea") gate({ kind: "login" }); }
    toast(errMsg(e), "bad");
    return;
  }
  try {
    if (n !== loginN) return;
    if (opening || app) { // 앞 계정으로 화면을 여는 중이거나 이미 열림: 앞 계정의 늦은 답과 받아 둔 자료가 남지 않게, 이 계정의 로그인 값으로 새로 연다
      if (r.token) token.set(r.token); else { holdToasts(); toast("앞서 고른 계정으로 들어가던 것을 멈췄습니다. 다시 로그인해 주세요.", "bad"); token.clear(); }
      reloadPage(); return;
    }
    if (r.token) { await enter(r.token); return; }
    dropFirst();
    const email = r.email ?? "";
    if (r.state === "blocked") { gate({ kind: "blocked", email }); return; }
    // 승인 대기: 같은 토큰으로 스스로 다시 확인 — 승인되면 다시 로그인 없이 들어가고, 아직이면 글만 조용히 바꾼다(총괄 결정 D1)
    recheck = watchPending(credential, (x) => {
      if (x.token) { stopPendingWatch(); enter(x.token).catch((e: unknown) => gate({ kind: "error", msg: errMsg(e) })); }
      else if (x.state === "blocked") gate({ kind: "blocked", email });
      else gate({ kind: "pending", email, checked: new Date().toTimeString().slice(0, 5) });
    }, () => gate({ kind: "pending", email, expired: true }));
    gate({ kind: "pending", email });
  } catch (e) { if (n === loginN) toast(errMsg(e), "bad"); }
}

/** 로그인을 끝낸다(로그아웃·만료): 주기 작업을 멈추고(token.onChange → stopLoops) 화면을 다시 불러와 앞 사람이 보던 자료를 메모리에서 모두 지운다
 *  (5-B 확인 검수 R-2 — 영역마다 따로 비우면 빠뜨리기 쉽다). 그 직전 알림(만료·보내지 못한 칸)은 다시 불러온 뒤 다시 보인다. */
function endSession(msg = ""): void {
  app = null;
  if (ended.blocked) { resetHome(); reloadPage(); return; } // 차단: 로그인 값을 둔 채 새로 불러오면 boot 이 차단 화면을 연다
  holdToasts();
  if (msg || other) toast(msg || other!.msg, "bad");
  if (!token.moved()) token.clear(); // 다른 탭에서 로그인한 값은 지우지 않는다(그분의 로그인이 끊겼다, 틀377)
  googleSignOut(); resetHome();
  reloadPage();
}

async function logout(): Promise<void> {
  try { await api("logout"); } catch { /* 무시 */ }
  endSession();
}

/** 그리는 도중(지우는 칸의 blur·change 등)에 다시 그리기를 부르면 끝난 뒤 한 번 더 그린다 — 그리는 중에 다시 그리면 lit 이 지우던 칸을 놓친다(5-B 검수 M-1 조사 중 발견) */
//   미루기는 이어서 10번까지: 그리는 중에 늘 다시 그리기를 부르는 화면이 생기면 조용히 멈추지 않고 오류로 드러낸다(5-B 확인 검수 R-1)
let drawing = false, drawAgain = false, redraws = 0;
const MAX_REDRAWS = 10;
function draw(): void {
  if (drawing) { drawAgain = true; return; }
  drawing = true;
  try { drawNow(); } finally { drawing = false; shownAt(); }
  if (!drawAgain) { redraws = 0; return; }
  drawAgain = false;
  if (++redraws > MAX_REDRAWS) {
    redraws = 0;
    throw new Error(`화면이 그리는 중에 다시 그리기를 ${MAX_REDRAWS}번 넘게 이어서 불렀습니다(그리는 코드 안에서 redraw 를 부르는 곳을 고쳐야 함).`);
  }
  queueMicrotask(draw);
}
function drawNow(): void {
  if (!app) return;
  const r = parseRoute();
  const wsIds = app.me.workspaces.map((w) => w.id);
  const old = legacyRoute(r);
  if (old) { replaceHash(routeHash(old)); return; } // 옛 주소(즐겨찾기·옛 링크) → 새 자리, 세부 주소까지(docs/계획서.md 3-4)
  if (!wsIds.includes(r.ws)) {
    let saved = "";
    try { saved = localStorage.getItem(WS_KEY) ?? ""; } catch { /* 무시 */ }
    // 다른 작업공간 주소를 직접 열었으면 말없이 옮기지 않고 알린다(품질 97 재검수 X-2). 처음 열 때(작업공간 없음)는 알리지 않는다.
    if (r.ws) toast("그 주소의 작업공간을 쓸 권한이 없어 처음 화면으로 옮겼습니다.", "bad");
    replaceHash(href(wsIds.includes(saved) ? saved : wsIds[0], "home"));
    return;
  }
  try { localStorage.setItem(WS_KEY, r.ws); } catch { /* 무시 */ }
  if (r.menu === "home" && (app.route.menu !== "home" || app.ws !== r.ws)) resetHome();
  // 학생 한 명 화면은 사이트에 하나(뼈대 확정 3절 · shared/core/sturoute.ts): 어느 메뉴의 학생 주소든 학생 영역이 그린다(켜진 탭 = 그 메뉴).
  //   학생 권한이 없는 입시 계정은 학생 화면의 자료(studentGet)를 받을 수 없어 예전 입시 학생 화면을 그대로 쓴다(입시 영역이 그림)
  //   학생 메뉴가 이 계정에 보이고 그 탭의 메뉴가 이 작업공간에 있을 때만(작업공간 B 의 mock/<학생> 등은 '못 여는 메뉴' 안내 — #193 검수 4).
  //   메뉴는 있는데 권한만 없으면 학생 화면이 그 탭 자리에 '볼 수 없음' 안내(students/detail.ts hiddenTab).
  //   학생 권한 센터 밖의 학생(입시 목록이 미리 알림·주소로 들어와 403)은 예전 입시 학생 화면으로(#193 검수 2, stuSlot.away)
  const one = !!stuTabOf(r) && oneOk(r);
  // 그 화면 코드를 아직 받는 중이면 '불러오는 중…' 뼈대를 그리고 다 받은 뒤 다시 그린다(shell/views.ts). 주소·상태는 곧바로 바뀐다
  const view = hasView(one ? "students" : r.menu) ? viewOf(one ? "students" : r.menu, draw) : null;
  // 그 학생의 입시 세부 화면(자소서·면접 편집, 진단 결과표 — 입시 메뉴의 <학생>/…): 학생 화면에서 들렀다 돌아오는 곳이라 처음 연 목록을 지우지도 바꾸지도 않는다(#193 검수 1)
  const sub = !one && isAdmMenu(r.menu) && isStuId(r.parts[0]);
  const wasIn = (!!stuTabOf(app.route) || (isAdmMenu(app.route.menu) && isStuId(app.route.parts[0]))) && app.route.ws === r.ws;
  if ((one || sub) && !wasIn) noteOrigin(app.route, r.ws);
  else if (!one && !sub) stuSlot.origin = null;
  stuSlot.list = null; // 그릴 화면이 명단을 내주면 다시 건다
  // 다른 화면으로 가면 쪽 굴림을 맨 위로: 좁은 화면은 main 전체가 굴러가고 main 은 화면을 바꿔도 그대로 남는다(항목 117 총괄 051252 고침 7). 조건(주소 뒤 값)만 바뀌면 그대로
  const moved = r.ws !== app.ws || r.menu !== app.route.menu || r.parts.join("/") !== app.route.parts.join("/");
  if (moved) countMove([r.ws, ...(one ? ["학생", r.parts[0]] : [r.menu, ...r.parts])].join("/")); // 받아 둔 목록을 다시 볼 때 낡았는지(shell/fresh.ts)
  app.ws = r.ws; app.route = r; setCurrentWs(r.ws);
  document.body.classList.toggle("yonsei", r.ws === "yonsei");
  applyIcon(r.ws);
  // 목록 표의 센터 칸(shared/ui/table.ts): 이 화면 메뉴의 영역에서 볼 수 있는 센터가 하나뿐이면 빼고 그린다(학생 한 명 화면은 학생 영역)
  setSoleCenter(seenCenters(app, one ? ["students"] : MENUS.find((m) => m.key === r.menu)?.areas ?? []) === 1);
  const allowed = visibleMenus(app).map((m) => m.key);
  // 못 여는 메뉴(권한 없음·없는 주소·준비 중)는 홈으로 말없이 보내지 않고 까닭과 갈 곳을 보인다(품질 97 재검수 X-2)
  // 학생 한 명 화면은 학생 권한으로 연다 — 볼 수 없는 메뉴의 탭 주소(옛 주소를 바꿔 적은 것 등)는 그 탭 자리에 '볼 수 없음' 안내(students/detail.ts)
  if (!view || (!one && !allowed.includes(r.menu))) { render(layout(app, { main: menuDenied(app, r.menu) }, logout), root); return; }
  render(layout(app, view === "fail" ? loadFailed() : view === "wait" ? loadingView() : view(app), logout), root);
  if (moved) root.querySelector("main.main")?.scrollTo(0, 0);
  warmViews(allowed);
}

/** 다른 메뉴 표의 학생 이름(data-sheet=<학생>, 비면 링크 주소의 학생)을 보통으로 누르면 화면을 옮기지 않고 학생 요약 옆 창(students/sheet.ts, 뼈대 9절).
 *  Ctrl·Shift·Alt·가운데 누름은 링크 그대로(새 탭·새 창). 학생 화면을 열 수 없는 계정(oneOk 와 같은 규칙)이면 가로채지 않는다.
 *  창(dialog) 안의 이름도 가로채지 않는다(옆 창이 창 위에 겹치지 않게 — #204 검수 B, 지금은 그런 자리가 없음).
 *  옆 창이 못 열리면(센터 밖·없는 학생·연결 실패) 화면을 옮기지 않고 sheet.ts 가 알림 한 줄(검수 2).
 *  가로챈 누름은 화면 이동으로 세지 않는다(net.ts quietly — 본문을 옅게 하거나 실패 띠·8초 안내를 띄우지 않음, 누른 이름의 '여는 중'만 — 검수 5) */
function sheetClick(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-sheet]");
  if (a?.closest("dialog")) return;
  const to = a?.getAttribute("href") ?? "", id = a?.dataset.sheet || (to.startsWith("#/") ? parseRoute(to).parts[0] : ""); // 값이 비면 주소의 학생
  if (!a || !app || !isStuId(id) || !studentSheet.open || !to.startsWith("#/") || !oneOk(parseRoute(to))) return;
  e.preventDefault();
  a.focus({ preventScroll: true }); // 옆 창을 닫으면 이 이름으로 커서가 돌아온다(dialog.ts 가 연 자리를 기억)
  a.setAttribute("aria-busy", "true"); // 받는 동안 누른 이름이 '여는 중'으로 보이게(느린 응답에 아무 일도 없는 것처럼 보이지 않게, sheet.css)
  const open = studentSheet.open, at = app, hash = location.hash;
  void quietly(() => open(at, id, to, hash)).finally(() => a.removeAttribute("aria-busy"));
}

/** 권한이 바뀐 뒤(shell/permwatch.ts — 창으로 돌아올 때 · 옮길 때 · 403): 화면을 다시 불러와 받아 둔 자료를 비우고 메뉴·화면을 새 권한으로 맞춘다(총괄 결정 12-23).
 *  지금 화면을 더 볼 수 없으면 안내와 함께 홈으로. 쓰던 글이 있으면 지우지 않는다: 볼 수 있는 화면이면 그대로 두고 알리고, 아니면 옮기기 전에 묻는다(shared/ui/dialog.ts 떠날 때 묻기) */
function accessChanged(me: MeResp): void {
  if (!app) return;
  const r = parseRoute(), inWs = me.workspaces.some((w) => w.id === r.ws), old = app.me;
  app.me = me;
  const ok = !me.workspaces.length || (inWs && (r.menu === "home" || (!!stuTabOf(r) && oneOk(r)) || visibleMenus({ ...app, ws: r.ws }).some((m) => m.key === r.menu)));
  const home = ok ? "" : href(inWs ? r.ws : me.workspaces[0].id, "home");
  staleData = ok ? "권한이 바뀌어 화면을 다시 불러왔습니다." : "권한이 바뀌어 이 화면을 더 볼 수 없습니다. 홈으로 옮겼습니다.";
  if (dropStale(home)) return; // 옛 자료를 한 번 더 그리지 않고 곧바로
  if (!me.workspaces.length) { gate({ kind: "noarea", email: me.user.email }); return; }
  tellAccessChange(old, me);
  if (!ok) { toast(staleData); replaceHash(home); return; }
  if (wouldLose()) toast("권한이 바뀌었습니다. 쓰던 내용이 있어 화면을 그대로 두었습니다. 저장하거나 버리면 화면을 다시 불러옵니다.", "", { keep: true });
  draw();
}

/** 다른 탭에서 로그인이 바뀜(틀377): who = 누구로(이메일, 로그아웃이면 빈 글) · msg = 새로 연 뒤 보일 알림 글. null 이면 아님 */
let other: { who: string; name: string; msg: string } | null = null;
const nameOf = (me: MeResp): string => me.user.name || me.user.email;
/** 이 화면을 연 분의 로그인이 아니게 됨(me = 새로 로그인한 분, 로그아웃이면 null): 알리고 새로 연다. 쓰던 글이 있으면 글은 두고 덮개를 씌운다(shell/cover.ts) */
function leftBehind(me: MeResp | null): void {
  const who = me?.user.email ?? "", name = me ? nameOf(me) : "";
  if (!app || other?.who === who) return;
  const first = !other;
  other = { who, name, msg: me ? `다른 탭에서 다른 계정(${name})으로 로그인해 화면을 새로 열었습니다.` : "다른 탭에서 로그아웃해 로그인 화면으로 돌아왔습니다." };
  if (first) dropStale(); else if (wouldLose()) coverUp();
}
function coverUp(): void {
  if (!app || !other) return;
  const who = nameOf(app.me), { name } = other;
  cover({ who, title: name ? `다른 계정(${name})으로 로그인했습니다` : "다른 탭에서 로그아웃했습니다",
    text: name ? `${who} 계정에서 저장하지 않은 글이 있습니다. 그 글은 ${name} 계정으로 넘어가지 않습니다.` : "저장하지 않은 글이 있습니다.",
    drop: name ? `글을 버리고 ${name} 화면으로` : "글을 버리고 로그인 화면으로", onDrop: reloadPage, google: (el) => renderGoogleButton(el, clientId, again) });
}
/** 덮개 안에서 다시 로그인: 화면을 둔 채 누구인지 보고, 같은 분이면 덮개를 걷는다(isSameUser) */
async function again(credential: string): Promise<void> {
  const n = ++loginN;
  try {
    const r = await api<LoginResp>("login", { credential });
    if (n !== loginN) return;
    if (!r.token) { coverSay("이 계정은 승인을 기다리는 중이거나 차단되어 들어갈 수 없습니다."); return; }
    token.again(r.token);
    if (!await askUser() && app) coverSay(`${nameOf(app.me)} 계정이 아닙니다.`);
  } catch (e) { if (n === loginN) coverSay(errMsg(e)); }
}
/** 로그인이 끝남(401 · 다른 탭에서 로그아웃) */
function loginOver(msg: string): void { if (!app) return; if (token.out()) leftBehind(null); else endSession(msg); }
/** 이 화면을 연 분과 같은 분인가(다른 탭에서 로그인이 바뀌면 묻는다 — api.ts askUser · permwatch.ts) */
function isSameUser(me: MeResp): boolean {
  if (!app) return true;
  if (me.user.email !== app.me.user.email) { leftBehind(me); return false; }
  if (other) { other = null; uncover(); toast(`${nameOf(me)} 계정으로 다시 로그인했습니다. 이어서 쓸 수 있습니다.`, "ok"); }
  return true;
}

/** 권한이 바뀌어 받아 둔 자료(이제 볼 수 없는 센터의 학생 · 성적 · 자소서)를 버려야 하는가 — 다시 불러온 뒤 보일 알림 글. 비면 아님 */
let staleData = "";
/** 바뀐 권한으로 화면을 다시 불러온다(로그아웃과 같은 길 — 영역마다 비우면 빠지는 곳이 생긴다). to = 옮겨 갈 주소.
 *  쓰던 글 · 보내는 중인 저장이 있으면 하지 않고 false — 저장하거나 버릴 때까지 1초마다 다시 본다 */
function dropStale(to = ""): boolean {
  if (!savesLive() && !wouldLose()) {
    if (to) history.replaceState(history.state, "", to);
    holdToasts(); toast(other?.msg ?? staleData);
    reloadPage();
    return true;
  }
  if (other && wouldLose()) coverUp();
  after(1000, () => { if (!leavingPage() && (other || staleData)) dropStale(); });
  return false;
}

/** 이 학생 주소를 학생 한 명 화면으로 여는가(아니면 그 메뉴 화면 — 입시는 예전 입시 학생 화면, 그 밖은 '못 여는 메뉴') */
function oneOk(r: Route): boolean {
  const a = { ...app!, ws: r.ws };
  // 이 작업공간에 그 메뉴의 영역이 있는가 — 권한과 무관한 서버 me.ws_areas 로(menuDenied 의 '이 작업공간에 없는 화면'과 같은 기준, 옛 서버면 원장만 가름)
  const known = a.me.ws_areas ?? (a.me.user.is_owner ? a.me.areas : null);
  const inWs = r.menu === "students" || !known || !!MENUS.find((m) => m.key === r.menu)?.areas.some((x) => known.some((k) => k.workspace_id === r.ws && k.area === x));
  return can(a, "students", "viewer") && visibleMenus(a).some((m) => m.key === "students") && inWs && !(isAdmMenu(r.menu) && stuSlot.away.has(r.parts[0]));
}

/** 학생 화면으로 들어올 때, 떠나온 화면을 처음 연 목록으로 적는다([← ○○ 목록]·왼쪽 명단). 명단 = 그 화면이 내준 것, 없으면 그 화면에 보이던 학생 링크들.
 *  같은 작업공간의 다른 화면에서 왔을 때만(처음 열기·새로 고침·다른 작업공간에서 왔으면 학생 목록을 쓴다) */
function noteOrigin(prev: Route, ws: string): void {
  if (prev.ws !== ws || !app || app.ws !== ws) { stuSlot.origin = null; return; }
  const list = stuSlot.list?.() ?? visibleStudents(document, (h) => { const x = parseRoute(h); return stuTabOf(x) ? x.parts[0] : null; });
  stuSlot.origin = { hash: routeHash(prev), menu: prev.menu, list: list.length ? list : null };
}

async function loadMe(): Promise<MeResp> {
  return await api<MeResp>("me");
}

/** 마지막으로 로고를 받을 때 쓴 로그인(token). 로그인 없이 받았거나 그 뒤 로그인이 바뀌었으면 들어온 뒤 다시 받는다 */
let brandTok: string | null = null;
/** still = 답을 기다린 뒤에도 이 계정으로 열 것인가(그사이 다른 계정을 골랐으면 아니다) */
async function start(still: () => boolean = () => true): Promise<void> {
  const tk = token.get(), me = await loadMe();
  if (!still()) return;
  if (!me.workspaces.length) { gate({ kind: "noarea", email: me.user.email }); return; }
  gateKey = "";
  token.own(tk);
  app = { me, ws: "", route: parseRoute(), redraw: () => draw(), reloadMe: async () => { const now = await loadMe(); if (app && isSameUser(now)) { app.me = now; draw(); } } };
  draw();
  // 위 띠·탭 그림 로고는 로그인한 사람에게만 준다(brandGet) — 시작할 때 받은 것이 같은 로그인으로 받은 것이면 다시 받지 않는다(한 번 열 때 두 번 받던 것)
  if (brandTok !== token.get()) { brandTok = token.get(); void loadBrand(); }
}

/** 응시·학생 링크 화면: 그 화면 코드를 받아 연다(받는 동안은 예전처럼 빈 바탕). 못 받으면 시작 틀의 연결 오류 안내 */
function bootOther(open: () => Promise<void>): void {
  // 그 화면 코드를 받는 동안 빈 화면 대신 '불러오는 중…'(나누기 전에는 그 화면이 곧바로 그렸다 — 학생 화면 · 응시 화면도 처음에 같은 글을 그린다)
  render(html`<div class="loading" aria-busy="true">불러오는 중…</div>`, root);
  open().catch(() => gate({ kind: "error", msg: "화면 파일을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로 고침해 주세요." }));
}

async function boot(): Promise<void> {
  initNet(); // 기다림·실패 표시(화면_기준 4-10) — 화면 그리기(hashchange)보다 먼저 듣게 맨 먼저
  watchLengths(); // 글자 수 한도(data-max)를 넘긴 글을 자르지 않고 알린다(shared/ui/lenguard.ts) — 학생 링크 화면에도 걸리게 갈라지기 전에
  // 고정 PC 응시 화면(?diag=1): 로그인·위 띠 없이 응시만(설계 Dg8 3-3) · 학생 링크(?student= · ?id=) — 그 화면 코드만 받아 연다.
  //   주소 가름은 areas/diag/exam/boot.ts diagModeInUrl · areas/admission/studentpage.ts studentLinkInUrl 과 같은 규칙(그 파일을 불러오지 않고 가르려고 여기에 한 번 더 적음)
  const q = new URLSearchParams(location.search);
  if (q.get("diag") === "1") { bootOther(() => import("./areas/diag/exam/boot").then((m) => m.diagBoot(root))); return; }
  if ((q.get("student") ?? q.get("id") ?? "").trim()) { bootOther(() => import("./areas/admission/studentpage").then((m) => m.studentBoot(root))); return; }
  // 만료 알림은 로그인한 화면에서 처음 401 을 받았을 때 한 번만(로그인 화면 뒤에 남은 요청의 401 은 무시)
  const expired = "로그인이 만료되었습니다. 다시 로그인해 주세요.";
  setExpiredHandler(() => loginOver(expired));
  // 권한이 바뀌면 화면이 따라온다(창으로 돌아올 때 · 403). 계정을 더 쓸 수 없게 됐으면(차단 등 401) 로그인을 끝낸다
  watchAccess(() => app?.me ?? null, accessChanged, (moved) => loginOver(moved ? expired : "계정 상태가 바뀌었습니다. 다시 로그인해 주세요."), isSameUser);
  replayToasts();
  token.onChange(() => { if (!token.get()) stopLoops(); }); // 로그아웃·만료: 5초 확인·다시 보내기 등 주기 작업을 모두 멈춤
  window.addEventListener("hashchange", draw);
  // 나중에 받은 영역 코드가 건 주소 바뀜 듣기보다 그리기가 뒤에 오게(예전처럼 — 영역 코드는 처음부터 실려 그 듣기가 먼저 걸려 있었다)
  onViewLoaded(() => { window.removeEventListener("hashchange", draw); window.addEventListener("hashchange", draw); });
  document.addEventListener("click", sheetClick);
  watchGridFit(); // 본문 표 상자 높이를 창에 남은 높이로(shared/ui/fit.ts)
  watchStickHeads(); // 좁은 화면에서 쪽을 굴리면 표 머리 줄이 위에 따라옴(항목 117 총괄 051252 고침 8)
  watchNumbers(); // 숫자 칸에 읽히지 않는 글(95+)을 넣으면 저장을 막고 있던 값으로(shared/ui/numguard.ts)
  watchDates(); // 날짜 칸은 치는 도중에 저장하지 않고 떠날 때 한 번만 · 덜 채운 날짜와 0027년을 알림(shared/ui/dateguard.ts)
  watchMiniTip(); // 접은 왼쪽 목록 아이콘에 올리면 이름을 띄움(shell/minitip.ts)
  watchMore(); // 가로로 넘치는 줄의 '더 있음' 표시(탭 줄 밖 단추 묶음·표 상자도, 117 2절 표 25~28)
  // 로고(로그인 없이 받음): 바뀌면 지금 화면을 다시 그린다 — 로그인 화면이면 로그인 화면을, 들어온 뒤면 위 띠를
  onBrand(() => { if (app) draw(); else if (lastGate) { gateKey = ""; gate(lastGate); } });
  brandTok = token.get(); void loadBrand();
  gate({ kind: "boot" }); // 시작 요청을 기다리는 동안 빈 화면 대신 시작 화면(항목 117 #11)
  try {
    clientId = (await api<{ google_client_id: string }>("config")).google_client_id;
  } catch (e) { gate({ kind: "error", msg: errMsg(e) }); return; }
  if (!token.get()) { gate({ kind: "login" }); return; }
  try { await start(); } catch (e) {
    if (e instanceof ApiError && e.status === 401) { token.clear(); gate(ended.blocked ? { kind: "blocked", email: ended.blocked } : { kind: "login" }); } else gate({ kind: "error", msg: errMsg(e) });
  }
}

void boot();
