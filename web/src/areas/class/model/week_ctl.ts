// 실전특강 다시 짜기 — 주간 기록 화면의 움직임(짜임 문서 1절): 고르기 → 받기 → 칸 저장·충돌·되돌리기. 그리기(week/sheet.ts)와 떨어져 있다.
//   서버 부르기·다시 그리기·시각은 받아 쓴다(deps) — tests/server/class_model_test.ts 가 가짜로 돌린다. DOM·알림 창은 쓰지 않는다(알릴 말은 st.note).
//   받기 차례: 입력 현황(주차·내 칸) → 고른 것 바로잡기 → 지금 보기(이번 주 · 항목별 · 입력 현황). 고른 것을 바꾸면 앞 응답은 버린다(latest).
import { type ClassCalls } from "./calls.ts";
import { CellBook, outcome, type Req, sameVal } from "./cells.ts";
import { fixPick, latest, type Pick, stepWeek } from "./pick.ts";
import type { ItemGrid, RecField, RecItem, RecValue, ReviewGrid, WeekSheet, WeekStatus } from "./types.ts";
import { itemBody, itemEntries, mineOf, parseRec, parseReview, recordBody, reviewBody, reviewEntries, type ReviewVal, sheetEntries, sheetReviewEntries } from "./weekly.ts";

export type WeekView = "week" | "item" | "status";
export interface WeekDeps {
  calls: ClassCalls; redraw: () => void; today: () => string; clock: () => string;
  /** 고른 것이 바뀔 때(주소 글 바꾸기) */
  onPick?: (p: Pick, view: WeekView) => void;
}
type Meta = { classes: { id: number; active?: boolean }[]; subjects: { id: number; active?: boolean }[] };
const BLANK_REV: ReviewVal = { score: null, state: "응시" };

export function weekCtl(d: WeekDeps) {
  const st = {
    termId: 0, meta: { classes: [], subjects: [] } as Meta, pick: null as Pick | null, view: "week" as WeekView, item: "hw" as RecItem | "review", mineOnly: false,
    status: null as WeekStatus | null, sheet: null as WeekSheet | null, grid: null as ItemGrid | null, rgrid: null as ReviewGrid | null,
    loading: false, err: "", sending: 0, saved: "" as "" | "saved" | "failed", savedAt: "",
    /** 칸마다 값 검사 까닭(보내지 않은 값) */
    bad: new Map<string, string>(),
    /** 화면 알림 한 줄(되돌리기 못 함·충돌 다시 받음 등) — 그린 뒤 화면이 비운다 */
    note: "",
    rec: new CellBook<RecValue>(null), rev: new CellBook<ReviewVal>(BLANK_REV),
  };
  const L = latest();
  const undos: CellBook<RecValue | ReviewVal>[] = []; // 내가 저장한 장부 차례(되돌리기는 마지막 것부터)

  const freshBooks = () => { st.rec = new CellBook<RecValue>(null); st.rev = new CellBook<ReviewVal>(BLANK_REV); st.bad.clear(); undos.length = 0; };

  async function load(keepBooks = false): Promise<void> {
    const p = st.pick, g = L.start();
    if (!p) return;
    if (!keepBooks) freshBooks();
    st.loading = true; st.err = ""; d.redraw();
    try {
      const sel = { term_id: p.termId, class_id: p.classId, subject_id: p.subjectId };
      if (st.view === "week") {
        if (!p.weekId) throw new Error("아직 주차가 없습니다. 시간표에서 주차를 만드세요.");
        const sh = await d.calls.weekSheet({ ...sel, week_id: p.weekId });
        if (!g.still()) return;
        st.sheet = sh; st.rec.load(sheetEntries(sh)); st.rev.load(sheetReviewEntries(sh));
      } else if (st.view === "item" && st.item === "review") {
        const rg = await d.calls.weekReviewGrid(sel);
        if (!g.still()) return;
        st.rgrid = rg; st.rev.load(reviewEntries(rg));
      } else if (st.view === "item") {
        const gr = await d.calls.weekItemGrid({ ...sel, item: st.item as RecItem });
        if (!g.still()) return;
        st.grid = gr; st.rec.load(itemEntries(gr));
      } else {
        const s = await d.calls.weekStatus({ term_id: p.termId });
        if (!g.still()) return;
        st.status = s;
      }
    } catch (e) {
      if (!g.still()) return;
      st.err = e instanceof Error ? e.message : String(e);
    }
    st.loading = false; d.redraw();
  }

  /** 학기를 연다: 입력 현황(주차·내 칸)을 먼저 받고 고른 것을 바로잡은 뒤 지금 보기를 받는다 */
  async function open(termId: number, meta: Meta, hint: Partial<Pick> = {}, view: WeekView = "week"): Promise<void> {
    const g = L.start();
    st.termId = termId; st.meta = meta; st.view = view; st.err = ""; st.loading = true; st.pick = null; st.sheet = null; st.grid = null; st.rgrid = null;
    d.redraw();
    try {
      const s = await d.calls.weekStatus({ term_id: termId });
      if (!g.still()) return;
      st.status = s;
      st.pick = fixPick(hint, { ...meta, weeks: s.weeks, mine: mineOf(s) }, d.today(), termId);
    } catch (e) {
      if (!g.still()) return;
      st.err = e instanceof Error ? e.message : String(e); st.loading = false; d.redraw(); return;
    }
    d.onPick?.(st.pick, st.view);
    await load();
  }

  function repick(ch: Partial<Pick>, view = st.view): Promise<void> {
    if (!st.pick || !st.status) return Promise.resolve();
    st.pick = fixPick({ ...st.pick, ...ch }, { ...st.meta, weeks: st.status.weeks, mine: mineOf(st.status) }, d.today(), st.termId);
    st.view = view;
    d.onPick?.(st.pick, st.view);
    return load();
  }

  // ── 저장
  /** 저장 표시: 이번 저장이 됐고 못 보낸 칸이 없으면 '저장됨 hh:mm', 아니면 '저장 안 됨' */
  const done = (ok: boolean) => {
    st.sending--;
    st.saved = ok && !st.rec.heldKeys().length && !st.rev.heldKeys().length ? "saved" : "failed";
    if (ok) st.savedAt = d.clock();
  };

  async function sendRec(q: Req<RecValue>): Promise<void> {
    const body = st.view === "week" ? (st.sheet ? recordBody(st.sheet, q) : null) : st.grid ? itemBody(st.grid, st.pick!.classId, q) : null;
    if (!body) return;
    const book = st.rec;
    st.sending++; d.redraw();
    const out = await outcome(d.calls.recordSave(body), (r) => r.value);
    const next = book.settle(q, out);
    if (out.kind === "ok" && !q.undo && !sameVal(q.from, out.value)) undos.push(book as CellBook<RecValue | ReviewVal>);
    done(out.kind === "ok");
    if (out.kind === "conflict") { st.note = "그사이 다른 분이 이 칸을 바꿨습니다. 지금 값을 다시 받았습니다 — 확인하고 다시 넣어 주세요."; await load(true); }
    else if (out.kind === "fail") st.note = out.offline ? "저장하지 못했습니다(연결 끊김). 쓴 값은 남겨 두었습니다 — 저장 안 됨을 눌러 다시 보내세요." : out.msg;
    d.redraw();
    if (next) await sendRec(next);
  }
  async function sendRev(q: Req<ReviewVal>): Promise<void> {
    const p = st.pick!;
    const sel = { term_id: p.termId, subject_id: p.subjectId, class_id: p.classId, ...(st.view === "week" && st.sheet?.cell ? { session_id: st.sheet.cell.session_id } : {}) };
    const book = st.rev;
    st.sending++; d.redraw();
    const out = await outcome(d.calls.reviewSave(reviewBody(sel, q)), (r) => ({ score: r.score, state: r.state }));
    const next = book.settle(q, out);
    if (out.kind === "ok" && !q.undo && !sameVal(q.from, out.value)) undos.push(book as CellBook<RecValue | ReviewVal>);
    done(out.kind === "ok");
    if (out.kind === "conflict") st.note = "그사이 다른 분이 이 복습 칸을 바꿨습니다. 두 값 가운데 고르세요.";
    else if (out.kind === "fail") st.note = out.msg;
    d.redraw();
    if (next) await sendRev(next);
  }

  /** 주간 기록 칸 하나(이번 주: 열쇠 '학생|항목', 항목별: '학생|수업') */
  function editRec(key: string, raw: string | boolean | null): Promise<void> {
    const f = (st.view === "week" ? key.slice(key.lastIndexOf("|") + 1) : st.item) as RecField;
    const v = parseRec(f, raw);
    if ("msg" in v) { st.bad.set(key, v.msg); d.redraw(); return Promise.resolve(); }
    st.bad.delete(key);
    const q = st.rec.edit(key, v.value);
    d.redraw();
    return q ? sendRec(q) : Promise.resolve();
  }
  /** 복습 칸 하나(열쇠 '학생|차수') */
  function editReview(key: string, raw: string): Promise<void> {
    const v = parseReview(raw);
    if ("msg" in v) { st.bad.set(key, v.msg); d.redraw(); return Promise.resolve(); }
    st.bad.delete(key);
    const q = st.rev.edit(key, v.value);
    d.redraw();
    return q ? sendRev(q) : Promise.resolve();
  }
  /** 복습 충돌 고르기(주간 기록 칸 충돌은 다시 받아 풀림) */
  function resolveReview(key: string, keep: "mine" | "theirs"): Promise<void> {
    const q = st.rev.resolve(key, keep);
    d.redraw();
    return q ? sendRev(q) : Promise.resolve();
  }
  /** 마지막 저장 되돌리기 */
  function undo(): Promise<void> {
    const b = undos.pop();
    if (!b) { st.note = "되돌릴 저장이 없습니다."; d.redraw(); return Promise.resolve(); }
    const q = b.undo();
    if (!q) { st.note = b.why; d.redraw(); return Promise.resolve(); }
    d.redraw();
    return b === (st.rec as unknown) ? sendRec(q as Req<RecValue>) : sendRev(q as Req<ReviewVal>);
  }
  /** 못 보낸 칸 모두 다시 보내기 */
  async function retryAll(): Promise<void> {
    for (const k of st.rec.heldKeys()) { const q = st.rec.retry(k); if (q) await sendRec(q); }
    for (const k of st.rev.heldKeys()) { const q = st.rev.retry(k); if (q) await sendRev(q); }
  }

  return {
    st, open, reload: () => load(true), undo, editRec, editReview, resolveReview, retryAll,
    get canUndo() { return undos.length > 0; },
    setClass: (classId: number) => repick({ classId }),
    setSubject: (subjectId: number) => repick({ subjectId }),
    /** 입력 현황 칸을 누름: 그 반·과목·주의 이번 주 보기로 */
    openCell: (classId: number, subjectId: number, weekId: number) => repick({ classId, subjectId, weekId }, "week"),
    setWeek: (weekId: number) => repick({ weekId }),
    step: (dir: -1 | 1) => { const w = st.pick && st.status ? stepWeek(st.status.weeks, st.pick.weekId, dir) : null; return w ? repick({ weekId: w }) : Promise.resolve(); },
    setView: (view: WeekView) => repick({}, view),
    setItem: (item: RecItem | "review") => { st.item = item; return repick({}, "item"); },
    setMine: (on: boolean) => { st.mineOnly = on; d.redraw(); },
  };
}
export type WeekCtl = ReturnType<typeof weekCtl>;
