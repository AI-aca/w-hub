// 이름 · 범위가 같은 리포트 합치기(areas/weekly/report_set.ts 가 부름). 물을 때 보이는 수(mergePlan)와 실제로 하는 일(mergeSets)이 같은 셈을 쓴다.
// 글은 지우지 않는다: 한 학생에게 글이 둘이면 지금 그 학생이 든 리포트의 글(먼저 만든 것부터)을 쓰고, 안 쓰는 글은 없어지는 번호로 옮겨 DB 에 남긴다(화면에서는 안 보임 — 묻는 창에 몇 명인지 적는다).
import type { Tx } from "./db.ts";
import type { kidsOf, RSet } from "./report_range.ts";

/** 만들기 · 합치기 기록 이름(core.audit_log action) */
export const MADE = "학생 리포트 만들기", EDITED = "학생 리포트 범위 고치기";
export interface Hit { s: RSet; kids: string[]; /** 그 리포트의 반을 보는 날 */ day: string }
export interface MergePlan { /** 합친 리포트의 반을 보는 날 */ day: string; /** 그날 반이 없어 안 나오는 학생 수 */ lost: number; /** 이미 있던 리포트의 학생 가운데 반이나 반 사람이 달라지는 수(반 평균 · 석차가 달라질 수 있음). 안 나오는 학생은 세지 않음 */ changed: number; /** 새로 드는 학생 가운데 그 뒤 반을 옮겨 옛 반으로 들어가는 수 */ fresh: number;
  /** 글이 둘이라 하나가 안 보이게 되는 학생 수 */ over: number; /** 글을 가져올 번호: 학생 → 번호 */ text: Map<string, number>; plan: Map<string, number> }

/** 반을 보는 날은 리포트 하나에 하나다. 이번에 정한 날과 이미 있던 날들 가운데 빠지는 학생이 가장 적고, 그다음 달라지는 학생이 가장 적은 날을 고른다(같으면 이번에 정한 날) */
export function mergeDay(kidsAt: Awaited<ReturnType<typeof kidsOf>>, hits: Hit[], every: string[], day: string): { day: string; lost: number; changed: number; fresh: number } {
  const seen = new Map<string, { cls: Map<string, number>; mates: Map<number, string> }>();
  const at = (d: string) => {
    let x = seen.get(d);
    if (!x) {
      const mates = new Map<number, string[]>();
      for (const k of kidsAt.on(d)) if (k.cls != null) mates.set(k.cls, [...(mates.get(k.cls) ?? []), k.sid]);
      const cls = new Map(kidsAt.of({ class_on: d, student_ids: every } as RSet, d).map((k) => [k.sid, k.cls as number]));
      seen.set(d, x = { cls, mates: new Map([...mates].map(([c, l]) => [c, l.sort().join()])) });
    }
    return x;
  };
  const had = new Set(hits.flatMap((h) => h.kids));
  const cost = (d: string) => {
    const now = at(d), moved = new Set<string>();
    for (const h of hits) for (const sid of h.kids) { if (!now.cls.has(sid)) continue; const was = at(h.day), c = was.cls.get(sid); if (c !== now.cls.get(sid) || (c != null && was.mates.get(c) !== now.mates.get(c))) moved.add(sid); }
    const fresh = every.filter((sid) => !had.has(sid) && now.cls.has(sid) && at(day).cls.get(sid) !== now.cls.get(sid)).length;
    return { day: d, lost: every.length - now.cls.size, changed: moved.size, fresh };
  };
  return [...new Set([day, ...hits.map((h) => h.day)])].map(cost).reduce((a, b) => (b.lost < a.lost || (b.lost === a.lost && b.changed + b.fresh < a.changed + a.fresh) ? b : a));
}

/** 합치면 어떻게 되는지. 리포트 줄을 먼저 잡아 총평 · 실행 계획 저장(mustReport)이 끝난 뒤의 글을 센다 */
export async function mergePlan(tx: Tx, term: number, kidsAt: Awaited<ReturnType<typeof kidsOf>>, hits: Hit[], every: string[], day: string): Promise<MergePlan> {
  const nos = hits.map((h) => h.s.no);
  await tx`select 1 from class.report_sets where term_id = ${term} and no = any(${nos}::int[]) order by no for update`;
  const rows = (await tx`select 'text' as w, k::int as k, student_id::text as sid from class.reports where term_id = ${term} and k = any(${nos}::int[]) and student_id = any(${every}::uuid[])
    union select 'plan', k::int, student_id::text from class.report_plans where term_id = ${term} and k = any(${nos}::int[]) and student_id = any(${every}::uuid[]) and title || academy || home || goal <> ''`) as unknown as { w: "text" | "plan"; k: number; sid: string }[];
  const out = { text: new Map<string, number>(), plan: new Map<string, number>() }, over = new Set<string>();
  for (const w of ["text", "plan"] as const) for (const sid of every) {
    const live = hits.filter((h) => h.kids.includes(sid)), order = [...live, ...hits.filter((h) => !live.includes(h))].map((h) => h.s.no);
    const have = order.filter((k) => rows.some((r) => r.w === w && r.k === k && r.sid === sid));
    if (have.length) out[w].set(sid, have[0]);
    if (have.length > 1) over.add(sid);
  }
  return { ...mergeDay(kidsAt, hits, every, day), over: over.size, ...out };
}

/** 겹치는 리포트를 가장 먼저 만든 것 하나로 합친다. 총평 · 실행 계획 · 보낸 기록은 그 학생 것을 따라 옮기고, 나머지 리포트는 없앤다 */
export async function mergeSets(tx: Tx, term: number, hits: Hit[], P: MergePlan, row: { target: string; class_ids: number[]; student_ids: string[]; mock_ids: number[] }, by: string): Promise<number> {
  const [first, ...others] = hits, no = first.s.no, T = [row, ...hits.map((x) => x.s)];
  for (const [tb, from] of [["reports", P.text], ["report_plans", P.plan]] as const) for (const { s } of others) {
    const who = [...from].filter(([, k]) => k === s.no).map(([sid]) => sid);
    if (!who.length) continue;
    const old = await tx`delete from ${tx(`class.${tb}`)} where term_id = ${term} and k = ${no} and student_id = any(${who}::uuid[]) returning *`;
    await tx`update ${tx(`class.${tb}`)} set k = ${no} where term_id = ${term} and k = ${s.no} and student_id = any(${who}::uuid[])`;
    if (old.length) await tx`insert into ${tx(`class.${tb}`)} ${tx(old.map((x) => ({ ...x, k: s.no })))}`; // 안 쓰는 글은 없어지는 번호로(지우지 않음)
  }
  // 보낸 날: 지금 든 학생 것부터, 그다음 명단에서 빠졌다 다시 드는 학생 것
  for (const { s, who } of [...others.map(({ s, kids }) => ({ s, who: kids })), ...others.map(({ s }) => ({ s, who: row.student_ids }))]) {
    const had = (await tx`select distinct student_id::text as sid from class.sends where term_id = ${term} and k = ${no} and kind = 'report'`).map((x) => x.sid as string);
    await tx`update class.sends set k = ${no} where term_id = ${term} and k = ${s.no} and kind = 'report' and student_id = any(${who.filter((x) => !had.includes(x))}::uuid[])`;
  }
  await tx`delete from class.report_sets where term_id = ${term} and no = any(${others.map((x) => x.s.no)}::int[])`;
  const target = T.some((x) => x.target === "all") ? "all" : T.every((x) => x.target === "class") ? "class" : "student";
  await tx`update class.report_sets set mock_ids = ${row.mock_ids}::bigint[], target = ${target}, class_ids = ${target === "class" ? [...new Set(T.flatMap((x) => x.class_ids))] : []}::bigint[], student_ids = ${row.student_ids}::uuid[], class_on = ${P.day},
             ver = ver + 1, updated_at = now(), updated_by = ${by} where term_id = ${term} and no = ${no}`;
  return no;
}

/** 리포트를 다른 학기로 옮길 때 총평 · 실행 계획 · 보낸 기록도 그 학기의 새 번호로. 합칠 때 안 보이게 남긴 글(foldedNos)도 저마다 새 번호를 받아 같이 가고,
 *  그 번호들을 돌려준다(기록의 merged 에 남겨야 옮긴 뒤에도 foldedNos 가 찾는다 — 남겨 두고 가면 화면에 없는 글이 옛 학기의 삭제를 막는다) */
export async function moveTexts(tx: Tx, ws: string, from: { term: number; no: number }, to: { term: number; no: number }, freshNo: () => Promise<number>): Promise<number[]> {
  const move = async (k: number, no: number) => { for (const tb of ["reports", "report_plans", "sends"]) await tx`update ${tx(`class.${tb}`)} set term_id = ${to.term}, k = ${no} where term_id = ${from.term} and k = ${k} ${tb === "sends" ? tx`and kind = 'report'` : tx``}`; };
  const out: number[] = [];
  for (const k of (await foldedNos(tx, ws, from.term, from.no)).sort((a, b) => a - b)) {
    const [{ n }] = await tx`select ((select count(*) from class.reports where term_id = ${from.term} and k = ${k}) + (select count(*) from class.report_plans where term_id = ${from.term} and k = ${k})
      + (select count(*) from class.sends where term_id = ${from.term} and k = ${k} and kind = 'report'))::int as n`;
    if (!n) continue;
    const no = await freshNo();
    await move(k, no); out.push(no);
  }
  await move(from.no, to.no);
  return out;
}

/** 이 리포트로 합쳐져 없어진 번호(합친 것을 또 합쳤으면 그 앞 것까지). 합칠 때 안 쓰는 글이 이 번호로 남으므로, 합친 리포트를 삭제할 때 같이 센다 · 지운다. 번호는 다시 쓰지 않는다 */
export async function foldedNos(tx: Tx, ws: string, term: number, no: number): Promise<number[]> {
  const rows = (await tx`select (a.detail->>'no')::int as no, a.detail->'merged' as merged from core.audit_log a
    where a.workspace_id = ${ws} and a.area = 'scores_weekly' and a.action in (${MADE}, ${EDITED}) and jsonb_typeof(a.detail->'merged') = 'array' and a.detail->>'term_id' = ${String(term)}`) as unknown as { no: number; merged: number[] }[];
  const all = new Set([no]);
  for (const k of all) for (const r of rows) if (r.no === k) for (const x of r.merged) all.add(Number(x)); // 도는 동안 더한 번호도 이어서 본다
  const live = new Set((await tx`select no::int as no from class.report_sets where term_id = ${term} union select no::int from class.report_periods where term_id = ${term}`).map((x) => x.no as number));
  return [...all].filter((k) => k !== no && !live.has(k));
}
