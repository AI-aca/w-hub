// 성적 › 모의고사 화면 상태: 시험 목록·열어 둔 시험·함께 보는 중·5초마다 새 입력 확인(원본 examRev·ping, B-61·B-62).
// 계산은 하지 않는다 — 결과는 shared/core/mock_calc(서버와 같은 파일)로 그때그때 낸다.
import { api } from "../../shared/core/api";
import { calc, type Calc, type MockExam, type Num } from "../../shared/core/mock_calc";
import { errMsg, every } from "../../shared/ui/ui";
import type { App } from "../../shell/app";

export type Subj = "math" | "sci";
export const SUBJ_KO: Record<Subj, string> = { math: "수학", sci: "과학" };
export const GRADES = ["초6", "중1", "중2", "중3"];
export interface ExamRow { id: number; school_year: number; round: number; title: string; date: string | null; in_mock_total: boolean; class_session_id: number | null; takers: number; updated_at: string; updated_by: string }
export interface Item { id: number | null; no: string; area: string; max: number }
export interface Cutoff { id?: number; name: string; math: Num; sci: Num; total?: Num; grp: number | null }
export interface Taker {
  id: number; student_id: string | null; taker_name: string; name: string; name_no: number; center_id: number | null; center: string;
  center_kind: string; grade: string; ver: number; keep: boolean; m: Num[]; s: Num[];
}
export interface Link { id: number; on_date: string; start_t: string; week_label: string; course: string; term: string }
export interface Exam {
  id: number; school_year: number; round: number; title: string; date: string; conv: { math: string; sci: string }; memo: string;
  areas: Record<Subj, string[]>; in_mock_total: boolean; class_session_id: number | null; link: Link | null; ver: number;
  revs: Record<Subj, number>; updated_at: string; updated_by: string;
}
export interface Sheet { exam: Exam; items: Record<Subj, Item[]>; cutoffs: Cutoff[]; takers: Taker[] }

export const M = {
  ws: "", list: null as ExamRow[] | null, err: "", year: 0,
  id: 0, sheet: null as Sheet | null, sheetErr: "", loadingId: 0,
  viewers: [] as string[], fresh: "", showPast: false, center: "",
  stop: null as null | (() => void),
};
export function reset(ws: string): void { M.stop?.(); Object.assign(M, { ws, list: null, err: "", year: 0, id: 0, sheet: null, sheetErr: "", loadingId: 0, viewers: [], fresh: "", showPast: false, center: "", stop: null }); }

export async function loadList(app: App): Promise<void> {
  try { M.list = (await api<{ rows: ExamRow[] }>("mockList")).rows; M.err = ""; } catch (e) { M.err = errMsg(e); M.list = []; }
  app.redraw();
}

/** keep: 화면을 비우지 않고 다시 받는다(다른 사람이 넣은 점수 반영, 저장 실패 뒤) */
export async function loadSheet(app: App, id: number, keep = false): Promise<void> {
  M.loadingId = id;
  if (!keep) { M.sheet = null; M.sheetErr = ""; }
  try {
    const s = await api<Sheet>("mockGet", { id });
    if (M.loadingId === id) { M.sheet = s; M.id = id; M.sheetErr = ""; }
  } catch (e) { if (M.loadingId === id) M.sheetErr = errMsg(e); }
  app.redraw();
  watch(app, id);
}

/** 5초마다 변경 번호 확인 + 함께 보는 중 신호. 다른 사람이 바꿨으면 다시 받는다(쓰던 칸은 drafts 가 지킨다). 다른 시험·다른 화면으로 가면 멈춘다. */
function watch(app: App, id: number): void {
  M.stop?.();
  M.stop = every(5000, async () => {
    if (M.id !== id || !location.hash.includes("/scores/")) return false;
    const r = await api<{ ver: number; revs: Record<Subj, number>; viewers: string[] }>("mockRev", { id, ping: true });
    const s = M.sheet;
    const changed = !!s && (r.ver !== s.exam.ver || r.revs.math !== s.exam.revs.math || r.revs.sci !== s.exam.revs.sci);
    const vChanged = r.viewers.join() !== M.viewers.join();
    M.viewers = r.viewers;
    if (changed) { M.fresh = "다른 분이 입력한 내용을 반영했습니다"; await loadSheet(app, id, true); return false; }
    if (vChanged) app.redraw();
    return true;
  });
}

/** 계산 파일 입력(서버 lib/mock_data.ts toCalc 와 같은 모양: 이름 칸 = #응시 줄 번호) */
export function toCalc(s: Sheet): MockExam {
  const it = (x: Item) => ({ no: x.no, area: x.area, max: x.max });
  return {
    config: { math: { areas: s.exam.areas.math, items: s.items.math.map(it) }, sci: { areas: s.exam.areas.sci, items: s.items.sci.map(it) }, conv: s.exam.conv,
      cutoffs: s.cutoffs.map((c) => ({ name: c.name, math: c.math, sci: c.sci })) },
    students: s.takers.map((t) => ({ name: `#${t.id}`, center: t.center, grade: t.grade, m: t.m, s: t.s })),
  };
}
const memo = new WeakMap<Sheet, Calc>();
export function calcOf(s: Sheet): Calc { let k = memo.get(s); if (!k) { k = calc(toCalc(s)); memo.set(s, k); } return k; }
export const dropCalc = (s: Sheet) => memo.delete(s);

/** 보존용 기록·과거 자료용 센터 줄은 '과거 자료용 센터 보기'를 켤 때만 보인다(계산에는 늘 들어간다, INV-04) */
export const visible = (t: Taker): boolean => M.showPast || (!t.keep && t.center_kind !== "past");
export const labelOf = (t: Taker): string => t.keep ? (t.name || "보존용 기록") : t.name + (t.name_no > 0 ? String(t.name_no) : "");
