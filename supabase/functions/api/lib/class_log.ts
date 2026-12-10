// 실전특강 수강 바뀐 내역(반 이동 W2반 → W3반 등) — 남기기와 읽기를 이 한 곳에서 한다.
// 저장은 기존 변경 기록 표(core.audit_log, lib/audit.ts)에 영역 'class' 로 남긴다(새 표를 만들지 않음).
//   action 이름은 그대로 둔다: '수강생 추가'(수강 추가) · '수강생 저장'(반 화면 한 학생 저장) — lib/student_tracks.ts 의 '처음 알려진 해'가 '수강생 저장'을 읽는다.
//   무엇을 했는지는 detail.what(수강 추가 · 반 이동 · 수강 빼기 · 다시 수강 · 수강생 저장)에 쓴다.
//   detail: { what, course_id, course(그때 과정 이름), student_id, changes: { 칸 이름: [전, 후] } } — 반 이름은 그때의 이름(뒤에 반 이름이 바뀌어도 읽히게).
// 읽기: 학생 한 명(students 영역 studentGet 의 바뀐 내역)과 과정 하나(rosterHistory). 사람은 이메일이 아니라 계정 이름으로 준다.
// 이 변경 전에 남은 기록(무엇에서 무엇으로가 없는 '수강생 저장'·여러 명을 한 줄로 남긴 '수강생 추가')은 changes 가 없어 읽기에서 뺀다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";

export const ENROLL_ACTIONS = ["수강생 추가", "수강생 저장"];
export const STATUS_KO: Record<string, string> = { active: "수강 중", left: "빠짐" };
export type EnrollWhat = "수강 추가" | "반 이동" | "수강 빼기" | "다시 수강" | "수강생 저장";

export async function enrollLog(
  tx: Tx, email: string, ws: string,
  d: { what: EnrollWhat; course_id: number; course: string; student_id: string; changes: Record<string, [unknown, unknown]> },
): Promise<void> {
  await log(tx, email, d.what === "수강 추가" ? "수강생 추가" : "수강생 저장", d, ws, "class");
}

/** 반 번호 → 지금 이름(기록에 그때 이름으로 적으려고). 빈 값은 '' */
export async function classNameOf(tx: Tx, id: number | null): Promise<string> {
  if (id == null) return "";
  const [k] = await tx`select name from class.classes where id = ${id}`;
  return k ? String(k.name) : "";
}

/** 수강 바뀐 내역. student_id 또는 course_id 로 거른다(둘 다 주면 둘 다). 최근 것부터 */
export async function enrollHistory(tx: Tx, ws: string, f: { student_id?: string; course_id?: number }, limit = 200) {
  const sid = f.student_id ?? null, cid = f.course_id == null ? null : String(f.course_id);
  return await tx`
    select l.id::int as id, l.at, coalesce(u.name, '') as by_name, coalesce(l.detail->>'what', l.action) as what,
           (l.detail->>'course_id')::int as course_id, coalesce(l.detail->>'course', '') as course,
           l.detail->>'student_id' as student_id, coalesce(s.name, '') as name, coalesce(s.name_no, 0)::int as name_no,
           l.detail->'changes' as changes
    from core.audit_log l left join core.users u on u.email = l.email
         left join people.students s on s.id::text = l.detail->>'student_id' and s.workspace_id = ${ws}
    where l.workspace_id = ${ws} and l.area = 'class' and l.action = any(${ENROLL_ACTIONS})
      and jsonb_typeof(l.detail->'changes') = 'object' and l.detail->'changes' <> '{}'::jsonb
      and (${sid === null} or l.detail->>'student_id' = ${sid ?? ""})
      and (${cid === null} or l.detail->>'course_id' = ${cid ?? ""})
    order by l.at desc, l.id desc limit ${limit}`;
}
