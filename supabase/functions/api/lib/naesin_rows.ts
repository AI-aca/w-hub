// 내신 성적 입력(5-B) 공통: 응시 줄 읽기·칸 값 검사·변경 기록·변경 번호. 서버 액션(areas/naesin/rows.ts·sync.ts·roster.ts)이 같이 쓴다.
// 원본(53번 C-11~C-13, 서버 resultAdd·resultCell·resultDelete·resultUndo)과 같은 일을 하되 입력자는 로그인 계정(D-02), 학생은 명부(D-03).
// 잠금 순서(모든 쓰기 같음, 4-B 검수 15-9 #3): 시험 줄(for no key update) → 응시 줄(for update) → 변경 번호(assessments.rev, 같은 시험 줄).
import type { Tx } from "./db.ts";
import { eun, fail, str, strIn } from "./util.ts";
import { GRADES, scoreBad, STATUSES } from "./naesin_calc.ts";
import { sameNamesOf, tagged } from "./same_name.ts";

/** 0014 칸(assess.attempts.deleted_at)이 있는지. 서버가 0014 보다 먼저 나가도 지금 화면(학생 탭·학교 저장)이 멈추지 않게 확인한다.
 *  있다는 답만 기억한다(0014 를 나중에 실행하면 다음 요청부터 바로 씀). */
let has0014 = false;
export async function naesinReady(tx: Tx): Promise<boolean> {
  if (has0014) return true;
  const [r] = await tx`select exists (select 1 from pg_attribute where attrelid = to_regclass('assess.attempts') and attname = 'deleted_at' and not attisdropped) as ok`;
  has0014 = r.ok === true;
  return has0014;
}

/** 칸 이름(화면·변경 기록과 같음). 원본 칸: school_name·grade·student_name·score·detail_subject·achievement·rank_grade·status·teacher·memo */
export const FIELDS = ["school_id", "grade_at", "student_id", "detail_subject", "score", "status", "achievement", "rank_grade", "teacher_name", "memo"] as const;
export type Field = typeof FIELDS[number];
export const FIELD_KO: Record<Field, string> = {
  school_id: "학교", grade_at: "학년", student_id: "이름", detail_subject: "상세 과목", score: "점수", status: "상태",
  achievement: "성취도", rank_grade: "등급", teacher_name: "담당 선생님", memo: "비고",
};
export const isField = (v: unknown): v is Field => (FIELDS as readonly string[]).includes(String(v));
/** 붙여넣기로 바꿀 수 있는 칸(학교·학년·이름은 명부·학교 목록에서 골라야 해서 빼고, 줄 추가도 하지 않는다) */
export const PASTE_FIELDS: Field[] = ["score", "status", "detail_subject", "achievement", "rank_grade", "teacher_name", "memo"];
/** 글 칸 한도(DB 표의 한도와 같음). 넘으면 자르지 않고 거절한다 — 비고 560자가 알림 없이 500자로 잘려 저장되던 것(틀84) */
export const TEXT_MAX: Partial<Record<Field, number>> = { detail_subject: 20, achievement: 10, rank_grade: 10, teacher_name: 40, memo: 500 };
const TEXT_WHAT: Partial<Record<Field, string>> = { detail_subject: "상세 과목은", achievement: "성취도는", rank_grade: "등급은", teacher_name: "담당 선생님은", memo: "비고는" };

export interface NRow {
  id: number; school_id: number; school_name: string; level: string; grade_at: string; student_id: string | null; name: string; name_no: number;
  detail_subject: string; score: number | null; status: string; achievement: string; rank_grade: string; teacher_name: string; memo: string;
  ver: number; updated_at: string; updated_by: string; by_name: string; source: string; deleted: boolean;
  /** 명단에서 뺀 학생의 줄(그럴 때만 있음) — '점수 안 넣은 줄만' 보기에서 뺀다(lib/naesin_blank.ts 와 같은 셈) */
  off?: true;
}

/** 이 시험에 보이는 학생들의 명부 판 번호를 모두 더한 수: 이름 · 학교처럼 명부에서 고친 것은 시험의 변경 번호가 오르지 않아, 5초 확인이 이것으로 안다(모의고사 lib/mock_data.ts 와 같은 꼴) */
export async function peopleSum(tx: Tx, examId: number): Promise<number> {
  const [r] = await tx`select coalesce(sum(s.ver), 0)::float as n from assess.attempts a join people.students s on s.id = a.student_id where a.assessment_id = ${examId} and a.kind = 'naesin' and a.deleted_at is null`;
  return Number(r.n);
}

/** 줄 읽기: 시험 하나 전부(삭제 안 된 줄) · 번호 목록 · 어느 시각 이후 바뀐 줄(삭제 포함. renamed = 그사이 명부를 고친 학생의 줄도). 이름은 명부 학생 이름, 명부 밖 보존용 줄은 옛 이름 글자 */
export async function rowsOf(tx: Tx, examId: number, opt: { ids?: number[]; since?: string; renamed?: boolean } = {}): Promise<NRow[]> {
  const ids = opt.ids ?? null, since = opt.since ?? null, renamed = opt.renamed === true;
  const rows = await tx`
    select a.id::int as id, a.school_id::int as school_id, coalesce(sc.name, a.school_name_at) as school_name, coalesce(sc.level, left(a.grade_at, 1)) as level, a.grade_at,
           a.student_id::text as student_id, coalesce(s.name, a.taker_name) as name, coalesce(s.name_no, a.taker_no)::int as name_no,
           a.detail_subject, a.score::float8 as score, a.status, a.achievement, a.rank_grade, a.teacher_name, a.memo, a.ver,
           a.updated_at, a.updated_by, coalesce(u.name, '') as by_name, a.source, a.deleted_at is not null as deleted, coalesce(s.status, 'active') <> 'active' as off
    from assess.attempts a left join org.schools sc on sc.id = a.school_id left join people.students s on s.id = a.student_id
         left join core.users u on u.email = a.updated_by
    where a.assessment_id = ${examId} and a.kind = 'naesin'
      and (${ids === null} or a.id = any(${ids ?? []}::bigint[]))
      and (${since !== null} or ${ids !== null} or a.deleted_at is null)
      and (${since === null} or a.updated_at > nullif(${since ?? ""}::text, '')::timestamptz - interval '30 seconds'
        or (${renamed} and a.deleted_at is null and s.updated_at > nullif(${since ?? ""}::text, '')::timestamptz - interval '30 seconds'))
    order by sc.sort, school_name, a.grade_at, name, name_no, a.id`;
  return rows.map(({ off, ...r }) => (off ? { ...r, off } : r)) as unknown as NRow[];
}

/** 이 시험에 보이는 학생(삭제 안 된 줄의 명부 학생)의 같은 이름 구별 글(학생 번호 → 글, lib/same_name.ts). 화면에는 same 으로 준다 —
 *  줄이 늘거나 줄면 바뀌지 않은 줄의 글도 달라지므로 줄마다가 아니라 시험 전체의 것을 준다. more = 함께 보이는 다른 학생(이름 찾기 후보 · 삭제한 줄) */
export async function tagsOf(tx: Tx, examId: number, more: (string | null)[] = []): Promise<Record<string, string>> {
  const ids = (await tx`select distinct student_id::text as id from assess.attempts where assessment_id = ${examId} and kind = 'naesin' and deleted_at is null and student_id is not null`).map((r) => r.id as string);
  return await sameNamesOf(tx, [...new Set([...ids, ...more.filter((x): x is string => !!x)])]);
}
/** 알림 글에 적는 이름(화면 표와 같은 구별 글). 명부 밖 보존용 줄은 옛 이름 글자 그대로 */
export const nameIn = (tags: Record<string, string>, r: Pick<NRow, "student_id" | "name" | "name_no">): string => (r.student_id ? tagged(tags, r.student_id, r.name) : `${r.name}${r.name_no || ""}`);
export const labelIn = (tags: Record<string, string>, r: NRow): string => `${r.school_name} ${r.grade_at} ${nameIn(tags, r)}`;

/** 응시 줄 하나를 잠그고 읽는다(같은 줄 동시 저장은 차례로 — 나중 요청은 앞 요청이 쓴 값을 보고 충돌을 판단) */
export async function lockRow(tx: Tx, examId: number, id: unknown): Promise<NRow> {
  const n = Number(id);
  if (typeof id === "boolean" || Array.isArray(id) || !Number.isSafeInteger(n)) fail("줄을 고르세요.");
  const [t] = await tx`select id from assess.attempts where id = ${n} and assessment_id = ${examId} and kind = 'naesin' for update`;
  if (!t) fail("이 시험의 줄이 아닙니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return (await rowsOf(tx, examId, { ids: [n] }))[0];
}

/** 변경 번호 +1(다른 분 화면이 5초마다 이것으로 새 입력을 알아챔, 원본 results_rev). 같은 시험 줄을 이미 잠갔으므로 순서가 바뀌지 않는다 */
export async function bump(tx: Tx, examId: number, by: string): Promise<number> {
  const [r] = await tx`update assess.assessments set rev = rev + 1, updated_at = now(), updated_by = ${by} where id = ${examId} returning rev`;
  return r.rev as number;
}

/** 변경 기록 한 줄(칸 단위, 원본 results_log). 줄 상태 바뀜(추가·삭제·되살리기)은 field '' 와 before/after = {deleted} */
export async function logRow(tx: Tx, examId: number, attId: number, action: string, field: string, before: unknown, after: unknown, by: string): Promise<void> {
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action)
           values (${examId}, ${attId}, ${field}, ${tx.json(before as never)}, ${tx.json(after as never)}, ${by}, ${action})`;
}

/** 비교용 값(빈 상태 = 정상, 점수는 숫자) */
export function cmpVal(f: Field, v: unknown): string {
  if (v === null || v === undefined) return f === "status" ? "정상" : "";
  if (f === "score") return v === "" ? "" : String(Number(v));
  if (f === "status") return String(v) || "정상";
  if (f === "school_id") return String(Number(v));
  return String(v);
}
/** 줄의 지금 칸 값(비교·기록용). 학교·학생은 기록에 번호와 이름을 같이 남긴다(되돌리기는 번호, 화면 표시는 이름) */
export function curVal(r: NRow, f: Field): unknown {
  if (f === "school_id") return { id: r.school_id, name: r.school_name };
  if (f === "student_id") return r.student_id ? { id: r.student_id, name: r.name + (r.name_no ? String(r.name_no) : "") } : null;
  return r[f];
}
/** 기록 값 → 비교 값 */
export const logCmp = (f: Field, v: unknown): string => cmpVal(f, v && typeof v === "object" ? (v as { id: unknown }).id : v);
export const rowCmp = (r: NRow, f: Field): string => cmpVal(f, f === "school_id" ? r.school_id : f === "student_id" ? r.student_id : r[f]);

/** 글자·점수·상태 칸 값 검사(원본 서버 L304~310 과 같은 점수 검사: 앞뒤 공백을 지운 뒤 계산 파일 scoreBad). 학교·학년·학생은 applyCell 이 따로 본다 */
export function cleanValue(f: Field, v: unknown): string | number | null {
  if (f === "score") {
    const s = v == null ? "" : String(v).trim();
    if (scoreBad(s)) fail("점수는 0~100 사이 숫자(소수 첫째 자리까지)만 입력할 수 있습니다.", 400, "bad_score");
    return s === "" ? null : Number(s);
  }
  if (f === "status") {
    const s = str(v, 10) || "정상";
    if (!(STATUSES as readonly string[]).includes(s)) fail("상태는 정상·미응시·특강신청·휴회·기타 중에서 고르세요.");
    return s;
  }
  const t = f === "teacher_name" ? str(v, Infinity).replace(/\s+/g, "") : v; // 원본: 담당자·이름·학교는 공백을 지움
  return strIn(t, TEXT_MAX[f] ?? 40, TEXT_WHAT[f] ?? "이 칸은");
}

export interface School { id: number; name: string; level: string }
/** 학교: 시험 센터의 학교(중·고).
 *  lock = 줄을 넣거나 학교·학년을 바꿀 때: 학교 줄을 공유 잠금(for share)으로 읽는다(검수 L-2). 관리 › 학교 저장(schoolSave)은 학교 줄을 for update 로 잠근 뒤
 *  내신 줄 수를 세므로, 둘이 겹치면 한쪽이 끝날 때까지 기다린다 — 학교 센터가 바뀐 뒤면 이 검사가 '이 센터의 학교가 아님'으로 거절하고,
 *  줄이 먼저 들어가면 학교 저장이 그 줄을 세어 거절한다. 잠금 순서: 시험 → 응시 줄 → 학교(학교 저장은 학교만 잡으므로 엇갈리지 않음). */
export async function schoolOf(tx: Tx, centerId: number, v: unknown, lock = false): Promise<School> {
  const n = Number(v);
  if (typeof v === "boolean" || Array.isArray(v) || !Number.isSafeInteger(n)) fail("학교를 고르세요.");
  const [s] = lock
    ? await tx`select id::int as id, name, level from org.schools where id = ${n} and center_id = ${centerId} and level in ('중', '고') for share`
    : await tx`select id::int as id, name, level from org.schools where id = ${n} and center_id = ${centerId} and level in ('중', '고')`;
  if (!s) fail("이 센터의 학교가 아닙니다. 학교 목록에서 고르세요.");
  return s as unknown as School;
}
/** 학년 글자: 중1~고3 이고 학교급이 학교와 같아야 함 */
export function gradeOf(v: unknown, sc: School): string {
  const g = str(v, 4);
  if (!(GRADES as readonly string[]).includes(g)) fail("학년을 고르세요.");
  if (g[0] !== sc.level) fail(`${eun(sc.name)} ${sc.level === "고" ? "고등학교" : "중학교"}입니다. 학년을 ${sc.level}1~${sc.level}3 중에서 고르세요.`);
  return g;
}
/** 학생: 이 작업공간의 명부 학생(재원 중)이고 계정 센터 범위 안 */
export async function studentOf(tx: Tx, ws: string, centerIds: number[] | null, v: unknown): Promise<{ id: string; label: string }> {
  const id = str(v, 40);
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail("명부에서 학생을 고르세요.");
  const [s] = await tx`select id::text as id, name, name_no, center_id::int as center_id from people.students where id = ${id}::uuid and workspace_id = ${ws} and status = 'active' for share`; // 잠금: 보관과 차례(lib/student_live.ts)
  if (!s) fail("명부에 없는 학생입니다. 이름 칸에서 다시 고르세요.", 404, "not_found");
  if (centerIds && !centerIds.includes(s.center_id)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
  return { id: s.id, label: s.name + (s.name_no ? String(s.name_no) : "") };
}

/** 같은 시험에 같은 학생이 다른 학년으로 들어간 줄(삭제 표시 줄 제외 · 상세 과목이 같은 줄 먼저). except = 지금 고치는 줄 */
export async function otherGrade(tx: Tx, examId: number, k: { grade_at: string; detail_subject: string; student_id: string }, except = 0): Promise<NRow | null> {
  const [r] = await tx`select id::int as id from assess.attempts where assessment_id = ${examId} and kind = 'naesin' and deleted_at is null and id <> ${except}
                       and student_id = ${k.student_id}::uuid and grade_at <> ${k.grade_at} order by detail_subject <> ${k.detail_subject}, id limit 1`;
  return r ? (await rowsOf(tx, examId, { ids: [r.id as number] }))[0] : null;
}
/** 같은 시험에 같은 학생·학교·학년·상세 과목 줄이 이미 있는지(원본 유일 키, 삭제 표시 줄 제외). except = 지금 고치는 줄 */
export async function sameRow(tx: Tx, examId: number, k: { school_id: number; grade_at: string; detail_subject: string; student_id: string | null }, except = 0): Promise<NRow | null> {
  if (!k.student_id) return null;
  const [r] = await tx`select id::int as id from assess.attempts where assessment_id = ${examId} and kind = 'naesin' and deleted_at is null and id <> ${except}
                       and school_id = ${k.school_id} and grade_at = ${k.grade_at} and detail_subject = ${k.detail_subject} and student_id = ${k.student_id}::uuid`;
  return r ? (await rowsOf(tx, examId, { ids: [r.id as number] }))[0] : null;
}
