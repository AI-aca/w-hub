// 이름 · 범위가 같은 리포트 합치기(areas/weekly/report_set.ts 가 부름). 물을 때 보이는 수(mergePlan)와 실제로 하는 일(mergeSets)이 같은 셈을 쓴다.
// 글은 지우지 않는다: 한 학생에게 글이 둘이면 지금 그 학생이 든 리포트의 글(먼저 만든 것부터)을 쓰고, 안 쓰는 글은 없어지는 번호로 옮겨 DB 에 남긴다(화면에서는 안 보임 — 묻는 창에 몇 명인지 적는다).
import type { Tx } from "./db.ts";
import type { kidsOf, RSet } from "./report_range.ts";

export interface Hit { s: RSet; kids: string[]; /** 그 리포트의 반을 보는 날 */ day: string }
export interface MergePlan { /** 합친 리포트의 반을 보는 날 */ day: string; /** 그날 반이 없어 안 나오는 학생 수 */ lost: number; /** 이미 있던 리포트의 학생 가운데 반이나 반 사람이 달라지는 수(반 평균 · 석차가 달라질 수 있음) */ changed: number;
  /** 글이 둘이라 하나가 안 보이게 되는 학생 수 */ over: number; /** 글을 가져올 번호: 학생 → 번호 */ text: Map<string, number>; plan: Map<string, number> }

/** 반을 보는 날은 리포트 하나에 하나다. 이번에 정한 날과 이미 있던 날들 가운데 빠지는 학생이 가장 적고, 그다음 달라지는 학생이 가장 적은 날을 고른다(같으면 이번에 정한 날) */
export function mergeDay(kidsAt: Awaited<ReturnType<typeof kidsOf>>, hits: Hit[], every: string[], day: string): { day: string; lost: number; changed: number } {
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
    for (const h of hits) for (const sid of h.kids) { const was = at(h.day), c = was.cls.get(sid); if (c !== now.cls.get(sid) || (c != null && was.mates.get(c) !== now.mates.get(c))) moved.add(sid); }
    const fresh = every.filter((sid) => !had.has(sid) && at(day).cls.get(sid) !== now.cls.get(sid)).length;
    return { day: d, lost: every.length - now.cls.size, changed: moved.size, fresh };
  };
  const best = [...new Set([day, ...hits.map((h) => h.day)])].map(cost).reduce((a, b) => (b.lost < a.lost || (b.lost === a.lost && b.changed + b.fresh < a.changed + a.fresh) ? b : a));
  return { day: best.day, lost: best.lost, changed: best.changed };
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
  for (const { s, kids } of others) {
    const had = (await tx`select distinct student_id::text as sid from class.sends where term_id = ${term} and k = ${no} and kind = 'report'`).map((x) => x.sid as string);
    await tx`update class.sends set k = ${no} where term_id = ${term} and k = ${s.no} and kind = 'report' and student_id = any(${kids.filter((x) => !had.includes(x))}::uuid[])`;
    await tx`delete from class.report_sets where term_id = ${term} and no = ${s.no}`;
  }
  const target = T.some((x) => x.target === "all") ? "all" : T.every((x) => x.target === "class") ? "class" : "student";
  await tx`update class.report_sets set mock_ids = ${row.mock_ids}::bigint[], target = ${target}, class_ids = ${target === "class" ? [...new Set(T.flatMap((x) => x.class_ids))] : []}::bigint[], student_ids = ${row.student_ids}::uuid[], class_on = ${P.day},
             ver = ver + 1, updated_at = now(), updated_by = ${by} where term_id = ${term} and no = ${no}`;
  return no;
}
