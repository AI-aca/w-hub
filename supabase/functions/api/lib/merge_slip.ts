// 같은 학생 확인 › 내신 — '반 전체의 학년이 1 어긋남'(68번 6-5절). 한 사람만 봐서는 학년을 잘못 적은 것과 동명이인을 가릴 수 없지만,
//   같은 시험·학교·학년의 학생 여럿이 저마다 같은 쪽으로 1 어긋난 다른 기록을 가지면 그 반의 학년을 잘못 적은 것으로 볼 근거가 된다.
//   한 줄이 드는 조건(모두 같은 시험·학교·학년 안에서): 어긋난 사람 3명 이상 · 그 반의 절반 이상 · 그 줄과 짝 기록의 담당 선생님 글자가 같음.
//   (줄을 읽어 여기서 센다 — SQL 의 자기 잇기로 세면 줄이 수천일 때 1분을 넘는다.)
//   같은 시험에 두 기록이 함께 있는 이름은 다른 사람인 것이 분명하므로 세지 않는다.
import type { Tx } from "./db.ts";
import type { Item } from "./merge_review.ts";

const keyOf = (center: number | null, name: string, no: number, entry: number | null) => `${center}|${name}|${no}|${entry}`;

interface R { c: number; name: string; no: number; open: boolean; aid: number; detail: string; school: string; grade: string; teacher: string; g: number }

/** 줄들에서 조건에 드는 기록의 열쇠(센터·이름·번호·입학 학년도) */
export function slipKeys(rows: R[]): Set<string> {
  const people = new Map<string, R[]>(), cls = new Map<string, Set<string>>();
  const who = (r: R) => `${r.c}|${r.name}|${r.no}`, room = (r: R) => `${r.aid}|${r.school}|${r.grade}`;
  const put = (m: Map<string, Set<string>>, k: string, v: string) => { const x = m.get(k); if (x) x.add(v); else m.set(k, new Set([v])); };
  for (const r of rows) { const p = people.get(who(r)); if (p) p.push(r); else people.set(who(r), [r]); put(cls, room(r), who(r)); }
  const off = new Map<string, Set<string>>(), hits: { r: R; k: string }[] = []; // 반·방향마다 어긋난 사람 · 선생님까지 같은 줄
  for (const rs of people.values()) {
    const at = new Map<number, Set<string>>();
    for (const r of rs) { const k = `${r.aid}|${r.detail}`, x = at.get(r.g); if (x) x.add(k); else at.set(r.g, new Set([k])); }
    if (at.size < 2) continue;
    for (const d of [1, -1]) for (const x of rs) {
      const other = at.get(x.g + d);
      if (!other || [...at.get(x.g)!].some((k) => other.has(k))) continue; // 같은 시험에 두 기록 = 다른 사람
      const mates = rs.filter((y) => y.g === x.g + d && y.school === x.school);
      if (!mates.length) continue;
      const k = `${room(x)}|${d}`;
      put(off, k, who(x));
      if (x.open && x.teacher && mates.some((y) => y.teacher === x.teacher)) hits.push({ r: x, k });
    }
  }
  return new Set(hits.filter(({ r, k }) => { const n = off.get(k)!.size; return n >= 3 && n * 2 >= cls.get(room(r))!.size; }).map(({ r }) => keyOf(r.c, r.name, r.no, r.g)));
}

/** 이 작업공간에서 조건에 드는 기록인지 보는 함수 */
export async function slipOf(tx: Tx, ws: string): Promise<(it: Item) => boolean> {
  const rows = await tx`
    select a.center_id::int as c, coalesce(s.name, t.taker_name) as name, coalesce(s.name_no, t.taker_no)::int as no, t.student_id is null as open,
           t.assessment_id::int as aid, t.detail_subject as detail, t.school_name_at as school, t.grade_at as grade, t.teacher_name as teacher,
           (a.school_year - substr(t.grade_at, 2)::int + case when left(t.grade_at, 1) = '고' then -2 else 1 end)::int as g
    from assess.attempts t join assess.assessments a on a.id = t.assessment_id left join people.students s on s.id = t.student_id
    where a.workspace_id = ${ws} and a.kind = 'naesin' and t.kind = 'naesin' and t.deleted_at is null and t.grade_at ~ '^[중고][1-3]$' and t.school_name_at <> ''`;
  const keys = slipKeys(rows as unknown as R[]);
  return (it) => it.source === "naesin" && keys.has(keyOf(it.center_id, it.name, it.no, it.entry));
}
