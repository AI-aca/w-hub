// 분석(문항) 화면 상태: 처음 목록(센터·과목·학교·학년도, naesinBoot 를 분석 영역으로) · 선택 목록 · 고른 센터·학년도·과목·학교급·학교·학년·시험 ·
// 그 센터·학년도·과목의 시험 목록(사이드바 숫자·시험 4칸·시험 목록 탭이 같이 씀). 시험 하나의 입력 상태는 editor.ts.
// 계산은 하지 않는다 — shared/core/paper_calc(서버와 같은 파일)로 그때그때 낸다. 영역 격리: 다른 영역 화면을 가져오지 않는다.
import { api, ApiError, saveCount } from "../../shared/core/api";
import { thisSchoolYear } from "../../shared/core/naesin_calc";
import { bootOf, type NaesinMarks, type NaesinPickRes, type PickBoot, type PickCenter, type PickSchool, type PickSubject } from "../../shared/core/naesin_pick";
import type { CodeKind } from "../../shared/core/paper_calc";
import { parseRoute } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
export { myNextVer } from "../../shared/core/ver"; // 문항 입력(editor.ts)이 쓴다 — editor.ts 가 400줄이라 가져오기 줄을 여기서

export type Center = PickCenter;
export type Subject = PickSubject;
export type School = PickSchool;
export interface Code { kind: CodeKind; subject: string; level: string; name: string; sort: number }
export interface PaperItem {
  id: number; school_id: number; school: string; level: string; grade: number; semester: number; period: string; author: string;
  has_comment: boolean; updated_at: string; by_name: string; n: number; ver: number;
}

export const A = {
  ws: "", err: "", boot: null as null | PickBoot,
  codes: null as Code[] | null, ai: false, pushReady: undefined as boolean | undefined,
  center: 0, year: 0, subject: "", level: "", school: 0, grade: 1, sem: 0, period: "",
  /** 보던 과목(센터|과목 — 주소에 적혀 온 것도). 이 과목이 목록에서 빠지면 첫 과목으로 넘어가지 않고 알린다(subjectGone) */ known: "",
  /** 보던 센터(주소에 적혀 온 것도)와 그 이름(모르면 "") — 목록에서 빠지면 첫 센터로 넘어가지 않고 알린다(centerGone) */ seenC: 0, cname: "",
  list: null as PaperItem[] | null, listKey: "",
  marks: null as NaesinMarks | null, marksKey: "", /** 받은 기록 점이 어느 센터·학년도·과목 것인지(받는 동안에는 marksKey 와 다름) */ marksAt: "",
  listScope: "all" as "school" | "school_all" | "all",
};

const PICK = (ws: string) => `whub.analysis.pick.${ws}`;
/** 고른 센터·과목·학교급·학교·학년을 이 브라우저에 기억(원본 savePick 과 같음). 저장이 안 되는 브라우저면 기억하지 않음 */
export function savePick(): void {
  try { localStorage.setItem(PICK(A.ws), JSON.stringify({ center: A.center, subject: A.subject, level: A.level, school: A.school, grade: A.grade })); } catch { /* 저장 불가 */ }
}
export function resetA(ws: string): void {
  let p: Record<string, unknown> = {};
  try { p = JSON.parse(localStorage.getItem(PICK(ws)) ?? "{}") as Record<string, unknown>; } catch { p = {}; }
  Object.assign(A, { ws, err: "", boot: null, codes: null, ai: false, center: Number(p.center) || 0, year: 0, subject: String(p.subject ?? ""),
    level: String(p.level ?? ""), school: Number(p.school) || 0, grade: [1, 2, 3].includes(Number(p.grade)) ? Number(p.grade) : 1, sem: 0, period: "", known: "", seenC: 0, cname: "", list: null, listKey: "", marks: null, marksKey: "", marksAt: "", listScope: "school" });
}

export const subjectsOf = (cid = A.center): Subject[] => (A.boot?.subjects ?? []).filter((s) => s.center_id === cid);
export const activeSubjects = (cid = A.center): Subject[] => subjectsOf(cid).filter((s) => s.active);
/** 보던 센터가 꺼졌거나 내 담당에서 빠졌는가. 처음 고르는 것이면 첫 센터를 고른다 — 넘어가면 이어서 친 문항이 다른 센터의 같은 시험에 들어간다(틀436). 작업공간 B 는 센터를 고르는 칸이 없어 늘 첫 센터 */
export function centerGone(): boolean {
  const cs = A.boot!.centers; let c = cs.find((x) => x.id === A.center);
  if (!c && A.center && A.seenC === A.center && A.ws !== "yonsei") return true;
  c ??= cs[0]; A.center = A.seenC = c.id; A.cname = c.name;
  return false;
}
/** 보던 과목을 다른 분이 끄거나 삭제했는가(목록을 새로 받은 뒤). 고른 센터에서 처음 고르는 것이면 첫 과목을 고른다 — 넘어가면 이어서 친 문항이 다른 과목의 시험지에 들어간다 */
export function subjectGone(): boolean {
  const subs = activeSubjects(), at = () => `${A.center}|${A.subject}`;
  if (!subs.some((s) => s.name === A.subject)) { if (A.subject && A.known === at()) return true; A.subject = subs[0]?.name ?? ""; }
  A.known = at();
  return false;
}
export const schoolsOf = (cid = A.center): School[] => (A.boot?.schools ?? []).filter((s) => s.center_id === cid);
export const centerOf = (): Center | undefined => A.boot?.centers.find((c) => c.id === A.center);
/** 리포트·이미지 머리말 학원 이름(원본 RN: 표시 이름, 비면 센터 이름) */
export const centerName = (): string => { const c = centerOf(); return (c?.display_name || c?.name || "").trim(); };
export const layoutOf = (subject = A.subject): string => subjectsOf().find((s) => s.name === subject)?.layout ?? "basic";
/** 기출 조건 줄에 보이는 학교: 쓰는 학교 + 이 학년도·과목에 시험지가 있는 '사용 안 함' 학교 + 지금 고른 학교(목록 줄에서 연 시험) — 남아 있는 시험지가 화면에서 사라지지 않게 */
export const shownSchools = (): School[] => {
  const has = new Set((A.marks?.papers ?? []).map((p) => p.school_id));
  return schoolsOf().filter((s) => s.active || has.has(s.id) || s.id === A.school);
};
/** 기출 통계가 거르는 학교급 = 조건 줄 학교급 칸에 보이는 값: 고른 학교급(보이는 학교에 있을 때), 아니면 보이는 학교가 있는 첫 학교급(중 → 고) */
export const statsLevel = (): string => {
  const shown = shownSchools(), on = (l: string) => shown.some((s) => s.level === l);
  return A.level && on(A.level) ? A.level : on("중") ? "중" : on("고") ? "고" : A.level || "중";
};
export const schoolOf = (id = A.school): School | undefined => schoolsOf().find((s) => s.id === id);
/** 선택 목록 한 종류(과목·학교급 기준, 표시 순서) */
export const codesOf = (kind: CodeKind, subject = A.subject, level = A.level): string[] =>
  (A.codes ?? []).filter((c) => c.kind === kind && c.subject === subject && c.level === level).map((c) => c.name);
/** 학년도 고르기(원본 yearOptions): 2025 ~ 올해+1, 기록 있는 해 포함 */
export function yearOptions(): number[] {
  const y = thisSchoolYear(), s = new Set<number>(A.boot?.years ?? []);
  for (let v = 2025; v <= y + 1; v++) s.add(v);
  return [...s].sort((a, b) => b - a);
}
/** 시험 하나가 다 골라졌는지 */
export const picked = (): boolean => !!(A.subject && A.level && A.school && A.grade && A.sem && A.period);
export const keyArgs = () => ({ school_id: A.school, school_year: A.year, subject: A.subject, grade: A.grade, semester: A.sem, period: A.period });
/** 고른 시험의 이름('가상중 2학년 1학기 중간 수학') */
export const paperName = (): string => `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} ${A.subject}`;
/** 시험 하나(작업공간 · 고른 값 · 번호). 저장은 누른 때의 이것으로 끝까지 보낸다 — 앞 저장 · 시험 만들기 · 물음을 기다린 뒤에 화면의 것(A · E)을 읽으면
 *  그사이 옮긴 시험에 저장된다(틀112). editor.ts paperHere() 로 잡고, 저장소 검사 pick-at-check 가 지킨다 */
export interface PaperAt { key: string; ws: string; args: ReturnType<typeof keyArgs>; name: string; /** 0 = 아직 만들지 않은 시험 */ id: number }
/** 지금 주소가 내신 › 문항 입력인가 */
export const onPaperInput = (): boolean => { const r = parseRoute(); return r.menu === "naesin" && (r.parts[0] ?? "qinput") === "qinput"; };
export const keyStr = (): string => (picked() ? `${A.ws}|${A.center}|${A.year}|${A.subject}|${A.school}|${A.grade}|${A.sem}|${A.period}` : "");

/** 처음 받기: 기억해 둔 센터·과목이 있으면 그 기록 표시(marks)까지 naesinPick 한 번으로(항목 117 누름 점검 내신: 시작에 naesinPick 을 두 번 불렀다 —
 *  목록만 받고 곧이어 loadMarks 가 같은 동작을 다시). 기억한 센터·과목을 서버가 받지 않으면(권한이 바뀜 등 400·403·404) 목록만 다시 받는다 */
async function bootPick(): Promise<{ r: NaesinPickRes; key: string }> {
  const year = A.year || thisSchoolYear(), key = A.center && A.subject ? `${A.center}|${year}|${A.subject}` : "";
  if (key) {
    try { return { r: await api<NaesinPickRes>("naesinPick", { area: "analysis", center_id: A.center, school_year: year, subject: A.subject }), key }; }
    catch (e) { if (!(e instanceof ApiError) || ![400, 403, 404].includes(e.status)) throw e; }
  }
  return { r: await api<NaesinPickRes>("naesinPick", { area: "analysis" }), key: "" };
}
export async function loadBoot(app: App): Promise<void> {
  const ws = A.ws;
  try {
    const [{ r: b, key }, c] = await Promise.all([bootPick(), api<{ codes: Code[]; ai: boolean }>("anaCodes", {})]);
    if (A.ws !== ws) return; // 받는 사이 다른 작업공간을 열었음: 앞 작업공간의 센터 · 과목 · 학교를 넣지 않는다(내신 성적과 같게)
    A.boot = bootOf(b); A.pushReady = b.push_ready; A.codes = c.codes; A.ai = c.ai;
    if (key && b.marks !== undefined) { A.marks = b.marks; A.marksKey = A.marksAt = key; }
  } catch (e) { if (A.ws !== ws) return; A.err = errMsg(e); }
  app.redraw();
}
/** back = 다른 메뉴에 다녀와 새로 받는 것: 받는 사이 끝난 저장이 있으면(과목 차례 · 사용) 그 앞의 답일 수 있어 한 번 더 받는다 */
export async function loadMarks(app: App, force = false, back = false): Promise<void> {
  if (!A.center || !A.year || !A.subject) return;
  const key = `${A.center}|${A.year}|${A.subject}`;
  if (!force && A.marksKey === key) return;
  A.marksKey = key;
  const n = saveCount();
  try {
    const r = await api<NaesinPickRes>("naesinPick", { area: "analysis", center_id: A.center, school_year: A.year, subject: A.subject });
    if (back && A.marksKey === key && saveCount() !== n) return loadMarks(app, true, true);
    if (A.marksKey === key) {
      A.boot = bootOf(r); A.pushReady = r.push_ready;
      A.marks = r.marks; A.marksAt = key;
    }
  } catch { /* 다음 갱신에 */ }
  app.redraw();
}
/** 받는 사이 끝난 저장이 있으면 그 앞의 답일 수 있어 다시 받는다(방금 저장한 선택 목록이 옛 목록으로 돌아가지 않게) */
export async function reloadCodes(app: App): Promise<void> {
  const ws = A.ws, n = saveCount();
  try { const c = await api<{ codes: Code[]; ai: boolean }>("anaCodes", {}); if (A.ws !== ws) return; if (saveCount() !== n) return reloadCodes(app); A.codes = c.codes; A.ai = c.ai; } catch { /* 다음에 */ }
  app.redraw();
}
/** 센터·학년도·과목의 시험 목록(원본 examList + schoolSummary). draw = false 면 받기만 하고 그리지 않는다(저장 뒤 다시 받기는 끝에 한 번만 그림) */
export async function loadList(app: App, force = false, draw = true): Promise<void> {
  const key = `${A.center}|${A.year}|${A.subject}`;
  if (!force && A.listKey === key) return;
  A.listKey = key; if (!force) A.list = null;
  try {
    const r = await api<{ papers: PaperItem[] }>("anaList", { center_id: A.center, school_year: A.year, subject: A.subject });
    if (A.listKey === key) { A.list = r.papers; A.err = ""; }
  } catch (e) { if (A.listKey === key) A.err = errMsg(e); }
  if (draw) app.redraw();
}
export const paperIn = (school: number, grade: number, sem: number, period: string): PaperItem | undefined =>
  (A.list ?? []).find((p) => p.school_id === school && p.grade === grade && p.semester === sem && p.period === period);
