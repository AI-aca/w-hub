// 모의고사 › 성적 입력 저장: 칸 하나씩 저장(원본 L904~L1087) · 충돌 창 · 붙여넣기 · 학년 · 응시자 삭제.
// 여러 분이 같은 시험을 동시에 넣어도 다른 칸은 서로 지우지 않는다. 같은 칸을 그사이 다른 분이 바꿨으면 서버가 쓰지 않고(mockCell soft) 알려 주고,
// 화면은 내신과 같은 충돌 창 [내 값으로 바꾸기][그대로 두기]를 띄운다. 만점 초과·음수·숫자 아님은 저장하지 않고 빨간 칸에 그대로 둔 채 줄 아래에 까닭을 보인다(D-04, Q-05 · 내신과 같음).
// 연결이 끊기면 쓴 값을 보관했다가 다시 보낸다(shared/ui/cell_queue — 내신 입력표와 같은 장치). 쓰던 글은 shared/ui/drafts.ts 가 지킨다.
import { html, nothing } from "lit-html";
import { api, ApiError, token } from "../../shared/core/api";
import { cellQueue, type Held, mySaves, sayHeld } from "../../shared/ui/cell_queue";
import { keptMsg, pasteCellsOf } from "../../shared/core/paste_grid";
import { checkScore } from "../../shared/core/mock_calc";
import { drafts } from "../../shared/ui/drafts";
import { guardLeave } from "../../shared/ui/dialog";
import { refused, saveState } from "../../shared/ui/save_state";
import { ask, busyFlag, errMsg, openChoice, openDialog, personName, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { busy, dropCalc, type Item, labelOf, layTakers, leftExam, loadList, loadSheet, M, movedFrom, onHeld, saving, type Sheet, shown, type Subj, SUBJ_KO, type Taker } from "./state";
import { setQ } from "./cond";
import { askCell } from "../../shared/ui/conflict";
import { OTHER, saidOther } from "./said_other";
import { pickSaved, seenPick } from "../../shared/ui/pick_seen";

export const D = drafts();
export const UI = { pend: 0, saved: "", failed: false };
const hm = () => new Date().toTimeString().slice(0, 5);
export const keyOf = (t: Taker, it: Item) => `${M.id}:${t.id}:${it.id}`;
/** 틀린 점수(만점 초과 · 음수 · 글자)라 저장하지 않은 칸. 쓴 값을 빨간 칸에 그대로 두고 줄 아래에 까닭을 보인다 — 전에는 칸을 떠나면 앞 값으로 돌아가고 알림만 잠깐 떠,
 *  여러 칸을 빨리 넣으면 버려진 점수가 빈칸(미응시)으로 남아 평균 · 석차에서 빠지는 줄 몰랐다(총괄 결정 12-28, 내신 성적 입력과 같게).
 *  셈은 저장된 값으로만 한다. base = 그때 저장돼 있던 값: 저장된 값이 바뀌면(다른 분 · 붙여넣기 · 되돌리기) 거둔다 */
const BAD = new Map<string, { raw: string; why: string; base: string }>();
const savedOf = (t: Taker, sb: Subj, i: number): string => { const v = (sb === "math" ? t.m : t.s)[i]; return v == null ? "" : String(v); };
export function badOf(t: Taker, it: Item, sb: Subj, i: number): { raw: string; why: string; base: string } | undefined {
  const k = keyOf(t, it), b = BAD.get(k);
  if (b && b.base !== savedOf(t, sb, i)) { BAD.delete(k); return undefined; }
  return b;
}
/** 소수 첫째 자리로 반올림해 저장한 칸(쓴 값 ≠ 저장된 값): 줄 아래에 "1.234 를 1.2 로 저장했습니다"(총괄 결정 12-28 — 반올림은 그대로 두고 알린다).
 *  그 칸을 다시 고치거나 저장된 값이 바뀌면 거둔다 */
const ROUND = new Map<string, { raw: string; v: number }>();
const rounded = (raw: string, v: unknown): v is number => typeof v === "number" && raw.trim() !== "" && Number(raw) !== v;
export function roundOf(t: Taker, it: Item, sb: Subj, i: number): { raw: string; v: number } | undefined {
  const k = keyOf(t, it), r = ROUND.get(k);
  if (r && r.v !== (sb === "math" ? t.m : t.s)[i]) { ROUND.delete(k); return undefined; }
  return r;
}
/** 지금 시험에 남은 틀린 칸 수 */
function badCount(): number {
  const s = M.sheet;
  return !BAD.size || !s ? 0 : s.takers.reduce((n, t) => n + (["math", "sci"] as Subj[]).reduce((m, sb) => m + s.items[sb].filter((it, i) => badOf(t, it, sb, i)).length, 0), 0);
}
/** 이 시험에서 저장되지 않고 남은 칸 수: 보내지 못해 보관 중인 점수 · 학년 + 틀려서 저장하지 않은 점수(out_ready.ts 가 내보내기 전에 묻는다) */
export const leftCells = (s: Sheet): number => s.takers.reduce((n, t) => n + (RQ.has(`${s.exam.id}:${t.id}:grade`) ? 1 : 0) + (["math", "sci"] as Subj[]).reduce((m, sb) =>
  m + s.items[sb].filter((it, i) => { const k = `${s.exam.id}:${t.id}:${it.id}`; return RQ.has(k) || BAD.get(k)?.base === savedOf(t, sb, i); }).length, 0), 0);
token.onChange(() => { BAD.clear(); ROUND.clear(); }); // 앞 사람이 쓰다 둔 값이 뒷사람에게 보이지 않게
/** 이 시험의 성적 입력 화면을 떠날 때만 묻는다: 서버가 늦게 거절한 점수는 옮긴 뒤에 빨간 칸이 되는데, 그때 다른 화면에서 물으면 무엇을 묻는지 알 수 없다(총괄 01-01). 돌아오면 빨간 칸이 그대로 있다 */
const fromInput = (old: string): boolean => new RegExp(`/mock/${M.id}(/input)?$`).test(old);
guardLeave({ dirty: () => badCount() > 0, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0] && fromInput(old.split("?")[0]), discard: () => BAD.clear(),
  msg: "저장하지 않은 점수(빨간 칸)가 남아 있습니다. 옮기면 쓴 값이 없어지고 저장된 점수만 남습니다." });
/** 머리의 [저장 안 됨]: 첫 틀린 칸으로. 화면은 거른 줄 · 고른 과목만 그리므로, 가려져 있으면 그 칸이 보이게 센터 · 학년 · 과목 탭을 푼 뒤 간다(전에는 눌러도 아무 일이 없었다) */
async function goBad(app: App): Promise<void> {
  const find = () => document.querySelector<HTMLInputElement>("[data-bad-score] input"), s = M.sheet;
  if (!find() && s) {
    const at = s.takers.flatMap((t) => (["math", "sci"] as Subj[]).filter((sb) => s.items[sb].some((it, i) => badOf(t, it, sb, i))).map((sb) => ({ t, sb })))[0];
    if (!at) return;
    setQ(app, () => { if (!shown(at.t)) { M.center = ""; M.grade = ""; M.showPast = M.showPast || !shown(at.t); } if (M.view !== "all" && M.view !== at.sb) M.view = at.sb; });
    for (let n = 0; n < 120 && !find(); n++) await new Promise((ok) => requestAnimationFrame(ok)); // 큰 표는 나눠 그린다
  }
  const el = find(); el?.scrollIntoView({ block: "center" }); el?.focus(); el?.select();
}
/** 저장 중인 칸(td.inp.saving) */
export const SAVING = new Set<string>();

/** 줄마다 '다시 그리기 표시': 그 줄 칸의 보관 글을 버리거나 저장 상태가 바뀌면 올린다(값이 그대로여도 그 줄을 다시 그리게) */
export const TOUCH = new Map<number, number>();
export const touch = (aid: number) => TOUCH.set(aid, (TOUCH.get(aid) ?? 0) + 1);

/** 내가 저장해서 오른 변경 번호는 내 화면에도 반영(하나만 올랐을 때만 — 그사이 다른 분 저장이 끼었으면 5초 확인이 다시 받는다) */
function myRevs(s: Sheet, r?: Partial<Record<Subj, number>>): void {
  if (!r) return;
  for (const k of ["math", "sci"] as Subj[]) if (r[k] === s.exam.revs[k] + 1) s.exam.revs[k] = r[k];
}
/** 지금 화면 자료의 저장된 점수 */
function valOf(s: Sheet, aid: number, iid: number): number | null {
  const t = s.takers.find((x) => x.id === aid);
  for (const sb of ["math", "sci"] as Subj[]) { const i = s.items[sb].findIndex((x) => x.id === iid); if (t && i >= 0) return (sb === "math" ? t.m : t.s)[i]; }
  return null;
}
/** 저장된 값을 지금 화면 자료(M.sheet)에 얹는다 — 저장하는 사이 새로 받기로 자료가 바뀌었어도 응시 줄·문항 번호로 찾아서 */
function setVal(aid: number, iid: number, v: number | null): void {
  const s = M.sheet;
  if (!s) return;
  const t = s.takers.find((x) => x.id === aid);
  for (const sb of ["math", "sci"] as Subj[]) {
    const i = s.items[sb].findIndex((x) => x.id === iid);
    if (t && i >= 0) { (sb === "math" ? t.m : t.s)[i] = v; dropCalc(s); }
  }
}

/** 학년 칸의 열쇠(점수 칸과 같은 보관 줄을 쓴다) */
export const gradeKey = (t: Taker) => `${M.id}:${t.id}:grade`;
/** 학년 칸에 보일 값: 보내는 중 · 보관 중이면 고른 값, 아니면 저장된 값 */
export const gradeShown = (t: Taker): string => RQ.current(gradeKey(t))?.raw ?? t.grade;

interface CellRes { ok: boolean; value: number | string | null; revs?: Partial<Record<Subj, number>>; conflict?: boolean; /** 학년만: 다른 분 값의 응시 줄 판 */ ver?: number; by?: string; by_name?: string; at?: string }
/** 그사이 다른 분이 바꾼 칸: 저장되지 않았으므로 '저장됨'이 아니라 실패로 끝내고(검수 R-3) 충돌 창을 띄운다 */
class Conflict extends ApiError { constructor(public res: CellRes) { super(OTHER, "cell_conflict", 409); } }
/** iid = 문항 번호(0 = 학년). ver · tried 는 학년만: 처음 고칠 때 본 응시 줄 판 · 이번에 보내 본 값들(답만 끊긴 내 저장을 남의 고침과 가르려고) */
interface Q extends Held { app: App; aid: number; iid: number; before: number | string | null; ver: number; tried: string[] }
interface GradeRes { ver: number; grade: string; revs?: Partial<Record<Subj, number>> }
/** 학년 보내기. 서버(mockTakerSave)는 응시 줄 판(ver)만 보므로, 판이 다르다고 하면 지금 값을 받아 가른다:
 *  고른 값이 이미 들어 있음(답만 끊김) = 저장됨 · 고치기 전 값이거나 내가 앞서 보낸 값 = 새 판으로 다시 보냄 · 다른 값 = 다른 분이 고침 → 충돌 창 */
async function putGrade(q: Q): Promise<string> {
  const send = (ver: number) => api<GradeRes>("mockTakerSave", { ws: q.ws, id: q.exam, attempt_id: q.aid, ver, grade: q.raw });
  const r = await saving(q.app, async () => {
    q.tried.push(q.raw);
    try { return await send(q.ver); } catch (e) {
      if (!(e instanceof ApiError && e.code === "conflict")) throw e;
      saidOther(q.label, "grade", errMsg(e)); // 아래에서 시험을 다시 받기 전에 이어 둔다(다른 시험으로 옮겼으면 failed 가 이 글로 알림)
      const s = await api<Sheet>("mockGet", { ws: q.ws, id: q.exam }), now = s.takers.find((x) => x.id === q.aid);
      if (!now) throw e;
      if (now.grade === q.raw) return { ver: now.ver, grade: now.grade }; // 이때의 변경 번호에는 다른 분 것이 섞였을 수 있어 따라가지 않는다
      if (now.grade === q.before || q.tried.includes(now.grade)) return await send(now.ver);
      setGrade(q, now);
      throw new Conflict({ ok: false, value: now.grade, ver: now.ver });
    }
  }, true);
  setGrade(q, r); pickSaved(q.key, r.grade, r.ver);
  if (M.id === q.exam && M.sheet) myRevs(M.sheet, r.revs);
  const next = RQ.current(q.key);
  if (next && next !== q) next.ver = r.ver;
  return r.grade;
}
function setGrade(q: Q, r: { ver: number; grade: string }): void {
  const t = M.id === q.exam ? M.sheet?.takers.find((x) => x.id === q.aid) : undefined;
  if (t) { t.ver = r.ver; t.grade = r.grade; dropCalc(M.sheet!); }
}
/** 서버가 저장했을 값(빈칸 = null, 소수 첫째 자리로) — 답을 잃은 내 값을 서버의 지금 값과 견줄 때 */
const stored = (raw: string): number | null => { const c = checkScore(raw, Infinity); return c.ok ? c.v : null; };
const RQ = cellQueue<Q>({
  what: "모의고사", was: (q) => (q.iid ? stored(q.raw) : undefined), // 학년은 putGrade 가 스스로 가른다
  put: async (q) => {
    if (!q.iid) { const g = await putGrade(q); touch(q.aid); return g; }
    const r = await saving(q.app, () => api<CellRes>("mockCell", { ws: q.ws, id: q.exam, attempt_id: q.aid, item_id: q.iid, value: q.raw, from: q.before, soft: true }), true);
    if (r.conflict) throw new Conflict(r);
    if (M.id === q.exam) { setVal(q.aid, q.iid, r.value as number | null); if (rounded(q.raw, r.value)) ROUND.set(q.key, { raw: q.raw, v: r.value }); if (M.sheet) myRevs(M.sheet, r.revs); }
    D.saved(q.key, q.raw); touch(q.aid);
    return r.value;
  },
  dropped: (q) => { D.drop(q.key); touch(q.aid); },
  skipped: (q) => { D.saved(q.key, q.raw); touch(q.aid); },
  quiet: (e) => e instanceof Conflict,
  failed: async (q, e) => {
    if (e instanceof Conflict) { if (M.id === q.exam) void conflict(q, e.res); else toast(q.iid ? saidOther(q.label, "score") : `${q.label}: ${OTHER}`, "bad"); return; }
    if (e instanceof ApiError && e.code === "bad_score" && q.iid && M.id === q.exam) { // 그사이 배점이 줄어 서버가 막음
      const v = M.sheet && valOf(M.sheet, q.aid, q.iid);
      BAD.set(q.key, { raw: q.raw, why: e.message.replace(/^.*?번: /, "").replace(/\. 저장하지 않았습니다\.$/, ""), base: v == null ? "" : String(v) }); touch(q.aid); return;
    }
    if (e instanceof ApiError && (!q.iid || e.code === "cell_conflict") && M.id === q.exam) await loadSheet(q.app, M.id, true);
  },
  busy,
  cleared: () => { UI.failed = false; UI.saved = ""; },
});
onHeld((k) => RQ.current(k)?.raw);
/** 보관을 모두 비운다(작업공간을 바꿀 때. 로그인이 바뀌면 cell_queue 가 스스로 비운다). 남은 칸이 있었으면 알린다. */
/** 못 보내 보관 중인 칸인가(그 칸의 aria-invalid — 빨간 바깥선은 frame.css '틀린 칸') */
export const heldInv = (key: string) => (RQ.has(key) ? "true" : nothing);
export const clearQueue = (why: string): void => { BAD.clear(); ROUND.clear(); RQ.clear(why); };
function status(): void {
  if (RQ.size) { UI.failed = true; UI.saved = RQ.stuck ? `저장 못 한 칸 ${RQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요` : `저장 실패 ${RQ.size}칸 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`; }
  else if (UI.failed) {
    // 보관이 비었어도 마지막 저장이 성공일 때만 '저장됨'(버렸거나 충돌로 끝났으면 실패로 남긴다 — PR #80 검수 R-3)
    if (RQ.last === "ok") { UI.failed = false; UI.saved = `자동 저장됨 ${hm()}`; } else UI.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
/** 화면 머리 오른쪽 저장 표시(공용 부품 하나). 서버가 답한 뒤에만 '저장됨' */
export function mockSave(app: App) {
  const bad = UI.pend || RQ.size ? 0 : badCount();
  if (bad) return saveState("failed", { detail: `틀린 점수라 저장하지 않은 칸 ${bad}개 · 누르면 그 칸으로 갑니다`, retry: () => void goBad(app) });
  return saveState(UI.pend ? "saving" : UI.failed || RQ.size ? "failed" : UI.saved ? "saved" : "",
  { detail: UI.saved, retry: RQ.size ? () => void retryNow(app) : undefined });
}
async function retryNow(app: App): Promise<void> { await RQ.retryNow(); status(); app.redraw(); }

/** 겹침 창에 보인 다른 분 값 — [내 값으로 바꾸기]는 이것을 고치기 전 값으로 보낸다(창이 떠 있는 사이 5초 확인이 더 새 값을 받아 왔으면 서버가 막아 그 값으로 다시 묻게) */
type Saw = Pick<CellRes, "value" | "ver">;
/** 칸 저장. 줄을 다시 그리지 않고 넘길 수 있어(guard) 그린 때의 자료 대신 지금 자료(M.sheet)에서 응시 줄·문항을 번호로 찾는다 */
export async function saveCell(app: App, aid: number, subj: Subj, idx: number, raw0: string, saw?: Saw): Promise<void> {
  const s = M.sheet, t = s?.takers.find((x) => x.id === aid);
  if (!s || !t || !s.items[subj][idx]) return;
  touch(aid);
  const it = s.items[subj][idx], key = keyOf(t, it), raw = raw0.trim();
  const before = (subj === "math" ? t.m : t.s)[idx], was = BAD.get(key), seen = D.from(key); // seen = 쓰기 시작할 때 보이던 글
  const from = was && seen === was.raw ? was.base : seen; // 빨간 칸을 고친 것이면 그때 저장돼 있던 값
  BAD.delete(key); ROUND.delete(key);
  const c = checkScore(raw, it.max);
  if (!c.ok) { BAD.set(key, { raw, why: c.err, base: savedOf(t, subj, idx) }); D.drop(key); app.redraw(); return; }
  if (RQ.skip(key, c.v === before, (x) => { const y = checkScore(x, it.max); return y.ok && y.v === c.v; }, D)) { if (rounded(raw, c.v)) ROUND.set(key, { raw, v: c.v }); app.redraw(); return; }
  const q: Q = { key, app, aid: t.id, iid: it.id!, label: `${labelOf(t)} ${SUBJ_KO[subj]} ${it.no}번`, raw, before: (RQ.current(key)?.before as number | null | undefined) ?? (saw ? saw.value as number | null : from === undefined ? before : from === "" ? null : Number(from)), ...RQ.stamp(), exam: M.id, fails: 0, ver: 0, tried: [] };
  await sendQ(q);
}
async function sendQ(q: Q): Promise<void> {
  const { key, app, aid } = q;
  if (!RQ.has(key)) D.sending(key); // 보관 중인 칸을 다시 고치면 보관 글만 바꿔 보낸다(보관은 저장 끝까지 유지)
  UI.pend++; SAVING.add(key);
  try {
    const going = RQ.send(q); app.redraw(); // 줄에 세운 뒤에 그린다: 먼저 그리면 답이 올 때까지 학년 칸에 고르기 전 학년이 보인다
    const r = await going;
    if (r === "ok") { UI.saved = `자동 저장됨 ${hm()}`; UI.failed = false; }
    if (r === "offline") { sayHeld(); RQ.arm(() => { status(); app.redraw(); }); }
  } finally { UI.pend--; SAVING.delete(key); touch(aid); status(); app.redraw(); }
}

/** 학년 저장: 점수 칸과 같은 보관 줄 — 끊기면 고른 값을 화면에 둔 채(빨간 바깥선) 연결되면 다시 보낸다 */
export async function grade(app: App, aid: number, g: string, saw?: Saw): Promise<void> {
  const t = M.sheet?.takers.find((x) => x.id === aid);
  if (!t) return;
  const key = gradeKey(t), cur = RQ.current(key), seen = seenPick(key); // seen = 칸을 펼칠 때 본 학년(펼쳐 둔 사이 다른 분이 바꿨으면 덮지 않고 묻게)
  touch(aid);
  if (g === t.grade && !cur) { app.redraw(); return; }
  await sendQ({ key, app, aid, iid: 0, label: `${labelOf(t)} 학년`, raw: g, before: cur ? cur.before : String(saw?.value ?? seen?.val ?? t.grade), ...RQ.stamp(), exam: M.id, fails: 0, ver: cur?.ver ?? saw?.ver ?? seen?.ver ?? t.ver, tried: cur?.tried ?? [] });
}

/** 충돌 창(내신과 같은 모양): 다른 분이 그 칸을 먼저 바꿈 → [내 값으로 바꾸기][그대로 두기] */
async function conflict(q: Q, r: CellRes): Promise<void> {
  if (q.iid) setVal(q.aid, q.iid, r.value as number | null);
  touch(q.aid); q.app.redraw();
  const theirs = r.value == null || r.value === "" ? "빈칸" : String(r.value);
  const a = await askCell({ who: personName(r.by, r.by_name, q.app.me.user), what: `${q.label}${q.iid ? " 점수" : ""}`, theirs, mine: q.raw });
  q.app.redraw(); // 머리의 저장 표시
  const s = M.sheet; // 창을 보는 사이 5초 확인이 자료를 새로 받아 바꿔 놓으므로 답한 뒤의 자료를 쓴다(앞 자료와 견주면 [내 값으로 바꾸기]가 말없이 안 먹힘)
  if (!a || !s || M.id !== q.exam) return;
  if (!q.iid) { await grade(q.app, q.aid, q.raw, r); return; }
  for (const sb of ["math", "sci"] as Subj[]) {
    const i = s.items[sb].findIndex((x) => x.id === q.iid);
    if (i >= 0) await saveCell(q.app, q.aid, sb, i, q.raw, r);
  }
}

/** 한 번에 보내는 칸 수(서버 mockPaste 의 한도와 같음). 넘으면 학생 줄 단위로 나눠 차례로 보낸다 */
const MAX_PASTE = 5000;
interface PCell { attempt_id: number; item_id: number | null; value: string; from: number | null }
/** 서버가 넣지 않고 돌려준 틀린 칸 */
interface Skip { attempt_id: number; item_id: number; who: string; subj: Subj; no: string; value: string; why: string }
type Pasted = Sheet & { changed: number; skipped?: Skip[] };
function partsOf(cells: PCell[]): PCell[][] {
  const out: PCell[][] = [[]];
  for (let i = 0, j = 0; i < cells.length; i = j) {
    while (j < cells.length && cells[j].attempt_id === cells[i].attempt_id) j++; // 한 학생 줄
    if (out[out.length - 1].length + j - i > MAX_PASTE) out.push([]);
    out[out.length - 1].push(...cells.slice(i, j));
  }
  return out;
}
/** 넣지 않은 틀린 칸 알림(원본 onGridPaste L1090: 어느 학생 · 어느 문항 · 쓴 글). 그 칸은 쓴 글 그대로 빨간 칸으로 남는다 */
const skipAsk = (a: Skip[], put: number) => openChoice("넣지 않은 칸이 있습니다", (close) => html`<div class="db"><p style="margin-top:0"><b>${put.toLocaleString()}칸을 넣고, 틀린 ${a.length.toLocaleString()}칸은 뺐습니다.</b> 뺀 칸은 빨간 칸으로 남아 있습니다. 고쳐 쓰면 저장됩니다.</p>
  <div class="note" style="max-height:240px;overflow:auto" data-testid="paste-skipped">${a.slice(0, 200).map((x) => html`<div>${x.who} · ${SUBJ_KO[x.subj]} ${x.no}번: ${x.value} (${x.why})</div>`)}${a.length > 200 ? html`<div>… 외 ${a.length - 200}개</div>` : nothing}</div></div>
  <div class="df"><button class="btn pri" @click=${() => close()}>확인</button></div>`, { leave: null });

/** 엑셀 붙여넣기(원본 B-30): 탭으로 나뉜 여러 줄을 지금 칸부터 보이는 문항 열 순서대로. 틀린 칸만 빼고 넣는다(원본과 같음, 원장님 12-28).
 *  그사이 다른 분이 바꾼 칸 · 남의 과목 칸이 있으면 그 묶음은 아무것도 넣지 않는다. 5,000칸이 넘으면 나눠 차례로 보내고, 도중에 멈추면 어디까지 들어갔는지 알린다. */
export async function paste(app: App, rows: Taker[], cols: [Subj, number][], r0: number, c0: number, e: ClipboardEvent): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? "");
  if (!lines) return; // 한 칸짜리는 평소 입력처럼
  e.preventDefault();
  const id = M.id, left = leftExam("점수 표를 붙여넣지 않았습니다"); // 붙여넣은 때의 시험
  if (UI.pend) {
    await mySaves(() => UI.pend);
    if (movedFrom(id)) return left(); // 기다리는 사이 다른 시험으로 옮김
    rows = rows.map((t) => M.sheet?.takers.find((x) => x.id === t.id) ?? t);
  }
  const s = M.sheet;
  if (!s) return;
  // 칸마다 지금 화면 값(from)을 같이 보낸다: 그사이 다른 분이 바꾼 칸이 있으면 서버가 아무것도 넣지 않고 그 칸들을 알린다(칸 단위 저장과 같은 규칙)
  const cells: PCell[] = [], wrong = new Set<PCell>(); // wrong = 이 화면이 보기에 틀린 칸(넣을지는 서버가 정한다)
  let skipped = 0, kept = 0; // kept = 붙여넣은 글이 빈칸인데 값이 있는 칸(있던 값 그대로 — 지우지 않음, 총괄 12-27)
  lines.forEach((vals, i) => vals.forEach((v, j) => {
    const t = rows[r0 + i], col = cols[c0 + j];
    if (!t || !col) { skipped++; return; }
    const from = (col[0] === "math" ? t.m : t.s)[col[1]], it = s.items[col[0]][col[1]], c = { attempt_id: t.id, item_id: it.id, value: v.trim(), from };
    if (c.value === "" && from != null) { kept++; return; }
    cells.push(c);
    if (!checkScore(c.value, it.max).ok) wrong.add(c);
  }));
  if (!cells.length) { if (kept) toast(keptMsg(kept)); return; }
  // 이미 값이 든 칸을 다른 값으로 바꾸게 되면 저장 전에 묻는다(표는 이름 차례라 엑셀 차례와 다르면 다른 학생 점수를 덮는다 — 모의고사 걷기 12-22, 총괄 결정 1).
  //   빈 칸만 채우는 붙여넣기는 지금처럼 바로 저장
  const nameOf = (c: PCell) => { const t = s.takers.find((x) => x.id === c.attempt_id); return t ? labelOf(t) : ""; };
  const over = cells.filter((c) => c.from != null && !wrong.has(c) && stored(c.value) !== c.from);
  if (over.length) {
    const who = [...new Set(over.map(nameOf).filter(Boolean))];
    const list = who.slice(0, 5).join(", ") + (who.length > 5 ? ` 외 ${who.length - 5}명` : "");
    if (!(await ask("이미 값이 있는 칸을 바꿉니다", `이미 값이 있는 ${over.length}칸이 바뀝니다 — ${list}. 계속할까요?`, "계속", "취소")) || M.id !== id) return;
  }
  const keyOfC = (c: PCell) => `${id}:${c.attempt_id}:${c.item_id}`, want = (a: PCell[]) => a.map((c) => [keyOfC(c), wrong.has(c) ? undefined : stored(c.value)] as const);
  const at = new Map(cells.map((c) => [keyOfC(c), c])), bads = new Map([...at.keys()].map((k) => [k, BAD.get(k)]));
  const parts = partsOf(cells), put: PCell[] = [], out: Skip[] = []; // put = 서버가 답한 묶음의 칸
  let last: Pasted | null = null, changed = 0, stop = false, fail: { e: unknown; part: PCell[] } | null = null;
  const dlg = parts.length < 2 ? null : openDialog("붙여넣는 중", () => html`<div class="db" data-testid="paste-parts"><p>붙여넣는 중… ${put.length.toLocaleString()} / ${cells.length.toLocaleString()}칸</p><progress max=${cells.length} value=${put.length} style="width:100%"></progress></div>`, {
    leave: (how) => (!parts.length ? null : { msg: "붙여넣는 중입니다. 멈출까요? 이미 넣은 칸은 그대로 남습니다.", go: how === "close" ? "멈추고 닫기" : "멈추고 옮기기", stay: "계속 넣기" }), onClose: () => { stop = true; } });
  UI.pend++; app.redraw();
  try {
    const sent = new Map<string, unknown>(); // 들어간 묶음만(답을 잃은 묶음은 아래에서 따로 적는다)
    await RQ.hold(() => saving(app, async () => {
      for (const part of parts) {
        if (stop) break;
        try { last = await api<Pasted>("mockPaste", { id, skip_bad: true, cells: part.map((c) => ({ ...c, was: RQ.tried(keyOfC(c)) })) }); } catch (x) { fail = { e: x, part }; break; }
        put.push(...part); out.push(...(last.skipped ?? [])); changed += last.changed;
        for (const [k, v] of want(part)) sent.set(k, v);
        dlg?.redraw();
      }
      return last;
    }, true), (k, x) => { const c = at.get(k); return c && x ? valOf(x, c.attempt_id, c.item_id!) : undefined; }, sent); // 붙여넣는 동안 친 칸은 끝난 뒤에 그 위에 저장한다(틀130)
    const bad = fail as { e: unknown; part: PCell[] } | null, r = last as Pasted | null;
    if (bad) await RQ.hold(() => Promise.reject(bad.e), () => undefined, new Map(want(bad.part))).catch(() => undefined); // 답을 잃었으면 보낸 값을 적어 둔다(다시 붙여넣을 때 내 값인 줄 알게)
    if (r && M.id === id) M.sheet = r; // 답을 기다리는 사이 옮겼으면 옮긴 시험의 표를 덮지 않는다(틀116)
    const no = new Map(out.map((x) => [`${id}:${x.attempt_id}:${x.item_id}`, x]));
    for (const c of put) {
      const k = keyOfC(c), b = BAD.get(k), base = String(valOf(r!, c.attempt_id, c.item_id!) ?? ""), x = no.get(k);
      if (b && b !== bads.get(k)) b.base = base; // 붙여넣는 동안 친 틀린 점수는 남긴다
      else if (x && !RQ.current(k)) BAD.set(k, { raw: c.value, why: x.why, base });
      else BAD.delete(k);
      ROUND.delete(k); D.mine(k); touch(c.attempt_id);
    }
    parts.length = 0; dlg?.close();
    const n = put.length - out.length;
    if (r) UI.saved = `${n}칸 붙여넣음(바뀐 칸 ${changed}) ${hm()}`;
    if (put.length < cells.length && (r || (bad && !refused(bad.e)))) { UI.failed = true; UI.saved = "붙여넣기가 도중에 멈췄습니다 · 같은 것을 다시 붙여넣어 주세요"; } else if (!bad && !RQ.size) UI.failed = false;
    if (put.length < cells.length && (put.length || !bad)) {
      const next = cells[put.length], what = bad ? errMsg(bad.e).replace("아무것도 넣지 않았습니다", "그 묶음은 넣지 않았습니다") : "멈추기를 눌렀습니다.";
      toast(`${cells.length.toLocaleString()}칸 가운데 ${put.length.toLocaleString()}칸까지 넣고 멈췄습니다. ${nameOf(next)} 학생 줄부터는 ${bad && !refused(bad.e) ? "들어갔는지 알 수 없습니다" : "넣지 않았습니다"}. 같은 것을 다시 붙여넣으면 이어서 들어갑니다. (${what})`, "bad");
    } else if (bad) toast(errMsg(bad.e), "bad");
    else if (n) toast(`${n.toLocaleString()}칸을 붙여넣어 저장했습니다(바뀐 칸 ${changed}${out.length ? ` · 뺀 칸 ${out.length}` : ""}).`, "ok"); // 저장 표시는 세 가지 말뿐이라 붙여넣은 칸 수는 알림으로
    const rd = put.filter((c) => { const x = no.has(keyOfC(c)) ? null : checkScore(c.value, Infinity); return x?.ok && rounded(c.value, x.v); });
    if (rd.length) toast(`${rd.length}칸은 소수 첫째 자리로 반올림해 저장했습니다(예: ${rd[0].value} 를 ${Math.round(Number(rd[0].value) * 10) / 10} 로).`, "", { keep: true });
    if (skipped) toast(`표 밖으로 넘친 ${skipped}칸은 넣지 않았습니다.`, "", { keep: true }); // 빠진 칸 수는 [닫기]까지 남김(다음 알림에 접히지 않게)
    if (kept) toast(keptMsg(kept), "", { keep: true });
    if (bad && bad.e instanceof ApiError && bad.e.code === "cell_conflict") await loadSheet(app, M.id, true);
    if (out.length) skipAsk(out, n);
  } catch (err) { toast(errMsg(err), "bad"); } finally { parts.length = 0; dlg?.close(); UI.pend--; app.redraw(); }
}

/** 응시자 삭제 중: 확인 창 뒤 응답을 기다리는 동안 [삭제]를 다시 누르지 못하게(input.ts ?disabled=${TAKER_DEL.busy}, UX 3차 점검 1) */
export const TAKER_DEL = busyFlag();
/** 점수가 있는 칸(문항 번호 · 점수) — 지울 때 같이 보내, 다시 받은 뒤 지우기까지의 짧은 틈에 바뀐 점수도 서버가 막는다 */
const cellsOf = (s: Sheet, t: Taker) => (["math", "sci"] as const).flatMap((sb) => s.items[sb].flatMap((it, i) => { const v = (sb === "math" ? t.m : t.s)[i]; return v == null || it.id == null ? [] : [{ item_id: it.id, score: v }]; }));
/** 응시자 삭제(점수까지 삭제 — 확인 창에 적는다, 화면_기준 4-4). 지운 점수·응시 줄은 [바뀐 내역]에 남는다.
 *  확인한 뒤 지우기 직전에 다시 받아, 그사이 다른 분이 넣은 점수로 칸 수가 달라졌으면 지우지 않고 새 수로 다시 묻는다(저장 걷기, 총괄 승인 12-23) */
let delWait = false; // 저장을 기다리는 사이 [삭제]를 또 눌러 확인 창이 둘 뜨지 않게
export async function removeTaker(app: App, t: Taker): Promise<void> {
  if (TAKER_DEL.busy || delWait) return;
  const id = M.id, moved = leftExam(`${labelOf(t)} 학생을 응시자에서 삭제하지 않았습니다`);
  delWait = true; await mySaves(() => UI.pend); delWait = false; // 방금 넣은 점수가 저장된 뒤의 수로 묻는다(옛 수로 물으면 내 점수를 '다른 분이 고쳤습니다'라고 말한다 — 커트라인 삭제와 같게)
  if (movedFrom(id)) return moved();
  if (TAKER_DEL.busy || !M.sheet) return;
  t = M.sheet.takers.find((x) => x.id === t.id) ?? t;
  let seen = cellsOf(M.sheet, t), n = seen.length;
  const askDel = (was?: number) => ask("응시자 삭제", `${was == null ? "" : `${was === n ? "그사이 다른 분이 점수를 고쳤습니다. " : `그사이 다른 분이 점수를 고쳐 ${was}칸에서 ${n}칸이 되었습니다. `}`}${labelOf(t)} 학생을 이 시험 응시자에서 삭제합니다. 이 학생의 수학·과학 점수 ${n}칸도 함께 삭제됩니다(삭제한 점수는 [바뀐 내역]에 남습니다). 삭제할까요?`, "삭제");
  if (!(await askDel()) || M.id !== id) return;
  await TAKER_DEL.run(() => app.redraw(), async () => {
    try {
      for (;;) {
        const s = await api<Sheet>("mockGet", { id }), now = s.takers.find((x) => x.id === t.id);
        if (M.id !== id) return moved(); // 기다리는 사이 다른 시험으로 옮김 — 지우지 않는다
        if (!now) { toast(`${labelOf(t)} 학생은 이미 응시자에서 삭제되어 있습니다.`); await loadSheet(app, M.id, true); return; }
        const was = n, sig = JSON.stringify(seen);
        seen = cellsOf(s, now); n = seen.length;
        if (JSON.stringify(seen) === sig) break;
        await loadSheet(app, M.id, true);
        if (!(await askDel(was)) || M.id !== id) return;
      }
      const left = await saving(app, () => api<Sheet>("mockTakerDelete", { id, attempt_id: t.id, seen }));
      if (M.id === id) layTakers(left);
      toast("삭제했습니다.", "ok"); await loadList(app); } catch (e) { toast(errMsg(e), "bad"); if (e instanceof ApiError && e.code === "conflict") await loadSheet(app, M.id, true); }
  });
}
