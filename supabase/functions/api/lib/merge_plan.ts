// 같은 학생 확인 › 내신 — 권하는 답(68번 6-5절). 규칙으로 답이 나오는 건만 갈래(grp)를 주고, 나머지는 null(직접 봄). DB 를 읽지 않는 계산만.
//   화면이 갈래마다 미리 골라 보여 주고, 확정할 때 서버가 이 계산을 다시 해 갈래가 그대로인 건만 바꾼다(lib/merge_bulk.ts).
import type { Item } from "./merge_review.ts";

/** 갈래: over·gap·school = 다른 사람(까닭은 merge_review.ts sureOf) · one = 전학한 한 사람 · split = 학교별로 두 사람 · same = 명부 학생과 같은 사람 */
export type Grp = "over" | "gap" | "school" | "one" | "split" | "same";
export interface Plan { grp: Grp; kind: "same" | "separate" | "split"; to: string | null; /** 확정하면 명부에 새로 생기는 학생 수 */ adds: number }

const key = (r: { aid: number; detail: string }) => `${r.aid}|${r.detail}`;
const twice = (rows: Item["rows"]) => new Set(rows.map(key)).size < rows.length;

/** 학교별로 두 사람으로 나눌 수 있으면 그 두 학교: 같은 학교급의 학교가 꼭 둘이고, 나누면 한 시험에 한 줄씩 */
export function schoolsToSplit(it: Pick<Item, "source" | "own" | "rows">): string[] | null {
  if (it.source !== "naesin" || it.own) return null;
  const sc = [...new Set(it.rows.map((r) => r.school))];
  if (sc.length !== 2 || sc.some((s) => !s) || new Set(it.rows.map((r) => r.grade[0])).size !== 1) return null;
  return sc.some((s) => twice(it.rows.filter((r) => r.school === s))) ? null : sc;
}

/** 같은 학교급의 학교가 둘 이상일 때: many = 둘 이상인가, mixed = 두 학교의 기간이 겹치는가(전학이면 겹치지 않음) */
function moves(rows: Item["rows"]): { many: boolean; mixed: boolean } {
  let many = false, mixed = false;
  for (const lv of ["중", "고"]) {
    const m = new Map<string, [number, number]>();
    for (const r of rows) if (r.grade[0] === lv) { const x = m.get(r.school) ?? [r.t, r.t]; m.set(r.school, [Math.min(x[0], r.t), Math.max(x[1], r.t)]); }
    const v = [...m.values()].sort((a, b) => a[0] - b[0]);
    if (v.length > 1) many = true;
    if (v.some((x, i) => i > 0 && x[0] <= v[i - 1][1])) mixed = true;
  }
  return { many, mixed };
}

export function planOf(it: Item): Plan | null {
  if (it.source !== "naesin" || it.status !== "open" || it.own || it.cut || !it.rows.length) return null;
  const twin = it.cands.filter((c) => c.kind === "student" && !c.overlap && it.entry != null && c.entry === it.entry && !!it.school && c.school === it.school);
  const others = it.cands.filter((c) => !twin.includes(c)), sure = others.every((c) => c.sure);
  const mv = moves(it.rows), dup = twice(it.rows);
  if (!sure || (twin.length && (mv.many || dup))) return null;
  if (twin.length) return twin.length === 1 ? { grp: "same", kind: "same", to: twin[0].id, adds: 0 } : null;
  if (!it.center_ok) return null; // 새 학생을 만들 수 없는 센터
  if (dup) return schoolsToSplit(it) ? { grp: "split", kind: "split", to: null, adds: 2 } : null;
  if (mv.many) return mv.mixed || it.rows.some((r) => !r.school) ? null : { grp: "one", kind: "separate", to: null, adds: 1 };
  if (!others.length) return null;
  const has = (s: string) => others.some((c) => c.sure === s);
  return { grp: has("school") ? "school" : has("gap") ? "gap" : "over", kind: "separate", to: null, adds: 1 };
}
