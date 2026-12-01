// 성적 › 내신 화면 상태(5-A): 처음 목록(센터·과목·학교·학년도) · 고른 센터·학년도·과목·시험 · 그 시험의 줄.
// 계산은 하지 않는다 — 요약·점수 범위는 shared/core/naesin_calc(서버와 같은 파일)로 그때그때 낸다.
// 이 폴더는 영역 격리 규칙 때문에 scores 의 다른 파일을 가져오지 않는다(shared·shell 만).
import { api } from "../../../shared/core/api";
import { errMsg } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";

export interface Center { id: number; name: string; display_name: string }
export interface Subject { id: number; center_id: number; name: string; layout: string; sort: number; active: boolean }
export interface School { id: number; center_id: number; name: string; level: string; sort: number; active: boolean }
export interface ExamItem { id: number; semester: number; period: string; subject: string; rev: number; rows: number; scored: number }
export interface Row {
  id: number; school_id: number; school_name: string; level: string; grade_at: string; student_id: string | null; name: string; name_no: number;
  detail_subject: string; score: number | null; status: string; achievement: string; rank_grade: string; teacher_name: string; memo: string;
}
export interface Sheet { exam: { id: number; title: string; rev: number } | null; rows: Row[] }
export const SLOTS: { sem: number; period: string }[] = [{ sem: 1, period: "중간" }, { sem: 1, period: "기말" }, { sem: 2, period: "중간" }, { sem: 2, period: "기말" }];

export const N = {
  ws: "", err: "", boot: null as null | { centers: Center[]; subjects: Subject[]; schools: School[]; years: number[] },
  center: 0, year: 0, subject: "", sem: 1, period: "중간",
  list: null as ExamItem[] | null, listKey: "", sheet: null as Sheet | null, sheetKey: "", loading: "",
};
export function resetN(ws: string): void {
  Object.assign(N, { ws, err: "", boot: null, center: 0, year: 0, subject: "", sem: 1, period: "중간", list: null, listKey: "", sheet: null, sheetKey: "", loading: "" });
}
export const subjectsOf = (cid: number): Subject[] => (N.boot?.subjects ?? []).filter((s) => s.center_id === cid && s.active);

export async function loadBoot(app: App): Promise<void> {
  try { N.boot = await api("naesinBoot", { area: "scores_naesin" }); } catch (e) { N.err = errMsg(e); }
  app.redraw();
}
/** 센터·학년도의 시험 목록(사이드바 숫자) */
export async function loadList(app: App): Promise<void> {
  const key = `${N.center}|${N.year}`;
  N.listKey = key; N.list = null;
  try {
    const r = await api<{ exams: ExamItem[] }>("naesinExamList", { center_id: N.center, school_year: N.year });
    if (N.listKey === key) N.list = r.exams;
  } catch (e) { if (N.listKey === key) { N.err = errMsg(e); } }
  app.redraw();
}
/** 고른 시험 하나(없으면 exam = null) */
export async function loadSheet(app: App): Promise<void> {
  const key = `${N.center}|${N.year}|${N.sem}|${N.period}|${N.subject}`;
  N.sheetKey = key; N.sheet = null; N.loading = key;
  try {
    const r = await api<Sheet>("naesinExamGet", { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject });
    if (N.sheetKey === key) N.sheet = r;
  } catch (e) { if (N.sheetKey === key) N.err = errMsg(e); }
  if (N.loading === key) N.loading = "";
  app.redraw();
}
