// 변경 기록에 번호(uuid)로 남은 학생 · 선생님을 이름으로 잇기(원장 전용 logList 만 쓴다)
import type { Tx } from "./db.ts";

/** 기록 줄에 적힌 긴 번호(uuid) 가운데 학생 · 선생님 것의 이름 — 변경 기록 화면이 '내부 번호' 대신 이름을 보인다(찾기 시험 A47). 지운 학생처럼 없는 번호는 빠진다 */
export async function namesIn(tx: Tx, rows: { detail: unknown }[]): Promise<Record<string, string>> {
  const ids = [...new Set(JSON.stringify(rows.map((r) => r.detail)).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [])];
  if (!ids.length) return {};
  const got = await tx`select id::text as id, name || case when name_no > 0 then name_no::text else '' end as name from people.students where id = any(${ids}::uuid[])
    union all select id::text, name from org.staff where id = any(${ids}::uuid[])`;
  return Object.fromEntries(got.map((r) => [r.id as string, r.name as string]));
}

/** 이름이 똑같은 학생 · 선생님의 번호 — 화면에 보이는 이름으로 기록을 찾을 때 */
export async function idsNamed(tx: Tx, name: string): Promise<string[]> {
  const got = await tx`select id::text as id from people.students where name = ${name} union all select id::text from org.staff where name = ${name} limit 50`;
  return got.map((r) => r.id as string);
}
