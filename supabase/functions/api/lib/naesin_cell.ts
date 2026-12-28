// 내신 칸 하나 바꾸기(칸 저장·되돌리기가 같이 씀). 줄은 이미 잠겨 있어야 한다(lockRow).
// 학교를 바꾸면 학년의 학교급도 따라간다(원본은 학년이 1·2·3 이고 학교급은 학교에서 옴, 53번 B-45). 같은 학생·학교·학년·상세 과목 줄이 이미 있으면 거절.
import type { Tx } from "./db.ts";
import type { AreaAccess } from "./perm.ts";
import { fail } from "./util.ts";
import { cleanValue, curVal, type Field, FIELD_KO, gradeOf, logRow, type NRow, rowsOf, sameRow, schoolOf, studentOf } from "./naesin_rows.ts";
import { josa } from "./josa.ts";

export interface NExam { id: number; center_id: number }

async function noDup(tx: Tx, e: NExam, r: NRow, k: Partial<Pick<NRow, "school_id" | "grade_at" | "detail_subject" | "student_id">>): Promise<void> {
  const d = await sameRow(tx, e.id, { school_id: k.school_id ?? r.school_id, grade_at: k.grade_at ?? r.grade_at, detail_subject: k.detail_subject ?? r.detail_subject, student_id: k.student_id ?? r.student_id }, r.id);
  if (d) fail(`${d.school_name} ${d.grade_at} ${d.name}${d.name_no || ""}${d.detail_subject ? `(${d.detail_subject})` : ""} 줄이 이미 있습니다. 같은 학생이면 그 줄에 입력하세요.`, 409, "dup_row");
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
