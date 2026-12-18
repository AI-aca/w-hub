// 실전특강 다시 짜기 — 반편성 화면의 움직임(짜임 문서 5·6절): 지금 반(반 칸 · 표로 보기) · 반 옮기기 창 · 휴회/복귀 창 · 반 이력 · 새학기 반 나누기.
//   그리기(board_sheet.ts)와 떨어져 있다. 서버 부르기·다시 그리기·오늘은 받아 쓴다(deps) — tests/server/class_model_test.ts 가 가짜로 돌린다.
//   창 값 검사는 board.ts(서버와 같은 규칙). 검사 글은 [옮기기]를 한 번 누른 뒤부터 보인다(창을 열자마자 빨간 글이 뜨지 않게).
import type { ClassCalls, MoveReq, PauseReq } from "./calls.ts";
import { checkMove, checkPause, type MoveForm, nextCheck, nextStart } from "./board.ts";
import { latest } from "./pick.ts";
import type { BoardNext, BoardNow, BoardRow } from "./types.ts";

export type BoardView = "now" | "table" | "next";
export interface BoardDeps { calls: ClassCalls; redraw: () => void; today: () => string }
type Err = { code?: string; message?: string };
const msgOf = (e: unknown) => (e as Err)?.message ?? String(e);

export function boardCtl(d: BoardDeps) {
  const st = {
    courseId: 0, view: "now" as BoardView, board: null as BoardNow | null, next: null as BoardNext | null,
    nextIds: null as { next_course_id: number; next_term_id: number | null } | null, want: new Map<string, number | null>(),
    loading: false, err: "", busy: false, note: "",
    /** 반 옮기기 창(열린 학생) */
    move: null as null | { sid: string; form: MoveForm; tried: boolean; err: string },
    /** 휴회·복귀 창 */
    pause: null as null | { sid: string; form: { paused: boolean; on_date: string; note: string }; tried: boolean; err: string },
    /** 이력을 펼친 학생 */
    hist: "",
  };
  const L = latest(), LN = latest();
  const rowOf = (sid: string): BoardRow | undefined => st.board?.rows.find((r) => r.student.id === sid);

  async function load(): Promise<void> {
    const g = L.start();
    st.loading = true; st.err = ""; d.redraw();
    try {
      const b = await d.calls.classBoard({ course_id: st.courseId });
      if (!g.still()) return;
      st.board = b;
    } catch (e) { if (!g.still()) return; st.err = msgOf(e); }
    st.loading = false; d.redraw();
  }
  async function loadNext(): Promise<void> {
    if (!st.nextIds) return;
    const g = LN.start();
    st.loading = true; st.err = ""; d.redraw();
    try {
      const b = await d.calls.classBoardNext({ course_id: st.courseId, ...st.nextIds });
      if (!g.still()) return;
      st.next = b; st.want = nextStart(b);
    } catch (e) { if (!g.still()) return; st.err = msgOf(e); }
    st.loading = false; d.redraw();
  }

  // ── 반 옮기기
  const moveCheck = () => (st.move && st.board && rowOf(st.move.sid) ? checkMove(st.board, st.courseId, rowOf(st.move.sid)!, st.move.form) : null);
  function openMove(sid: string, to: number | null = null): void {
    st.pause = null;
    st.move = { sid, form: { to_class: to, on_date: d.today(), kind: "", note: "" }, tried: false, err: "" };
    d.redraw();
  }
  async function submitMove(): Promise<boolean> {
    const m = st.move, c = moveCheck();
    if (!m || !c) return false;
    m.tried = true;
    if (!c.req) { d.redraw(); return false; }
    return await send(() => d.calls.classMove(c.req as MoveReq), (e) => { m.err = e; });
  }
  // ── 휴회·복귀
  const pauseCheck = () => (st.pause && rowOf(st.pause.sid) ? checkPause(st.courseId, rowOf(st.pause.sid)!, st.pause.form) : null);
  function openPause(sid: string): void {
    const r = rowOf(sid);
    if (!r) return;
    st.move = null;
    st.pause = { sid, form: { paused: r.status !== "paused", on_date: d.today(), note: "" }, tried: false, err: "" };
    d.redraw();
  }
  async function submitPause(): Promise<boolean> {
    const p = st.pause, c = pauseCheck();
    if (!p || !c) return false;
    p.tried = true;
    if (!c.req) { d.redraw(); return false; }
    return await send(() => d.calls.classPause(c.req as PauseReq), (e) => { p.err = e; });
  }
  /** 저장 하나: 되면 창을 닫고 표를 다시 받는다. 그사이 바뀜(409)이면 창을 닫고 알린 뒤 다시 받는다. 그 밖은 창에 까닭 */
  async function send(fn: () => Promise<unknown>, onErr: (msg: string) => void): Promise<boolean> {
    if (st.busy) return false;
    st.busy = true; d.redraw();
    try {
      await fn();
      st.move = null; st.pause = null; st.busy = false;
      await load();
      return true;
    } catch (e) {
      st.busy = false;
      if ((e as Err)?.code === "conflict") { st.move = null; st.pause = null; st.note = msgOf(e); await load(); return false; }
      onErr(msgOf(e)); d.redraw();
      return false;
    }
  }

  // ── 새학기 반 나누기
  const nextNow = () => (st.next && st.nextIds ? nextCheck(st.next, st.want, { course_id: st.courseId, ...st.nextIds }) : null);
  async function saveNext(): Promise<boolean> {
    const c = nextNow();
    if (!c?.req || st.busy) return false;
    st.busy = true; d.redraw();
    try {
      const r = await d.calls.nextPlace(c.req);
      st.busy = false;
      if ("conflict" in r) { st.note = "그사이 다른 분이 다음 학기 반을 바꿨습니다. 새로 받았습니다 — 다시 나눠 주세요."; await loadNext(); return false; }
      st.note = `다음 학기 반을 저장했습니다(새로 등록 ${r.made}명 · 반 정함 ${r.moved}명).`;
      await loadNext();
      return true;
    } catch (e) { st.busy = false; st.note = msgOf(e); d.redraw(); return false; }
  }

  return {
    st, reload: load, rowOf, moveCheck, pauseCheck, nextNow, openMove, submitMove, openPause, submitPause, saveNext,
    open: (courseId: number) => { st.courseId = courseId; st.board = null; st.next = null; st.move = null; st.pause = null; st.hist = ""; return load(); },
    setView: (v: BoardView) => { st.view = v; st.move = null; st.pause = null; d.redraw(); },
    /** 반 칸에 끌어 놓음 = 그 반으로 옮기기 창 */
    drop: (sid: string, toClass: number) => { if (rowOf(sid)?.class_id !== toClass) openMove(sid, toClass); },
    setMove: (f: Partial<MoveForm>) => { if (st.move) { st.move.form = { ...st.move.form, ...f }; st.move.err = ""; d.redraw(); } },
    setPause: (f: Partial<{ on_date: string; note: string }>) => { if (st.pause) { st.pause.form = { ...st.pause.form, ...f }; st.pause.err = ""; d.redraw(); } },
    close: () => { st.move = null; st.pause = null; d.redraw(); },
    toggleHist: (sid: string) => { st.hist = st.hist === sid ? "" : sid; d.redraw(); },
    /** 새학기: 다음 과정·학기를 고르면 받는다 */
    pickNext: (ids: { next_course_id: number; next_term_id: number | null }) => { st.nextIds = ids; st.view = "next"; return loadNext(); },
    place: (sid: string, cls: number | null) => { st.want.set(sid, cls); d.redraw(); },
    resetNext: () => { if (st.next) st.want = nextStart(st.next); d.redraw(); },
  };
}
export type BoardCtl = ReturnType<typeof boardCtl>;
