// 과정 학생의 학교 이름(학생 번호 → 학교) — 실전특강 표의 '학교' 칸. 빈 학교는 싣지 않고, 그만둔 학생도 지난 기록에 나오므로 함께 싣는다.
import type { Tx } from "./db.ts";

export async function schoolNames(tx: Tx, courseId: number): Promise<Record<string, string>> {
  const rows = await tx`select s.id::text as id, s.school_name from class.enrollments e join people.students s on s.id = e.student_id where e.course_id = ${courseId} and coalesce(s.school_name, '') <> ''`;
  return Object.fromEntries(rows.map((x) => [x.id as string, x.school_name as string]));
}
