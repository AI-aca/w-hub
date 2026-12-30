// 시험 준비: 그 번호의 리포트가 있는 동안 할 일을 한다(총평 · 실행 계획은 있는 리포트에만 저장된다). 끝나면 만든 줄을 지워 뒤의 셈에 영향이 없게 한다.
import type postgres from "postgres";
export async function asReport<T>(sql: postgres.Sql, term: number, nos: number[], run: () => Promise<T>): Promise<T> {
  const made: [string, number][] = [];
  for (const no of nos) {
    const tb = no ? "report_sets" : "report_periods";
    const r = no ? await sql`insert into class.report_sets (term_id, no, name, mocks_only) values (${term}, ${no}, ${`${no}차`}, true) on conflict do nothing returning no`
      : await sql`insert into class.report_periods (term_id, no, name) values (${term}, 0, '11월') on conflict do nothing returning no`;
    if (r.length) made.push([tb, no]);
  }
  try { return await run(); } finally { for (const [tb, no] of made) await sql`delete from ${sql(`class.${tb}`)} where term_id = ${term} and no = ${no}`; }
}
