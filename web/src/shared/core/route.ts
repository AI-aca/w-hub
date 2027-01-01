// 주소: #/<작업공간>/<메뉴>/<세부...>[?조건=값&…]   예) #/weiz/students/<id>, #/weiz/naesin/input?y=2026&sc=12
// 조건(?…)은 그 메뉴의 조건 줄에서 고른 값이다(docs/화면_기준.md 3-0): 같은 메뉴 안에서 화면을 옮겨도 이어지고, 새로 열어도 풀리지 않는다.
import { admInner, admOuter, isAdmMenu } from "./admroute";

export interface Route { ws: string; menu: string; parts: string[]; q: Record<string, string> }

export function parseRoute(hash = location.hash): Route {
  const raw = hash.replace(/^#\/?/, "");
  const at = raw.indexOf("?");
  const path = at < 0 ? raw : raw.slice(0, at);
  const p = path.split("/").filter(Boolean).map(decodeURIComponent);
  const q = Object.fromEntries(new URLSearchParams(at < 0 ? "" : raw.slice(at + 1)));
  return { ws: p[0] ?? "", menu: p[1] ?? "home", parts: p.slice(2), q };
}
/** 작업공간을 바꾸는 옮김에서 of(못 보낸 칸이 있는 작업공간들)의 칸이 사라지는가 — 떠나기 전에 묻는 화면이 쓴다.
 *  그 칸이 있는 작업공간으로 돌아가는 옮김은 사라지는 것이 없어 묻지 않는다(보내는 중에 먼저 옮긴 뒤 저장이 끊긴 때) */
export const leavesWs = (old: string, now: string, of: string[]): boolean => { const a = parseRoute(old).ws, b = parseRoute(now).ws; return !!a && !!b && a !== b && of.some((w) => w !== b); };
export const href = (ws: string, menu: string, ...parts: string[]) =>
  "#/" + [ws, menu, ...parts].map(encodeURIComponent).join("/");
export const go = (ws: string, menu: string, ...parts: string[]) => { location.hash = href(ws, menu, ...parts); };
/** 입시 화면 주소: 화면 코드가 쓰는 안쪽 꼴(예전 #/<ws>/admission/<여기>)을 받아 입시 네 메뉴의 새 주소로(shared/core/admroute.ts).
 *  학생 한 명·설정·사용 안내는 지금 켜진 입시 메뉴에 남는다 */
export function admHref(ws: string, ...parts: string[]): string {
  const m = parseRoute().menu;
  const o = admOuter(parts, isAdmMenu(m) ? m : "");
  return href(ws, o.menu, ...o.parts);
}
export const admGo = (ws: string, ...parts: string[]) => { location.hash = admHref(ws, ...parts); };
/** 주소를 바꿔 적기(기록 칸을 늘리지 않음 — 옛 주소 보냄·큰 창 안 옮김 등). location.replace 는 기록 칸의 번호(history.state.wIdx)를 지워
 *  떠날 때 묻기(dialog.ts)의 칸 셈이 어긋나므로(#170·#174 검수 L1) 번호를 둔 채 바꿔 적고 hashchange 를 보낸다(화면은 늘 하던 대로 다시 그림) */
export function replaceHash(h: string): void {
  const oldURL = location.href;
  history.replaceState(history.state, "", h);
  if (location.href !== oldURL) dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }));
}

/** 저장 · 받기를 기다린 뒤에 화면을 옮길 때(틀109): 누른 때 const here = onlyHere() 를 먼저 부르고, 답이 온 뒤 here(() => go(…)) 로 옮긴다.
 *  누른 화면에 아직 있을 때만 옮긴다 — 기다리는 사이 다른 화면에서 글을 쓰던 분을 끌고 가지 않게(끌려가면 이어 친 글이 사라진다). 갔다가 돌아온 것도 떠난 것으로 본다.
 *  돌려주는 값 = 아직 있는가(옮기는 것 말고 그 화면만의 일도 이것으로 가른다). 화면의 주소를 스스로 바꿔 적는 다시 받기(목록 등)보다 먼저 부른다.
 *  whole = 주소의 조건(?…)까지 같아야 같은 화면(조건으로 갈래를 나누는 화면). 저장소 검사 nav-after-wait 가 이것을 거치지 않은 곳을 막는다 */
export function onlyHere(whole = false): (move?: () => void) => boolean {
  const at = () => (whole ? location.hash : location.hash.split("?")[0]), was = at(), n = hops;
  return (move) => {
    const ok = at() === was && hops === n;
    if (ok) move?.();
    return ok;
  };
}
/** 화면(경로)을 옮긴 수 */
let hops = 0;
const pathOf = (u: string): string => (u.split("#")[1] ?? "").split("?")[0];
globalThis.addEventListener?.("hashchange", (e) => { const x = e as HashChangeEvent; if (pathOf(x.oldURL) !== pathOf(x.newURL)) hops++; });

/** 조건 글(빈 값은 뺀다). 주소에 적는 모양과 같다 */
export const qStr = (q: Record<string, string | number>): string =>
  new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v !== 0).map(([k, v]) => [k, String(v)])).toString();
/** 조건을 붙인 주소(빈 값은 뺀다) */
export function withQ(h: string, q: Record<string, string | number>): string {
  const s = qStr(q);
  return s ? `${h}?${s}` : h;
}
/** 주소의 조건이 지난번에 읽거나 적은 것과 달라졌을 때만 true(그리고 기억). 화면 안에서 값을 바꾼 뒤 다시 그릴 때
 *  아직 옛 조건이 남은 주소를 다시 읽어 방금 고른 값을 되돌리지 않게 한다. key = 메뉴마다 따로 */
const seenQ: Record<string, string> = {};
export function qChanged(key: string, q: Record<string, string>): boolean {
  const s = new URLSearchParams(q).toString();
  if (seenQ[key] === s) return false;
  seenQ[key] = s;
  return true;
}
/** 읽은 조건을 잊는다 — 같은 조건 주소로 다른 목록에 들어올 때도 다시 읽게(입시 목록: 자소서 f=rw → 면접 f=rw) */
export function forgetQ(key: string): void { delete seenQ[key]; }
/** 지금 상태를 주소 조건으로 적고(keepQ) 읽은 것으로 기억 */
export function markQ(key: string, q: Record<string, string | number>): void { seenQ[key] = qStr(q); keepQ(q); }
/** 지금 주소의 조건만 바꿔 적는다(화면을 다시 그리지 않고, 뒤로 가기 기록도 늘리지 않음) */
export function keepQ(q: Record<string, string | number>): void {
  const raw = location.hash || "#";
  const at = raw.indexOf("?");
  const next = withQ(at < 0 ? raw : raw.slice(0, at), q);
  if (next !== raw) history.replaceState(history.state, "", next);
}

/** 내신 › [기출 분석] 화면의 주소 키 ↔ 옛 분석 메뉴의 탭 키 */
export const PAPER_KEYS: Record<string, string> = { qinput: "input", qreport: "report", qstats: "stats", qlist: "list", qsettings: "settings" };
const PAPER_FROM_OLD = Object.fromEntries(Object.entries(PAPER_KEYS).map(([k, v]) => [v, k]));

/** 옛 주소 → 새 주소(즐겨찾기·옛 링크가 깨지지 않게 세부 주소까지 살림, docs/계획서.md 3-4). 옮길 것이 없으면 null.
 *  scores/naesin/<탭> → naesin/<탭> · scores/<시험>/<탭> → mock/<시험>/<탭> · scores 만 → mock(작업공간 B 는 naesin) · analysis/<탭> → naesin/q<탭> · calendar·bank → home
 *  · class/<학기>/tasks(없앤 업무 일정) → class/<학기>/overview
 *  · admission/…(입시 한 메뉴 시절) → 입시 네 메뉴(record·essay·interview·apply)의 같은 화면(shared/core/admroute.ts). 옛 전체 목록(없앤 화면)은 생기부 목록으로
 *  · 입시 메뉴에 맞지 않는 세부 주소(예: essay/mock · record/materials · record/<학생>/essay/<번호>) → 그 화면이 매인 메뉴로 */
/** 없앤 [관리자용] 진단 결과표 주소(원장님 12-29) → 선생님용: 화면 주소(…/<학생>/report/<진단>/admin) · 큰 창 주소(?v=r.<학생>.<진단>.admin) */
function adminPaper(r: Route): Route | null {
  const page = r.parts[1] === "report" && r.parts[3] === "admin", v = r.q.v ?? "", big = /^r\.[^.]*\.\d+\.admin$/.test(v);
  return page || big ? { ...r, parts: page ? [...r.parts.slice(0, 3), "teacher"] : r.parts, q: big ? { ...r.q, v: v.replace(/admin$/, "teacher") } : r.q } : null;
}
export function legacyRoute(r0: Route): Route | null {
  const moved = adminPaper(r0);
  return moved ? oldMenu(moved) ?? moved : oldMenu(r0);
}
function oldMenu(r: Route): Route | null {
  const [a, ...rest] = r.parts;
  if (r.menu === "scores" && !a && r.ws === "yonsei") return { ...r, menu: "naesin" }; // 작업공간 B 에는 모의고사가 없다 — '이 화면이 없습니다'로 가던 것
  if (r.menu === "scores") return a === "naesin" ? { ...r, menu: "naesin", parts: rest } : { ...r, menu: "mock" };
  if (r.menu === "analysis") return { ...r, menu: "naesin", parts: [PAPER_FROM_OLD[a ?? ""] ?? "qinput"] };
  if (r.menu === "calendar" || r.menu === "bank") return { ...r, menu: "home", parts: [], q: {} };
  if (r.menu === "admission") return { ...r, ...admOuter(r.parts) };
  if (isAdmMenu(r.menu)) {
    const o = admOuter(admInner(r.menu, r.parts), r.menu);
    return o.menu === r.menu ? null : { ...r, ...o };
  }
  if (r.menu === "class" && r.parts[1] === "tasks") return { ...r, parts: [r.parts[0], "overview"] };
  return null;
}
/** 경로 + 조건을 주소 글로 */
export const routeHash = (r: Route): string => withQ(href(r.ws, r.menu, ...r.parts), r.q);
