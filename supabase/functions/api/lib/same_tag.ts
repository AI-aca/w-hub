// 이름이 같은 학생을 가른 글을 줄마다 싣기(same_tag). 글은 same_name.ts 한 곳이 만든다 — 학생 · 입시 · 홈이 같이 쓴다(모의고사 · 내신 · 실전특강과 같은 규칙).
//   화면(web shared/core/same_name.ts shownName)은 이름 뒤에 이 글만 붙인다. 가를 것이 없으면 빈 글 — 칸 자체가 없으면 옛 서버의 답이라 화면이 옛 꼴로 보인다
import type { Tx } from "./db.ts";
import { sameNamesOf, sameNumbers, tagged } from "./same_name.ts";

type Row = Record<string, unknown>;
/** rows = 화면이 보는 명단 하나. key = 학생 번호 칸(비어 있으면 이름을 보이지 않는 줄이라 빈 글) */
export async function withSame<T extends Row>(tx: Tx, rows: readonly T[], key = "student_id"): Promise<(T & { same_tag: string })[]> {
  const tags = await tagsFor(tx, rows, key);
  return rows.map((r) => ({ ...r, same_tag: tags[String(r[key])] ?? "" }));
}
/** 학생 번호 → 글(서버가 이름 글을 만드는 곳 — same_name.ts tagged 에 넘긴다) */
export const tagsFor = (tx: Tx, rows: readonly Row[], key = "student_id"): Promise<Record<string, string>> =>
  sameNamesOf(tx, [...new Set(rows.map((r) => r[key]).filter(Boolean).map(String))]);
/** 이름 · 학교 · 센터를 나란히 보이는 고르기(학교 · 센터는 이미 보이므로 번호만) */
export async function withNumber<T extends Row>(tx: Tx, rows: readonly T[], key = "id"): Promise<(T & { same_tag: string })[]> {
  const nos = await sameNumbers(tx, [...new Set(rows.map((r) => String(r[key])))]);
  return rows.map((r) => ({ ...r, same_tag: nos[String(r[key])] ? `(${nos[String(r[key])]})` : "" }));
}
/** 긴 명단(all)에서 몇 줄만 보이는 자리(홈): 보이는 줄의 이름 글을 채운다. 명단 전체를 놓고 가르되 보이는 이름만 센다 — 500명을 모두 세면 홈이 0.3초 느려졌다 */
export async function nameShown(tx: Tx, shown: readonly [{ text: string }, Row][], all: readonly Row[]): Promise<void> {
  const names = new Set(shown.map(([, r]) => r.name)), tags = await tagsFor(tx, all.filter((r) => names.has(r.name)));
  for (const [x, r] of shown) x.text = tagged(tags, r.student_id, r.name);
}
