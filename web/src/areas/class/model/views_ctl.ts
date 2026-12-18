// 실전특강 다시 짜기 — 시간표(간략·상세)·진도 화면의 움직임(짜임 문서 2·9절). 그리기(tt_sheet.ts · plan_sheet.ts)와 떨어져 있다.
//   시간표: 간략(학기 전체 = 기간별 / 한 주) · 상세(반 하나 또는 전체, 달 하나) — 상세의 반 칸 과목·강사를 고치면 sessionCellSave(from).
//   진도: 반끼리 견주기(과목 고름) · 내 반(반 고름) — 칸 글·중요를 고치면 currSave(칸 방식, 그사이 바뀌면 지금 값이 와 두 값 고르기). [+ 주차 추가] = weekSave.
import type { ClassCalls } from "./calls.ts";
import { CellBook, outcome, type Req, sameVal } from "./cells.ts";
import { latest } from "./pick.ts";
import type { PlanGrid, TimetableBrief, TimetableDetail } from "./types.ts";
import { monthFor, months, planBody, planEntries, planTextOk } from "./views.ts";

type Deps = { calls: ClassCalls; redraw: () => void; today: () => string; clock: () => string };
const msgOf = (e: unknown) => (e as { message?: string })?.message ?? String(e);

// ── 시간표
export type TtView = "brief" | "detail";
export type TtField = "subject_id" | "staff_id";
export const ttKey = (sessionId: number, classId: number, f: TtField) => `${sessionId}|${classId}|${f}`;

export function ttCtl(d: Deps) {
  const st = {
    termId: 0, view: "brief" as TtView, weekId: 0, classId: 0, month: "",
    brief: null as TimetableBrief | null, detail: null as TimetableDetail | null, loading: false, err: "", note: "",
    sending: 0, saved: "" as "" | "saved" | "failed", savedAt: "", cells: new CellBook<number | string | null>(null),
  };
  const L = latest();
  async function load(): Promise<void> {
    const g = L.start();
    st.loading = true; st.err = ""; d.redraw();
    try {
      if (st.view === "brief") {
        const b = await d.calls.timetableBrief({ term_id: st.termId, ...(st.weekId ? { week_id: st.weekId } : {}) });
        if (!g.still()) return;
        st.brief = b;
      } else {
        // 달은 처음 한 번 전체를 받아 목록을 만든 뒤 오늘이 든 달로
        const x = await d.calls.timetableDetail({ term_id: st.termId, ...(st.classId ? { class_id: st.classId } : {}) });
        if (!g.still()) return;
        const ms = months(x);
        if (!st.month || !ms.includes(st.month)) st.month = monthFor(ms, d.today()) ?? "";
        st.detail = x;
        st.cells = new CellBook<number | string | null>(null);
        st.cells.load(x.rows.flatMap((r) => r.cells.flatMap((c) => [[ttKey(r.session_id, c.class_id, "subject_id"), c.subject_id, r.ver], [ttKey(r.session_id, c.class_id, "staff_id"), c.staff_id, r.ver]] as [string, number | string | null, number][])));
      }
    } catch (e) { if (!g.still()) return; st.err = msgOf(e); }
    st.loading = false; d.redraw();
  }
  async function send(q: Req<number | string | null>): Promise<void> {
    const [sid, cid, f] = q.key.split("|");
    st.sending++; d.redraw();
    const out = await outcome(d.calls.sessionCellSave({ term_id: st.termId, session_id: Number(sid), class_id: Number(cid), field: f as TtField, value: q.value, from: q.from }),
      (r) => ((r.cell?.[f as TtField] ?? null) as number | string | null));
    const next = st.cells.settle(q, out);
    st.sending--;
    st.saved = out.kind === "ok" ? "saved" : "failed";
    if (out.kind === "ok") st.savedAt = d.clock();
    if (out.kind === "conflict") st.note = "그사이 다른 분이 이 칸을 바꿨습니다. 두 값 가운데 고르세요.";
    else if (out.kind === "fail") st.note = out.msg;
    d.redraw();
    if (next) await send(next);
  }
  return {
    st, reload: load,
    open: (termId: number) => { st.termId = termId; st.brief = null; st.detail = null; return load(); },
    setView: (v: TtView) => { st.view = v; return load(); },
    /** 간략: 0 = 학기 전체(기간별) */
    setWeek: (weekId: number) => { st.weekId = weekId; return load(); },
    /** 상세: 0 = 모든 반 */
    setClass: (classId: number) => { st.classId = classId; return load(); },
    setMonth: (m: string) => { st.month = m; d.redraw(); },
    /** 상세에서 보일 줄(고른 달) */
    rows: () => st.detail?.rows.filter((r) => r.on_date.startsWith(st.month)) ?? [],
    edit: (key: string, value: number | string | null) => { const q = st.cells.edit(key, value); d.redraw(); return q ? send(q) : Promise.resolve(); },
    resolve: (key: string, keep: "mine" | "theirs") => { const q = st.cells.resolve(key, keep); d.redraw(); return q ? send(q) : Promise.resolve(); },
  };
}
export type TtCtl = ReturnType<typeof ttCtl>;

// ── 진도
export type PlanView = "compare" | "class";
export function planCtl(d: Deps) {
  const st = {
    termId: 0, view: "compare" as PlanView, subjectId: 0, classId: 0, grid: null as PlanGrid | null, loading: false, err: "", note: "",
    sending: 0, saved: "" as "" | "saved" | "failed", savedAt: "", bad: new Map<string, string>(),
    text: new CellBook<string>(""), imp: new CellBook<boolean>(false),
  };
  const L = latest();
  const undos: (CellBook<string> | CellBook<boolean>)[] = [];
  async function load(): Promise<void> {
    const g = L.start();
    st.loading = true; st.err = ""; d.redraw();
    try {
      const x = st.view === "compare" ? await d.calls.planCompare({ term_id: st.termId, subject_id: st.subjectId }) : await d.calls.planClass({ term_id: st.termId, class_id: st.classId });
      if (!g.still()) return;
      st.grid = x;
      const e = planEntries(x, { class_id: st.classId, subject_id: st.subjectId });
      st.text.load(e.text); st.imp.load(e.imp);
    } catch (e) { if (!g.still()) return; st.err = msgOf(e); }
    st.loading = false; d.redraw();
  }
  const fresh = () => { st.text = new CellBook<string>(""); st.imp = new CellBook<boolean>(false); undos.length = 0; st.bad.clear(); };
  async function send<V extends string | boolean>(book: CellBook<V>, q: Req<V>): Promise<void> {
    st.sending++; d.redraw();
    const out = await outcome(d.calls.currSave(planBody(q)), (r) => r.value as V);
    const next = book.settle(q, out);
    if (out.kind === "ok" && !q.undo && !sameVal(q.from, out.value)) undos.push(book as CellBook<string> | CellBook<boolean>);
    st.sending--;
    st.saved = out.kind === "ok" ? "saved" : "failed";
    if (out.kind === "ok") st.savedAt = d.clock();
    if (out.kind === "conflict") st.note = "그사이 다른 분이 이 칸을 바꿨습니다. 두 값 가운데 고르세요.";
    else if (out.kind === "fail") st.note = out.msg;
    d.redraw();
    if (next) await send(book, next);
  }
  return {
    st, reload: load,
    get canUndo() { return undos.length > 0; },
    open: (termId: number, subjectId: number, classId: number) => { st.termId = termId; st.subjectId = subjectId; st.classId = classId; fresh(); return load(); },
    setView: (v: PlanView) => { st.view = v; fresh(); return load(); },
    setSubject: (id: number) => { st.subjectId = id; fresh(); return load(); },
    setClass: (id: number) => { st.classId = id; fresh(); return load(); },
    editText: (key: string, v: string) => {
      const bad = planTextOk(v);
      if (bad) { st.bad.set(key, bad); d.redraw(); return Promise.resolve(); }
      st.bad.delete(key);
      const q = st.text.edit(key, v); d.redraw(); return q ? send(st.text, q) : Promise.resolve();
    },
    editImp: (key: string, v: boolean) => { const q = st.imp.edit(key, v); d.redraw(); return q ? send(st.imp, q) : Promise.resolve(); },
    resolveText: (key: string, keep: "mine" | "theirs") => { const q = st.text.resolve(key, keep); d.redraw(); return q ? send(st.text, q) : Promise.resolve(); },
    undo: (): Promise<void> => {
      const b = undos.pop();
      if (!b) { st.note = "되돌릴 저장이 없습니다."; d.redraw(); return Promise.resolve(); }
      const q = b.undo();
      if (!q) { st.note = b.why; d.redraw(); return Promise.resolve(); }
      return b === st.text ? send(st.text, q as Req<string>) : send(st.imp, q as Req<boolean>);
    },
    /** [+ 주차 추가] — 이름을 비우면 'n주차' */
    addWeek: async (label = ""): Promise<void> => {
      try { await d.calls.weekAdd({ term_id: st.termId, ...(label ? { label } : {}) }); } catch (e) { st.note = msgOf(e); d.redraw(); return; }
      await load();
    },
  };
}
export type PlanCtl = ReturnType<typeof planCtl>;
