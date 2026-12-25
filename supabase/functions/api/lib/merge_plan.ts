// 같은 학생 확인 › 내신 — 권하는 답(68번 6-5절). 규칙으로 답이 나오는 건만 갈래(grp)를 주고, 나머지는 null(직접 봄). DB 를 읽지 않는 계산만.
//   화면이 갈래마다 미리 골라 보여 주고, 확정할 때 서버가 이 계산을 다시 해 갈래가 그대로인 건만 바꾼다(lib/merge_bulk.ts).
import type { Item } from "./merge_review.ts";

/** 갈래: over·gap·school = 다른 사람(까닭은 merge_review.ts sureOf) · one = 전학한 한 사람 · split = 학교별로 두 사람 · same = 명부 학생과 같은 사람 ·
 *  slip = 반 전체의 학년이 1 어긋남(lib/merge_slip.ts) — 같은 사람으로 권하되 화면이 미리 고르지 않는다 */
export type Grp = "over" | "gap" | "school" | "one" | "split" | "same" | "slip";
export interface Plan { /** slip 의 두 기록이 모두 목록에 있으면 뒤 건은 앞 건에 딸림(앞 건 번호) — 표에는 앞 건 한 줄 */ lead?: number; grp: Grp; kind: "same" | "separate" | "split"; to: string | null; /** 확정하면 명부에 새로 생기는 학생 수 */ adds: number }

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

/** 이 기록과 확실히 다르지 않은 단 하나의 상대(반 어긋남에서 합칠 짝). 없거나 여럿이거나 학교·시험이 겹쳐 섞인 기록이면 null */
function onlyDoubt(it: Item): Item["cands"][number] | null {
  if (it.status !== "open" || it.own || it.cut || !it.rows.length || moves(it.rows).many || twice(it.rows)) return null;
  const d = it.cands.filter((c) => !c.sure);
  return d.length === 1 && !d[0].overlap && it.entry != null && d[0].entry != null && Math.abs(it.entry - d[0].entry) === 1 ? d[0] : null;
}

/** 확인 목록 건들의 권하는 답. slip(it) = 반 전체의 학년이 어긋난 기록인가. 짝이 다른 확인 건이면 그 건도 items 에 있어야 하고 서로가 단 하나의 상대여야 한다 */
export function plansOf(items: Item[], slip: (it: Item) => boolean): Map<number, Plan> {
  const byId = new Map(items.map((x) => [x.id, x])), out = new Map<number, Plan>();
  for (const it of items) {
    const p = planOf(it);
    if (p) { out.set(it.id, p); continue; }
    const c = slip(it) ? onlyDoubt(it) : null;
    if (!c) continue;
    if (c.kind === "student") { out.set(it.id, { grp: "slip", kind: "same", to: c.id, adds: 0 }); continue; }
    const m = byId.get(Number(c.id.slice(2)));
    if (!it.center_ok || !m || onlyDoubt(m)?.id !== `q:${it.id}`) continue;
    out.set(it.id, { grp: "slip", kind: "same", to: c.id, adds: 1, ...(m.id < it.id && slip(m) ? { lead: m.id } : {}) });
  }
  return out;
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
