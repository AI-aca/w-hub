// 실전특강 바뀐 내역(0020 class.change_log) — 남기기 · 담당 강사 범위 · 화면에 보일 한국어 이름을 이 한 곳에서.
// 남기는 곳: 성적 칸(areas/weekly/actions.ts recordSave·recordsPaste), 시간표(areas/class/timetable.ts·cells.ts), 진도(plan.ts), 반편성(roster.ts),
//   설정(setup.ts·cells.ts), 평가 기준·만점(weekly/actions.ts)·커트라인·지망·총평(weekly/report.ts)·옮겨 온 횟수(weekly/carried.ts), 되돌리기(areas/class/log.ts).
// 0020 이 아직 없는 DB 면 남기지 않고 지나간다(changeLogReady — 0019 paperLogReady 와 같은 방식). 그래서 서버 함수가 0020 보다 먼저 나가도
//   지금 화면의 저장은 그대로 된다. 바뀐 내역 조회는 반 이동 내역(core.audit_log)만, 되돌리기는 503 not_ready.
import type { Tx } from "./db.ts";
import { pointsOf, RULES_DEF } from "./weekly_eval.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { classNameOf, STATUS_KO } from "./class_log.ts";
import { SAME_AS_MATH } from "./class_sci.ts";
import { josa } from "./josa.ts";
import { EV } from "./class_words.ts";
import { actPoint } from "./week_score.ts";
import { GROUPS } from "./weekly_admit.ts";
import { fail, numIn } from "./util.ts";

let has0020 = false;
/** 0020(class.change_log)이 있는가. 한 번 있으면 기억한다(없으면 다음에 다시 봄 — 서버를 끄지 않고 0020 을 넣어도 알아챔) */
export async function changeLogReady(tx: Tx): Promise<boolean> {
  if (has0020) return true;
  const [r] = await tx`select to_regclass('class.change_log') is not null as ok`;
  has0020 = r.ok === true;
  return has0020;
}

export type Target = "record" | "slot" | "slot_cell" | "session" | "session_cell" | "week" | "curr" | "roster" | "course" | "term" | "subject" | "class"
  | "rules" | "mock_max" | "cut" | "hope" | "report" | "carried";
export type Kind = "edit" | "paste" | "add" | "delete" | "undo" | "bulk" | "order";
export interface Change {
  course_id: number; term_id?: number | null; target: Target; kind: Kind; field?: string;
  session_id?: number | null; class_id?: number | null; subject_id?: number | null; student_id?: string | null; ref_id?: number | null;
  before: unknown; after: unknown; row_new?: boolean; label?: string;
}

/** 여러 줄을 한 번에 남긴다(붙여넣기 200칸도 질의 하나). 0020 전이면 아무것도 하지 않는다. 돌려줌: 남긴 줄 번호(차례대로) */
export async function logChanges(tx: Tx, ws: string, email: string, list: Change[]): Promise<number[]> {
  if (!list.length || !(await changeLogReady(tx))) return [];
  const rows = list.map((c) => ({
    workspace_id: ws, course_id: c.course_id, term_id: c.term_id ?? null, target: c.target, kind: c.kind, field: (c.field ?? "").slice(0, 30),
    session_id: c.session_id ?? null, class_id: c.class_id ?? null, subject_id: c.subject_id ?? null, student_id: c.student_id ?? null, ref_id: c.ref_id ?? null,
    before: tx.json((c.before ?? null) as never), after: tx.json((c.after ?? null) as never), row_new: c.row_new === true,
    label: (c.label ?? "").slice(0, 200), email,
  }));
  return (await tx`insert into class.change_log ${tx(rows)} returning id::int as id`).map((r) => r.id as number);
}

/** 두 값이 같은가(기록·충돌 확인용): 숫자 글자·숫자, null·빈 글자, {id,name}·번호를 같은 것으로 */
export function same(a: unknown, b: unknown): boolean {
  const k = (v: unknown): string => {
    if (v == null || v === "") return "";
    if (typeof v === "object" && !Array.isArray(v) && "id" in (v as Record<string, unknown>)) return k((v as Record<string, unknown>).id);
    if (typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()))) return `n${Number(v)}`;
    if (typeof v === "boolean") return `b${v}`;
    return typeof v === "string" ? `s${v.trim()}` : `j${JSON.stringify(v)}`;
  };
  return k(a) === k(b);
}

/** 한 줄의 칸들을 비교해 바뀐 칸만 기록 줄로(나머지 열쇠는 base) */
export function diffs(base: Omit<Change, "field" | "before" | "after">, before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]): Change[] {
  return fields.filter((f) => !same(before[f], after[f])).map((f) => ({ ...base, field: f, before: before[f] ?? null, after: after[f] ?? null }));
}

// ---- 담당 강사 범위 ----------------------------------------------------------------------------------------------
export interface TeacherScope { staff: string; classes: Set<number>; cells: Set<string> }
/** 담당 강사(편집까지인 계정)가 고칠 수 있는 범위. 원장·관리(admin 이상) = null(제한 없음).
 *  편집 계정이 강사(org.staff.email)로 이어져 있고 그 학기(term_id) 또는 과정(course_id, 모든 학기)에 맡은 칸(날짜별 회차 칸·요일 틀 칸)이 있으면
 *  → 그 강사 · 맡은 반 · 맡은 '반:과목'. 이어져 있지 않거나 맡은 칸이 없으면 null(담당 강사가 아님 — 지금 동작과 같음).
 *  term_id 를 주면 고른 학기에 맡은 반만 '자기 반'이다(반편성 · 반 옮기기 · 담임 = 원장님 12-30, 주간 기록 · 평가 · 시간표 · 진도 · 지망 학교 · 총평 = 총괄 결정 12-31 — 지난 학기에만 맡은 선생님이 이번 학기 것을 제한 없이 고치던 것).
 *    그 학기에는 맡은 칸이 없고 다른 학기에만 있으면 '맡은 반이 없는 담당 강사'(빈 범위)로 본다 — null 이면 도리어 모두 고칠 수 있게 되므로. 그 학기 시간표에 선생님이 아직 하나도 없으면(새 학기 준비) 전처럼 — 반편성 쪽은 과정의 모든 학기로 보고, 학기만 주는 쪽(시간표 만들기 등)은 제한이 없다.
 *  첫 화면·과목 경보의 '내 담당'(areas/weekly/focus.ts mineOf: 강사로 이어져 있고 그 학기에 맡은 칸이 있음)과 같은 생각이다. */
export async function teacherScope(tx: Tx, ws: string, me: Me, acc: AreaAccess | null, f: { term_id?: number; term_ids?: number[]; course_id?: number }): Promise<TeacherScope | null> {
  if (me.is_owner || !acc || ROLE_RANK[acc.role] >= ROLE_RANK.admin) return null;
  const [s] = await tx`select id from org.staff where workspace_id = ${ws} and email = ${me.email} limit 1`;
  if (!s) return null;
  const staff = String(s.id);
  const cellsOf = (terms: number[]) => tx`select c.class_id::int as class_id, c.subject_id::int as subject_id from class.session_cells c join class.sessions x on x.id = c.session_id
                        where x.term_id = any(${terms}::bigint[]) and x.kind = 'class' and c.staff_id = ${staff}
                        union select c.class_id::int, c.subject_id::int from class.slot_cells c join class.slots x on x.id = c.slot_id
                        where x.term_id = any(${terms}::bigint[]) and c.staff_id = ${staff}`;
  const allOf = async () => (await tx`select id::int as id from class.terms where course_id = ${f.course_id ?? null}::bigint or course_id = (select x.course_id from class.terms x where x.id = ${f.term_id ?? null}::bigint)`).map((r) => r.id as number);
  let rows = await cellsOf(f.term_ids ?? (f.term_id != null ? [f.term_id] : await allOf()));
  if (!rows.length) {
    if (f.term_id == null) return null;
    const other = await cellsOf(await allOf());
    if (!other.length) return null;
    if (!await hasStaff(tx, f.term_id)) { if (f.course_id == null) return null; rows = other; }
  }
  return { staff, classes: new Set(rows.map((r) => r.class_id as number)), cells: new Set(rows.filter((r) => r.subject_id != null).map((r) => `${r.class_id}:${r.subject_id}`)) };
}
export const NOT_HERE = "이 학기 시간표에 맡은 칸이 없어 고칠 수 없습니다. 실전특강 관리 선생님께 요청하세요.";
/** 학기 전체에 걸리는 저장(시간표 줄 · 복습 점수 · 회차 빼기): 이 과정의 다른 학기에만 맡은 칸이 있는 선생님(빈 범위)이면 막는다(총괄 결정 12-31). 그 밖에는 범위를 돌려준다 */
export async function mustTeach(tx: Tx, ws: string, me: Me, acc: AreaAccess | null, term_id: number): Promise<TeacherScope | null> {
  const sc = await teacherScope(tx, ws, me, acc, { term_id });
  if (sc && !sc.classes.size) fail(NOT_HERE, 403, "not_mine");
  return sc;
}
/** 화면이 같은 것을 미리 알게(classTerm): 내가 이 과정의 다른 학기 시간표에 맡은 칸이 있는가. 없으면 아무 칸도 더하지 않는다 */
export async function ownElse(tx: Tx, ws: string, me: Me, term: { id: number; course_id: number }): Promise<{ own_else?: true }> {
  const [r] = await tx`with me as (select id from org.staff where workspace_id = ${ws} and email = ${me.email} limit 1), ts as (select id from class.terms where course_id = ${term.course_id} and id <> ${term.id})
    select exists (select 1 from class.session_cells c join class.sessions x on x.id = c.session_id where x.term_id in (select id from ts) and x.kind = 'class' and c.staff_id = (select id from me))
      or exists (select 1 from class.slot_cells c join class.slots x on x.id = c.slot_id where x.term_id in (select id from ts) and c.staff_id = (select id from me)) as ok`;
  return r?.ok ? { own_else: true } : {};
}
/** 그 학기 시간표(요일 틀 · 날짜별 회차)에 선생님을 정한 칸이 하나라도 있는가 */
async function hasStaff(tx: Tx, term: number): Promise<boolean> {
  const [r] = await tx`select exists (select 1 from class.session_cells c join class.sessions x on x.id = c.session_id where x.term_id = ${term} and x.kind = 'class' and c.staff_id is not null)
                         or exists (select 1 from class.slot_cells c join class.slots x on x.id = c.slot_id where x.term_id = ${term} and c.staff_id is not null) as ok`;
  return !!r?.ok;
}
/** 화면이 고른 학기(반편성 · 반 옮기기 · 담임이 '자기 반'을 볼 때). 이 과정의 학기가 아니면 막고, 보내지 않으면(옛 화면 · 학생 화면) undefined = 과정의 모든 학기 */
export async function pickedTerm(tx: Tx, cid: number, v: unknown): Promise<number | undefined> {
  if (v == null || v === "" || v === 0) return undefined;
  const n = numIn(v, "학기", 1);
  const [t] = await tx`select id from class.terms where id = ${n} and course_id = ${cid}`;
  if (!t) fail("이 과정의 학기가 아닙니다.");
  return n;
}
/** 성적 칸(회차 × 반)을 이 계정이 고칠 수 있는가: 담당 강사(teacherScope 가 범위를 주는 계정)는 그 칸의 강사가 자기일 때만(강사를 정하지 않은 칸도 아님).
 *  원장·관리·강사 연결 없는 편집 계정·이 과정의 어느 학기에도 맡은 칸이 없는 계정(또는 시간표에 선생님이 아직 하나도 없는 학기)은 teacherScope 가 null → 모두. 되돌리기(lib/class_undo.ts)와 같은 규칙. */
export async function mustOwnCell(tx: Tx, ws: string, me: Me, acc: AreaAccess | null, c: { session_id: number; class_id: number; term_id: number }): Promise<void> {
  const sc = await teacherScope(tx, ws, me, acc, { term_id: c.term_id });
  if (sc) mustOwn((await tx`select 1 from class.session_cells where session_id = ${c.session_id} and class_id = ${c.class_id} and staff_id = ${sc.staff}`).length > 0);
}
export const NOT_MINE = "담당하신 반·과목의 칸만 고칠 수 있습니다.";
export function mustOwn(ok: boolean): void {
  if (!ok) fail(NOT_MINE, 403, "not_mine");
}
/** 이 학생을 고칠 수 있는가: 맡은 반 학생 + 아직 반이 없는(미배정) 학생 — 미배정은 남의 반 학생이 아니다(자기가 넣은 학생을 자기 반에 넣고, 잘못 넣었으면 스스로 뺄 수 있게) */
export const ownKid = (sc: TeacherScope, now: number | null): boolean => now == null || sc.classes.has(now);
/** 반을 옮길 때의 ownKid: 다른 선생님 반의 학생이면 막고, 지금 어느 반이라 안 되는지 · 누구에게 부탁할지 알린다(총괄 결정 12-29) */
export async function mustOwnMove(tx: Tx, sc: TeacherScope, now: number | null): Promise<void> {
  if (ownKid(sc, now)) return;
  const c = await classNameOf(tx, now);
  fail(`${josa(c, "은")} 선생님이 맡은 반이 아니어서 이 학생을 옮길 수 없습니다. ${c} 담당 선생님이나 실전특강 관리 선생님께 요청하세요.`, 403, "not_mine");
}
/** 고칠 수 있는 학생을 이 반으로 넣을 수 있는가: 어느 반이든 된다 — 맡지 않은 반이면 화면이 넣기 전에 알리고 묻는다(원장님 결정 12-29, 맡은 반은 ownClasses).
 *  맡은 반 학생을 미배정으로 비우는 것만 막는다(전과 같음) */
export function mustOwnTo(now: number | null, to: number | null): void {
  mustOwn(to != null || now == null);
}
/** 화면이 '맡지 않은 반입니다'를 물을 때 보는 맡은 반 번호(고른 학기 — 반편성 저장과 같은 범위). null = 묻지 않음(원장 · 관리 · 맡은 칸이 없는 계정) */
export async function ownClasses(tx: Tx, ws: string, me: Me, acc: AreaAccess | null, cid: number, term?: number): Promise<number[] | null> {
  const sc = await teacherScope(tx, ws, me, acc, { course_id: cid, term_id: term });
  return sc ? [...sc.classes] : null;
}

// ---- 한국어 이름(바뀐 내역 조회가 그대로 보여 준다) ----------------------------------------------------------------
export const TARGET_KO: Record<Target, string> = {
  record: "성적", slot: "요일별 시간표", slot_cell: "요일별 시간표 칸", session: "날짜별 수업", session_cell: "날짜별 수업 칸", week: "진도 주차", curr: "진도",
  roster: "반편성", course: "과정", term: "학기", subject: "과목", class: "반", rules: "평가·경보 기준", mock_max: "회차별 만점", cut: "커트라인", hope: "지망", report: "학생 리포트", carried: "날짜 모르는 지난 기록",
};
export const KIND_KO: Record<Kind, string> = { edit: "고침", paste: "붙여넣기", add: "추가", delete: "삭제", undo: "되돌리기", bulk: "한꺼번에 만들기", order: "순서 바꿈" };
const CELL_F = { subject_id: "과목", staff_id: "선생님", note: "메모", "": "칸" };
const PLAN_KO = Object.fromEntries([1, 2, 3].flatMap((n) => [["title", "제목"], ["academy", "학원에서 할 일"], ["home", "가정에서 할 일"], ["goal", "목표"]].map(([f, l]) => [`p${n}_${f}`, `실행 계획 ${n} ${l}`])));
export const FIELD_KO: Partial<Record<Target, Record<string, string>>> = {
  record: { att: "출결", book: "교재", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act: "발표", test: "테스트", mock: `${EV} 원점수`, act_g: "발표",
    ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`rv${i + 1}`, `복습 ${i + 1}회`])) }, // 복습 점수(한 항목씩 쓰기의 복습 표) — 보기만
  slot: { weekday: "요일", start_t: "시작", end_t: "끝", "": "시간대" },
  slot_cell: CELL_F, session_cell: CELL_F,
  session: { on_date: "날짜", start_t: "시작", end_t: "끝", kind: "구분", week_label: "주차 이름", note: "메모", important: "중요", mock: `${EV} 회차`, "": "회차" },
  week: { label: "주차 이름", "": "주차" }, curr: { content: "진도", important: "중요" },
  roster: { class_id: "반", sci_class_id: "과학 반", status: "수강 상태", alg: "반편성 대수", geo: "반편성 기하", com: "반편성 조합", note: "메모", prev_class: "지난 반", homeroom_staff_id: "학생 담임", "": "수강" },
  course: { name: "이름", school_year: "학년도", split_sci: "수학 반과 과학 반을 따로 둠", sort: "순서", active: "목록에 보이기" }, term: { name: "이름", starts_on: "시작일", ends_on: "끝일", sort: "순서", "": "학기" },
  subject: { name: "이름", category: "구분", emoji: "과목 앞 그림 글자", sort: "순서", active: "목록에 보이기", "": "과목" },
  class: { name: "이름", short: "짧은 이름", sort: "순서", active: "목록에 보이기", homeroom_staff_id: "담임", cap: "정원", rank_grp: "같이 석차 낼 반", "": "반" },
  rules: { "*": "평가·경보 기준" }, mock_max: { max_score: "만점" }, cut: Object.fromEntries(GROUPS.map((g, i) => [`g${i}`, g])),
  hope: { hope1: "1지망", hope2: "2지망" }, report: { body: "총평", all: "총평 · 실행 계획", hide: "리포트", back: "리포트 되살림", purge: "리포트 정말 삭제", ...PLAN_KO }, carried: { abs: "결석", late: "지각", book: "교재 미지참", beh: "태도 지적" },
};
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const RULE_KO: Record<string, string> = { att: "출석", book: "교재", beh: "태도", act: "발표", hw: "과제", test: "테스트", mock: "평가" };

/** 기록 값 → 화면 글자. 빈 값은 '빈칸' */
export function valueKo(target: string, field: string, v: unknown): string {
  if (v == null || v === "") return field === "sci_class_id" ? SAME_AS_MATH : "빈칸";
  if (typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if ("name" in o && "id" in o) return String(o.name ?? "") || "빈칸";
    if (target === "rules") {
      const w = (o.weights ?? {}) as Record<string, number>, cw = (o.cat_weights ?? {}) as Record<string, number>;
      const how = [o.mock_mode === "subject" ? "모의 과목별" : "", o.act_mode === "count" ? "발표 횟수로 셈" : o.act_mode === "grade" ? "발표 0~5점으로 셈" : "", o.test_mode === "week" ? "테스트 수업마다" : "",
        o.review_n != null && Number(o.review_n) !== 2 ? `복습 ${o.review_n}차` : "",
        ...(o.points ? ([["abs", "결석 −"], ["late", "지각 −"], ["book", "교재 −"], ["beh", "태도 −"], ["act", "발표 +"]] as const).filter(([k]) => pointsOf(o.points)[k] !== RULES_DEF.points[k]).map(([k, l]) => `${l}${pointsOf(o.points)[k]}`) : [])].filter(Boolean);
      return `${Object.entries(w).map(([k, x]) => `${RULE_KO[k] ?? k} ${x}`).join(" · ")} / 수학 ${cw["수학"] ?? 60} : 과학 ${cw["과학"] ?? 40}${how.length ? ` / ${how.join(" · ")}` : ""}`;
    }
    const parts = [o.subject, o.staff].map((x) => (x && typeof x === "object" ? String((x as Record<string, unknown>).name ?? "") : "")).filter(Boolean);
    if ("note" in o && o.note) parts.push(String(o.note));
    if ("on_date" in o) parts.unshift(String(o.on_date));
    if ("label" in o && o.label) parts.push(String(o.label));
    if ("weekday" in o) parts.unshift(`${WD[Number(o.weekday)] ?? ""} ${o.start_t ?? ""}`.trim());
    return parts.join(" · ") || "빈칸";
  }
  if (typeof v === "boolean") {
    if (target === "record" && field === "book") return v ? "미지참" : "지참";
    if (field === "important") return v ? "중요" : "보통";
    if (field === "active") return v ? "보임" : "숨김";
    if (field === "mock") return v ? `${EV} 회차` : "아님";
    return v ? "예" : "아니오";
  }
  if (target === "record" && field === "act_g") return String(actPoint(v, null) ?? v); // 발표 칸에 전에 넣은 A · B · C — 화면의 칸과 같은 숫자로
  if (target === "roster" && field === "status") return STATUS_KO[String(v)] ?? String(v);
  if (target === "session" && field === "kind") return v === "holiday" ? "휴강" : "수업";
  if (target === "slot" && field === "weekday") return WD[Number(v)] ?? String(v);
  return String(v);
}

/** 반편성 기록의 종류 이름: 반 이동 · 수강 빼기 · 다시 수강 · 수강 추가(반 이동 내역 rosterHistory 와 같은 말) */
export function kindKo(target: string, kind: string, field: string, after: unknown): string {
  if (target === "roster" && kind !== "undo") {
    if (kind === "add") return "수강 추가";
    if (field === "class_id" || field === "sci_class_id") return "반 이동";
    if (field === "status") return after === "left" ? "수강 빼기" : "다시 수강";
  }
  return KIND_KO[kind as Kind] ?? kind;
}

/** 값 → {id, name}(그때 이름으로 남길 때). 번호가 없으면 null */
export async function refName(tx: Tx, table: "classes" | "subjects" | "staff", id: unknown): Promise<{ id: number | string; name: string } | null> {
  if (id == null || id === "") return null;
  const [r] = table === "staff" ? await tx`select id, name from org.staff where id = ${String(id)}`
    : table === "classes" ? await tx`select id::int as id, name from class.classes where id = ${Number(id)}`
    : await tx`select id::int as id, name from class.subjects where id = ${Number(id)}`;
  return r ? { id: r.id as number | string, name: String(r.name) } : { id: id as number | string, name: "" };
}

/** 반편성 칸 바뀐 내역: 반(그때 이름 {id, name})·수강 상태·반편성 점수 셋·메모 중 바뀐 칸마다 한 줄(rosterSave 옛 길·칸 길·되돌리기 공용) */
export const ROSTER_LOG_FIELDS = ["class_id", "sci_class_id", "status", "alg", "geo", "com", "note", "prev_class", "homeroom_staff_id"];
export async function rosterLog(tx: Tx, ws: string, email: string, courseId: number, studentId: string, kind: "edit" | "undo",
  before: Record<string, unknown>, after: Record<string, unknown>, /** 담임을 적은 학기(0057) — 담임 줄에만 학기를 남긴다 */ homeTerm: number | null = null, /** 그 학기에 처음 적음(되돌리면 다시 이어받음) */ homeNew = false): Promise<number[]> {
  const list: Change[] = [];
  const [ht] = homeTerm != null && !same(before.homeroom_staff_id, after.homeroom_staff_id) ? await tx`select name from class.terms where id = ${homeTerm}` : [];
  for (const f of ROSTER_LOG_FIELDS) {
    if (same(before[f], after[f])) continue;
    const ref = f === "class_id" || f === "sci_class_id" ? "classes" : f === "homeroom_staff_id" ? "staff" : null; // 반·담임은 그때 이름 {id, name}
    list.push({ course_id: courseId, target: "roster", kind, field: f, student_id: studentId, ...(ht && f === "homeroom_staff_id" ? { term_id: homeTerm, label: String(ht.name), row_new: homeNew } : {}),
      before: ref ? await refName(tx, ref, before[f]) : before[f] ?? null, after: ref ? await refName(tx, ref, after[f]) : after[f] ?? null });
  }
  return await logChanges(tx, ws, email, list);
}
