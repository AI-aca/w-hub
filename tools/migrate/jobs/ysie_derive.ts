// 옛 외고·국제고 자료(옛 DB(과학고·외고) public) 가운데 글자 칸 안의 JSON·계산을 W-HUB 의 TS 함수로 푸는 부분(7-C). 옮기기(jobs/ysie.ts derive)와 전수 대조(ysie_compare.ts)가 같은 함수를 쓴다.
//   - 예상질문·학교별 문항 설정·생기부 파일 위치: 과학고와 같은 함수(sci_derive.ts). 옛 예상질문의 기준판 칸은 하나(base_version)라 자소서·생기부 둘 다에 쓴다.
//   - 채점 결과(record_basis): 옛 총점 칸은 '158.8 점 (A-B-미정-A) 🚨' 같은 표시 글이라 숫자로 바꾸지 않는다(E-21).
//     근거 JSON(score_details_json)을 W-HUB 160점 계산(admission_foreign.ts scoreForeign·foreignColumns)으로 다시 계산해 total·tb_string·alert 를 채우고,
//     옛 표시 글(점수·🚨)과 다르면 표시(score_differs — 목록, 고치지 않음). 근거가 비었거나 깨졌으면 점수 칸을 비운다(채점 안 함과 같음, 목록).
//     성적 누락(missing_terms)도 근거 JSON 으로 새 AI 채점과 같은 함수(missingTerms)로 다시 구하고, 근거가 없는 줄만 옛 보고서의 원본 경고 글로 정한다(missing_by).
//   - 공통과제 설정(settings 'common_assignments'): 학년도별 과제 묶음 JSON — 새 형식 [{year, questions:[{label, content}]}] · 옛 단일형 [{year, content}](과제 이름 '공통과제').
//   - 공통과제 학생 답(common_assignments_answers.answer_text): 과제 이름 → 답 JSON, 아니면 옛 단일 글(그 학년도 첫 과제의 답 — 원본 openAssignmentPractice 와 같음). 빈 답은 옮기지 않음.
//   - 모의면접 날짜·칸·학교: W-HUB 제약(0023)보다 넓은 옛 값은 자르지 않고 그 줄을 넣지 않음(bad 까닭 — 목록).
//   - 입학요강 파일(옛 저장소 school_materials, 7-C-2): 보이는 이름은 과학고와 같은 함수(matNameOf — ENC_ 풀기·공통 낱말)로, 종류는 옛 화면의 입학요강 거르기 낱말(matKindOf),
//     학교는 코드에 학교 이름을 적지 않고 옛 설정 'schools' 의 학교 이름으로 찾는다(W-HUB 서버 admMatList 와 같은 matSchoolOf). 영문이 남은 이름은 표시(name_latin — 옮긴 뒤 W-HUB 에서 고침).
// 모양이 깨진 값은 던지지 않고 표시를 단다(옮기기가 목록으로 낸다). 칸을 자르지 않는다.
import { foreignColumns, missingTerms, scoreForeign } from "../../../supabase/functions/api/lib/admission_foreign.ts";
import { matSchoolOf } from "../../../supabase/functions/api/lib/admission_sci.ts";
import { detailsOf, interviewOf, matKindOf, matNameOf, resultOf, schoolsOf, statusOf } from "./sci_derive.ts";

export const OLD_REC_BUCKET = "student_records", OLD_MAT_BUCKET = "school_materials";
/** 옛 링크 모양: 영문 대소문자·숫자 9~15자(외고 옛 학생 가운데 9자 링크가 있음 — 문서 54 3-0). 과학고(10~15자)보다 하한이 하나 낮다 */
export const YSIE_LINK_RE = /^[A-Za-z0-9]{9,15}$/;
type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** W-HUB 칸 길이(0003·0015·0023 check) — 넘으면 자르지 않고 그 학생을 넣지 않음(review_long) */
export const STUDENT_MAX: [string, string, number][] = [["phone", "student_contact", 40], ["parent", "parent_contact", 40], ["teacher", "teacher", 40],
  ["smemo", "student_memo", 5000], ["lock_note", "ps_teacher_lock_note", 300], ["target", "target_school", 60], ["cls", "class_group", 20]];
export { resultOf, statusOf };
const yearOf = (v: unknown) => { const m = str(v).match(/20\d{2}/); return m ? Number(m[0]) : null; };
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** 옛 생기부 주소(record_link) → 옛 저장소 student_records 안 위치(그 저장소 주소가 아니면 null) */
export function recPathOf(link: unknown): string | null {
  const m = str(link).match(new RegExp(`/${OLD_REC_BUCKET}/([^?#]+)`));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** 옛 표시 글 '158.8 점 (A-B-미정-A) 🚨' → 점수 숫자·🚨 */
export function shownOf(raw: unknown): { total: number | null; alert: boolean } {
  const s = str(raw), m = s.match(/-?\d+(?:\.\d+)?/);
  return { total: m ? Number(m[0]) : null, alert: s.includes("🚨") };
}
/** 옛 보고서 머리의 성적 누락 경고 글(원본 backend_logic.js 651줄) */
export const OLD_MISSING_WARN = "생기부에 성적이 누락된 학기가 감지되어";
/** 채점 근거 JSON → W-HUB 160점 칸. 근거가 비었거나 깨졌으면 점수 없음(scored = false).
 *  성적 누락(missing_terms, PR #132 검수 L-A): 근거가 있으면 새 AI 채점과 같은 함수(missingTerms)로 다시 계산(missing_by 'details'),
 *  근거가 없거나 깨졌으면 옛 보고서에 원본 경고 글이 있는지로(missing_by 'report') */
export function basisOf(detailsRaw: unknown, shownRaw: unknown, reportRaw?: unknown) {
  const d = detailsOf(detailsRaw);
  const empty = !d.details || typeof d.details !== "object" || Array.isArray(d.details) || Object.keys(d.details as Row).length === 0;
  const c = d.bad || empty ? null : foreignColumns(scoreForeign(d.details as Row));
  const shown = shownOf(shownRaw);
  return { details: d.details, details_bad: d.bad, scored: !!c, total: c ? c.total : null, tb_string: c ? c.tb_string : "", alert: c ? c.alert : false,
    score_differs: !!c && str(shownRaw).trim() !== "" && (shown.total !== c.total || shown.alert !== c.alert),
    missing: c ? missingTerms(d.details) : str(reportRaw).includes(OLD_MISSING_WARN), missing_by: c ? "details" : "report" };
}

export interface Asg { year: number; label: string; content: string; sort: number }
/** 공통과제 설정 → 과제 줄. 학년도(20xx)·이름(1~40자, 묶음 안에서 겹치지 않음)·내용(5000자) 밖이면 그 묶음을 넣지 않음(bad) */
export function assignmentsOf(raw: unknown): { asg: Asg[]; bad: number } {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return { asg: [], bad: 1 }; } }
  if (!Array.isArray(v)) return { asg: [], bad: 1 };
  const single = v.length > 0 && typeof (v[0] as Row)?.content === "string";
  const out: Asg[] = [], years = new Set<number>();
  let bad = 0;
  for (const g0 of v) {
    const g = (g0 && typeof g0 === "object" ? g0 : {}) as Row, y = yearOf(g.year);
    const qs = single ? (str(g.content) ? [{ label: "공통과제", content: str(g.content) }] : [])
      : (Array.isArray(g.questions) ? (g.questions as Row[]).map((q) => ({ label: str(q?.label).trim(), content: str(q?.content) })) : []);
    if (y === null || years.has(y) || qs.some((q) => !q.label || q.label.length > 40 || q.content.length > 5000) || new Set(qs.map((q) => q.label)).size !== qs.length) {
      bad++;
      continue;
    }
    years.add(y);
    qs.forEach((q, i) => out.push({ year: y, label: q.label, content: q.content, sort: i + 1 }));
  }
  return { asg: out, bad };
}
/** 공통과제 학생 답 → 과제 이름별 답. firstLabel = 그 학년도 첫 과제 이름(옛 단일 글을 담을 곳) */
export function asgAnswersOf(raw: unknown, firstLabel: string | null): { answers: { label: string; answer: string }[]; long: boolean; single: boolean } {
  const s = str(raw);
  if (s.trim() === "") return { answers: [], long: false, single: false };
  let v: unknown;
  try { v = JSON.parse(s); } catch { v = undefined; }
  let pairs: [string, string][];
  let single = false;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    pairs = Object.entries(v as Row).filter(([, a]) => str(a) !== "").map(([k, a]) => [k.trim(), typeof a === "string" ? a : JSON.stringify(a)]);
  } else {
    single = true;
    pairs = [[firstLabel ?? "공통과제", s]];
  }
  const long = pairs.some(([k, a]) => !k || k.length > 40 || a.length > 20000);
  return { answers: long ? [] : pairs.map(([label, answer]) => ({ label, answer })), long, single };
}

/** 모의면접 날짜 한 줄의 넣지 못하는 까닭(없으면 null) — 0023 제약과 같은 규칙 */
export function dayBadOf(r: Row): string | null {
  const br = Array.isArray(r.breaks) ? r.breaks : [], iv = Array.isArray(r.interviewers) ? r.interviewers : [];
  if (yearOf(r.year_raw) === null) return "bad_year";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(r.day_date))) return "bad_date";
  if (str(r.category).length > 20 || br.length > 60 || iv.length > 20) return "too_long";
  if (!HHMM.test(str(r.start_time)) || !HHMM.test(str(r.end_time)) || str(r.start_time) >= str(r.end_time)) return "bad_time";
  if (![20, 30].includes(Number(r.slot_minutes))) return "bad_value";
  if ([...br, ...iv].some((x) => typeof x !== "string")) return "bad_value";
  return null;
}
/** 모의면접 칸 한 줄의 넣지 못하는 까닭(학생·날짜는 옮기기가 따로 봄) */
export function slotBadOf(r: Row): string | null {
  if (!HHMM.test(str(r.slot_time))) return "bad_time";
  if (str(r.interviewer).length < 1 || str(r.interviewer).length > 40) return "too_long";
  if (![1, 2].includes(Number(r.round))) return "bad_value";
  return null;
}
/** 공통면접질문·학교 표시·모의면접 학교 한 줄의 까닭(질문 1~2000자, 학교 1~60자, 면접일 글 40자, 학년도 20xx) */
export function freeBadOf(r: Row): string | null {
  if (yearOf(r.year_raw) === null) return "bad_year";
  if (str(r.school).length < 1 || str(r.school).length > 60) return "bad_school";
  if (r.t === "ciq" && (str(r.question).length < 1 || str(r.question).length > 2000)) return "too_long";
  if (r.t === "mss" && str(r.actual_date).length > 40) return "too_long";
  return null;
}

/** 옮기기 derive: 원본 줄에 칸을 더한다(줄 수 그대로) */
export function deriveYsie(rows: Row[]): void {
  const objs = new Map(rows.filter((r) => r.t === "obj" && r.bucket === OLD_REC_BUCKET).map((r) => [str(r.name), r]));
  const schSet = rows.find((r) => r.t === "set" && r.key === "schools" && !r.dup);
  const schoolNames = schSet ? schoolsOf(schSet.value).schools.map((s) => str(s.name)) : [];
  const asgSet = rows.find((r) => r.t === "set" && r.key === "common_assignments" && !r.dup);
  const asg = asgSet ? assignmentsOf(asgSet.value) : { asg: [], bad: 0 };
  const stu = new Map<string, Row>();
  for (const r of rows) if (r.t === "student") { stu.set(str(r.id), r); if (str(r.link)) stu.set(str(r.link), r); }
  for (const r of rows) {
    const t = r.t;
    if (t === "student") {
      const p = recPathOf(r.rlink), o = p ? objs.get(p) : undefined;
      const long = STUDENT_MAX.filter(([k, , n]) => str(r[k]).length > n).map(([, col]) => col);
      if (p && p.split("/").pop()!.length > 200) long.push("record_link(파일 이름)");
      const changed = [["r1", "result_1st"], ["r2", "result_2nd"], ["rf", "result_final"]].filter(([k]) => resultOf(r[k]) !== str(r[k])).map(([, col]) => col);
      if (str(r.status) !== "" && statusOf(r.status) !== str(r.status)) changed.push("cover_letter_status");
      Object.assign(r, { rpath: p, rsize: o ? Number(o.size ?? 0) : 0, robj: !!o, rat: o?.at ?? null, link_ok: YSIE_LINK_RE.test(str(r.link)),
        link9: /^[A-Za-z0-9]{9}$/.test(str(r.link)), long_fields: long, changed_fields: changed });
    } else if (t === "iq") Object.assign(r, interviewOf(r));
    else if (t === "basis") {
      const st = stu.get(str(r.link));
      Object.assign(r, basisOf(r.details_raw, r.total_raw, r.report), { target_differs: !!st && str(st.target) !== str(r.target) });
    } else if (t === "set" && r.key === "schools") {
      const s = schoolsOf(r.value);
      Object.assign(r, { schools: s.schools, schools_bad: s.bad });
    } else if (t === "set" && r.key === "common_assignments") {
      Object.assign(r, r === asgSet ? { asg: asg.asg, asg_bad: asg.bad } : { asg: [], asg_bad: 0 });
    } else if (t === "asga") {
      const st = stu.get(str(r.link)), y = yearOf(r.year_raw) ?? yearOf(st?.year_raw);
      const first = asg.asg.find((a) => a.year === y)?.label ?? null;
      const a = asgAnswersOf(r.answer_raw, first);
      Object.assign(r, { answers: a.answers, ans_long: a.long, ans_single: a.single, year: y });
    } else if (t === "mid") Object.assign(r, { bad: dayBadOf(r), year: yearOf(r.year_raw) });
    else if (t === "mis") Object.assign(r, { bad: slotBadOf(r) });
    else if (t === "ciq" || t === "cif" || t === "mss") Object.assign(r, { bad: freeBadOf(r), year: yearOf(r.year_raw) });
    else if (t === "obj" && r.bucket === OLD_MAT_BUCKET) Object.assign(r, matOf(str(r.name), schoolNames));
  }
}
/** 옛 입학요강 파일 한 줄 → 보이는 이름·종류·학교. pdf = 옛 화면이 보이던 파일(.pdf), folder = 폴더 안(옛 화면은 맨 위만 보임) */
export function matOf(name: string, schools: string[]) {
  const dname = matNameOf(name), school = matSchoolOf(dname, schools);
  return { pdf: name.endsWith(".pdf"), folder: name.includes("/"), dname, kind: matKindOf(dname), school: school.length <= 60 ? school : "",
    name_latin: /[A-Za-z]/.test(dname.replace(/\.pdf$/, "")) };
}
