// 기출 분석 › 문항 입력 자동 저장 엔진(docs/내신화면_서버.md):
//   anaSheet · anaEnsure · anaCell · anaCells · anaRowAdd · anaRowDelete · anaRowMove · anaStamp.
//   칸 저장 약속은 성적 입력과 같다(shared/ui/cell_queue · drafts · syncGuard · saveState).
//   빈 줄은 화면에만 두고 처음 값을 넣을 때 anaRowAdd, 칸을 비워 서버가 지우면(removed) 그 자리에 빈 줄을 남긴다.
import { nothing } from "lit-html";
import { api, ApiError, token } from "../../shared/core/api";
import { afterOf, dropNew, inLine, isDropped, madeAs, rowNow } from "./add_line";
import { keptMsg, pasteCellsOf } from "../../shared/core/paste_grid";
import { FIELD_LABEL, type QField, type Question } from "../../shared/core/paper_calc";
import { clientKey } from "../../shared/core/resend";
import { parseRoute } from "../../shared/core/route"; import { currentWs } from "../../shared/core/ws";
import { cellQueue, type Held, mySaves, sayHeld, syncGuard } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { keptAny, keptDetail, keptTexts, noRow, toBadCell } from "../../shared/ui/kept_text";
import { saveState } from "../../shared/ui/save_state";
import { ask, clearToast, errMsg, every, loopAlive, toast } from "../../shared/ui/ui";
import { askCell, asking } from "../../shared/ui/conflict";
import type { App } from "../../shell/app";
import { askOff } from "./offlist"; import { A, keyArgs, keyStr, loadList, loadMarks, myNextVer, type PaperAt, paperName } from "./state";

const onPaperInput = (): boolean => { const r = parseRoute(); return r.menu === "naesin" && (r.parts[0] ?? "qinput") === "qinput"; };
const nowHm = () => new Date().toTimeString().slice(0, 5);
export interface PaperRow { id: number; author: string; comment: string; memo: string; ver: number; updated_at: string; by_name: string }
export interface SheetQ extends Question { id: number; seq?: number; ck?: string }
export type PaperField = "author" | "comment" | "memo";
export type AnyField = QField | PaperField;
const PAPER_KO: Record<PaperField, string> = { author: "총평 작성자", comment: "문항 분석 총평", memo: "비고" };
const fieldLabel = (f: AnyField) => (f in PAPER_KO ? PAPER_KO[f as PaperField] : FIELD_LABEL[f as QField]);
const isPaperField = (f: AnyField): f is PaperField => f === "author" || f === "comment" || f === "memo";

// ck = 새 줄의 보낸 화면 열쇠(서버 anaRowAdd 가 "같은 분·같은 시험지·하루 안"에 같은 열쇠면 앞서 넣은 줄을 돌려줌 — 다시 보내기 막기).
// 무작위여야 한다: 전에는 b1·b2… 를 화면을 열 때마다 1부터 다시 세어, 새로 고침한 뒤 넣은 새 줄이 어제 넣은 줄로 바뀌고 쓴 글이 사라졌다(항목 128)
export const makeBlank = (no = "", base?: Partial<Question>): SheetQ => ({
  id: 0, ck: clientKey(), no, form: base?.form ?? "", source: base?.source ?? "", qtype: base?.qtype ?? "",
  unit: base?.unit ?? "", difficulty: base?.difficulty ?? "", variant: base?.variant ?? "", content: "", note: "",
});
const hasContent = (q: Question): boolean => !!(q.form || q.source || q.qtype || q.unit || q.difficulty || q.variant || q.content || q.note);
export const D = drafts();
/** 서버가 받지 않은 글(문항 내용 · 비고 · 번호 · 총평 · 작성자 — 한도를 넘음) */
export const QK = keptTexts("paper");
const isText = (f: AnyField) => isPaperField(f) || f === "content" || f === "note" || f === "no";
/** 넣지 못한 새 줄의 까닭(글은 줄에 그대로 있음) */
export const rowWhy = new WeakMap<SheetQ, string>();
export const E = {
  key: "", at: null as null | Omit<PaperAt, "id">, loading: false, err: "", paper: null as PaperRow | null, rows: [] as SheetQ[],
  author: "", comment: "", memo: "", ver: 0, layout: "basic", level: "",
  /** 지운 시험의 남은 내용 요약(시험이 없을 때만 — restore.ts 의 [되살리기]) */ backup: null as null | { saved_by: string; n: number; backup_at: string },
  busy: false, pend: 0, saved: "", failed: false, stop: null as null | (() => void),
};
let G = syncGuard();
/** 줄을 바꾸는 저장(row_move.ts)도 같은 장치로 감싼다 */
export const rowSaving = <T,>(app: App, fn: () => Promise<T>): Promise<T> => G.saving(fn, () => void openEditor(app, true));
/** 화면이 연 시험. 고친 그 순간에 부른다(기다린 뒤에는 부르지 않음). onPaper = 그 시험을 아직 보고 있는가 */
export const paperHere = (): PaperAt => ({ ...E.at!, id: E.paper?.id ?? 0 }), onPaper = (at: PaperAt): boolean => E.key === at.key;
/** 칸 열쇠의 앞: 아직 만들지 않은 시험은 고른 값으로(모두 0 이면 새 시험끼리 쓰던 글이 섞인다 — 틀112) */
const pKey = () => E.paper?.id ?? `새 ${E.key}`;
export const cKey = (qid: number | 0, f: AnyField) => `${pKey()}:${qid}:${f}`;
interface CellRes { row?: SheetQ | null; paper?: PaperRow | null; ver?: number; prev_ver?: number; conflict?: boolean; deleted?: boolean; removed?: boolean }
class Conflict extends ApiError { constructor(public res: CellRes) { super("그사이 다른 분이 이 칸을 바꿔 저장하지 않았습니다.", "cell_conflict", 409); } }
interface Q extends Held { app: App; qid: number; field: AnyField; before: string }

const put = async (q: Q): Promise<unknown> => {
  const body: Record<string, unknown> = { ws: q.ws, id: q.exam, field: q.field, value: q.raw, from: q.before };
  if (q.qid) body.q_id = q.qid;
  const r = await G.saving(() => api<CellRes>("anaCell", body), () => void openEditor(q.app, true));
  if (r.conflict) throw new Conflict(r);
  D.saved(q.key, q.raw);
  if ((E.paper?.id ?? 0) === q.exam) {
    E.ver = myNextVer(E.ver, r.ver, r.prev_ver);
    if (r.removed && q.qid) {
      const idx = E.rows.findIndex((x) => x.id === q.qid);
      if (idx >= 0) E.rows[idx] = makeBlank(E.rows[idx].no);
      void loadMarks(q.app, true);
      void loadList(q.app, true, false);
      return "";
    }
    if (r.row && q.qid) {
      const idx = E.rows.findIndex((x) => x.id === q.qid);
      if (idx >= 0) E.rows[idx] = { ...E.rows[idx], [q.field]: r.row[q.field as QField] }; // 이 칸만: 한 줄의 두 칸을 잇달아 고쳐 답이 뒤바뀌어 와도 옆 칸이 옛 글로 돌아가지 않게(다른 분이 고친 칸은 판 번호를 보고 새로 받음)
      return String(r.row[q.field as QField] ?? "");
    }
    if (r.paper && isPaperField(q.field)) {
      E.paper = r.paper;
      E[q.field] = r.paper[q.field] ?? "";
      return E[q.field];
    }
  }
  return q.raw;
};
const PQ = cellQueue<Q>({
  what: "문항 입력", put,
  // 남기는 열쇠는 시험 번호로 다시 만든다: 새 시험의 첫 저장은 시험이 생기기 전 열쇠(0:…)로 보낸 것이라 그대로 남기면 칸이 찾지 못한다
  dropped: (q, e) => D.drop(q.key, isText(q.field) && QK.keep({ ...q, key: `${q.exam}:${q.qid}:${q.field}` }, e) ? q.raw : undefined),
  skipped: (q) => D.saved(q.key, q.raw),
  failed: async (q, e) => {
    if (e instanceof Conflict) { if ((E.paper?.id ?? 0) === q.exam) void onConflict(q, e.res); else toast(`${fieldLabel(q.field)}: ${e.message}`, "bad"); return; }
    if (e instanceof ApiError && (e.code === "not_found" || e.status === 404)) await openEditor(q.app, true);
  },
  quiet: (e) => e instanceof Conflict, // 충돌 창이 알린다
  busy: () => G.inflight > 0 || E.pend > 0 || keptAny(),
  cleared: () => { E.failed = false; E.saved = ""; },
});
token.onChange(() => { E.stop?.(); E.stop = null; dropUnsent("로그인이 바뀌어"); });
export const clearPaperQueue = (why: string) => { dropUnsent(why); PQ.clear(why); };
/** 보관 중인 칸 수 · 그 칸인가(시험을 만들지 못해 남은 칸도 — aria-invalid, 빨간 바깥선은 frame.css '틀린 칸') */
export const paperHeld = () => PQ.size, heldInv = (key: string) => (PQ.has(key) || unsent.has(key) || QK.get(key) ? "true" : nothing);

const ROW_FIELDS = ["no", "form", "source", "qtype", "unit", "difficulty", "variant", "content", "note"] as QField[];
/** 넣는 중인 새 줄(같은 줄은 한 번에 하나만 anaRowAdd — 그사이 더 쓴 칸은 끝난 뒤 고침으로 잇는다) */
const adding = new WeakSet<SheetQ>();
/** 한 번이라도 서버에 넣으려 했던 새 줄 — 아직 쓰는 중이라 보내지 않은 줄은 '저장 안 된 새 줄'로 세지 않는다(#168 확인 검수 N6) */
const tried = new WeakSet<SheetQ>();

/** 글을 썼는데 서버에 아직 없는 새 줄(넣으려 했는데 실패했고 지금 넣는 중도 아님) — 응답을 못 받았으면 서버에는 들어갔을 수도 있다 */
const lostRows = (): SheetQ[] => E.rows.filter((x) => !x.id && hasContent(x) && tried.has(x) && !adding.has(x));
/** 시험 만들기(anaEnsure)가 실패해 못 보낸 시험 칸(작성자·총평·비고 — 쓴 글은 D 에 붙잡혀 칸에 남고 [저장 안 됨]으로 다시 보냄). at = 그 글의 시험(다른 시험을 열면 버리고 알림. 이미 옮긴 뒤에 실패한 글은 남겨 제 시험으로 다시 보낸다) */
interface Unsent { f: PaperField; v: string; from: string; at: PaperAt; st: { tok: string; ws: string } }
const unsent = new Map<string, Unsent>();
function dropUnsent(why: string, keep = ""): void {
  const out = [...unsent].filter(([, x]) => x.at.key !== keep);
  if (!out.length) return;
  toast(`${why} 저장하지 못한 ${out.map(([, x]) => fieldLabel(x.f)).join(" · ")} 글을 버렸습니다.`, "bad");
  for (const [k] of out) { D.drop(k); unsent.delete(k); }
}

function syncStatus(): void {
  const lost = lostRows().length;
  if (unsent.size && !PQ.size) {
    E.failed = true; E.saved = `저장 못 한 시험 칸 ${unsent.size}개 · 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요(이 탭을 닫거나 새로 고치면 사라집니다)`;
  } else if (PQ.size) {
    E.failed = true;
    E.saved = PQ.stuck
      ? `저장 못 한 칸 ${PQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요`
      : `저장 실패 ${PQ.size}칸 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`;
  } else if (lost) {
    // 다른 칸이 저장돼도 '자동 저장됨'으로 덮지 않는다(검수 지적 3). [저장 안 됨]을 누르면 같은 열쇠로 다시 보낸다(서버에 이미 있으면 그 줄을 받아 잇는다)
    E.failed = true;
    E.saved = `저장 안 된 새 줄 ${lost}개 · 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요(이 탭을 닫거나 새로 고치면 사라집니다)`;
  } else if (E.failed) {
    if (PQ.last === "ok") { E.failed = false; E.saved = `자동 저장됨 ${nowHm()}`; }
    else E.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
export async function retryPaperNow(app: App): Promise<void> {
  for (const [k, x] of [...unsent]) { unsent.delete(k); await sendField(app, k, x); }
  await PQ.retryNow();
  for (const x of lostRows()) await commitBlank(app, E.rows.indexOf(x));
  syncStatus(); app.redraw();
}
export function paperSave(app: App) {
  const again = PQ.size || lostRows().length || unsent.size, kept = E.pend || again ? [] : QK.list(`${pKey()}:`);
  if (kept.length) return saveState("failed", { detail: keptDetail(kept), retry: toBadCell });
  return saveState(E.pend ? "saving" : E.failed || PQ.size ? "failed" : E.saved ? "saved" : "", { detail: E.saved, retry: again ? () => void retryPaperNow(app) : undefined });
}

async function onConflict(q: Q, r: CellRes): Promise<void> {
  if (r.deleted) {
    toast("다른 분이 이 줄을 삭제하거나 고쳐 최신 내용을 다시 불러옵니다.", "bad");
    await openEditor(q.app, true);
    return;
  }
  let theirs = "";
  if (r.row && q.qid) {
    const idx = E.rows.findIndex((x) => x.id === q.qid);
    if (idx >= 0) E.rows[idx] = { ...E.rows[idx], ...r.row };
    theirs = String(r.row[q.field as QField] ?? "");
  } else if (r.paper && isPaperField(q.field)) {
    E.paper = r.paper; E[q.field] = r.paper[q.field] ?? ""; theirs = E[q.field];
  }
  q.app.redraw(); // 충돌 답의 판은 받지 않는다(내가 쓰지 않은 판 — 30초 확인이 새로 받음)
  clearToast("다른 분이 고친 내용을", true); // 창이 같은 일을 묻는다
  const a = await askCell({ what: q.label.replace(/^(\d+) /, "$1번 "), theirs, mine: q.raw, testid: "cell-conflict" }).finally(() => q.app.redraw()); // 머리의 저장 표시
  if (a && (E.paper?.id ?? 0) === q.exam) {
    if (q.qid) await saveQCell(q.app, q.qid, q.field as QField, q.raw);
    else await savePaperField(q.app, q.field as PaperField, q.raw);
  }
}

export function applySheetRes(r: { layout?: string; level?: string; paper: PaperRow | null; questions: SheetQ[]; ver: number }): void {
  if (r.layout) E.layout = r.layout;
  if (r.level) E.level = r.level;
  E.paper = r.paper;
  E.ver = r.ver;
  const keepBlank = E.rows.filter((x) => !x.id && hasContent(x));
  const saved = r.questions.map((q) => {
    const copy: SheetQ = { ...q };
    for (const f of ["no", "form", "source", "qtype", "unit", "difficulty", "variant", "content", "note"] as QField[]) {
      const k = cKey(q.id, f);
      if (PQ.has(k) || PQ.current(k)) copy[f] = PQ.current(k)!.raw;
    }
    return copy;
  });
  E.rows = [...saved, ...keepBlank];
  if (!E.rows.length) for (let i = 0; i < 5; i++) E.rows.push(makeBlank(String(i + 1)));
  for (const f of ["author", "comment", "memo"] as PaperField[]) {
    const k = cKey(0, f);
    E[f] = PQ.has(k) || PQ.current(k) ? PQ.current(k)!.raw : (r.paper?.[f] ?? "");
  }
}

export async function openEditor(app: App, keep = false): Promise<void> {
  const key = keyStr();
  if (!key) return;
  const t = G.begin();
  if (!keep || E.key !== key) {
    if (E.key !== key) dropUnsent("다른 시험으로 옮겨", key);
    E.stop?.(); E.stop = null;
    Object.assign(E, { key, at: { key, ws: A.ws, args: keyArgs(), name: paperName() }, loading: true, err: "", paper: null, rows: [], author: "", comment: "", memo: "", ver: 0, saved: "", failed: false, backup: null });
    app.redraw();
  }
  try {
    const r = await api<{ layout: string; level: string; paper: PaperRow | null; questions: SheetQ[]; ver: number; backup?: typeof E.backup }>("anaSheet", keyArgs());
    if (E.key !== key) return;
    const f = t.fresh(keep && !E.loading);
    if (f === "stale") return;
    if (f === "later") { void openEditor(app, true); return; }
    applySheetRes(r);
    E.backup = r.paper ? null : r.backup ?? null;
    E.loading = false; E.err = "";
    watchStamp(app, key);
  } catch (e) {
    if (E.key !== key) return;
    if (!keep) { E.loading = false; E.err = errMsg(e); }
    else toast(errMsg(e), "bad");
  }
  app.redraw();
}
export const ensureStamp = (app: App) => { if (E.key && E.key === keyStr() && !E.loading && !loopAlive(E.stop)) watchStamp(app, E.key); };

function watchStamp(app: App, key: string): void {
  E.stop?.();
  E.stop = every(30000, async () => {
    if (E.key !== key || keyStr() !== key || !onPaperInput()) return false;
    if (E.busy || E.pend || document.hidden || asking()) return true;
    const r = await api<{ exists: boolean; id?: number; ver: number }>("anaStamp", keyArgs());
    if (E.key !== key) return false;
    if (r.ver === E.ver && (r.id ?? 0) === (E.paper?.id ?? 0)) return true;
    await openEditor(app, true);
    if (!asking()) toast("다른 분이 고친 내용을 반영했습니다.");
    return true;
  });
}

const PFS = ["author", "comment", "memo"] as const, ENSURING = new Map<string, Promise<{ id: number; ver: number; created?: boolean }>>();
/** 이 시험(at)의 번호. 아직 없으면 만든다. 만드는 사이 다른 시험으로 옮겼으면 화면에는 넣지 않는다 — 넣으면 옮긴 시험의 글이 이 번호로 저장된다(틀112) */
export async function ensurePaper(app: App, at: PaperAt): Promise<number> {
  const id = at.id || (onPaper(at) ? E.paper?.id : 0);
  if (id) return id;
  const mk = `${at.ws}|${at.key}`, old = PFS.map((f) => cKey(0, f)), p = ENSURING.get(mk) ?? api<{ id: number; ver: number; created?: boolean }>("anaEnsure", { ws: at.ws, ...at.args }).finally(() => ENSURING.delete(mk));
  ENSURING.set(mk, p); // 만들기는 하나로: 잇달아 고친 글이 친 차례대로 나간다
  const r = await p, here = onPaper(at);
  if (here && !E.paper) E.paper = { id: r.id, author: E.author, comment: E.comment, memo: E.memo, ver: r.ver, updated_at: new Date().toISOString(), by_name: app.me.user.name || app.me.user.email }; if (here) PFS.forEach((f, i) => D.move(old[i], cKey(0, f))); // 칸 열쇠가 시험 번호로 바뀐다: 쓰던 글이 빈칸이 되지 않게
  if (here && r.created) E.ver = r.ver; // 그사이 다른 분이 만든 시험이면 그분 문항을 아직 모름 — 판을 받지 않아 30초 확인이 새로 받는다
  void loadMarks(app, true);
  void loadList(app, true, false);
  return r.id;
}

/** 저장된 문항 칸 하나 자동 저장 */
//   before = 서버에 있는 값(새 줄을 넣은 뒤 이어 보낼 때: 화면은 쓴 글을 그대로 보이고 서버 값에서 고침으로 보냄)
export async function saveQCell(app: App, qid: number, f: QField, raw: string, before?: string): Promise<void> {
  const row = E.rows.find((x) => x.id === qid);
  if (!row || !E.paper?.id) return;
  const k = cKey(qid, f), v = raw.trim(), kept = QK.take(k);
  if (before === undefined && PQ.skip(k, v === (row[f] ?? ""), (raw) => raw === v, D)) { app.redraw(); return; }
  const q: Q = { key: k, app, qid, field: f, label: `${row.no || "문항"} ${fieldLabel(f)}`, raw: v, before: PQ.current(k)?.before ?? before ?? kept?.before as string | undefined ?? D.from(k) ?? String(row[f] ?? ""), ...PQ.stamp(), exam: E.paper.id, fails: 0 };
  if (!PQ.has(k)) D.sending(k);
  E.pend++; app.redraw();
  try {
    const s = await PQ.send(q);
    if (s === "ok") { E.saved = `자동 저장됨 ${nowHm()}`; E.failed = false; void loadList(app, true, false); }
    if (s === "offline") { sayHeld(); PQ.arm(() => { syncStatus(); app.redraw(); }); }
  } finally { E.pend--; syncStatus(); app.redraw(); }
}

/** 시험 칸(작성자·총평·비고) 자동 저장 */
export async function savePaperField(app: App, f: PaperField, raw: string): Promise<void> {
  const v = raw.trim(), cur = E.paper?.[f] ?? "", k = cKey(0, f), from = QK.take(k)?.before as string | undefined ?? D.from(k) ?? cur; // from = 쓰기 시작할 때 보이던 글
  if (!unsent.has(k) && PQ.skip(k, v === cur, (raw) => raw === v, D, MAKING.get(k))) { app.redraw(); return; }
  // 다시 그리기 전에 쓴 글을 '보내는 중'으로 붙잡는다(시험 만들기 anaEnsure 보다도 먼저) — 전에는 붙잡기 전에 그려 커서가 떠난 칸이
  //   빈 값으로 돌아갔고(잠깐 깜빡임), 새 시험 만들기가 실패하면 쓴 총평이 그대로 사라졌다(총괄 12-23 ④)
  const again = unsent.delete(k); // 앞서 실패해 이미 붙잡혀 있음
  if (!PQ.has(k) && !again) D.sending(k);
  await sendField(app, k, { f, v, from, at: paperHere(), st: PQ.stamp() });
}
/** 시험 칸 하나를 제 시험(u.at)으로 보낸다. 시험이 없으면 먼저 만든다. MAKING = 만드는 중이라 아직 줄에 서지 못한 글(칸 → 가장 새 글) */
const MAKING = new Map<string, string>();
async function sendField(app: App, k0: string, u: Unsent): Promise<void> {
  const { f, at } = u; let k = k0;
  E.pend++; MAKING.set(k, u.v); app.redraw();
  let sent = false;
  try {
    const id = await ensurePaper(app, at).finally(() => MAKING.delete(k0));
    k = `${id}:0:${f}`; D.move(k0, k); // 번호를 받은 뒤의 열쇠로: 앞 열쇠로 보내면 그 칸이 보내는 중인 줄 모른다
    const q: Q = { key: k, app, qid: 0, field: f, label: fieldLabel(f), raw: u.v, before: PQ.current(k)?.before ?? u.from, ...u.st, exam: id, fails: 0 };
    sent = true;
    const s = u.st.ws === currentWs() ? await PQ.send(q) : (await put(q), "ok"); // 시험을 만드는 사이 작업공간을 옮겼으면 보관 줄에 세우지 않고 쓴 작업공간으로 바로 보낸다
    if (s === "ok") { if (onPaper(at)) { E.saved = `자동 저장됨 ${nowHm()}`; E.failed = false; } void loadMarks(app, true); void loadList(app, true, false); }
    if (s === "offline") { sayHeld(); PQ.arm(() => { syncStatus(); app.redraw(); }); }
  } catch (e) {
    const here = onPaper(at), who = here ? "" : `[${at.name}] `;
    if (!sent) { unsent.set(k, u); toast(`${who}${fieldLabel(f)} 칸을 저장하지 못했습니다(${errMsg(e)}). 쓴 글은 ${here ? "칸에 남겨 두었습니다" : "버리지 않았습니다"}. 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요.`, "bad"); }
    else toast(`${who}${errMsg(e)}`, "bad");
    E.failed = true;
  } finally { E.pend--; syncStatus(); app.redraw(); }
}

/** 화면에만 있는 빈 줄에 값이 들어왔을 때 서버에 줄 추가(anaRowAdd).
 *  서버는 같은 열쇠(ck)로 앞서 넣은 줄이 있으면 새로 넣지 않고 그 줄을 돌려준다(exists — 응답을 못 받은 뒤 다시 보냄).
 *  돌려받은 줄과 이 줄의 지금 글이 다른 칸(넣는 사이 더 쓴 칸·exists 로 빠진 칸)은 쓴 글을 그대로 보이고 고침(anaCell)으로 이어 보낸다.
 *  그 칸들이 저장되기 전에는 '자동 저장됨'을 띄우지 않는다(검수 지적 3) */
export function commitBlank(app: App, idx: number): Promise<void> {
  const row = E.rows[idx];
  if (!row || row.id || !hasContent(row) || adding.has(row)) return Promise.resolve();
  adding.add(row); tried.add(row);
  E.pend++; app.redraw();
  const above = E.rows.slice(0, idx), at = { ...paperHere(), tok: token.get() }, paper = ensurePaper(app, at); // 차례를 기다리는 사이 다른 시험으로 옮겨도 이 시험에 넣는다
  paper.catch(() => {});
  return inLine(() => addRow(app, row, above, paper, at)); // 하나씩 차례로(add_line.ts)
}
async function addRow(app: App, row: SheetQ, above: SheetQ[], paper: Promise<number>, at: PaperAt & { tok: string }): Promise<void> {
  try {
    const id = await paper; if (isDropped(row)) return;
    if (at.tok !== token.get()) throw new Error("로그인이 바뀌어 새 줄을 저장하지 못했습니다.");
    const values: Record<string, string> = {};
    for (const f of ROW_FIELDS) values[f] = String(row[f] ?? "").trim();
    const r = await G.saving(() => api<{ row: SheetQ; order: number[]; ver: number; prev_ver?: number; exists?: boolean }>("anaRowAdd", { ws: at.ws, id, values, after_id: afterOf(row, E.rows, above), client_key: row.ck }), () => void openEditor(app, true));
    if (onPaper(at)) E.ver = myNextVer(E.ver, r.ver, r.prev_ver);
    madeAs(row, r.row.id); rowWhy.delete(row);
    const pos = E.rows.indexOf(row);
    // 이 줄의 '지금' 글(넣는 사이 더 쓴 칸 포함)과 서버 줄이 다른 칸
    const rest = ROW_FIELDS.filter((f) => String(row[f] ?? "").trim() !== String(r.row[f] ?? ""));
    if (pos >= 0) E.rows[pos] = { ...r.row, ...Object.fromEntries(rest.map((f) => [f, String(row[f] ?? "").trim()])) };
    // 아직 치는 중인 칸은 친 글 그대로 둔다(앞뒤 빈칸을 자른 글로 바꾸면 방금 친 띄어쓰기가 지워진다)
    const a = document.activeElement as HTMLInputElement | null, af = a?.dataset.gr === String(pos) ? a.dataset.f as QField | undefined : undefined;
    if (a && af && ROW_FIELDS.includes(af)) D.hold(cKey(r.row.id, af), String(row[af] ?? ""), a);
    if (!rest.length) { E.saved = `자동 저장됨 ${nowHm()}`; E.failed = false; }
    void loadMarks(app, true); void loadList(app, true, false);
    if (pos >= 0) for (const f of rest) void saveQCell(app, r.row.id, f, String(row[f] ?? ""), String(r.row[f] ?? ""));
  } catch (e) { rowWhy.set(row, noRow(errMsg(e))); const here = onPaper(at); toast(here ? errMsg(e) : `[${at.name}] 새 줄을 저장하지 못했습니다(${errMsg(e)}). 그 시험을 열어 다시 넣어 주세요: ${ROW_FIELDS.map((f) => row[f]).filter(Boolean).join(" · ")}`, "bad", { keep: !here }); if (here) E.failed = true; } finally { adding.delete(row); E.pend--; syncStatus(); app.redraw(); }
}

export function addBlankRows(n: number): void {
  const last = E.rows[E.rows.length - 1];
  const m = last?.no ? /^(\D*)(\d+)$/.exec(last.no.trim()) : null;
  for (let i = 0; i < n; i++) {
    const no = m ? `${m[1]}${Number(m[2]) + i + 1}` : String(E.rows.length + 1);
    E.rows.push(makeBlank(no, last ? { form: last.form, source: last.source, qtype: last.qtype, unit: last.unit, difficulty: last.difficulty, variant: last.variant } : undefined));
  }
}

/** 줄 삭제: 화면이 본 칸 값을 같이 보내, 그사이 다른 분이 고친 줄이면 서버가 지우지 않는다 → 지금 글을 보이고 다시 묻는다(again) */
export async function deleteRow(app: App, idx: number, again = false): Promise<void> {
  const row0 = E.rows[idx], at = paperHere();
  if (!row0 || E.busy) return;
  await mySaves(() => E.pend); if (!onPaper(at)) return; // 방금 쓴 칸 · 넣는 중인 새 줄이 끝난 뒤의 줄로 묻고 지운다(옛 글을 보내면 혼자인데 '다른 분이 고쳤습니다'가 된다 — 틀89)
  const row = rowNow(row0, E.rows); if (!row || E.busy) return;
  idx = E.rows.indexOf(row);
  if (!row.id) { dropNew(row); E.rows.splice(idx, 1); app.redraw(); return; }
  if (!(await ask("줄 삭제", `${again ? "그사이 다른 분이 이 줄을 고쳤습니다. 지금 내용을 확인해 주세요. " : ""}${idx + 1}번째 줄(번호 ${row.no || "-"})을 삭제할까요? 삭제한 줄은 [바뀐 내역]에서 되살릴 수 있습니다.`, "삭제")) || !onPaper(at)) return; // 묻는 사이 다른 시험으로 옮김
  let clash = -1; const pid = E.paper!.id; E.pend++; app.redraw();
  try {
    const r = await G.saving(() => api<CellRes>("anaRowDelete", { ws: at.ws, id: pid, q_id: row.id, from: Object.fromEntries(ROW_FIELDS.map((f) => [f, String(row[f] ?? "")])) }), () => void openEditor(app, true));
    if (!onPaper(at)) return void loadList(app, true, false);
    if (r.conflict && r.row) { clash = E.rows.findIndex((x) => x.id === row.id); if (clash >= 0) E.rows[clash] = { ...E.rows[clash], ...r.row }; return; }
    E.ver = myNextVer(E.ver, r.ver, r.prev_ver); QK.forget(`${pid}:${row.id}:`);
    E.rows = E.rows.filter((x) => x.id !== row.id);
    E.saved = `자동 저장됨 ${nowHm()}`;
    void loadMarks(app, true); void loadList(app, true, false);
    toast("삭제했습니다. [바뀐 내역]에서 되살릴 수 있습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { E.pend--; app.redraw(); if (clash >= 0) void deleteRow(app, clash, true); }
}

export async function pasteCells(app: App, e: ClipboardEvent, r0: number, cols: QField[], c0: number): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? ""), pid = E.paper?.id;
  if (!lines) return; else e.preventDefault();
  if (!pid) { toast("먼저 저장된 줄이 있어야 여러 칸을 붙여넣을 수 있습니다.", "bad"); return; }
  await mySaves(() => E.pend); if (E.paper?.id !== pid) return; // 기다리는 사이 다른 시험으로 옮김
  const cells: { q_id: number; field: QField; value: string; from: string }[] = [];
  let skipped = 0, kept = 0; // kept = 붙여넣은 글이 빈칸인데 값이 있는 칸(있던 값 그대로 — 지우지 않음, 총괄 12-27)
  lines.forEach((vals, i) => vals.forEach((v, j) => {
    const r = E.rows[r0 + i], f = cols[c0 + j];
    if (!r || !r.id || !f) { skipped++; return; }
    if (v.trim() === "" && String(r[f] ?? "") !== "") { kept++; return; }
    cells.push({ q_id: r.id, field: f, value: v.trim(), from: String(r[f] ?? "") });
  }));
  if (!cells.length) { if (kept) toast(keptMsg(kept)); return; } else if (cells.length > 2000) { toast(`한 번에 붙여넣을 수 있는 칸은 2,000칸까지입니다(이번 ${cells.length}칸).`, "bad"); return; }
  if (!(await askOff(E.layout, E.level, cells.map((c) => ({ ...c, row: E.rows.findIndex((r) => r.id === c.q_id) })))) || E.paper?.id !== pid) return;
  E.pend++; app.redraw();
  try {
    const r = await G.saving(() => api<{ paper: PaperRow | null; questions: SheetQ[]; ver: number; changed: number }>("anaCells", { id: pid, cells, why: "paste" }), () => void openEditor(app, true));
    if (E.paper?.id === pid) { applySheetRes(r); E.saved = `자동 저장됨 ${nowHm()}`; E.failed = false; } // 답을 기다리는 사이 옮겼으면 옮긴 시험의 표를 덮지 않는다(틀112)
    toast(`${cells.length}칸을 붙여넣어 저장했습니다(바뀐 칸 ${r.changed}).`, "ok");
    if (skipped) toast(`표 밖으로 넘친 ${skipped}칸(빈 줄 포함)은 넣지 않았습니다.`, "", { keep: true }); // 빠진 칸 수는 [닫기]까지 남김(다음 알림에 접히지 않게)
    if (kept) toast(keptMsg(kept), "", { keep: true });
  } catch (err) {
    toast(errMsg(err), "bad");
    if (err instanceof ApiError && err.code === "cell_conflict") await openEditor(app, true);
  } finally { E.pend--; app.redraw(); }
}
