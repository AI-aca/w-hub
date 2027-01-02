// 일일보고 › 일일보고 설정(관리)의 자료와 저장. 화면은 settings.ts.
// 서버: areas/daily/settings.ts dailySettingsGet · dailySettingsSave(진단비 기본 금액 · 비용 구분 목록 · 유형 안내 글, 설정 한 줄의 ver) ·
//       dailyBaselineSave/Delete(시작 기준값 · 학생수 보정, 줄마다 ver) · dailyMonthOpen(마감 풀기). 응답은 모두 설정 화면 전체.
// 저장 방식: 칸을 고치면 바로 저장(화면_기준 4-5). 저장 표시는 머리의 공용 saveState 하나.
//   끊김·서버 오류로 실패하면 넣은 글을 칸에 그대로 두고 '저장 안 됨'(누르면 다시 보냄). 고칠 수 없는 거절(400·409)은 글로 알리고 칸을 저장된 값으로 되돌린다(다시 보낼 것이 없음).
//   실패한 일은 칸마다 따로 남긴다 — 뒤 저장이 성공해도 앞에 실패한 칸이 남아 있으면 '저장 안 됨' 그대로, 누르면 남은 것을 모두 다시 보낸다(12-15 확인 검수 낮음 1).
//   저장 중·실패가 남은 채 창을 닫으면 경고.
//   내 저장은 한 줄로 세워 앞 저장이 끝난 뒤 보낸다 — 보낼 때 그때의 ver·목록으로 값을 만들므로 내 저장끼리는 충돌하지 않는다(PR #147 검수 낮음 2).
//   그사이 다른 분이 먼저 바꿨으면(ver) 덮지 않고 두 값을 보여 묻는다. 기준값이 그사이 바뀌었으면 새 값을 불러와 보인다(낮음 1).
// 마감: 그 날의 달이 마감이거나 그 뒤에 마감한 달이 있으면 서버가 거절한다(openFor·chainOpen) → 화면도 같은 까닭(period.ts closedWhy)을 미리 보이고 칸을 잠근다.
//   다만 뒤에 마감한 달만 있으면 까닭(메모)은 고칠 수 있다(숫자가 그대로 — period.ts monthWhy).
// 지난 날 숫자: 기준값을 넣거나 바꾸거나 지우면 그 날부터 다음 기준값 전날까지 모든 날·주·달의 학생수가 바뀐다 → 저장 전에 그 기간과 숫자를 보여 묻는다.
//   진단비 기본 금액·비용 구분·유형 안내 글은 앞으로 넣는 줄에만 쓰인다(이미 넣은 줄의 금액·구분은 그대로) — 화면에 그렇게 적는다.
import { nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import type { SaveSt } from "../../shared/ui/save_state";
import { ask, errMsg, leavingPage, toast, ymd } from "../../shared/ui/ui";
import { behind } from "../../shared/ui/behind";
import { askCell } from "../../shared/ui/conflict";
import { leavesWs } from "../../shared/core/route";
import { guardLeave } from "../../shared/ui/dialog";
import { toBadCell, whyNote } from "../../shared/ui/kept_text";
import { saidAs } from "../../shared/ui/net_lost";
import { type App, wsName } from "../../shell/app";
import { closedWhy, monthWhy } from "./period";
import { addDays, type Counts, type DayResp } from "./state";
import { josa } from "../../shared/core/josa";

export interface Base { id: number; day: string; regular: number; special: number; separate: number; total: number; memo: string; ver: number; updated_at: string; updated_by_name: string; first: boolean }
export interface Closed { month: string; closed_at: string; closed_by_name: string }
export interface Settings { diag_fee: number; expense_methods: string[]; type_help: string; ver: number }
export interface SetupResp { settings: Settings; baselines: Base[]; closed: Closed[]; today: string; conflict?: boolean; same?: boolean; id?: number }
export type SetKey = "diag_fee" | "expense_methods" | "type_help";
export type BaseVals = { day: string; regular: number; special: number; separate: number; memo: string };
type SetVal = number | string | string[];
/** 보낸 결과: 응답 · 고칠 수 없는 거절(400·409 — 칸을 되돌림) · 끊김·서버 오류(칸에 남기고 다시 보내기) */
type Sent = SetupResp | "rejected" | "failed";

export const SET_KO: Record<SetKey, string> = { diag_fee: "진단비 기본 금액", expense_methods: "비용 구분 목록", type_help: "유형 안내 글" };
export const ST = { ws: "", data: null as SetupResp | null, err: "", loading: false, sv: "" as SaveSt, svMsg: "" };
/** 작업공간마다 마지막으로 받은 것. 칸을 고친 뒤 작업공간을 옮겨도, 줄 서 있던 저장이 고친 작업공간의 판(ver) · 값으로 그 작업공간에 나간다(틀116) */
const LAST = new Map<string, SetupResp>();
const put = (ws: string, d: SetupResp): void => { LAST.set(ws, d); if (ST.ws === ws) ST.data = d; };
/** 쓰는 중이거나 저장하지 못한 글(칸 이름 → 글). 저장되면 지운다 — 실패해도 칸에 남는다 */
export const DV = new Map<string, string>();
/** 보낼 때의 글(k → 글) 그대로인 칸만 지운다 — 답을 기다리는 동안 그 칸에 더 친 글은 남긴다 */
const typedOf = (ks: string[]) => new Map(ks.map((k) => [k, DV.get(k)]));
const dropSent = (was: Map<string, string | undefined>): void => { for (const [k, v] of was) if (DV.get(k) === v) DV.delete(k); };
/** 그 칸을 고치기 시작할 때 보이던 값(칸 이름 → 글). 치는 사이 다른 칸을 저장한 답에 다른 분의 새 값이 실려 와도, 그 값을 보고 고친 것으로 치지 않는다(목록 98) */
const SEEN = new Map<string, string>();
/** 칸에 씀(settings.ts keep). shown = 그때 보이던 저장된 값 */
export const typing = (k: string, text: string, shown: string): void => { if (!DV.has(k)) SEEN.set(k, shown); DV.set(k, text); };
/** 내 저장이 들어간 뒤 그 칸에 더 친 글이 남았으면, 보던 값은 방금 넣은 내 값 */
const mineIn = (k: string, v: string): void => { if (DV.has(k)) SEEN.set(k, v); };
const raw = (v: unknown): string => (Array.isArray(v) ? JSON.stringify(v) : String(v ?? ""));
let pend = 0;
/** 끊김·서버 오류로 저장하지 못한 일(칸마다 하나 — 같은 칸을 다시 보내면 바뀜). 값 = 보인 글·다시 보내기 */
const failed = new Map<string, { msg: string; again: () => void; long?: string }>();
/** 내 저장 줄(앞 저장이 끝나야 다음을 보냄) */
let chain: Promise<unknown> = Promise.resolve();
addEventListener("beforeunload", (e) => { if ((pend || failed.size) && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });

/** 받는 중인 작업공간. 받는 중에 작업공간을 바꾸면 새 작업공간 것을 따로 받고, 늦게 온 앞 작업공간 응답은 버린다(#161 세 번째 확인 검수 L6) */
let loadingWs = "";
export async function loadSetup(app: App): Promise<void> {
  const ws = app.ws;
  if (ST.loading && loadingWs === ws) return;
  ST.loading = true; loadingWs = ws; ST.err = "";
  let d: SetupResp | null = null, err = "";
  try { d = await api<SetupResp>("dailySettingsGet", {}); } catch (e) { err = errMsg(e); }
  if (loadingWs !== ws) return; // 그사이 다른 작업공간 받기가 시작됨 — 그쪽이 끝낸다
  ST.loading = false; loadingWs = "";
  if (app.ws !== ws) { app.redraw(); return; }
  if (d) { ST.data = d; ST.ws = ws; LAST.set(ws, d); } else ST.err = err;
  app.redraw();
}
/** 다른 메뉴 · 다른 화면에 다녀왔을 때: 보이던 설정을 둔 채 뒤에서 새로 받는다(그사이 다른 분이 바꾼 기준값 · 비용 구분 · 마감). 쓰던 글(DV)은 그대로 남고, 무엇을 보고 고쳤는지(SEEN)도 그대로라 그 값으로 덮지 않는다 */
export async function refreshSetup(app: App): Promise<void> {
  const ws = app.ws, was = ST.data, d = await behind(() => api<SetupResp>("dailySettingsGet", { ws }), () => ST.ws === ws && app.ws === ws && ST.data === was && !pend);
  if (d) { put(ws, d); app.redraw(); }
}
/** 월별·일별 보고에서 달을 마감하거나 풀었을 때 '마감한 달'을 맞춘다. 응답(설정 화면 전체)에서 마감 목록만 옮긴다 — 설정 칸을 저장하는 중이면 그 값을 옛것으로 되돌리지 않게.
 *  응답을 못 받았으면(r = null, 서버에서는 됐을 수 있음) 설정을 열 때 다시 받게 비운다. 저장 중이거나 못 보낸 칸이 있으면 비우지 않는다 */
export function syncClosed(ws: string, r: SetupResp | null): void {
  if (ST.ws !== ws || !ST.data) return;
  if (r?.closed) put(ws, { ...ST.data, closed: r.closed });
  else if (!pend && !failed.size) ST.data = null;
}
export function resetSetup(ws: string): void { if (ST.ws !== ws) {
  const left = [...failed.values()].map((x) => x.msg); // 못 보낸 것은 말없이 버리지 않는다
  if (left.length) toast(`작업공간을 옮겨 저장하지 못한 설정이 있습니다. 그 작업공간의 일일보고 설정에서 다시 넣어 주세요 — ${left.join(" · ")}`, "bad", { keep: true });
  ST.ws = ws; ST.data = null; ST.err = ""; ST.sv = ""; DV.clear(); failed.clear();
} }
const dropFailed = (): void => { DV.clear(); failed.clear(); ST.sv = ""; ST.svMsg = ""; };
guardLeave({ dirty: () => failed.size > 0, leaves: (old, now) => leavesWs(old, now, [ST.ws]), discard: dropFailed,
  msg: () => `저장하지 못한 일일보고 설정이 있습니다: ${[...failed.values()].map((x) => x.msg).join(" · ")}. 옮기면 쓴 글이 없어집니다.` });
/** '저장 안 됨'을 누름: 남은 실패를 모두 다시 보낸다. 한도를 넘겨 남긴 글은 보내지 않고 그 칸으로 간다(그 줄이 이미 없어졌으면 표시를 지움) */
export function setupRetry(): void {
  const all = [...failed];
  if (all.some(([, f]) => f.long)) { if (document.querySelector('main [aria-invalid="true"]')) toBadCell(); else { for (const [k, f] of all) if (f.long) failed.delete(k); if (!pend) settle(""); } }
  for (const [k, f] of all) if (!f.long) { failed.delete(k); f.again(); }
}
/** 글이 한도를 넘었는지(서버 textIn 과 같은 셈). 넘었으면 보내지 않고, 쓴 글을 칸에 남긴 채 '저장 안 됨'으로 둔다 —
 *  보내면 거절되고 칸이 앞 글로 돌아가 쓴 글이 사라졌다(틀104). key = 그 칸을 보낼 때의 이름(send 의 key). 줄이면 저절로 풀린다 */
export function tooLong(app: App, key: string, what: string, raw: string, max: number): boolean {
  const n = [...raw.trim().normalize("NFC")].length, was = dropLong(key);
  const long = `${max.toLocaleString()}자까지입니다(지금 ${n.toLocaleString()}자)`;
  if (n > max) failed.set(key, { long, msg: `${what}: ${long}`, again: () => {} });
  if ((was || n > max) && !pend) settle("");
  if (was || n > max) app.redraw();
  return n > max;
}
/** 한도를 넘겨 남겨 둔 칸인지(다시 그려도 빨간 칸) · 그 표시를 지움(글을 줄였거나 그 줄을 뺌) */
export const isLong = (key: string): boolean => !!failed.get(key)?.long;
/** 그 칸 바로 아래에 두는 까닭(실전특강 · 학생 여러 명과 같은 모양) */
export const longWhy = (key: string): TemplateResult | typeof nothing => { const w = failed.get(key)?.long; return w ? whyNote(`${w}.`) : nothing; };
export const dropLong = (key: string): boolean => isLong(key) && failed.delete(key);
/** 머리 저장 표시: 보내는 중이면 '저장 중', 아니면 남은 실패가 있으면 '저장 안 됨'(무엇이 남았는지), 없으면 ok 에 따라 */
function settle(ok: SaveSt): void {
  if (pend > 1) return;
  if (failed.size) { ST.sv = "failed"; ST.svMsg = [...failed.values()].map((f) => f.msg).join(" · "); }
  else { ST.sv = ok; ST.svMsg = ""; }
}

/** 서버에 보내는 일 하나. ws = 누른 때의 작업공간. 내 앞 저장이 끝난 뒤 fn 을 부른다(fn 은 그때 그 작업공간의 자료 d 로 ver·값을 만든다). key = 그 칸(같은 칸의 실패는 하나만 남김).
 *  끊기면 그 칸을 실패로 남기고(다시 보내기), 성공하면 화면 자료를 응답으로 바꾼다. 그사이 바뀜이어도 기준값까지 든 응답이면 새 값으로 바꾼다.
 *  없는 줄 · 이미 있는 날 · 이미 푼 달(404 · 409)이면 내가 보던 목록이 옛것이므로 새로 받는다 — 안 그러면 '다시 불러온 뒤'를 이 화면에서 할 수 없었다(틀244).
 *  made = 새로 받은 목록에 하려던 일이 이미 되어 있는가(답만 잃었던 것을 다시 누름) → 된 것으로 끝낸다. wrote = 그 줄이 없어졌을 때 알림에 남길 쓴 값 */
function send(app: App, ws: string, what: string, key: string, fn: (d: SetupResp) => Promise<SetupResp>, again: () => void, { made, wrote }: { made?: (d: SetupResp) => boolean; wrote?: string } = {}): Promise<Sent> {
  pend++; ST.sv = "saving"; app.redraw();
  const run = async (): Promise<Sent> => {
    try {
      const r = await fn(LAST.get(ws)!);
      if (!r.conflict || r.baselines) put(ws, r); // 일별·주별·월별은 화면을 옮겨 들어올 때 늘 새로 받으므로 바뀐 학생수가 바로 보인다
      if (ST.ws !== ws) return r; // 옮긴 작업공간의 저장 표시는 건드리지 않는다
      failed.delete(key);
      settle(r.conflict ? "" : "saved");
      return r;
    } catch (e) {
      const rejected = e instanceof ApiError && e.status >= 400 && e.status < 500, old = rejected && (e.status === 404 || e.status === 409);
      const d = old ? await api<SetupResp>("dailySettingsGet", { ws }).catch(() => null) : null;
      if (d) put(ws, d);
      if (d && made?.(d)) { if (ST.ws === ws) { failed.delete(key); settle("saved"); } return d; }
      const gone = old && e.code === "not_found", left = gone && wrote ? ` 쓴 값: ${wrote}` : "";
      const why = `${gone ? "그사이 다른 분이 삭제한 기준값입니다." : errMsg(e)}${!old ? "" : d ? " 목록을 다시 불러왔습니다." : " 목록은 다시 불러오지 못했습니다. 잠시 뒤 다시 해 주세요."}${left}`;
      if (ST.ws !== ws) { away(app, ws, what, why); return "rejected"; }
      // 고칠 수 없는 거절(400·409)은 글로 알리고 다시 보낼 것으로 남기지 않는다(칸은 저장된 값으로). 끊김·서버 오류는 그 칸을 실패로 남겨 다시 보내기
      if (rejected) failed.delete(key);
      else failed.set(key, { msg: `${what}: ${errMsg(e)}`, again });
      settle("");
      const off = app.ws !== ws; // 다른 작업공간으로 옮긴 뒤: 어느 화면의 것인지, 쓴 값이 어디 남아 있는지
      toast(`${off ? `[${wsName(app, ws)} 일일보고 설정] ` : ""}${rejected ? why : saidAs(`${josa(what, "을")} 저장하지 못했습니다. ${off ? "쓴 값은 그 화면에 남아 있습니다. 돌아가" : "연결을 확인하고"} 머리의 ‘저장 안 됨’을 누르세요.`, { why: errMsg(e) })}`, "bad", { keep: off || !!left });
      return rejected ? "rejected" : "failed";
    } finally { pend--; app.redraw(); }
  };
  const p = chain.then(run, run);
  chain = p;
  return p;
}

/** 옮긴 뒤에 온 실패 · 겹침: 지금 화면에는 그 칸이 없으므로 어느 작업공간의 무엇인지 알린다 */
const away = (app: App, ws: string, what: string, why: string) => toast(`[${wsName(app, ws)} 일일보고 설정] ${josa(what, "을")} 저장하지 못했습니다: ${why} 그 작업공간에서 확인한 뒤 다시 고쳐 주세요.`, "bad", { keep: true });
const TAKEN = "그사이 다른 분이 먼저 바꿨습니다.";

const showSet = (k: SetKey, v: unknown): string => k === "diag_fee" ? `${Number(v).toLocaleString()}원` : k === "expense_methods" ? (v as string[]).join(" · ") : String(v || "(비어 있음)");

/** 설정 칸 하나 저장. v 가 함수면 보낼 때의 설정에 내 고침을 얹어 값을 만든다(목록: 이름 바꾸기·순서·빼기·더하기 — 내 앞 저장을 덮지 않게).
 *  그사이 다른 분이 설정을 바꿨으면 그 값에 내 고침을 얹은 것과 두 값을 보여 묻는다 */
export async function saveSetting(app: App, k: SetKey, v: SetVal | ((cur: Settings) => SetVal), dk = k as string): Promise<void> {
  const was = typedOf([dk]), ws = app.ws;
  const mine = (d: SetupResp): SetVal => (typeof v === "function" ? v(d.settings) : v);
  const go = async (): Promise<void> => {
    let before = ""; // 이 칸에서 내가 보던 값. 보낼 때 이미 달라져 있으면 보내지 않고 묻는다
    const r = await send(app, ws, SET_KO[k], `set:${dk}`, (d) => {
      const cur = raw(d.settings[k]);
      before = typeof v !== "function" && ST.ws === ws && DV.has(dk) ? SEEN.get(dk) ?? cur : cur;
      return before === cur ? api<SetupResp>("dailySettingsSave", { ws, ver: d.settings.ver, [k]: mine(d) }) : Promise.resolve({ ...d, conflict: true });
    }, () => void go());
    if (typeof r === "string") return;
    if (!r.conflict) { if (ST.ws === ws) { dropSent(was); mineIn(dk, raw(r.settings[k])); } return app.redraw(); }
    const theirs = r.settings[k], d = { ...LAST.get(ws)!, settings: r.settings, conflict: false };
    put(ws, d);
    if (raw(theirs) === before) return go(); // 다른 분이 바꾼 것은 다른 칸 — 이 칸은 내가 보던 그대로라 묻지 않는다
    const my = mine(d);
    if (app.ws !== ws || ST.ws !== ws) { if (ST.ws === ws) dropSent(was); if (JSON.stringify(theirs) !== JSON.stringify(my)) away(app, ws, SET_KO[k], `${TAKEN} 다른 분이 넣은 값은 ${showSet(k, theirs)}, 내가 넣은 값은 ${showSet(k, my)}입니다.`); return; }
    if (JSON.stringify(theirs) === JSON.stringify(my)) { dropSent(was); return app.redraw(); }
    if (await askCell({ what: SET_KO[k], theirs: showSet(k, theirs), mine: showSet(k, my) })) { SEEN.set(dk, raw(theirs)); return go(); }
    if (ST.ws === ws) dropSent(was);
    app.redraw();
  };
  await go();
}

// ---- 기준값 ----
const C3 = ["regular", "special", "separate"] as const;
const sum = (v: { regular: number; special: number; separate: number }) => v.regular + v.special + v.separate;
export const countsKo = (v: { regular: number; special: number; separate: number }) => `정규 ${v.regular} · 특강 ${v.special} · 별도 ${v.separate} (계 ${sum(v)})`;

/** 그 날부터 바뀌는 기간: 다음 기준값 전날까지, 없으면 오늘까지(그 뒤로도 이어짐) */
export function affected(from: string, skipId?: number): string {
  const next = (ST.data?.baselines ?? []).filter((b) => b.id !== skipId && b.day > from).map((b) => b.day).sort()[0];
  return next ? `${ymd(from)}부터 ${ymd(addDays(next, -1))}까지(${ymd(next)} 기준값부터는 그대로)` : `${ymd(from)}부터 오늘까지(앞으로 넣는 날도)`;
}

/** 그 날 끝 학생수를 지금 자료로 센 값(기준값보다 앞이거나 기준값이 없으면 null) */
export async function countAt(day: string): Promise<Counts | null> {
  const r = await api<DayResp>("dailyDay", { day });
  return r.report.cur;
}

/** 마감한 달(그 달 1일) 목록 */
export const closedMonths = (): string[] => (ST.data?.closed ?? []).map((c) => c.month);
const valsOf = (b: BaseVals): BaseVals => ({ day: b.day, regular: b.regular, special: b.special, separate: b.separate, memo: b.memo });
/** 보낼 때의 기준값 줄: 내 앞 저장으로 ver 가 올랐으면 그 줄(내가 고치는 칸이 그대로일 때만 — 다른 분이 같은 칸을 바꿨으면 옛 ver 로 보내 그사이 바뀜이 되게) */
function current(d: SetupResp, b: Base, fields: (keyof BaseVals)[]): Base {
  const c = d.baselines.find((x) => x.id === b.id);
  return c && fields.every((f) => c[f] === b[f]) ? c : b;
}

/** 새 기준값(시작 기준값 또는 학생수 보정)을 넣는다. 묻는 것은 창(settings.ts)에서 이미 함 → 넣으면 true */
export async function addBase(app: App, v: BaseVals, ws = app.ws): Promise<boolean> {
  const r = await send(app, ws, "기준값", `add:${v.day}`, () => api<SetupResp>("dailyBaselineSave", { ws, ...v }), () => void addBase(app, v, ws),
    { made: (d) => d.baselines.some((b) => b.day === v.day && C3.every((k) => b[k] === v[k]) && b.memo === v.memo.trim()) });
  if (typeof r === "string") return false;
  toast(`${ymd(v.day)} 기준값을 넣었습니다. 그 날부터 학생수를 새로 셉니다.`, "ok");
  return true;
}

/** 있는 기준값의 칸 하나를 고친다. 날짜·숫자는 지난 날 학생수가 바뀌므로 먼저 묻는다.
 *  keys = 그 칸의 쓰는 중 글(DV) 이름. 저장되거나 취소·거절되면 지우고(칸 = 저장된 값), 끊기면 남긴다(다시 보내기 — 낮음 3) */
export async function editBase(app: App, b: Base, patch: Partial<BaseVals>, keys: string[]): Promise<void> {
  const ws = app.ws, drop = () => { if (ST.ws === ws) for (const k of keys) DV.delete(k); app.redraw(); };
  const next: BaseVals = { ...valsOf(b), ...patch };
  const numbers = next.day !== b.day || C3.some((k) => next[k] !== b[k]);
  // 날짜·숫자를 바꾸면 뒤에 마감한 달도 막고, 까닭만 바꾸면 그 날의 달이 마감일 때만 막는다(서버와 같은 규칙)
  const why = numbers ? closedWhy : monthWhy;
  const lock = why(b.day, closedMonths()) || why(next.day, closedMonths());
  if (lock) { toast(lock, "bad"); return drop(); }
  if (numbers) {
    const from = next.day < b.day ? next.day : b.day;
    const what = next.day !== b.day ? `날짜 ${ymd(b.day)} → ${ymd(next.day)}` : `${countsKo(b)} → ${countsKo(next)}`;
    const msg = `${b.first ? "시작 기준값" : "학생수 보정"}(${what})을 바꾸면 ${affected(from, b.id)}의 모든 일별·주별·월별 학생수가 함께 바뀝니다. 넣은 줄은 그대로입니다. 바꿀까요?`;
    if (!(await ask("지난 날 학생수가 바뀝니다", msg, "바꾸기"))) return drop();
  }
  const fields = Object.keys(patch) as (keyof BaseVals)[], was = typedOf(keys), memo = fields.join() === "memo", rowOf = (d: SetupResp) => d.baselines.find((x) => x.id === b.id);
  const go = async (): Promise<void> => {
    let before = b.memo; // 까닭: 쓰기 시작할 때 보던 글(숫자 · 날짜는 위 창이 지금 값을 보이고 물었다)
    const r = await send(app, ws, "기준값", `base:${b.id}:${keys.join(",")}`, (d) => {
      const now = rowOf(d);
      if (memo && ST.ws === ws && DV.has(keys[0])) before = SEEN.get(keys[0]) ?? before;
      if (memo && now && now.memo !== before) return Promise.resolve({ ...d, conflict: true });
      const c = memo && now ? now : current(d, b, fields); return api<SetupResp>("dailyBaselineSave", { ws, id: b.id, ver: c.ver, ...valsOf(c), ...patch }); }, () => void go(),
      { wrote: patch.memo ?? `${ymd(next.day)} ${countsKo(next)}` });
    if (r === "failed") return;
    if (ST.ws !== ws) { if (r !== "rejected" && r.conflict) away(app, ws, "기준값", TAKEN); return; }
    if (memo && r !== "rejected" && r.conflict && rowOf(r)) { // 까닭은 쓴 글을 버리지 않고 어느 글로 둘지 묻는다
      const theirs = rowOf(r)!.memo, my = patch.memo!.trim();
      if (theirs === before) return go(); // 다른 분이 바꾼 것은 숫자나 날짜
      if (theirs !== my && await askCell({ what: `${ymd(rowOf(r)!.day)} 기준값 까닭`, theirs: theirs || "(비어 있음)", mine: my || "(비어 있음)" })) { SEEN.set(keys[0], before = theirs); return go(); }
      if (ST.ws === ws) dropSent(was);
      return app.redraw();
    }
    dropSent(was);
    if (r !== "rejected" && !r.conflict && memo) mineIn(keys[0], rowOf(r)?.memo ?? "");
    app.redraw();
    if (r !== "rejected" && r.conflict) toast(saidAs("그사이 다른 분이 이 기준값을 바꿨습니다. 새 값을 불러왔으니 확인한 뒤 다시 고치세요."), "bad");
  };
  await go();
}

/** 학생수 보정 삭제(시작 기준값은 서버도 거절) */
export async function deleteBase(app: App, b: Base): Promise<void> {
  const lock = closedWhy(b.day, closedMonths()), ws = app.ws;
  if (lock) { toast(lock, "bad"); return; }
  const msg = `${ymd(b.day)} 학생수 보정(${countsKo(b)})을 삭제합니다. 삭제하면 ${affected(b.day, b.id)}의 학생수를 앞 기준값부터 넣은 줄로 다시 셉니다. 바뀐 내역에 남으니 같은 값을 다시 넣어 되돌릴 수 있습니다. 삭제할까요?`;
  if (!(await ask("학생수 보정 삭제", msg, "삭제"))) return;
  const go = async (): Promise<void> => {
    const r = await send(app, ws, "기준값 삭제", `del:${b.id}`, (d) => api<SetupResp>("dailyBaselineDelete", { ws, id: b.id, ver: current(d, b, ["day", "regular", "special", "separate", "memo"]).ver }), () => void go(),
      { made: (d) => !d.baselines.some((x) => x.id === b.id) });
    if (typeof r === "string") return;
    if (r.conflict && ST.ws !== ws) away(app, ws, "기준값 삭제", TAKEN);
    else if (r.conflict) toast(saidAs("그사이 다른 분이 이 기준값을 바꿨습니다. 새 값을 불러왔으니 확인한 뒤 다시 하세요."), "bad");
    else { const k = `b:${b.id}:memo`; DV.delete(k); if (dropLong(`base:${b.id}:${k}`) && !pend) settle("saved"); toast(`${ymd(b.day)} 학생수 보정을 삭제했습니다.`, "ok"); app.redraw(); }
  };
  await go();
}

/** 마감 풀기(설정 화면의 마감한 달 목록에서) */
export async function openClosed(app: App, month: string, title: string): Promise<void> {
  const ws = app.ws;
  const still = closedWhy(month, closedMonths().filter((m) => m !== month));
  if (!(await ask("마감 풀기", `${title} 마감을 풉니다. 풀면 그 달 줄과 기준값을 다시 고칠 수 있습니다.${still ? ` 다만 ${still}` : ""} 고친 뒤에는 다시 마감하세요(월별 보고의 ‘이 달 마감’ — 마감을 푼 달의 일별·월별 화면에도 ‘다시 마감’이 보입니다). 풀까요?`, "마감 풀기"))) return;
  const r = await send(app, ws, "마감 풀기", `open:${month}`, () => api<SetupResp>("dailyMonthOpen", { ws, month: month.slice(0, 7) }), () => void openClosed(app, month, title),
    { made: (d) => !d.closed.some((c) => c.month === month) });
  if (typeof r !== "string") toast(`${title} 마감을 풀었습니다.`, "ok");
}
