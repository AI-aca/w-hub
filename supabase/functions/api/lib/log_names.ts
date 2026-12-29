// 변경 기록에 번호(uuid)로 남은 학생 · 선생님을 이름으로 잇기(원장 전용 logList 만 쓴다)
import type { Tx } from "./db.ts";
import { isNamed, splitTag, squash } from "./name_find.ts";
import { tagged } from "./same_name.ts";
import { tagsFor } from "./same_tag.ts";

/** 기록 줄에 적힌 긴 번호(uuid) 가운데 학생 · 선생님 것의 이름 — 변경 기록 화면이 '내부 번호' 대신 이름을 보인다(찾기 시험 A47). 지운 학생처럼 없는 번호는 빠진다 */
export async function namesIn(tx: Tx, rows: { detail: unknown }[]): Promise<Record<string, string>> {
  const ids = [...new Set(JSON.stringify(rows.map((r) => r.detail)).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [])];
  if (!ids.length) return {};
  const stu = await tx`select id::text as id, name, workspace_id as ws from people.students where id = any(${ids}::uuid[])`;
  const staff = await tx`select id::text as id, name from org.staff where id = any(${ids}::uuid[])`;
  const out = Object.fromEntries(staff.map((r) => [r.id as string, r.name as string]));
  const tags = await tagsByWs(tx, stu);
  for (const s of stu) out[s.id as string] = tagged(tags, s.id, s.name);
  return out;
}
/** 원장 전체 기록에는 두 작업공간 학생이 섞인다 — 같은 이름은 작업공간마다 따로 센다 */
async function tagsByWs(tx: Tx, stu: readonly Record<string, unknown>[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const ws of new Set(stu.map((s) => s.ws))) Object.assign(out, await tagsFor(tx, stu.filter((s) => s.ws === ws), "id"));
  return out;
}

/** 이름이 똑같은 학생 · 선생님의 번호 — 화면에 보이는 이름으로 기록을 찾을 때. 학생은 '이름 (2)' · '이름2' 로도(lib/name_find.ts) */
export async function idsNamed(tx: Tx, name: string): Promise<string[]> {
  const { base } = splitTag(name), full = squash(name);
  const stu = await tx`select id::text as id, name, name_no, workspace_id as ws from people.students
    where name = ${name} or regexp_replace(name, '\\s', '', 'g') = ${base} or (name_no > 0 and regexp_replace(name, '\\s', '', 'g') || name_no::text = ${full}) limit 50`;
  const tags = await tagsByWs(tx, stu);
  const hit = stu.filter((s) => isNamed(name, { name: String(s.name), name_no: Number(s.name_no) || 0, tag: tags[s.id as string] ?? "" }));
  const staff = await tx`select id::text as id from org.staff where name = ${name} limit 50`;
  return [...hit, ...staff].map((r) => r.id as string);
}
