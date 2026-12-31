// 이름이 같은 학생을 가르는 글(학생 번호 → 글). 메뉴 · 화면마다 따로 세지 않고 이 파일 하나를 쓴다(점수를 다른 학생 줄에 넣지 않게, 틀24 · 총괄 12-28).
//   보고 있는 명단에 같은 이름이 있으면: 학교가 다르면 학교, 학교가 같고 센터가 다르면 센터.
//   이름 · 학교 · 센터가 모두 같은 학생이 명부에 또 있으면 번호 — 첫째도 '(1)'을 붙인다(둘째에만 있으면 첫째가 누구인지 알 수 없다).
//   번호는 저장된 동명 번호(people.students.name_no) 차례로 1 부터 센다. 저장된 값은 만든 길마다 달라(0 · 1 · 2, 0 · 2 · 3, 1 · 2) 그대로 쓰면 안 갈리거나 어긋난다.
//   명부 전체에서 세므로 어느 과정 · 어느 메뉴에서 봐도 같은 학생은 같은 번호다. 그만둔 학생 · 보관한 학생도 센다 — 빼면 보관할 때 남은 학생의 번호가 바뀐다.
//   다만 '같은 학생 확인'에서 합치면서 보관된 줄은 세지 않는다(실제로 한 사람 — lib/merge_apply.ts 가 확인 건의 decision.archived 에 남긴다, 총괄 12-29).
import type { Tx } from "./db.ts";

/** listed = 보고 있는 명단에 있는 학생(없으면 있는 것으로 본다). 명단 밖 학생은 번호를 세는 데만 쓴다. made = 명부에 만든 때 */
export interface Named { id: string; name: string; name_no: number; school: string; center: string; made?: string; listed?: boolean }

const order = (a: Named, b: Named): number => a.name_no - b.name_no || cmp(a.made ?? "", b.made ?? "") || cmp(a.id, b.id);
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 명부에서 이름 · 학교 · 센터가 모두 같은 학생들 안의 차례(1 부터). 그런 학생이 없으면 0 */
function numberOf(all: Named[], s: Named): number {
  const twins = all.filter((x) => x.name === s.name && x.school === s.school && x.center === s.center).sort(order);
  return twins.length > 1 ? twins.indexOf(s) + 1 : 0;
}

export function sameNameTags(all: Named[]): Record<string, string> {
  const by = new Map<string, Named[]>();
  for (const s of all) { const g = by.get(s.name); if (g) g.push(s); else by.set(s.name, [s]); }
  const out: Record<string, string> = {};
  for (const g of by.values()) {
    const list = g.filter((s) => s.listed !== false);
    for (const s of list) {
      const mates = list.filter((x) => x.school === s.school);
      const no = numberOf(g, s);
      const parts = [
        mates.length < list.length ? s.school || "학교 없음" : "",
        mates.some((x) => x.center !== s.center) ? s.center || "센터 없음" : "",
        no ? String(no) : "",
      ].filter(Boolean);
      if (parts.length) out[s.id] = `(${parts.join(" · ")})`;
    }
  }
  return out;
}

/** 이 학생들과 이름이 같은 명부의 모든 학생(보관한 학생도, 합쳐져 보관된 줄은 뺌). listed = 이 학생들인가.
 *  이름은 s.name || '' 로 맞댄다 — 그냥 s.name 이면 DB 가 이름마다 students_ws_idx(작업공간 · 상태 · 이름)를 처음부터 훑어 학생 300명에 0.2초가 걸렸다. 이렇게 하면 명부를 한 번만 읽는다(약 0.01초) */
async function namesakes(tx: Tx, ids: string[]): Promise<Named[]> {
  if (!ids.length) return [];
  return await tx`
    with mine as (select id, name, workspace_id from people.students where id = any(${ids}::uuid[])),
    got as (select s.id, s.name, s.name_no, s.school_name, s.center_id, s.created_at, count(*) over (partition by s.name) as n
            from (select distinct name from mine) k join people.students s on (s.name || '') = k.name where s.workspace_id = (select workspace_id from mine limit 1)
              and (s.status = 'active' or s.id in (select id from mine)
                   or s.id::text not in (select q.payload->'decision'->>'archived' from people.merge_queue q
                                         where q.workspace_id = s.workspace_id and q.status = 'done' and q.payload->'decision'->>'archived' is not null)))
    select g.id::text as id, g.name, g.name_no::int as name_no, g.school_name as school, coalesce(c.name, '') as center, g.created_at::text as made,
           exists (select 1 from mine m where m.id = g.id) as listed
    from got g left join org.centers c on c.id = g.center_id where g.n > 1` as unknown as Named[];
}

/** 한 과정 학생들의 구별 글 */
export async function sameNames(tx: Tx, courseId: number): Promise<Record<string, string>> {
  return sameNameTags(await namesakes(tx, (await tx`select student_id::text as id from class.enrollments where course_id = ${courseId}`).map((r) => r.id as string)));
}
/** 학생마다 번호만(이름 · 학교 · 센터가 모두 같은 학생이 명부에 없으면 싣지 않음) — 학교 · 센터를 따로 보여 주는 자리에서 */
export async function sameNumbers(tx: Tx, ids: string[]): Promise<Record<string, number>> {
  const all = await namesakes(tx, ids);
  return Object.fromEntries(all.filter((s) => s.listed).map((s) => [s.id, numberOf(all, s)]).filter(([, n]) => n));
}

/** 이름 뒤에 구별 글을 붙인 이름(엑셀 · 바뀐 내역처럼 서버가 이름을 만드는 곳). 화면(web shared/core/same_name.ts)과 같은 꼴 */
export const tagged = (tags: Record<string, string>, id: unknown, name: unknown): string => [String(name ?? ""), tags[String(id)] ?? ""].filter(Boolean).join(" ");
/** 학생 번호 목록이 곧 명단일 때(모의고사 응시자 · 내신 시험의 줄) */
export const sameNamesOf = async (tx: Tx, ids: string[]): Promise<Record<string, string>> => sameNameTags(await namesakes(tx, ids));
