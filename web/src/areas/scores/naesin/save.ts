// 내신 › 성적 입력 저장(5-B): 칸 하나씩 저장(원본 C-11) · 충돌 창 · 새 줄 추가·합치기 · 줄 삭제 · 붙여넣기.
// 4-B 검수에서 나온 것을 처음부터 막는다: 같은 칸은 '고치기 전 값(from)'을 같이 보내 남의 값을 덮지 않음(서버가 줄을 잠가 동시 저장도 하나만),
// 연결이 끊기면 쓴 값을 보관했다가 다시 보냄(보관은 로그인·작업공간·시험에 묶임 — shared/ui/cell_queue, 모의고사와 같은 장치),
// 붙여넣기는 전부 아니면 없음·5,000칸, 늦게 온 응답은 버림(state.ts syncGuard·줄 ver).
// 새 줄은 서버가 답하면 저장된 줄로 바뀐다. 그 사이 친 값은 버리지 않고 저장된 줄에 이어서 저장하고, 커서·치던 글도 그 줄로 옮긴다(commitNew · CARRY).
import { html, nothing } from "lit-html";
import { api, ApiError, token } from "../../../shared/core/api";
import { keptMsg, pasteCellsOf } from "../../../shared/core/paste_grid";
import { type LostKeys, lostKeys, sendKeys } from "../../../shared/core/resend";
import { cellQueue, type Held, mySaves, sayHeld } from "../../../shared/ui/cell_queue";
import { drafts } from "../../../shared/ui/drafts";
import { calm, cursorIn, cursorTo, idleSave } from "../../../shared/ui/row_carry";
import { keptAny, keptDetail, type KeptText, keptTexts, toBadCell } from "../../../shared/ui/kept_text";
import { refused, saveState } from "../../../shared/ui/save_state";
import { askCell } from "../../../shared/ui/conflict";
import { ask, clearToast, errMsg, openChoice, toast } from "../../../shared/ui/ui"; import { saidAs } from "../../../shared/ui/net_lost";
import { type App, can } from "../../../shell/app"; import { onlyHere } from "../../../shared/core/route";
import { askOther, fillRow } from "./new_ask"; import { asSeen, askKid, kidLeft, kidSaved, kidsOf, kidTyped, kidWas } from "./hold_cell";
import { leftName } from "./pick"; import { goBad, tellHidden } from "./hidden";
import { cellAt, rowSel, stayed, stayVal, unstay, whole } from "./stay";
import { busy, dropRow, examId, examName, keyOf, loadList, loadMarks, loadSheet, myRev, N, nameOf, putRow, putSame, type Row, type Same, saving, schoolName } from "./state"; import { josa } from "../../../shared/core/josa";

export const D = drafts();
/** 서버가 받지 않은 글(비고 · 담당자 · 상세 과목 · 성취도 · 등급 — 한도를 넘음). 틀린 점수는 아래 BAD */
export const NK = keptTexts("naesin");
export const TEXT_F: readonly Field[] = ["teacher_name", "detail_subject", "achievement", "rank_grade", "memo"];
export const UI = { pend: 0, saved: "", failed: false };
const hm = () => new Date().toTimeString().slice(0, 5);
export type Field = "school_id" | "grade_at" | "student_id" | "detail_subject" | "score" | "status" | "achievement" | "rank_grade" | "teacher_name" | "memo";
export const FIELD_KO: Record<Field, string> = {
  school_id: "학교", grade_at: "학년", student_id: "이름", detail_subject: "상세 과목", score: "점수", status: "상태",
  achievement: "성취도", rank_grade: "등급", teacher_name: "담당 선생님", memo: "비고",
};
/** 서버가 틀린 값이라고 받지 않은 점수 칸(100 넘음 · 글자 …). 쓴 값을 빨간 칸에 그대로 두고 줄 아래에 까닭을 보인다 — 전에는 칸이 앞 값으로 조용히 돌아가고
 *  머리에 '저장됨'이 남아, 알림을 놓치면 저장된 줄 알았다(총괄 결정 12-25). base = 그때 저장돼 있던 값: 저장된 값이 바뀌면(다른 분 · 붙여넣기 · 되돌리기) 거둔다 */
const BAD = new Map<string, { raw: string; why: string; base: string }>();
export function badScore(r: Row): { raw: string; why: string } | undefined {
  const k = cellKey(r.id, "score"), b = BAD.get(k);
  if (b && b.base !== shown(r, "score")) { BAD.delete(k); return undefined; }
  return b;
}
const badRows = (): Row[] => (BAD.size ? (N.sheet?.rows ?? []).filter((r) => badScore(r)) : []);
export const cellKey = (aid: number | string, f: string) => `${examId()}:${aid}:${f}`;
export const label = (r: Pick<Row, "school_name" | "grade_at" | "student_id" | "name" | "name_no">, same?: Same) => `${r.school_name} ${r.grade_at} ${nameOf(r, same)}`;
/** 칸의 저장된 값(화면 글자) */
export function shown(r: Row, f: Field): string {
  if (f === "score") return r.score == null ? "" : String(r.score);
  if (f === "status") return r.status || "정상";
  if (f === "school_id") return String(r.school_id);
  if (f === "student_id") return r.student_id ?? "";
  return String(r[f] ?? "");
}
const before = (r: Row, f: Field): string | number | null => (f === "score" ? r.score : f === "school_id" ? r.school_id : f === "student_id" ? r.student_id : shown(r, f));
// ---- 칸 저장(보관·다시 보내기) ----
interface Q extends Held { app: App; aid: number; field: Field; before: string | number | null; /** 보낸 때 그 줄의 학생 */ kid: string | null; kidName: string }
interface CellRes { row: Row; rev: number; same?: Same; conflict?: boolean; deleted?: boolean; /** 줄의 학생이 바뀜 */ moved?: boolean }
/** 그사이 다른 분이 바꾼 칸: 저장되지 않았으므로 '저장됨'이 아니라 실패로 끝내고(검수 R-3) 충돌 창을 띄운다 */
class Conflict extends ApiError { constructor(public res: CellRes) { super(`그사이 다른 분이 ${res.moved ? "이 줄의 학생을" : "이 칸을"} 바꿔 저장하지 않았습니다.`, "cell_conflict", 409); } }
const RQ = cellQueue<Q>({
  what: "내신 성적",
  put: async (q) => {
    const kk = `${q.exam}:${q.aid}:student_id`, r: CellRes = await saving(q.app, () => api<CellRes>("naesinCell", { ws: q.ws, id: q.exam, attempt_id: q.aid, field: q.field, value: q.raw, from: q.before, kids: kidsOf(kk, q.kid, RQ.current(kk)?.raw) }));
    if (r.conflict) throw new Conflict(r);
    if (q.field === "student_id") kidSaved(kk, q.before, r.row.student_id);
    D.saved(q.key, q.raw);
    if (examId() === q.exam) { putRow(r.row); putSame(r.same); myRev(r.rev); stayed(q.key, q.aid, q.field, before(r.row, q.field)); }
    return before(r.row, q.field);
  },
  // 틀린 점수 등으로 거절됐는데 그사이 더 친 글이 있으면 그 글은 남긴다. 충돌은 창에서 다시 묻고, 로그인이 바뀌면(e 없음) 모두 버린다
  dropped: (q, e) => { if (TEXT_F.includes(q.field)) NK.keep(q, e); D.drop(q.key, e && !(e instanceof Conflict) ? q.raw : undefined); },
  skipped: (q) => D.saved(q.key, q.raw),
  failed: async (q, e) => {
    if (e instanceof Conflict) { if (examId() === q.exam) void conflict(q, e.res); else toast(saidAs(`${q.label}: ${e.message}`), "bad"); return; }
    if (e instanceof ApiError && e.code === "bad_score") { const r = N.sheet?.rows.find((x) => x.id === q.aid); if (r && examId() === q.exam) BAD.set(q.key, { raw: q.raw, why: e.message, base: shown(r, "score") }); return; }
    if (e instanceof ApiError && (e.code === "dup_row" || e.code === "row_deleted") && examId() === q.exam) await loadSheet(q.app, true); },
  quiet: (e) => e instanceof Conflict, // 충돌 창이 알린다
  busy: () => busy() || waits() || keptAny() || [...NEW.by.values()].some((l) => l.some(wrote)),
  cleared: () => { UI.failed = false; UI.saved = ""; },
});
export const held = () => RQ.size;
/** 못 보내 보관 중인 칸인가(그 칸의 aria-invalid — 빨간 바깥선은 frame.css '틀린 칸') */
export const heldInv = (key: string) => (RQ.has(key) || NK.get(key) ? "true" : nothing);
export const clearQueue = (why: string) => { letGo(); unstay(); RQ.clear(why); }; // 틀린 점수(BAD)는 줄 번호로 남기므로 작업공간을 옮겼다 돌아와도 그대로 보인다
function status(): void {
  if (RQ.size) { UI.failed = true; UI.saved = RQ.stuck ? `저장 못 한 칸 ${RQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요` : `저장 실패 ${RQ.size}칸 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`; }
  else if (UI.failed) {
    // 보관이 비었어도 마지막 저장이 성공일 때만 '저장됨'(버렸거나 충돌로 끝났으면 실패로 남긴다 — PR #80 검수 R-3)
    if (RQ.last === "ok") { UI.failed = false; UI.saved = `자동 저장됨 ${hm()}`; } else UI.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
export async function retryNow(app: App): Promise<void> { await RQ.retryNow(); status(); app.redraw(); }
/** 화면 머리 오른쪽 저장 표시(공용 부품 하나). 서버가 답한 뒤에만 '저장됨' */
export function naesinSave(app: App) {
  const wait = UI.pend > 0 || waits();
  const bad = wait || RQ.size ? [] : badRows();
  if (bad.length) return saveState("failed", { detail: `틀린 점수라 저장하지 않은 칸 ${bad.length}개 · 누르면 그 칸으로 갑니다`, retry: () => void goBad(app, '[data-bad-score] input[aria-invalid="true"]', (r) => !!badScore(r)) });
  const kept = wait || RQ.size ? [] : NK.list(`${examId()}:`);
  if (kept.length) return saveState("failed", { detail: keptDetail(kept), retry: () => void goBad(app, 'main [aria-invalid="true"]', (r) => TEXT_F.some((f) => NK.get(cellKey(r.id, f)))) });
  const news = wait || RQ.size ? [] : newRows(), open = news.filter((n) => !n.student && leftName(`n${n.lk}`, false)), lost = news.filter((n) => n.err && n.student); // 서버에 못 넣은 새 줄이 남아 있으면 '저장됨'이라 하지 않는다
  if (lost.length) return saveState("failed", { detail: `저장하지 못한 새 줄 ${lost.length}개 · 누르면 다시 보냅니다`, retry: () => { for (const n of lost) void commitNew(app, n); } });
  if (open.length) return saveState("failed", { detail: `학생을 고르지 않아 저장하지 않은 새 줄 ${open.length}개 · 누르면 그 칸으로 갑니다`, retry: toBadCell });
  return saveState(wait ? "saving" : UI.failed || RQ.size ? "failed" : UI.saved ? "saved" : "",
  { detail: UI.saved, retry: RQ.size ? () => void retryNow(app) : undefined, auto: can(app, "scores_naesin", "editor") });
}

/** 이 줄의 학생(내가 바꾼 이름의 답을 기다리는 중이면 고른 학생) */
export const kidNow = (r: Row): string => RQ.current(cellKey(r.id, "student_id"))?.raw ?? r.student_id ?? "";

/** 있는 줄의 칸 하나 저장. raw = 보낼 값(학교·학생은 번호). 값이 그대로면 보내지 않는다. was = 고치기 전 값으로 보낼 것(이름 칸: 고르기 시작할 때 보이던 학생 · 충돌 창: 창에 보인 값) */
export async function saveCell(app: App, aid: number, f: Field, raw: string, was?: string | number | null): Promise<void> {
  const r = N.sheet?.rows.find((x) => x.id === aid);
  if (!r) return;
  const key = cellKey(aid, f), v = clean(f, raw), kid = kidWas(key, r), at = examId();
  if (kid && v !== shown(r, f)) {
    const sel = f === "school_id" || f === "grade_at" || f === "status"; letGo(key);
    if (sel) { D.sending(key); app.redraw(); } // 묻는 동안 고른 값을 붙잡아 그린다: 넣지 않으면 칸이 저장된 값으로 돌아가게(lazy_opts 는 그린 값이 바뀔 때만 칸을 맞춘다)
    const yes = await askKid(kid, nameOf(r), FIELD_KO[f], f === "school_id" ? schoolName(v) : v, sel) && examId() === at;
    if (yes) { if (sel) D.drop(key, "\0"); return saveCell(app, aid, f, raw, was); } // "\0" = 붙잡음만 풀고 고른 값은 둔다
    D.drop(key); app.redraw(); return;
  }
  const bad = f === "score" ? BAD.get(key) : undefined, kept = NK.take(key);
  if (bad) BAD.delete(key);
  letGo(key);
  if (RQ.skip(key, v === shown(r, f), (raw) => raw === v, D)) { app.redraw(); return; }
  await sendCell(cellQ(app, examId(), r, f, v, RQ.stamp(), bad, kept, was));
}
export const clean = (f: Field, raw: string) => (f === "teacher_name" ? raw.replace(/\s+/g, "") : raw.trim());
/** 고치기 전 값 = 머문 칸에 이어 친 글이면 마지막으로 저장된 내 값(stay.ts), 아니면 쓰기 시작할 때 이 칸에 보이던 값(쓰는 동안 다른 분이 바꿔 새로 실려 온 값이 아니라). 틀린 점수라 안 저장된 칸이면 그때 저장돼 있던 값 */
function fromOf(r: Row, f: Field, key: string, bad?: { raw: string; base: string }): string | number | null {
  const mine = stayVal(key), d = D.from(key), g = f === "grade_at" && d ? r.level + d : d, t = bad && g === bad.raw ? bad.base : g; // 학년 칸은 숫자만 그린다(저장된 값은 '중2')
  if (mine !== undefined || t === undefined || t === shown(r, f)) return mine === undefined ? before(r, f) : mine;
  return f === "score" ? (t === "" ? null : Number(t)) : f === "school_id" ? Number(t) : t;
}
function cellQ(app: App, exam: number, r: Row, f: Field, v: string, st: { tok: string; ws: string }, bad?: { raw: string; base: string }, kept?: KeptText, was?: string | number | null): Q {
  const key = `${exam}:${r.id}:${f}`;
  return { key, app, aid: r.id, field: f, label: `${label(r)} ${FIELD_KO[f]}`, raw: v, before: (RQ.current(key)?.before as string | number | null | undefined) ?? (was !== undefined ? (f === "student_id" ? was || null : was) : kept ? kept.before as string | number | null : fromOf(r, f, key, bad)), ...st, exam, fails: 0, kid: r.student_id, kidName: nameOf(r) };
}
async function sendCell(q: Q): Promise<void> {
  const { key, app } = q;
  if (!RQ.has(key)) D.sending(key);
  UI.pend++; app.redraw();
  try {
    const s = await RQ.send(q);
    if (s === "ok") { UI.saved = `자동 저장됨 ${hm()}`; UI.failed = false; }
    if (s === "offline") { sayHeld(); RQ.arm(() => { status(); app.redraw(); }); }
  } finally { UI.pend--; status(); app.redraw(); }
}

/** 새 줄에서 저장된 줄로 커서가 옮겨 간 칸(shared/ui/row_carry): 사람은 줄이 바뀐 줄 모르고 이어서 치므로 치기를 멈추거나 칸을 떠나면 저장한다 */
const CARRY = idleSave();
/** 그 밖의 칸: 떠나지 않아도 1.2초 멈추면 저장한다(틀262 — 전에는 떠날 때만). 덜 친 글은 떠날 때만(stay.ts whole) */
const STAY = idleSave(1200);
const waits = (): boolean => CARRY.waiting || STAY.waiting, letGo = (key?: string): void => { CARRY.drop(key); STAY.drop(key); };
/** 그 칸에 글을 침(@input) */
export function carryInput(app: App, r: Row, f: Field, raw: string): void {
  const exam = examId(), st = RQ.stamp(), k = cellKey(r.id, f), was = waits(), v = clean(f, raw); if (!RQ.current(cellKey(r.id, "student_id"))) kidTyped(k, r, nameOf(r)); // 내가 바꾼 이름의 답을 기다리는 줄은 묻지 않는다
  const go = () => {
    if (examId() === exam && N.sheet?.rows.some((x) => x.id === r.id)) void saveCell(app, r.id, f, raw);
    else void sendCell(cellQ(app, exam, r, f, v, st)); // 그사이 다른 시험으로 옮김: 그 시험 번호로 마저 보낸다
  };
  const same = (): boolean => !RQ.current(k) && !BAD.has(k) && !NK.get(k) && N.sheet?.rows.some((x) => x.id === r.id && shown(x, f) === v) === true; // 저장된 값을 다시 쳤거나 띄어쓰기만 더함: 저장할 것이 없다(새로 고침도 묻지 않음). 칸을 다시 그리면 그 띄어쓰기가 사라진다
  if (!CARRY.typed(k, go)) { STAY.arm(k); if (whole(f, v) && !same()) STAY.typed(k, () => { if (same()) app.redraw(); else go(); }); }
  if (CARRY.waiting || (was && !waits())) app.redraw(); // 머리의 '저장 중…'(STAY 는 보낼 때 그린다 — 줄이 많은 표에서 글자마다 다시 그리지 않게)
}
/** 그 칸을 떠남(@blur): 아직 안 보낸 글이 있으면 바로 보낸다 */
export const carryLeave = (aid: number, f: Field): void => { CARRY.leave(cellKey(aid, f)); STAY.leave(cellKey(aid, f)); unstay(cellKey(aid, f)); kidLeft(cellKey(aid, f)); };
/** 확인 창(버튼 여러 개, 원본 rAsk). 겹치면 앞 창이 닫힌 뒤 차례로. 단추 없이 닫으면(✕ · Esc · 화면 옮김) "" — 답이 없으면 그 뒤 창이 모두 막힌다 */
let chain: Promise<unknown> = Promise.resolve();
export function choose(title: string, msg: string, btns: [string, string, boolean?][]): Promise<string> {
  const p = chain.then(() => new Promise<string>((ok) => {
    openChoice(title, (close) => html`<div class="db" style="white-space:pre-line">${msg}</div>
      <div class="df">${btns.map(([v, l, pri]) => html`<button class=${pri ? "btn pri" : "btn"} @click=${() => { ok(v); close(); }}>${l}</button>`)}</div>`, { leave: null, onClose: () => ok("") });
  }));
  chain = p.catch(() => {});
  return p;
}
function theirs(r: Row, f: Field): string {
  return f === "school_id" ? r.school_name : f === "student_id" ? nameOf(r) : f === "grade_at" ? r.grade_at : shown(r, f);
}
/** 충돌 창(원본 rConflict, B-53): 다른 분이 그 칸을 먼저 바꿈 → [내 값으로 바꾸기](창에 보인 값을 고치기 전 값으로 보낸다 — 창이 떠 있는 사이 또 바뀌었으면 다시 묻게, 틀368)[그대로 두기]. 삭제된 줄은 알리고 지움 */
async function conflict(q: Q, r: CellRes): Promise<void> {
  if (r.deleted) { NK.forget(`${q.exam}:${q.aid}:`); toast(`다른 분이 ${label(r.row)} 학생 줄을 삭제했습니다. [바뀐 내역]에서 되살릴 수 있습니다.`, "bad"); dropRow(q.aid); q.app.redraw(); return; }
  q.raw = clean(q.field, cellAt(q.aid, q.field)?.value ?? q.raw); // 머문 칸에서 답을 기다리는 사이 더 친 글까지 내 값으로 묻는다
  letGo(q.key); unstay(q.key); putRow(r.row); putSame(r.same); q.app.redraw();
  const mine = q.field === "school_id" ? schoolName(q.raw) : q.field === "student_id" ? "내가 고른 학생" : q.raw;
  if (r.moved) { if (await askKid(q.kidName, nameOf(r.row, r.same), FIELD_KO[q.field], mine, q.field !== "score" && !TEXT_F.includes(q.field))) await saveCell(q.app, q.aid, q.field, q.raw, q.before); q.app.redraw(); return; }
  const a = await askCell({ who: r.row.by_name || r.row.updated_by, what: `${label(r.row)} ${FIELD_KO[q.field]}`, theirs: theirs(r.row, q.field), mine });
  q.app.redraw(); // 머리의 저장 표시
  if (a) await asSeen(q.field === "student_id" ? "" : q.key, r.row, nameOf(r.row, r.same), () => saveCell(q.app, q.aid, q.field, q.raw, before(r.row, q.field)));
}
// ---- 새 줄(원본 rAddRows·resultAdd): 학교·학년·이름(명부 학생)이 다 있어야 서버에 만든다 ----
export interface NewRow {
  lk: number; school_id: number; grade: number; student: { id: string; label: string; name: string; tag?: string } | null;
  f: { score: string; status: string; detail_subject: string; achievement: string; rank_grade: string; teacher_name: string; memo: string };
  busy?: boolean; err?: string;
  /** 다른 학년으로 이미 있는 학생을 [따로 넣기]로 답함 — 다시 묻지 않고 넣는다 */
  apart?: string;
  /** 명부에서 고른 학생의 학교·중1 입학 연도(저장 뒤 ROSTER 로 옮김) */
  roster?: Roster;
  /** 줄을 더한 때의 f(고친 것이 있는지) */
  f0?: string;
  /** 다시 보내기 열쇠(shared/core/resend.ts): 답만 잃은 뒤 학년 · 학생 등을 고쳐 다시 보내면 서버가 앞서 들어간 줄을 고친다 */
  keys: LostKeys;
  /** 답을 못 받은 마지막 보내기(들어갔는지 모름) */
  lost?: { school_id: number; grade_at: string; student_id: string; detail_subject: string };
}
const KEYS = sendKeys();
/** 줄을 더한 뒤 사람이 고친 칸인가(상태 · 담당 선생님은 처음부터 채워져 있다) */
const touched = (n: NewRow, k: NF): boolean => n.f[k] !== (JSON.parse(n.f0 ?? "{}") as Partial<NewRow["f"]>)[k];
/** 명부의 학교·중1 입학 연도. 줄의 학교·학년과 다르면 그 줄 아래 한 줄 알림(저장은 막지 않음 — 전학·진급, 걷기 (나) 흠 1) */
export interface Roster { school: string; ey: number | null }
/** 줄 번호(attempt id) → 고를 때 본 명부 값. 이 화면을 쓰는 동안만 */
export const ROSTER = new Map<number, Roster>();
/** 새 줄은 시험(고른 값)마다 따로 둔다. 전에는 다른 시험을 누르면 쓰던 새 줄(명부에 없는 이름 · 점수)이 말없이 사라졌다(47와 · 47연) */
const NEW = { key: "", name: "", by: new Map<string, NewRow[]>() };
const lines = (key: string): NewRow[] => { const l = NEW.by.get(key) ?? []; NEW.by.set(key, l); return l; };
let lk = 0;
/** 아직 저장되지 않은 새 줄에 쓴 글(이름 · 점수 · 비고 …). 학교 · 학년과 저절로 채운 담당자만 있으면 빈 줄로 본다 */
const wrote = (n: NewRow): string => [n.student?.label ?? leftName(`n${n.lk}`), ...(JSON.stringify(n.f) === n.f0 ? [] : [n.f.score && `${n.f.score}점`, n.f.detail_subject, n.f.achievement, n.f.rank_grade, n.f.memo, n.f.status !== "정상" && n.f.status, n.f.teacher_name])].filter(Boolean).join(" ");
/** 다른 시험으로 옮김: 쓴 새 줄은 그 시험에 남기고 무엇이 저장되지 않았는지 알린다. 빈 줄은 버린다 */
function leaveNew(): void {
  const keep = lines(NEW.key).filter((n) => n.busy || wrote(n)), un = keep.filter((n) => !n.busy);
  if (keep.length) NEW.by.set(NEW.key, keep); else NEW.by.delete(NEW.key);
  if (un.length) toast(`[${NEW.name}] 저장되지 않은 새 줄이 ${un.length}개 있습니다: ${un.slice(0, 5).map(wrote).join(", ")}${un.length > 5 ? ` 외 ${un.length - 5}개` : ""}. 그 시험에 그대로 남겨 두었습니다. 다시 열어 ${un.some((n) => !n.student) ? "이름을 목록에서 골라야" : "[다시]를 눌러야"} 저장됩니다.`, "bad", { keep: true });
}
token.onChange(() => { BAD.clear(); letGo(); unstay(); kidLeft(); NEW.by.clear(); ROSTER.clear(); }); // 앞 사람이 쓰다 둔 새 줄을 뒷사람 이름으로 만들지 않게
export function newRows(): NewRow[] {
  const key = keyOf();
  if (NEW.key !== key) { if (NEW.by.has(NEW.key)) leaveNew(); NEW.key = key; NEW.name = examName(); clearToast(`[${NEW.name}] 저장되지 않은 새 줄이`); }
  return lines(key);
}
/** +1·+5·+10줄: 학교·학년·담당자는 앞 줄 값(원본 B-46) */
export function addRows(n: number, last: { school_id: number; grade: number; teacher: string }): void {
  for (let i = 0; i < n; i++) {
    const f = { score: "", status: "정상", detail_subject: "", achievement: "", rank_grade: "", teacher_name: last.teacher, memo: "" };
    newRows().push({ lk: ++lk, school_id: last.school_id, grade: last.grade, student: null, f, f0: JSON.stringify(f), keys: lostKeys(KEYS) });
  }
}
const levelOf = (sid: number) => N.boot?.schools.find((s) => s.id === sid)?.level ?? "";
const newSel = (lk: number) => `tr[data-new="${lk}"]`;
/** 보내는 동안 이름·학교·학년 칸은 꺼진다 — 커서가 꺼진 칸에서 사라지지 않게(이어서 친 글자가 아무 데도 안 들어감) 점수 칸으로. 이미 점수 뒤 칸에 있으면 그대로 */
function toScore(lk: number): void {
  if (cursorIn(newSel(lk))) return;
  const el = document.querySelector<HTMLInputElement>(`${newSel(lk)} [data-f="score"]`);
  el?.focus(); el?.select();
}
type NF = keyof NewRow["f"];
const gradeTo = (nr: NewRow) => levelOf(nr.school_id) + nr.grade;
/** 새 줄 저장 시도: 다 채워졌으면 시험을 만들고(처음이면) 줄을 넣는다. 같은 학생 줄이 있으면 합치기 창(B-54), 다른 학년으로 있으면 넣기 전에 묻는다(other).
 *  보내는 동안 친 값(점수·상태·담당자·비고 …)은 답이 온 뒤 보낸 값과 견주어 바뀐 칸만 저장된 줄에 이어서 저장한다. 그 저장이 끝난 뒤에만 '저장됨' */
export async function commitNew(app: App, nr: NewRow): Promise<void> {
  if (!nr.school_id || !nr.grade || !nr.student || nr.busy) return;
  const at = keyOf(), st = RQ.stamp(), name = examName(), here = onlyHere(); // 누른 때의 시험 · 작업공간으로 끝까지 보낸다. here = 아직 이 화면인가(떠났으면 묻는 창 대신 알리고 새 줄을 남긴다)
  const key = { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject };
  let id = examId();
  // 앞서 보낸 줄이 표에 이미 보이는데 다른 학생으로 바꿔 넣으면, 이름을 바로잡은 것인지 한 명 더 넣는 것인지 알 수 없다 — 묻는다(그냥 고치면 앞 학생 줄이 말없이 사라진다)
  const was = nr.lost, seen = was && was.student_id !== nr.student.id && N.sheet?.rows.find((r) => r.student_id === was.student_id && r.school_id === was.school_id && r.grade_at === was.grade_at && r.detail_subject === was.detail_subject && r.updated_by === app.me.user.email);
  if (seen) {
    if (nr.err) clearToast(nr.err); // 앞 실패 알림이 묻는 글을 가리지 않게
    const a = await choose("앞서 보낸 줄이 들어가 있습니다", `답을 받지 못한 ${label(seen)} 학생 줄이 표에 들어가 있습니다.\n${nr.student.label} 학생을 한 명 더 넣는 것이면 [새 줄로 넣기], 이름을 잘못 고른 것이면 [그 줄을 고치기]를 누르세요.`,
      [["fix", "그 줄을 고치기"], ["new", "새 줄로 넣기", true]]);
    if (!a || nr.busy || keyOf() !== at) return;
    if (a === "new") { nr.keys = lostKeys(KEYS); nr.lost = undefined; }
  }
  const gone = () => { const l = lines(at), i = l.indexOf(nr); if (i >= 0) l.splice(i, 1); }; // 서버에 들어간 새 줄을 뺀다
  toScore(nr.lk);
  nr.busy = true; nr.err = ""; UI.pend++; app.redraw();
  try {
    await saving(app, async () => {
      if (!id) {
        id = (await api<{ id: number }>("naesinExamEnsure", { ws: st.ws, ...key })).id;
        if (keyOf() === at && N.sheet && !N.sheet.exam) N.sheet.exam = { id, title: "", rev: 0 };
        void loadList(app);
      }
      const sent = { ...nr.f };
      const p = { ws: st.ws, id, school_id: nr.school_id, grade_at: gradeTo(nr), student_id: nr.student!.id, ...sent }, mayAsk = nr.apart === `${nr.student!.id}|${gradeTo(nr)}` ? {} : { ask_grade: true };
      const r = await api<{ row: Row; rev?: number; exists?: boolean; other?: Row; gone?: number; same?: Same }>("naesinRowAdd", { ...p, ...mayAsk, ...nr.keys.of(p) })
        .catch((e) => { nr.keys.lost(p, refused(e)); if (!refused(e)) nr.lost = p; throw e; });
      if (!r.other) { nr.keys.done(p); nr.lost = undefined; } // 묻기만 하고 넣지 않았으면 답을 잃은 앞 줄의 기억을 남긴다
      await calm(newSel(nr.lk));
      if (r.other) { // 넣지 않았으므로 새 줄은 그대로 둔다
        nr.err = `${label(r.other, r.same)} 줄이 이 시험에 이미 있어 넣지 않았습니다.`;
        if (keyOf() === at && N.sheet && here()) void other(app, nr, r.other, r.same, gone); else toast(`[${name}] ${nr.err} 새 줄(${wrote(nr)})은 그 시험에 남겨 두었습니다. 그 시험을 열어 [다시]를 눌러 주세요.`, "bad", { keep: true });
        return;
      }
      const more = (Object.keys(sent) as NF[]).filter((k) => nr.f[k] !== sent[k]); // 보내는 동안 바뀐 칸
      if (keyOf() !== at || !N.sheet || (r.exists && !here())) { // 답이 오기 전에 다른 시험으로 옮김: 그 시험 번호로 마저 보내고, 지금 보는 표에는 넣지 않는다
        if (r.exists) { nr.err = `${label(r.row, r.same)} 학생은 이미 입력되어 있습니다.`; toast(`[${name}] ${nr.err} 새 줄(${wrote(nr)})은 넣지 않고 그 시험에 남겨 두었습니다.`, "bad", { keep: true }); return; }
        gone();
        for (const k of more) void sendCell(cellQ(app, id, r.row, k, clean(k, nr.f[k]), st));
        return;
      }
      const cur = cursorIn(newSel(nr.lk));
      gone();
      if (r.gone) dropRow(r.gone); // 앞서 들어간 줄: 고친 값의 줄이 이미 있어 서버가 삭제 표시했다
      putRow(r.row); putSame(r.same);
      if (nr.roster) ROSTER.set(r.row.id, nr.roster);
      if (r.exists) { void merge(app, nr, r.row, more); return; }
      myRev(r.rev);
      if (!more.length) UI.saved = `자동 저장됨 ${hm()}`;
      tellHidden(r.row.id);
      app.redraw(); // 저장된 줄을 그린 뒤 커서와 치던 글을 옮긴다(같은 차례 안이라 그사이 친 글자가 새지 않는다)
      const typing = cur && more.includes(cur.f as NF) && cur.f !== "status" ? cur.f as NF : null;
      const el = cur && cursorTo(rowSel(r.row.id), cur, typing ? nr.f[typing] : undefined);
      if (el instanceof HTMLInputElement) { CARRY.arm(cellKey(r.row.id, cur!.f)); stayed(cellKey(r.row.id, cur!.f), r.row.id, cur!.f as Field, before(r.row, cur!.f as Field)); }
      for (const k of more) {
        const key = cellKey(r.row.id, k);
        if (k === typing && el instanceof HTMLInputElement) { D.hold(key, nr.f[k], el); carryInput(app, r.row, k, nr.f[k]); } // 아직 치는 중
        else { D.hold(key, nr.f[k]); void saveCell(app, r.row.id, k, nr.f[k]); }
      }
      void loadMarks(app, true);
    });
  } catch (e) { nr.err = errMsg(e); toast(keyOf() === at ? errMsg(e) : `[${name}] 새 줄 ${josa(wrote(nr), "을")} 저장하지 못했습니다(${errMsg(e)}). 그 시험을 열면 남아 있습니다. [다시]를 눌러 주세요.`, "bad", { keep: keyOf() !== at }); } finally { nr.busy = false; UI.pend--; app.redraw(); }
  if (examId() && !N.stop) void loadSheet(app, true); // 처음 만든 시험이면 다시 받아 5초 확인을 켬
}
/** 같은 학생이 다른 학년으로 이미 있음(ex): [그 줄 고치기] = 그 줄의 학교 · 학년을 새 줄의 것으로 바꾸고 적은 값을 옮긴다, [따로 넣기] = 두 줄로, [취소] = 새 줄을 저장하지 않은 채 둔다 */
async function other(app: App, nr: NewRow, ex: Row, same: Same | undefined, gone: () => void): Promise<void> {
  const at = keyOf(), to = gradeTo(nr), sch = N.boot?.schools.find((s) => s.id === nr.school_id)?.name ?? "";
  const a = await askOther(choose, ex, `${sch} ${to}`, nr.f.score, same);
  if (!a || keyOf() !== at || !lines(at).includes(nr)) return;
  if (a === "apart") { nr.apart = `${nr.student!.id}|${to}`; void commitNew(app, nr); return; }
  putRow(ex); putSame(same); app.redraw();
  const now = () => N.sheet?.rows.find((x) => x.id === ex.id);
  if (now()?.school_id !== nr.school_id) await saveCell(app, ex.id, "school_id", String(nr.school_id));
  if (now()?.grade_at !== to) await saveCell(app, ex.id, "grade_at", to);
  const row = now();
  if (keyOf() !== at || row?.school_id !== nr.school_id || row.grade_at !== to) return; // 바꾸지 못함(까닭은 칸 저장이 알림): 적던 새 줄은 남는다
  gone(); if (nr.roster) ROSTER.set(ex.id, nr.roster);
  app.redraw();
  cursorTo(rowSel(ex.id), { f: "score", s: 0, e: 99 });
  await fill(app, nr, row, []);
}
/** more = 줄을 보내는 동안 바뀐 칸 */
async function merge(app: App, nr: NewRow, ex: Row, more: NF[]): Promise<void> {
  const at = keyOf();
  app.redraw();
  cursorTo(rowSel(ex.id), { f: "score", s: 0, e: 99 }); // 창을 닫으면 이 칸으로 돌아온다
  const a = await choose("이미 입력된 학생입니다", `${label(ex)} 학생은 ${josa(ex.by_name || ex.updated_by || "다른 분", "이")} 이미 입력했습니다${ex.score != null ? ` (점수 ${ex.score})` : ""}.\n같은 학생이면 [이 줄로 합치기], 아니면 [이름 다시 고르기]를 누르세요.`,
    [["rename", "이름 다시 고르기"], ["merge", "이 줄로 합치기", true]]);
  if (keyOf() !== at) return; // 창을 둔 채 다른 시험으로 옮김
  if (a !== "merge") { // 단추 없이 닫음도 여기: 합치지 않고 적던 줄을 남긴다
    lines(at).push({ ...nr, student: null });
    app.redraw(); return;
  }
  await fill(app, nr, ex, more);
}
/** 새 줄에 적은 값을 이미 있는 줄로 옮긴다(new_ask.ts) */
const fill = (app: App, nr: NewRow, ex: Row, more: NF[]): Promise<void> => fillRow<NF>(ex, label(ex), nr.f, (k) => more.includes(k) || touched(nr, k), { ko: FIELD_KO, clean, shown, save: (k, v) => saveCell(app, ex.id, k, v) });

/** 붙여넣기(엑셀 여러 칸): 있는 줄의 값 칸만, 지금 칸부터 오른쪽·아래로. 하나라도 틀리거나 그사이 남이 바꾼 칸이 있으면 서버가 아무것도 넣지 않는다 */
export const MAX_PASTE = 5000;
export async function paste(app: App, e: ClipboardEvent, rows: Row[], r0: number, cols: Field[], c0: number): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? "");
  if (!lines) return; // 한 칸짜리는 평소 입력처럼
  e.preventDefault();
  const id = examId(), ws = N.ws; // 붙여넣은 때의 시험 · 작업공간으로 끝까지 보낸다(칸 저장의 답을 기다리는 사이 작업공간을 옮기면 붙여넣은 값이 거절됐다)
  if (UI.pend) {
    const at = keyOf();
    await mySaves(() => UI.pend);
    if (keyOf() !== at) return; // 기다리는 사이 다른 시험으로 옮김
    rows = rows.map((r) => N.sheet?.rows.find((x) => x.id === r.id) ?? r);
  }
  const cells: { attempt_id: number; field: Field; value: string; from: string | number | null; kids: (string | null)[] }[] = [];
  let skipped = 0, kept = 0; // kept = 붙여넣은 글이 빈칸인데 값이 있는 칸(있던 값 그대로 — 지우지 않음, 총괄 12-27)
  lines.forEach((vals, i) => vals.forEach((v, j) => {
    const r = rows[r0 + i], f = cols[c0 + j];
    if (!r || !f) { skipped++; return; }
    if (v.trim() === "" && shown(r, f) !== "") { kept++; return; }
    cells.push({ attempt_id: r.id, field: f, value: v.trim(), from: before(r, f), kids: [r.student_id] });
  }));
  if (!cells.length) { if (kept) toast(keptMsg(kept)); return; }
  if (cells.length > MAX_PASTE) { toast(`한 번에 붙여넣을 수 있는 칸은 ${MAX_PASTE}칸까지입니다(이번 ${cells.length}칸). 아무것도 넣지 않았습니다. 나눠서 붙여넣어 주세요.`, "bad"); return; }
  // 이미 값이 든 칸을 다른 값으로 바꾸게 되면 저장 전에 묻는다(모의고사 붙여넣기와 같은 규칙 — 총괄 12-27). 빈 칸만 채우면 바로 저장
  const over = cells.map((c) => ({ c, r: rows.find((r) => r.id === c.attempt_id)! })).filter(({ c, r }) => { const now = shown(r, c.field); return now !== "" && (c.field === "score" ? Number(c.value) !== Number(now) : c.value !== now); });
  if (over.length) {
    const who = [...new Set(over.map(({ r }) => label(r)))];
    const list = who.slice(0, 5).join(", ") + (who.length > 5 ? ` 외 ${who.length - 5}명` : "");
    if (!(await ask("이미 값이 있는 칸을 바꿉니다", `이미 값이 있는 ${over.length}칸이 바뀝니다 — ${list}. 계속할까요?`, "계속", "취소")) || examId() !== id) return;
  }
  UI.pend++; app.redraw();
  try {
    const at = new Map(cells.map((c) => [`${id}:${c.attempt_id}:${c.field}`, c])), bads = new Map([...at.keys()].map((k) => [k, BAD.get(k)]));
    const r = await RQ.hold(() => saving(app, () => api<{ rows: Row[]; rev: number; changed: number; same?: Same }>("naesinPaste", { ws, id, cells: [...at].map(([k, c]) => ({ ...c, was: RQ.tried(k) })) })),
      (k, x) => { const c = at.get(k), row = c && x.rows.find((y) => y.id === c.attempt_id); return row && before(row, c!.field); }, new Map([...at].map(([k, c]) => [k, c.field !== "score" ? clean(c.field, c.value) : c.value === "" ? null : Number(c.value)]))); // 답을 잃으면 보낸 값을 기억해, 고친 표를 다시 붙일 때 내 값인 줄 알린다. 붙여넣는 동안 친 칸은 끝난 뒤에 그 위에 저장한다(틀130)
    for (const [k, c] of at) {
      const b = BAD.get(k), row = r.rows.find((y) => y.id === c.attempt_id); // 붙여넣는 동안 친 틀린 점수는 남긴다
      if (b && row && b !== bads.get(k)) b.base = shown(row, c.field);
      D.mine(k); unstay(k);
    }
    if (N.sheet && examId() === id) { N.sheet.rows = r.rows; putSame(r.same); myRev(r.rev); } // 답을 기다리는 사이 옮겼으면 옮긴 시험의 표를 덮지 않는다(틀116)
    UI.saved = `${cells.length}칸 붙여넣음(바뀐 칸 ${r.changed}) ${hm()}`;
    toast(`${cells.length}칸을 붙여넣어 저장했습니다(바뀐 칸 ${r.changed}).`, "ok"); // 저장 표시는 세 가지 말뿐이라 붙여넣은 칸 수는 알림으로
    if (skipped) toast(`표 밖으로 넘친 ${skipped}칸(새 줄·읽기 칸 포함)은 넣지 않았습니다.`, "", { keep: true }); // 빠진 칸 수는 [닫기]까지 남김(다음 알림에 접히지 않게)
    if (kept) toast(keptMsg(kept), "", { keep: true });
  } catch (err) {
    toast(errMsg(err), "bad");
    if (err instanceof ApiError && err.code === "cell_conflict") await loadSheet(app, true);
  } finally { UI.pend--; app.redraw(); }
}
