// 내신 칸 하나 바꾸기(칸 저장·되돌리기가 같이 씀). 줄은 이미 잠겨 있어야 한다(lockRow).
// 학교를 바꾸면 학년의 학교급도 따라간다(원본은 학년이 1·2·3 이고 학교급은 학교에서 옴, 53번 B-45). 같은 학생·학교·학년·상세 과목 줄이 이미 있으면 거절.
import type { Tx } from "./db.ts";
import type { AreaAccess } from "./perm.ts";
import { fail } from "./util.ts";
import { cleanValue, cmpVal, curVal, type Field, FIELD_KO, FIELDS, gradeOf, logRow, type NRow, rowCmp, rowsOf, sameRow, schoolOf, studentOf, labelIn, tagsOf } from "./naesin_rows.ts";
import { josa } from "./josa.ts";

export interface NExam { id: number; center_id: number }

async function noDup(tx: Tx, e: NExam, r: NRow, k: Partial<Pick<NRow, "school_id" | "grade_at" | "detail_subject" | "student_id">>): Promise<void> {
  const d = await sameRow(tx, e.id, { school_id: k.school_id ?? r.school_id, grade_at: k.grade_at ?? r.grade_at, detail_subject: k.detail_subject ?? r.detail_subject, student_id: k.student_id ?? r.student_id }, r.id);
  if (d) fail(`${labelIn(await tagsOf(tx, e.id), d)}${d.detail_subject ? `(${d.detail_subject})` : ""} 줄이 이미 있습니다. 같은 학생이면 그 줄에 입력하세요.`, 409, "dup_row");
}

/** 칸 값을 바꾸고 변경 기록을 남긴다. 값이 그대로면 아무것도 하지 않는다(changed=false). action = 'edit' · 'paste' · 'undo' */
export async function applyCell(tx: Tx, ws: string, e: NExam, access: AreaAccess, r: NRow, f: Field, value: unknown, by: string, action = "edit"): Promise<{ row: NRow; changed: boolean }> {
  if (r.deleted) fail("다른 분이 이 줄을 삭제했습니다. [변경 기록]에서 되살린 뒤 고치세요.", 409, "row_deleted");
  const set: Record<string, unknown> = {};
  const logs: [Field, unknown, unknown][] = [];
  if (f === "school_id") {
    const sc = await schoolOf(tx, e.center_id, value, true);
    if (sc.id === r.school_id) return { row: r, changed: false };
    const g = sc.level + r.grade_at.slice(1);
    await noDup(tx, e, r, { school_id: sc.id, grade_at: g });
    Object.assign(set, { school_id: sc.id, school_name_at: sc.name, grade_at: g });
    logs.push(["school_id", curVal(r, f), { id: sc.id, name: sc.name }]);
    if (g !== r.grade_at) logs.push(["grade_at", r.grade_at, g]);
  } else if (f === "grade_at") {
    const sc = await schoolOf(tx, e.center_id, r.school_id, true);
    const g = gradeOf(value, sc);
    if (g === r.grade_at) return { row: r, changed: false };
    await noDup(tx, e, r, { grade_at: g });
    set.grade_at = g; logs.push([f, r.grade_at, g]);
  } else if (f === "student_id") {
    const s = await studentOf(tx, ws, access.center_ids, value);
    if (s.id === r.student_id) return { row: r, changed: false };
    await noDup(tx, e, r, { student_id: s.id });
    Object.assign(set, { student_id: s.id, taker_name: "", taker_no: 0 });
    logs.push([f, curVal(r, f), { id: s.id, name: s.label }]);
  } else {
    const v = cleanValue(f, value);
    const now = f === "status" ? (r.status || "정상") : r[f];
    if (String(v ?? "") === String(now ?? "")) return { row: r, changed: false };
    if (f === "detail_subject") await noDup(tx, e, r, { detail_subject: String(v) });
    set[f] = v; logs.push([f, now, v]);
  }
  try {
    await tx`update assess.attempts set ${tx(set as Record<string, string>)}, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${r.id}`;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") fail(`같은 학생 줄이 이미 있어 ${josa(FIELD_KO[f], "을")} 바꾸지 못했습니다.`, 409, "dup_row");
    throw err;
  }
  for (const [lf, b, a] of logs) await logRow(tx, e.id, r.id, action, lf, b, a, by);
  return { row: (await rowsOf(tx, e.id, { ids: [r.id] }))[0], changed: true };
}

/** 새 줄로 보낸 값 한 벌(검사를 마친 것). 학교 · 학생은 기록에 남길 이름도 같이 */
export interface NewLine { school: { id: number; name: string }; grade_at: string; student: { id: string; label: string }; v: Record<"detail_subject" | "status" | "achievement" | "rank_grade" | "teacher_name" | "memo", string> & { score: string | number | null } }
/** 답만 잃은 뒤 고쳐 다시 보낸 새 줄(lib/resend.ts 의 fix): 앞서 들어간 줄을 이번 값으로 한 번에 고친다. 바뀐 칸마다 기록이 남아 칸 고치기처럼 되돌릴 수 있다.
 *  칸을 하나씩 고치면(applyCell) 학교만 바뀐 사이 모양이 다른 줄과 겹쳐 거절될 수 있어 한 문장으로 한다. 같은 학생 줄이 있는지는 부르는 쪽이 먼저 본다 */
export async function fixRow(tx: Tx, e: NExam, r: NRow, n: NewLine, by: string): Promise<NRow> {
  const want: Record<Field, unknown> = { school_id: n.school.id, grade_at: n.grade_at, student_id: n.student.id, ...n.v };
  const after = (f: Field) => (f === "school_id" ? { id: n.school.id, name: n.school.name } : f === "student_id" ? { id: n.student.id, name: n.student.label } : want[f]);
  const diff = FIELDS.filter((f) => cmpVal(f, want[f]) !== rowCmp(r, f));
  if (!diff.length) return r;
  const set = { school_id: n.school.id, school_name_at: n.school.name, grade_at: n.grade_at, student_id: n.student.id, taker_name: "", taker_no: 0, ...n.v };
  await tx`update assess.attempts set ${tx(set as unknown as Record<string, string>)}, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${r.id}`;
  for (const f of diff) await logRow(tx, e.id, r.id, "edit", f, curVal(r, f), after(f), by);
  return (await rowsOf(tx, e.id, { ids: [r.id] }))[0];
}
