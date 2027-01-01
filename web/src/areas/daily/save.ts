// 일일보고 › 저장: 칸을 고치면 그 줄을 저장(자동 저장) · 저장 표시 · 연결 끊김 보관·다시 보내기 · 버전 충돌 창 · 삭제·되살리기 · 가등록 바꾸기.
// 본보기: 실전특강 '학생·반편성'(areas/class/roster.ts + log.ts) — 공용 칸 저장 줄(shared/ui/cell_queue)·공용 저장 표시(save_state)를 같은 방식으로 쓴다.
// 보관 단위는 줄이다. 한 줄에서 아직 서버가 받지 않은 칸(un)을 모두 묶어 보내고,
//   같은 줄은 한 번에 하나씩(앞 저장이 새 ver 를 받은 뒤 다음). 보던 값(from)을 같이 보내 서버가 칸마다 견준다: 다른 분이
//   다른 칸을 고쳤으면 창 없이 내 칸만 들어가고, 같은 칸(또는 함께 정해지는 칸)을 먼저 고쳤으면 덮지 않고 충돌 창으로 묻는다.
// 저장이 끝나면 하루 보기를 다시 받아 학생수 표가 바로 바뀐다(숫자는 서버가 셈).
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { cellQueue, type Held, mySaves } from "../../shared/ui/cell_queue";
import { refused, saveState } from "../../shared/ui/save_state";
import { saidAs } from "../../shared/ui/net_lost";
import { after, ask, errMsg, hm, openChoice, toast } from "../../shared/ui/ui";
import { askConflict } from "../../shared/ui/conflict";
import type { App } from "../../shell/app";
import {
  COURSE_KO, curE, curX, D, type EntryOut, type EntryVals, type ERow, type ExpOut, type ExpVals, guard, loadDay, overPart, sendable, stuckE, stuckX, nowDay, TYPE_KO, valsOf, waitingE, waitingX, type XRow,
} from "./state";
import { mko, monthLeft, openBefore } from "./period";
import { rangeAgain } from "./range";
import { type SetupResp, syncClosed } from "./setup";

// ---- 충돌 창 ----
class Conflict extends ApiError {
  constructor(public now: EntryOut | ExpOut | null, public mine: Record<string, unknown>, public seen: Record<string, unknown> | null) { super("그사이 다른 분이 이 줄을 바꿔 저장하지 않았습니다.", "row_conflict", 409); }
}
const F_KO: Record<string, string> = {
  type: "구분", course: "유형", student_name: "학생", student_id: "명부 학생", school_name: "학교", grade: "학년", class_name: "학급", amount: "금액", memo: "기록",
  method: "비용 구분", note: "내용",
};
function showVal(f: string, v: unknown): string {
  if (v == null || v === "") return "빈칸";
  if (f === "type") return TYPE_KO[v as keyof typeof TYPE_KO] ?? String(v);
  if (f === "course") return COURSE_KO[v as keyof typeof COURSE_KO] ?? String(v);
  if (f === "grade") return `${v}학년`;
  if (f === "amount") return `${Number(v).toLocaleString()}원`;
  if (f === "student_id") return "고름";
  return String(v);
}
/** 다른 분이 먼저 바꿈: 칸마다 다른 분 값과 내 값을 보여 고르게. true = 내 값으로 바꾸기, false = 그대로 두기(✕·Esc 도) */
const conflictAsk = (label: string, diffs: [string, string, string][]): Promise<boolean> =>
  askConflict(html`<p style="margin:0 0 8px"><b>${label}</b> 줄을 고치는 사이에 다른 분이 먼저 바꿨습니다. 어느 값으로 둘지 골라 주세요.</p>
    <div class="tbox"><table class="t"><thead><tr><th>칸</th><th>다른 분이 넣은 값</th><th>내가 넣은 값</th></tr></thead>
    <tbody>${diffs.map(([f, a, b]) => html`<tr><td class="l">${f}</td><td>${a}</td><td><b>${b}</b></td></tr>`)}</tbody></table></div>`, { testid: "daily-conflict" });

// ---- 저장 줄 ----
interface Job extends Held { app: App; row: ERow | XRow; kind: "e" | "x"; lost?: string; /** 방금 보낸 칸들(답을 잃으면 cell_queue 가 적어 둔다) */ sent?: Vals }
/** 저장하지 못하고 버리는 내 고침을 글로(쓴 글이 있을 때만 — 고르기 · 금액뿐이면 다시 고르면 되므로 빈 글). 알림에 실어 다시 옮겨 적을 수 있게 한다 */
const lostKo = (un: Record<string, unknown>): string =>
  ["student_name", "school_name", "class_name", "memo", "note"].some((f) => typeof un[f] === "string" && un[f] !== "") ? Object.entries(un).map(([f, v]) => `${F_KO[f] ?? f} ‘${showVal(f, v)}’`).join(" · ") : "";
const UI = { pend: 0, saved: "", failed: false, pastDay: false };
const asking = new WeakSet<Job>();
const now = () => hm(new Date().toISOString());
const isE = (j: Job): j is Job & { row: ERow } => j.kind === "e";
/** 지금 서버의 답을 기다리는 줄(처음 보냄 · 끊겨 다시 보냄 모두) */
const flying = new Set<ERow | XRow>();

/** 새 줄·새 비용 줄이 처음 들어갈 때의 판(0024 의 ver 기본값) */
const FIRST_VER = 1;
type Vals = Record<string, unknown>;
/** 이 줄을 고칠 때 보던 값: 내 고침 칸은 고치기 시작할 때의 값, 나머지는 지금 화면 값 */
function seenOf(r: ERow | XRow): Vals {
  const old = (r.old ?? {}) as Vals, seen: Vals = { day: r.day, ...r.srv };
  for (const k of Object.keys(r.un)) if (k in old) seen[k] = old[k];
  return seen;
}
/** 칸에 쓰기 시작함: 그때 보이던 값을 적어 둔다 · 칸을 나가면 지움(rows.ts keep) */
export function seeing(r: ERow | XRow, f: string): void {
  const t = (r.typing ??= {});
  if (!(f in t)) t[f] = ({ ...r.srv, ...r.un } as Vals)[f];
}
export function unseeing(r: ERow | XRow, f: string): void { if (r.typing) delete r.typing[f]; }
/** 칸을 고침: 처음 고치는 칸이면 보던 값(쓰기 시작할 때의 값)을 적어 둔다 */
function edit(r: ERow | XRow, patch: Vals): void {
  const old = (r.old ??= {}) as Vals, t = r.typing ?? {};
  for (const k of Object.keys(patch)) {
    if (!(k in r.un)) old[k] = k in t ? t[k] : (r.srv as unknown as Vals)[k];
    unseeing(r, k);
  }
  Object.assign(r.un, patch);
}
/** 보낼 칸(내 고침)을 지금 값으로 묶는다. 보낸 뒤 서버가 받은 칸은 un 에서 뺀다(그사이 더 고친 칸은 남김) */
async function put(j: Job): Promise<unknown> {
  const r = j.row;
  while (r.gone === "ask") await new Promise<void>((ok) => { after(50, ok); }); // 이 줄을 삭제하는 중 — 삭제의 답을 보고 보낼지 정한다
  if (r.gone) return 1; // 삭제한 줄은 다시 보내지 않는다(전에는 지웠다고 한 줄이 연결된 뒤 도로 들어갔다)
  flying.add(r);
  try { return await putRow(j); } finally { flying.delete(r); }
}
async function putRow(j: Job): Promise<unknown> {
  const r = j.row, sent = sendable(r, !isE(j));
  if (!Object.keys(sent).length) return 1; // 차례를 기다리는 사이 한도를 넘었거나 칸이 비었음(글은 칸에 남고 그 줄 아래 까닭) · 앞 저장이 이미 다 넣었음
  const day = r.day, isNew = r.id == null;
  j.sent = { ...sent };
  const seen = r.whole ? null : { ...seenOf(r), ...(typeof j.before === "object" ? j.before as Vals : {}) }; // before = 앞서 보냈지만 답을 잃은 내 칸들(cell_queue.ts)
  const upd = { id: r.id, ver: r.whole ? FIRST_VER : r.ver, values: sent, ...(seen ? { from: seen } : {}) };
  // 새 줄은 보낸 화면 열쇠(ck)를 같이 보낸다: 응답을 못 받아(연결 끊김·시간 넘김) 줄이 저절로 다시 보내져도 서버는 한 줄만 둔다(항목 128)
  const ck = r.id == null && r.ck ? { client_key: r.ck } : {};
  const res = await guard.saving(async () => isE(j)
    ? await api<{ row: EntryOut; conflict?: boolean; again?: boolean }>("dailyEntrySave", r.id == null ? { day, values: { ...j.row.srv, ...sent }, ...ck } : upd)
    : await api<{ row: ExpOut; conflict?: boolean; again?: boolean }>("dailyExpenseSave", r.id == null ? { day, values: { ...(r as XRow).srv, ...sent }, ...ck } : upd),
  () => void loadDay(j.app));
  if (res.conflict) throw new Conflict(res.row, { ...sent }, seen); // 내 고침을 들고 간다(공용 줄이 거절 칸을 버린 뒤 충돌 창이 되살림)
  r.id = res.row.id; r.ver = res.row.ver; r.whole = !!res.again;
  if (isE(j)) { (r as ERow).srv = valsOf(res.row as EntryOut); (r as ERow).meta = res.row as EntryOut; }
  else { const x = res.row as ExpOut; (r as XRow).srv = { method: x.method, amount: x.amount, note: x.note }; }
  const un = r.un as Record<string, unknown>, srv = r.srv as unknown as Record<string, unknown>;
  // again = 앞서 보낸 같은 새 줄이 이미 들어가 있었음: 서버 줄과 값이 다른 칸(응답을 못 받는 사이 더 고친 칸)은 남겨 곧바로 고침으로 이어 보낸다.
  //   여기(put) 안에서 잇는다 — 5초 다시 보내기(공용 줄)는 send 의 성공 갈래를 거치지 않기 때문
  for (const k of Object.keys(sent)) if (un[k] === sent[k] && (!res.again || srv[k] === sent[k])) delete un[k];
  // 보내는 사이 또 고친 칸: 보던 값은 방금 넣은 값. 보내지 않은 칸은 고치기 시작할 때의 값을 그대로 둔다(그사이 다른 분이 바꿨으면 다음 저장에서 창이 뜬다)
  for (const k of Object.keys(un)) if (isNew || k in sent) ((r.old ??= {}) as Vals)[k] = srv[k];
  //   이어 보내는 고침은 '처음 넣은 판(ver)'으로 보낸다: 그사이 다른 분이 그 줄을 고쳤으면(지금 ver 가 더 큼) 덮지 않고 충돌 창이 뜬다(검수 지적 2)
  if (r.whole && Object.keys(un).length > 0) return putRow(j);
  r.whole = false;
  return 1;
}

const Q = cellQueue<Job>({
  what: "일일보고",
  line: true, was: (j) => j.sent,
  put,
  dropped: (j, e) => { if (j.row.id == null) return; const long = overPart(j.row, !isE(j)); if (e && !(e instanceof Conflict)) j.lost = lostKo(Object.fromEntries(Object.entries(j.row.un).filter(([f]) => !(f in long)))); j.row.un = long; }, // 서버가 거절: 서버 값으로 되돌려 보인다(새 줄은 고쳐 다시 넣게, 한도를 넘어 보내지 않은 글은 그대로 남김)
  failed: async (j, e) => {
    if (e instanceof Conflict) { asking.add(j); j.row.clash = true; try { await conflict(j, e); } finally { j.row.clash = false; } }
    else if (j.lost) toast(`${errMsg(e)} 저장하지 못한 값: ${j.label} — ${j.lost}`, "bad", { keep: true }); // 쓴 글은 말없이 버리지 않는다
  },
  quiet: (e, j) => e instanceof Conflict || !!j.lost,
  busy: () => guard.inflight > 0 || D.rows.some(waitingE) || D.exps.some(waitingX), // 칸이 비어 기다리는 줄도 창 닫기 전에 묻는다
  cleared: () => { UI.failed = false; UI.saved = ""; },
});

function status(): void {
  if (Q.size) {
    UI.failed = true;
    UI.saved = Q.stuck ? `저장 못 한 줄 ${Q.size}개 · 서버 오류 — [저장 안 됨]을 눌러 다시 보내 주세요`
      : `저장 안 된 줄 ${Q.size}개 · 연결되면 다시 보냅니다(이 탭을 닫으면 사라집니다)`;
  } else if (UI.failed && Q.last === "ok") { UI.failed = false; UI.saved = `저장됨 ${now()}`; }
}
async function retryNow(app: App): Promise<void> { await Q.retryNow(); status(); app.redraw(); void loadDay(app); }

async function conflict(j: Job, c: Conflict): Promise<void> {
  const r = j.row, theirs = c.now;
  r.un = { ...c.mine, ...r.un } as typeof r.un;
  if (!theirs || theirs.deleted) {
    const lost = lostKo(r.un as Vals);
    r.un = {};
    toast(`그사이 다른 분이 이 줄을 삭제했습니다. 화면을 다시 불러왔습니다.${lost ? ` 저장하지 못한 값: ${j.label} — ${lost}` : ""}`, "bad", lost ? { keep: true } : {});
    await loadDay(j.app); return;
  }
  const long = overPart(r, !isE(j)), mine = Object.fromEntries(Object.entries(r.un).filter(([f]) => !(f in long))); // 한도를 넘어 보내지 않은 글은 묻지 않고 남긴다
  const now = theirs as unknown as Record<string, unknown>;
  const label = isE(j) ? (theirs as EntryOut).student_name : (theirs as ExpOut).method;
  const moved = (f: string) => !c.seen || c.seen[f] !== now[f]; // 내가 본 뒤 다른 분이 바꾼 칸
  const diffs: [string, string, string][] = Object.keys(mine).map((f) => [F_KO[f] ?? f, moved(f) ? showVal(f, now[f]) : `${showVal(f, now[f])} (바꾸지 않음)`, showVal(f, mine[f])]);
  // 함께 정해지는 칸 때문에 창이 떴으면 까닭이 보이게 다른 분이 바꾼 칸도 적는다(금액·유형을 고쳤으면 바뀐 구분은 늘)
  const only = !Object.keys(mine).some(moved), byType = "amount" in mine || "course" in mine;
  if (c.seen) for (const f of Object.keys(r.srv)) if (moved(f) && !(f in mine) && (only || (f === "type" && byType))) diffs.push([F_KO[f] ?? f, showVal(f, now[f]), "바꾸지 않음"]);
  r.ver = theirs.ver; r.whole = false;
  r.old = { ...Object.fromEntries(Object.keys(long).map((f) => [f, ((r.old ?? {}) as Vals)[f]])), ...Object.fromEntries(Object.keys(mine).map((f) => [f, now[f]])) } as typeof r.old; // 창에서 본 값이 이제 '보던 값'
  if (isE(j)) { (r as ERow).srv = valsOf(theirs as EntryOut); (r as ERow).meta = theirs as EntryOut; }
  else { const x = theirs as ExpOut; (r as XRow).srv = { method: x.method, amount: x.amount, note: x.note }; }
  j.app.redraw();
  if (await conflictAsk(label, diffs)) { send(j.app, r, j.kind); return; }
  r.un = long;
  UI.failed = false; UI.saved = "";
  toast(`${label}: 다른 분 값을 그대로 두었습니다.`);
  status(); void loadDay(j.app);
}

/** 이 줄 보내기(같은 줄은 차례로). 새 줄은 꼭 있어야 할 칸이 다 찼을 때만 부른다 */
export function send(app: App, row: ERow | XRow, kind: "e" | "x"): void {
  const j: Job = { app, row, kind, key: `${kind}:${row.key}`, label: kind === "e" ? curE(row as ERow).student_name : curX(row as XRow).method, raw: "", ...Q.stamp(), exam: 0, fails: 0 };
  UI.pend++; UI.pastDay = !!D.data && row.day < nowDay(); app.redraw();
  void (async () => {
    try {
      const s = await Q.send(j);
      if (s === "ok") { UI.saved = `저장됨 ${now()}`; UI.failed = false; void loadDay(app); rangeAgain(app, D.day); }
      else if (s === "fail") { if (asking.has(j)) UI.saved = ""; else UI.failed = true; if (!asking.has(j)) void loadDay(app); }
      // 알림은 띄우지 않는다: 화면 안의 안내 줄(view.ts '저장하지 못한 줄 N개를 … 보관하고 있습니다')이 줄 수와 함께 계속 보인다(총괄 12-25 — 같은 말은 하나)
      else if (s === "offline") Q.arm(() => { status(); app.redraw(); if (!Q.size) { void loadDay(app); rangeAgain(app, D.day); } });
    } finally { UI.pend--; status(); app.redraw(); }
  })();
}
/** 보관 중(못 보낸) 줄인가 · 보내는 중인가 */
export const heldRow = (kind: "e" | "x", key: string): boolean => Q.has(`${kind}:${key}`);
export const sendingRow = (kind: "e" | "x", key: string): boolean => !!Q.current(`${kind}:${key}`) && !Q.has(`${kind}:${key}`);
export const queueSize = (): number => Q.size;

/** 이 날 아직 저장되지 않은 줄(칸이 비어 기다림 + 끊겨 보관 중) 수 — 날짜를 옮기기 전에 묻는 데 쓴다 */
export function unsavedHere(): number {
  return D.rows.filter((r) => r.day === D.day && (waitingE(r) || Q.has(`e:${r.key}`))).length
    + D.exps.filter((r) => r.day === D.day && (waitingX(r) || Q.has(`x:${r.key}`))).length;
}
/** 머리 오른쪽 저장 표시. 저장된 줄을 고쳤는데 칸이 비어 못 보냈으면 '저장됨'이 아니라 '저장 안 됨'(까닭은 그 줄 아래).
 *  새 줄을 넣는 중(이름·유형을 아직 안 넣음)은 오류가 아니므로 '저장 안 됨'(빨강)이 아니라 '저장 안 된 줄 n개'(경고색, 누르면 그 줄로) + 그 줄 아래 회색 안내.
 *  지난 날을 고쳤으면 옆에 '이 날 뒤의 학생수가 함께 바뀝니다'(화면이 고친 날이 오늘보다 앞일 때) */
export function saveView(app: App): ReturnType<typeof saveState> | ReturnType<typeof html> {
  const wait = D.rows.filter(stuckE).length + D.exps.filter(stuckX).length;
  const st = UI.pend ? "saving" : Q.size || UI.failed || wait ? "failed" : UI.saved ? "saved" : "";
  const detail = st === "saving" ? "" : Q.size || UI.failed ? UI.saved : wait ? `칸이 비었거나 0원이거나 한도를 넘어 아직 저장하지 않은 줄 ${wait}개 — 그 날 그 줄 아래 안내를 보세요` : UI.saved;
  // 아직 한 번도 저장하지 못한 새 줄(칸을 넣다 만 줄)이 있으면 '저장됨'으로 두지 않는다(항목 117 총괄 msg_841188919ae7) — 경고색, 누르면 그 줄로
  const fresh = [...D.rows.filter((r) => r.id == null && r.day === D.day && waitingE(r)), ...D.exps.filter((r) => r.id == null && r.day === D.day && waitingX(r))];
  const s = fresh.length && st !== "saving" && st !== "failed"
    ? html`<span role="status" aria-live="polite"><button class="savest warn" data-testid="daily-unsaved" title="칸이 비었거나 0원이거나 한도를 넘어 아직 저장하지 않은 새 줄 — 눌러서 그 줄로 가기" @click=${() => goRow(fresh[0].key)}>저장 안 된 줄 ${fresh.length}개</button></span>`
    : saveState(st, { detail, retry: Q.size ? () => void retryNow(app) : undefined });
  return st && UI.pastDay ? html`${s}<span class="note daily-past" role="note">이 날 뒤의 학생수가 함께 바뀝니다</span>` : s;
}
/** 그 줄을 화면 가운데로 옮기고 첫 빈 칸(없으면 첫 칸)에 커서 */
function goRow(key: string): void {
  const tr = document.querySelector<HTMLElement>(`tr[data-row="${key}"]`);
  if (!tr) return;
  tr.scrollIntoView({ block: "center" });
  const cells = [...tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input:not([disabled]), select:not([disabled])")];
  (cells.find((c) => !c.value) ?? cells[0])?.focus({ preventScroll: true });
}
/** 날짜를 옮기면 저장 표시를 비운다(보관 중인 줄이 있으면 그 표시는 남김) */
export function resetSaveView(): void { if (!UI.pend && !Q.size) { UI.saved = ""; UI.failed = false; UI.pastDay = false; } }

// ---- 한 번에 하는 일(삭제·되살리기·가등록) ----
/** 한 번에 하는 일이 진행 중인지(응답·다시 읽기까지). 진행 중에는 새로 보내지 않고, 그 단추들은 ?disabled=${onceBusy()} 로 잠근다(두 번 누름 막기) */
let ONCE = false;
export const onceBusy = (): boolean => ONCE || asked;
/** 마감 확인 창을 준비하거나 보이는 중(두 번 눌러 창이 겹치지 않게) */
let asked = false;
async function once(app: App, fn: () => Promise<{ conflict?: boolean } | unknown>, done: string): Promise<boolean> {
  if (ONCE) return false;
  ONCE = true;
  UI.pend++; UI.pastDay = !!D.data && D.day < nowDay(); app.redraw();
  try {
    const r = await guard.saving(fn, () => void loadDay(app)) as { conflict?: boolean } | null;
    if (r?.conflict) { toast(saidAs("그사이 다른 분이 이 줄을 바꿨습니다. 화면을 다시 불러왔으니 확인한 뒤 다시 해 주세요."), "bad"); if (!UI.failed) UI.saved = ""; return false; }
    UI.saved = `저장됨 ${now()}`; UI.failed = false;
    if (done) toast(done, "ok");
    return true;
  } catch (e) {
    toast(errMsg(e), "bad");
    // 서버가 막은 것(마감한 달 · 이어진 줄 · 이미 없음)은 저장할 것이 없으므로 '저장 안 됨'을 남기지 않는다(앞서 못 한 저장의 표시는 그대로)
    if (!refused(e)) { UI.failed = true; UI.saved = errMsg(e); } else if (!UI.failed) UI.saved = "";
    return false;
  } finally {
    UI.pend--; status();
    try { await loadDay(app); rangeAgain(app, D.day); } finally { ONCE = false; app.redraw(); }
  }
}
const nameOf = (r: ERow) => curE(r).student_name || "새";
/** 이 줄에 가는 중인 내 저장이 끝날 때까지 기다린다(삭제 · 등록으로 바꾸기 전). 기다리지 않으면 옛 판(ver)으로 보내 내가 방금 고친 것을 '다른 분이 바꿨다'고 하거나, 새 줄이 지운 뒤에 도로 들어간다 */
async function mineDone(kind: "e" | "x", r: ERow | XRow): Promise<void> {
  await mySaves(() => (flying.has(r) || sendingRow(kind, r.key) ? 1 : 0));
  if (r.clash) throw new ApiError("다른 분과 겹친 값을 먼저 고른 뒤 다시 해 주세요.", "clash", 409);
}
/** 줄 하나 삭제. 한 번도 보내지 않은 새 줄은 화면에서만 빼고, 보냈는데 답을 못 받은 새 줄은 보낸 열쇠(client_key)로 서버에서 찾아 지운다 */
async function removeRow(app: App, kind: "e" | "x", r: ERow | XRow): Promise<void> {
  const key = `${kind}:${r.key}`;
  const off = () => { D.rows = D.rows.filter((x) => x !== r); D.exps = D.exps.filter((x) => x !== r); };
  if (r.id == null && !Q.current(key) && !flying.has(r)) { off(); toast("삭제했습니다.", "ok"); app.redraw(); return; }
  await once(app, async () => {
    await mineDone(kind, r);
    r.gone = "ask";
    try {
      const res = await api<{ conflict?: boolean }>(kind === "e" ? "dailyEntryDelete" : "dailyExpenseDelete", r.id != null ? { id: r.id, ver: r.ver } : { client_key: r.ck });
      if (res.conflict) return res;
      r.gone = "yes"; off();
      if (Q.has(key)) await Q.send({ ...Q.get(key)!, ...Q.stamp(), stuck: false }); // 보관 중이던 저장을 비운다(put 이 보내지 않고 끝냄)
      return res;
    } finally { if (r.gone === "ask") r.gone = undefined; }
  }, "삭제했습니다.");
}

/** 그날 줄 삭제(확인 창). 아직 서버에 없는 새 줄은 화면에서만 뺀다 */
export async function deleteEntry(app: App, r: ERow): Promise<void> {
  if (!(await ask("줄 삭제", `${nameOf(r)} 줄을 삭제할까요? 학생수 표에서도 빠집니다. 삭제한 줄은 아래 ‘삭제한 줄’에서 되살릴 수 있습니다.`, "삭제"))) return;
  await removeRow(app, "e", r);
}
export async function restoreEntry(app: App, o: EntryOut): Promise<void> {
  await once(app, () => api("dailyEntryRestore", { id: o.id, ver: o.ver }), "되살렸습니다.");
}
export async function deleteExpense(app: App, r: XRow): Promise<void> {
  const v = curX(r);
  if (!(await ask("비용 줄 삭제", `${v.method || "새"} ${v.amount != null ? `${v.amount.toLocaleString()}원 ` : ""}비용 줄을 삭제할까요?`, "삭제"))) return;
  await removeRow(app, "x", r);
}
export async function restoreExpense(app: App, o: ExpOut): Promise<void> {
  await once(app, () => api("dailyExpenseRestore", { id: o.id, ver: o.ver }), "되살렸습니다.");
}

/** 가등록 줄의 지금 판: 같은 날 표에서 방금 고친 저장이 끝나기를 기다린 뒤의 것(되돌리기도 — 그사이 내가 기록을 고쳤으면 판이 올라가 있다) */
async function preVer(p: EntryOut): Promise<number> {
  const r = D.rows.find((x) => x.id === p.id);
  if (!r) return p.ver;
  await mineDone("e", r);
  return Math.max(r.ver, p.ver);
}
/** 가등록 → 지금 보는 날짜에 등록(신규) 줄. 끝나면 '되돌리기'(만든 등록 줄 삭제 → 다시 등록 대기) */
export async function convertPre(app: App, p: EntryOut): Promise<void> {
  const day = D.day;
  let made: EntryOut | null = null;
  const ok = await once(app, async () => {
    const r = await api<{ row?: EntryOut; conflict?: boolean }>("dailyPreConvert", { id: p.id, ver: await preVer(p), day });
    made = r.row ?? null;
    return r;
  }, "");
  if (!ok || !made) return;
  const m: EntryOut = made;
  D.undo = { msg: `${p.student_name} 학생을 ${day} 등록(신규)으로 바꿨습니다. 수강료를 넣어 주세요.`, run: async () => {
    if (ONCE) return;
    D.undo = null;
    const cur = D.rows.find((x) => x.id === m.id);
    await once(app, async () => { if (cur) await mineDone("e", cur); return api("dailyEntryDelete", { id: m.id, ver: cur?.ver ?? m.ver }); }, "되돌렸습니다. 다시 등록 대기에 있습니다.");
  } };
  toast("등록으로 바꿨습니다.", "ok");
  app.redraw();
}
/** 오지 않음(확인 창) → 등록 대기에서 빠짐. '되돌리기'로 다시 등록 대기 */
export async function closePre(app: App, p: EntryOut): Promise<void> {
  if (!(await ask("오지 않음", `${p.student_name} 학생을 ‘오지 않음’으로 둘까요? 등록 대기 목록에서 빠집니다(가등록 수는 그대로). 바로 아래 ‘되돌리기’로 되돌릴 수 있습니다.`, "오지 않음"))) return;
  let after: EntryOut | null = null;
  const ok = await once(app, async () => { const r = await api<{ row?: EntryOut; conflict?: boolean }>("dailyPreClose", { id: p.id, ver: await preVer(p) }); after = r.row ?? null; return r; }, "");
  if (!ok || !after) return;
  const a: EntryOut = after;
  D.undo = { msg: `${p.student_name} 학생을 ‘오지 않음’으로 두었습니다.`, run: async () => {
    if (ONCE) return;
    D.undo = null;
    await once(app, async () => api("dailyPreReopen", { id: a.id, ver: await preVer(a) }), "되돌렸습니다. 다시 등록 대기에 있습니다.");
  } };
  app.redraw();
}
/** 마감 풀기(관리자, 확인 창). after = 끝난 뒤 다시 받을 것(월별 보고) */
export async function openMonth(app: App, after?: () => void): Promise<void> {
  const m = D.day.slice(0, 7);
  if (!(await ask("마감 풀기", `${Number(m.slice(0, 4))}년 ${Number(m.slice(5))}월 마감을 풀까요? 푼 뒤에는 입력하는 분들이 이 달 줄을 다시 고칠 수 있습니다.`, "마감 풀기"))) return;
  await once(app, () => monthSet(app, "dailyMonthOpen", m), "마감을 풀었습니다.");
  after?.();
}
/** 달 마감·풀기를 보내고 설정 화면의 '마감한 달'도 바로 맞춘다 */
async function monthSet(app: App, action: "dailyMonthClose" | "dailyMonthOpen", month: string): Promise<SetupResp> {
  const ws = app.ws;
  try {
    const r = await api<SetupResp>(action, { month });
    syncClosed(ws, r);
    return r;
  } catch (e) { syncClosed(ws, null); throw e; }
}
/** 날짜를 글로: 12월 31일 */
const dko = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
/** 달 목록을 글로(넷부터는 처음 ~ 끝과 수) */
const monthsKo = (ms: string[]) => (ms.length < 4 ? ms.map(mko).join("·") : `${mko(ms[0])}부터 ${mko(ms[ms.length - 1])} 사이의 ${ms.length}달`);
/** 이 달 마감(관리자, 확인 창 — 월별 보고). 마감한 달은 줄·비용·기준값을 넣거나 고칠 수 없다(서버가 막음).
 *  막지는 않고 알린다(총괄 12-25): 아직 끝나지 않은 달이면 며칠 남았는지와 무엇이 잠기는지를 보이고 확인 칸을 눌러야 마감된다 · 앞 달이 열려 있으면 같은 창에서 알리기만 한다 */
export async function closeMonth(app: App, after?: () => void): Promise<void> {
  if (onceBusy()) return;
  asked = true; app.redraw();
  const m = D.day.slice(0, 7);
  try { if (!(await closeAsk(app, m))) return; } finally { asked = false; app.redraw(); }
  await once(app, () => monthSet(app, "dailyMonthClose", m), "마감했습니다.");
  after?.();
}
async function closeAsk(app: App, m: string): Promise<boolean> {
  const ws = app.ws;
  let s: SetupResp | null = null;
  try { s = await api<SetupResp>("dailySettingsGet", {}); } catch { /* 앞 달을 못 봐도 마감은 할 수 있다 — 창에 그렇게 적는다 */ }
  if (app.ws !== ws || D.day.slice(0, 7) !== m) return false; // 받는 사이 작업공간이나 달을 옮김
  const left = monthLeft(m, s?.today ?? nowDay());
  const from = (s?.baselines ?? []).map((b) => b.day).sort()[0];
  const open = s && from ? openBefore(m, s.closed.map((c) => c.month), from) : [];
  const msg = html`<p style="margin:0">${mko(m)}을 마감할까요? 마감하면 이 달 줄·비용·기준값을 넣거나 고칠 수 없습니다. 고쳐야 하면 ‘마감 풀기’를 누르세요.</p>
    ${left ? html`<p style="margin:10px 0 0" data-testid="daily-close-left"><b>이 달은 아직 끝나지 않았습니다. ${dko(left.last)}까지 ${left.days}일 남았습니다.</b> 지금 마감하면 오늘부터 ${dko(left.last)}까지의 그날 줄과 비용도 넣을 수 없습니다.</p>` : nothing}
    ${open.length ? html`<p style="margin:10px 0 0" data-testid="daily-close-open"><b>${monthsKo(open)}은 아직 마감하지 않았습니다.</b> 이대로 마감해도 됩니다. 다만 그 달의 신규·재등록·퇴원·휴원 줄과 기준값도 함께 잠깁니다. 진단·가등록 줄과 비용은 고칠 수 있습니다.</p>` : nothing}
    ${s ? nothing : html`<p style="margin:10px 0 0">앞 달을 마감했는지는 확인하지 못했습니다.</p>`}`;
  if (!left) return ask("이 달 마감", msg, "마감");
  // 끝나지 않은 달: 확인 칸을 눌러야 [마감]이 켜진다(한 번 더 확인 — 창 둘을 잇따라 띄우면 두 번 누름이 둘째 창까지 눌러 버린다)
  return new Promise((resolve) => {
    let sure = false;
    openChoice("이 달 마감", (close, redraw) => html`<div class="db">${msg}
        <label style="display:flex;gap:6px;align-items:center;margin-top:12px"><input type="checkbox" .checked=${live(sure)} @change=${(e: Event) => { sure = (e.target as HTMLInputElement).checked; redraw(); }}>${Number(m.slice(5))}월이 아직 끝나지 않은 것을 확인했습니다</label></div>
      <div class="df"><button class="btn" @click=${() => close()}>취소</button>
        <button class="btn pri" ?disabled=${!sure} title=${sure ? nothing : "위 확인 칸을 먼저 누르세요"} @click=${() => { resolve(true); close(); }}>마감</button></div>`,
    { size: "s", leave: null, onClose: () => resolve(false) });
  });
}

/** 칸 하나를 고침: 내 고침(un)에 넣고, 보낼 수 있으면 보낸다. patch = 같이 바뀌어야 하는 칸까지(구분 → 유형·금액) */
export function editEntry(app: App, r: ERow, patch: Partial<EntryVals>): void {
  edit(r, patch);
  if (!Object.keys(sendable(r, false)).length) { app.redraw(); return; } // 새 줄: 학생 이름·유형이 차면 넣는다 · 진단 → 신규 등: 유형을 고르면 구분과 함께 보낸다 · 한도를 넘은 칸뿐이면 까닭만 보인다
  send(app, r, "e");
}
export function editExpense(app: App, r: XRow, patch: Partial<ExpVals>): void {
  edit(r, patch);
  if (!Object.keys(sendable(r, true)).length) { app.redraw(); return; } // 까닭은 그 줄 아래(rows.ts daily-wait-x)
  send(app, r, "x");
}
