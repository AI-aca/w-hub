// 성적 › 모의고사 › [점수 되돌리기]의 문항 쪽(lib/mock_restore.ts 가 씀): 고른 시점 뒤에 삭제한 문항을 되살리고, 그 뒤 바뀐 문항 설정을 되돌릴 거리로 찾는다.
// 바뀐 내역(문항 추가·삭제·자리 옮기기·칸 고치기)을 지금 모습에서 거꾸로 따라가 그때의 문항 목록을 만든다. 새 표·새 칸은 없다.
//   삭제한 문항의 점수: 삭제할 때 그 문항의 점수 기록 번호(logs)를 함께 적어 두므로 고른 시점의 점수로, logs 가 없는 예전 삭제 기록은 삭제할 때의 점수로(exact = false).
import type { Tx } from "./db.ts";
import type { Exam, Subj } from "./mock_data.ts";
import { areasOf } from "./mock_data.ts";
import { type ItemField, putItem } from "./mock_setcell.ts";
import { type ItemRow, itemRows, sameNum, sectionId, setLog, writeSort } from "./mock_setup.ts";

type J = Record<string, unknown>;
interface Val { no: string; area: string; max: number }
interface Del { log: number; base: Map<number, number>; logs: Set<number> | null }
/** 문항 하나: id = 지금 문항 번호, 삭제된 문항은 음수(−삭제 기록 번호) · now = 지금(삭제된 문항은 삭제할 때) 값 · was = 고른 시점의 값 · del = 고른 시점 뒤 첫 삭제 */
export interface Slot { id: number; now: Val; was: Val; del: Del | null }
export interface Change { id: number; no: string; what: string; f: ItemField | null; now: string | number; to: string | number }
export interface ItemPlan { live: Slot[]; dead: Slot[]; order: Slot[]; changes: Change[]; later: number }
const WHAT: Record<ItemField, string> = { no: "문항번호", area: "영역", max: "배점" };
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? v as J : {});

/** 문항번호 after 의 다음 자리. 같은 번호가 둘이면 원래 자리(near)에서 가까운 쪽. 없으면 −1 */
function placeOf(list: Slot[], after: unknown, near: number): number {
  if (!after) return 0;
  const hit = list.map((s, i) => [s.was.no === after ? Math.abs(i + 1 - near) : -1, i + 1]).filter(([d]) => d >= 0).sort((a, b) => a[0] - b[0]);
  return hit.length ? hit[0][1] : -1;
}

/** 고른 기록(pivot) 바로 뒤의 문항 목록. setup = 바뀐 문항 설정도 되돌림(차례까지) */
export async function itemPlan(tx: Tx, e: Exam, key: Subj, pivot: number, setup: boolean): Promise<ItemPlan> {
  const live: Slot[] = (await itemRows(tx, e.id, key)).map((r) => ({ id: r.id, now: { no: r.no, area: r.area, max: r.max }, was: { no: r.no, area: r.area, max: r.max }, del: null }));
  const logs = await tx`select id::int as id, field, item_id::int as item_id, before, after from assess.attempt_log
                        where assessment_id = ${e.id} and id > ${pivot} and ((field in ('item_add', 'item_delete', 'item_move', 'item.no', 'item.area', 'item.max') and coalesce(nullif(before, 'null'::jsonb), after) ->> 's' = ${key})
                          or field = ${`exam.areas.${key}`}) order by id desc`;
  const cur = [...live], then = [...live], came = new Map<number, Slot>(), renames: Map<string, string>[] = [];
  const areaNow = (a: string) => renames.reduceRight((n, m) => m.get(n) ?? n, a); // 그 뒤 영역 이름이 바뀌었으면 지금 이름으로
  const owner = (l: { id: number; item_id: number | null }, no: unknown) => cur.find((s) => s.del?.logs?.has(l.id))
    ?? (l.item_id != null ? live.find((s) => s.id === l.item_id) : then.find((s) => s.del && !s.del.logs && s.was.no === no));
  for (const l of logs) {
    const b = obj(l.before), a = obj(l.after), f = l.field as string;
    if (f.startsWith("exam.")) {
      const o = l.before as string[], n = l.after as string[], m = new Map<string, string>();
      if (Array.isArray(o) && Array.isArray(n)) o.forEach((x, i) => { if (n[i] && x !== n[i] && !n.includes(x) && !o.includes(n[i])) m.set(x, n[i]); });
      renames.push(m);
      continue;
    }
    if (f === "item_delete") {
      const v: Val = { no: String(b.no ?? ""), area: areaNow(String(b.area ?? "")), max: Number(b.max ?? 0) };
      const del: Del = { log: l.id, base: new Map((Array.isArray(b.scores) ? b.scores as { a: number; v: number }[] : []).map((x) => [Number(x.a), Number(x.v)])), logs: Array.isArray(b.logs) ? new Set(b.logs.map(Number)) : null };
      const old = came.get(l.id), s = old ?? { id: -l.id, now: { ...v }, was: v, del };
      Object.assign(s, { was: v, del });
      const at = placeOf(then, b.after_no, then.length), to = at < 0 ? then.length : at;
      if (!old) cur.splice(to ? cur.indexOf(then[to - 1]) + 1 : 0, 0, s);
      then.splice(to, 0, s);
      continue;
    }
    const s = owner(l as unknown as { id: number; item_id: number | null }, a.no), i = s ? then.indexOf(s) : -1;
    if (!s || i < 0) continue;
    if (f === "item_add") { then.splice(i, 1); if (a.back) came.set(Number(a.back), s); }
    else if (f === "item_move") {
      then.splice(i, 1);
      const to = placeOf(then, b.after_no, i);
      then.splice(to < 0 ? i : to, 0, s);
    } else if (f === "item.no") s.was.no = String(b.v ?? "");
    else if (f === "item.area") s.was.area = areaNow(String(b.v ?? ""));
    else if (f === "item.max") s.was.max = Number(b.v ?? 0);
  }
  for (const s of live) if (!then.includes(s)) s.was = { ...s.now }; // 그때 없던 문항은 지금 그대로
  const areas = areasOf(e, key), dead = then.filter((s) => s.id < 0), changes: Change[] = [];
  for (const s of then) {
    if (s.was.area && !areas.includes(s.was.area)) s.was.area = s.id < 0 && !areas.includes(s.now.area) ? "" : s.now.area; // 지금 없는 영역으로는 되돌리지 않음
    if (s.now.area && !areas.includes(s.now.area)) s.now.area = "";
    for (const f of ["no", "area", "max"] as ItemField[]) {
      if (f === "max" ? !sameNum(s.now.max, s.was.max) : s.now[f] !== s.was[f]) changes.push({ id: s.id, no: s.now.no, what: WHAT[f], f, now: s.now[f], to: s.was[f] });
    }
  }
  const keep = cur.filter((s) => s.id > 0 || then.includes(s)), both = keep.filter((s) => then.includes(s));
  if (both.some((s, i) => s !== then[i])) {
    const nos = (l: Slot[], k: "now" | "was") => l.map((s) => s[k].no).join(", ");
    changes.push({ id: 0, no: "", what: "차례", f: null, now: nos(both, "now"), to: nos(then, "was") });
  }
  let order = keep;
  if (setup) { // 그때 차례대로. 그 뒤에 넣은 문항은 지금 바로 앞 문항 다음에 그대로
    order = [...then];
    keep.forEach((s, i) => { if (!then.includes(s)) order.splice(i ? order.indexOf(keep[i - 1]) + 1 : 0, 0, s); });
  }
  return { live, dead, order, changes, later: live.filter((s) => !then.includes(s)).length };
}

/** 삭제한 적이 있는 문항의 고른 시점 점수: 응시 줄 번호 → 점수. 기록 번호가 남아 있으면 그 시점, 없으면 삭제할 때 */
export async function slotScores(tx: Tx, s: Slot, pivot: number, fields: string[]): Promise<Map<number, number | null>> {
  const m = new Map<number, number | null>(s.del!.base), ids = [...(s.del!.logs ?? [])].filter((x) => x > pivot);
  if (ids.length) {
    for (const r of await tx`select distinct on (attempt_id) attempt_id::int as a, before from assess.attempt_log
                             where id = any(${ids}::bigint[]) and attempt_id is not null and field = any(${fields}) order by attempt_id, id`) m.set(r.a, r.before == null ? null : Number(r.before));
  }
  return m;
}

/** 문항 쓰기: 삭제한 문항을 다시 넣고(돌려줌: 음수 번호 → 새 번호), changes 만큼 설정을 되돌리고, 차례를 맞춘다. 모두 바뀐 내역에 남는다 */
export async function putItems(tx: Tx, e: Exam, key: Subj, p: ItemPlan, changes: Change[], by: string): Promise<Map<number, number>> {
  const made = new Map<number, number>(), val = new Map(p.order.map((s) => [s.id, { ...s.now }]));
  for (const c of changes) {
    if (!c.f) continue;
    const v = val.get(c.id)!;
    if (c.id > 0) await putItem(tx, e.id, { id: c.id, ...v, sort: 0 } as ItemRow, key, c.f, c.to, by);
    Object.assign(v, { [c.f]: c.to });
  }
  const list = p.live.map((s) => s.id), want = p.order.filter((s) => s.id > 0).map((s) => s.id), noAt = (l: number[], i: number) => (i > 0 ? val.get(l[i - 1])!.no : "");
  for (const [i, id] of want.entries()) {
    const at = list.indexOf(id);
    if (at === i) continue;
    const from = noAt(list, at);
    list.splice(at, 1); list.splice(i, 0, id);
    await setLog(tx, e.id, "item_move", { s: key, no: val.get(id)!.no, after_no: from }, { s: key, no: val.get(id)!.no, after_no: noAt(list, i) }, by, { item_id: id });
  }
  const sec = p.dead.length ? await sectionId(tx, e.id, key) : 0, ids = p.order.map((s) => s.id);
  for (const [i, s] of p.order.entries()) {
    if (s.id > 0) continue;
    const v = val.get(s.id)!;
    const [r] = await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${e.id}, ${sec}, ${v.no}, ${v.area}, ${v.max}, 0) returning id::int as id`;
    made.set(s.id, r.id);
    await setLog(tx, e.id, "item_add", null, { s: key, ...v, after_no: noAt(ids, i), back: -s.id }, by, { item_id: r.id });
  }
  await writeSort(tx, "items", p.order.map((s) => made.get(s.id) ?? s.id));
  return made;
}
