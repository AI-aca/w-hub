// 같은 과정에 이름이 같은 학생이 둘 이상일 때 이름 뒤에 붙일 구별 글(번호 → 글). 화면마다 따로 세지 않고 이것 하나를 쓴다(점수를 다른 학생 줄에 넣지 않게, 틀24).
//   학교가 다르면 학교, 학교가 같고 센터가 다르면 센터, 그것도 같으면 둘째부터 번호(people.students.name_no). 이름이 하나뿐인 학생은 싣지 않는다.
//   그만둔 학생도 센다 — 지난 주 기록 · 지난 학기 명단에는 그 학생이 함께 나온다.
import type { Tx } from "./db.ts";

export interface Named { id: string; name: string; name_no: number; school: string; center: string }

export function sameNameTags(list: Named[]): Record<string, string> {
  const by = new Map<string, Named[]>();
  for (const s of list) by.set(s.name, [...(by.get(s.name) ?? []), s]);
  const out: Record<string, string> = {};
  for (const g of by.values()) {
    if (g.length < 2) continue;
    for (const s of g) {
      const mates = g.filter((x) => x.school === s.school);
      const parts = [
        mates.length < g.length ? s.school || "학교 없음" : "",
        mates.some((x) => x.center !== s.center) ? s.center || "센터 없음" : "",
        s.name_no > 1 ? String(s.name_no) : "",
      ].filter(Boolean);
      if (parts.length) out[s.id] = `(${parts.join(" · ")})`;
    }
  }
  return out;
}

export async function sameNames(tx: Tx, courseId: number): Promise<Record<string, string>> {
  const rows = await tx`select id, name, name_no, school, center from (
      select s.id::text as id, s.name, s.name_no::int as name_no, coalesce(s.school_name, '') as school, coalesce(c.name, '') as center, count(*) over (partition by s.name) as n
      from class.enrollments e join people.students s on s.id = e.student_id left join org.centers c on c.id = s.center_id where e.course_id = ${courseId}) x where n > 1`;
  return sameNameTags(rows as unknown as Named[]);
}
