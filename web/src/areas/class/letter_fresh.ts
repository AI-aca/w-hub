// 학부모 안내장을 내보내기 바로 앞([인쇄] · [PDF로 저장] · [종이로 보기])에 계획서 · 과정 글 · 명단 · 시간표 · 모의고사 날을 새로 받는다.
//   전에는 화면을 열 때 받은 것으로 찍어, 열어 둔 사이 다른 분이 고친 글이나 옮긴 반이 빠진 종이가 말없이 나갔다.
//   내 저장이 가는 중이면 끝난 뒤의 것으로 찍고, 저장하지 못한 칸이 있으면 먼저 묻는다(out_ready.ts — 실전특강의 다른 내보내기와 같게). 하나라도 받지 못하면 앞 내용으로 찍지 않고 알리고 그만둔다.
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import { leftScreen } from "../../shared/ui/leave_wait";
import type { App } from "../../shell/app";
import { outReady } from "./out_ready";
import { type At, hereAt, type Meta, type Rosters, S, setMeta, setRoster, setTerm, type TermData } from "./state";
import { mockDays, mockDaysIn, type MockDay } from "./tt_more";

/** 안내장의 손글 셋(과정마다) */
export type Part = "overview" | "rules" | "notice";
export const PART_KO: Record<Part, string> = { overview: "운영 개요", rules: "학생 관리 원칙", notice: "안내 사항" };
export const PARTS = Object.keys(PART_KO) as Part[];
interface Plan { subjects: { id: number; name: string; summary: string }[]; texts: Record<Part, { body: string }> }
export type Out = "인쇄" | "저장" | "보기";
const NOT: Record<Out, string> = { 인쇄: "인쇄하지", 저장: "저장하지", 보기: "열지" }, DO: Record<Out, string> = { 인쇄: "인쇄합니다", 저장: "저장합니다", 보기: "엽니다" };
/** 안내장이 쓰는 것만 떼어 견준다(판 번호 · 저장 시각은 내 저장에도 바뀐다) */
const sig = (app: App, d: Plan | null): string => JSON.stringify([d?.subjects.map((s) => [s.id, s.summary]), PARTS.map((p) => d?.texts[p].body), S.meta?.classes.map((c) => [c.id, c.name]), S.meta?.subjects.map((x) => [x.id, x.name]), S.term?.slots, S.term?.sessions,
  S.roster?.map((r) => [r.student_id, r.name, r.class_id, r.sci_class_id, r.status, r.drop_here]).sort(), mockDays(app).map((m) => [m.no, m.date, m.review_on])]);
let on = false;

export const noKid = (): void => toast("받는 학생이 그사이 이 명단에서 빠졌습니다. 받는 분을 다시 골라 주세요.", "bad");

/** true = 새로 받았으니 내보내도 됨. false = 못 받음 · 그사이 과정 · 학기 · 반을 옮김 · 그만둠.
 *  cls = 지금 고른 반, Y = 계획서 · 글을 둔 곳(받은 것을 여기에 넣는다) */
export async function letterFresh<R extends Plan>(app: App, out: Out, Y: { data: R | null }, clsNow: () => number): Promise<boolean> {
  if (on) return false; // 받는 사이 한 번 더 누름
  on = true;
  const at: At = hereAt(), cls = clsNow(), here = (): boolean => S.termId === at.term && S.courseId === at.course && clsNow() === cls;
  try {
    if (!await outReady(out, here)) return false;
    const was = sig(app, Y.data), term_id = at.term;
    const [plan, roster, meta, term, mock] = await Promise.all([api<R>("syllabusList", { term_id }), api<Rosters>("rosterList", { course_id: at.course, term_id }), api<Meta>("classMeta"),
      api<TermData>("classTerm", { term_id }), api<{ days: MockDay[] }>("termMockDays", { term_id })]);
    if (!here() || leftScreen("view")) { toast(`그사이 다른 화면으로 옮겨 안내장을 ${NOT[out]} 않았습니다.`, "bad"); return false; }
    Y.data = plan; setRoster(roster); setMeta(meta); setTerm(term); mockDaysIn(mock.days);
    app.redraw();
    if (sig(app, plan) !== was) toast(`그사이 바뀐 내용을 받아 ${DO[out]}.`);
    return true;
  } catch (e) { toast(`새 내용을 받지 못해 안내장을 ${NOT[out]} 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`, "bad"); return false; }
  finally { on = false; }
}
