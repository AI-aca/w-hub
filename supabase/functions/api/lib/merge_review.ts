// 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록(people.merge_queue, source 'naesin'·'mock')을 읽는다.
//   한 건 = '이 기록'(옛 성적 줄 묶음) + 후보 학생들. 기계가 가를 수 있는 것은 '추천'으로만 표시한다(자동으로 합치지 않음).
//   쓰기(합치기·따로 두기·되돌리기)는 lib/merge_apply.ts.
//
// 이 기록의 성적 줄을 찾는 법(옮기기 도구가 남긴 키 그대로):
//   내신 source_key 'grp:<작업공간>|<센터 번호>|<이름>|<번호>|<중1 입학 학년도>'(tools/migrate/jobs/naesin_results.ts 의 gk) —
//     학생 없는 보존용 내신 줄 중 같은 센터·이름·번호이고, 시험 학년도·학년으로 거꾸로 센 중1 입학 학년도가 같은 줄.
//   모의 source_key '<이름>⏐<옛 센터 글자>'(tools/migrate/jobs/mock_exams.ts) — payload.refs 의 시험에서, 그 키의 별칭 학생 줄
//     (별칭이 없으면 같은 이름·그 센터 글자에 맞는 센터의 보존용 줄).
import type { Tx } from "./db.ts";

export type Src = "naesin" | "mock";
export const SOURCES: readonly Src[] = ["naesin", "mock"];

export interface Row { id: number; aid: number; sid: string | null; tn: string; tno: number; year: number; grade: string; school: string; detail: string; center_id: number | null;
  /** 시험 차례(학년도 × 10 + 학기 × 2 + 기말 1) */ t: number }
export interface Cand {
  /** student = 명부 학생(id = 학생 번호), record = 같은 묶음의 다른 확인 건(id = "q:<확인 목록 번호>", 아직 학생 없음) */
  kind: "student" | "record"; id: string; name: string; name_no: number; center_id: number | null; center: string; school: string; entry: number | null;
  naesin: number; mock: number; years: string; overlap: number; clash: number; rec: "" | "same" | "diff"; why: string;
  /** 확실히 다른 사람인 까닭(sureOf). "" = 확실하지 않음 */ sure: Sure;
}
export interface Item {
  id: number; ws: string; source: Src; key: string; code: string; reason: string; status: string; done_by: string; done_at: string | null; later: boolean;
  name: string; no: number; center_id: number | null; center: string; entry: number | null; school: string; schools: string[];
  exams: number; first_year: number | null; last_year: number | null; last_grade: string; moved_rows: number;
  own: Cand | null; cands: Cand[]; rec: "" | "same" | "diff"; rec_to: string; rows: Row[];
  decision: Record<string, unknown> | null; payload_rows: number | null;
  /** 후보가 6개를 넘어 잘림(권하는 답을 내지 않음) */ cut: boolean;
  /** 이 기록의 센터가 지금 운영 센터(새 학생을 만들 수 있음) */ center_ok: boolean;
}

const NKEY = String.raw`^grp:[^|]+\|[0-9]+\|.+\|[0-9]+\|[0-9]+$`;
/** 내신 키 끝의 입학 학년도 떼기(같은 센터·이름·번호 묶음). SQL 에 값으로 넘긴다(템플릿 글자 안의 \| 는 \ 가 사라짐) */
const GKEY = String.raw`\|[0-9]+$`;

/** 확인 목록 여러 건의 키·이 기록 줄·후보(가공 전) */
async function raw(tx: Tx, ids: number[]) {
  const qs = await tx`
    with q as (
      select q.*, case when q.source = 'naesin' and q.source_key ~ ${NKEY} then string_to_array(substr(q.source_key, 5), '|') end as np
      from people.merge_queue q where q.id = any(${ids}::bigint[]) and q.source in ('naesin', 'mock')
    )
    select q.id::int as id, q.workspace_id as ws, q.source, q.source_key as key, q.payload, q.candidates::text[] as candidates, q.reason, q.status,
           q.done_by, q.done_at,
           case when q.source = 'naesin' then array_to_string(np[3:cardinality(np) - 2], '|') else split_part(q.source_key, '⏐', 1) end as name,
           case when q.source = 'naesin' then np[cardinality(np) - 1]::int else 0 end as no,
           case when q.source = 'naesin' then np[2]::int end as ncenter,
           case when q.source = 'naesin' then np[cardinality(np)]::int end as ng,
           case when q.source = 'mock' then split_part(q.source_key, '⏐', 2) end as ctext,
           case when q.source = 'mock' then (select a.student_id::text from people.student_aliases a where a.source = 'mock' and a.source_key = q.source_key) end as own
    from q order by q.id`;
  if (!qs.length) return { qs, rows: [], cands: [] };
  const rows = await tx`
    with k as (
      select * from jsonb_to_recordset(${tx.json(qs.map((q) => ({ qid: q.id, ws: q.ws, source: q.source, name: q.name, no: q.no, ncenter: q.ncenter, ng: q.ng, ctext: q.ctext ?? "", own: q.own, refs: (q.payload as { refs?: unknown }).refs ?? [] })) as never)})
        as k(qid int, ws text, source text, name text, no int, ncenter bigint, ng int, ctext text, own uuid, refs jsonb)
    )
    select r.qid, t.id::int as id, t.assessment_id::int as aid, t.student_id::text as sid, t.taker_name as tn, t.taker_no::int as tno, r.year,
           coalesce(t.grade_at, '') as grade, t.school_name_at as school, t.detail_subject as detail, t.center_id::int as center_id,
           (r.year * 10 + coalesce(e.semester, 0) * 2 + case when e.period = '기말' then 1 else 0 end)::int as t
    from (
      -- 출처마다 따로 찾는다(or 로 한 번에 물으면 확인 건 × 시험 × 응시 줄을 모두 견준다 — 100건에 2초 넘음)
      select k.qid, t.id, a.school_year as year
      from k join assess.assessments a on a.workspace_id = k.ws and a.kind = 'naesin' and a.center_id = k.ncenter
      join assess.attempts t on t.assessment_id = a.id and t.kind = 'naesin' and t.taker_name = k.name and t.taker_no = k.no
      where k.source = 'naesin' and t.student_id is null and t.deleted_at is null
           and t.grade_at ~ '^[중고][1-3]$'
           and a.school_year - substr(t.grade_at, 2)::int + case when left(t.grade_at, 1) = '고' then -2 else 1 end = k.ng
      union all
      select k.qid, t.id, a.school_year
      from k join assess.assessments a on a.workspace_id = k.ws and a.kind = 'mock'
      join assess.attempts t on t.assessment_id = a.id and t.kind = 'mock'
      where k.source = 'mock' and a.legacy_ref in (select jsonb_array_elements_text(case when jsonb_typeof(k.refs) = 'array' then k.refs else '[]' end))
           and ((k.own is not null and t.student_id = k.own)
                or (k.own is null and t.student_id is null and t.taker_name = left(k.name, 40)
                    and t.center_id in (select m.id from org.center_match(k.ws, k.ctext) m)))
    ) r join assess.attempts t on t.id = r.id join assess.assessments e on e.id = t.assessment_id
    order by r.qid, r.year, t.id`;
  const cands = await tx`
    with k as (
      select * from jsonb_to_recordset(${tx.json(qs.map((q) => ({ qid: q.id, ws: q.ws, name: q.name, own: q.own, cs: q.candidates })) as never)})
        as k(qid int, ws text, name text, own uuid, cs jsonb)
    ),
    c0 as (
      -- 명단에 있던 후보 · 같은 이름 · 이름 끝 숫자 뺀 이름을 따로 찾아 합친다(or 로 물으면 확인 건마다 명부 전체를 견준다)
      select k.qid, s.id from k cross join lateral jsonb_array_elements_text(k.cs) as c(id) join people.students s on s.id = c.id::uuid and s.workspace_id = k.ws and s.status = 'active'
      where s.id is distinct from k.own
      union select k.qid, s.id from k join people.students s on s.workspace_id = k.ws and s.status = 'active' and s.name = k.name where s.id is distinct from k.own
      union select k.qid, s.id from k join people.students s on s.workspace_id = k.ws and s.status = 'active' and s.name = regexp_replace(k.name, '[0-9]+$', '')
        where k.name ~ '[0-9]$' and s.id is distinct from k.own
      union select k.qid, k.own from k where k.own is not null
    )
    select c0.qid, s.id::text as id, s.name, s.name_no::int as name_no, s.center_id::int as center_id, coalesce(ce.name, '') as center,
           s.school_name as school, s.entry_year as entry, s.status,
           (select count(distinct t.assessment_id)::int from assess.attempts t where t.student_id = s.id and t.kind = 'naesin' and t.deleted_at is null) as naesin,
           (select count(distinct t.assessment_id)::int from assess.attempts t where t.student_id = s.id and t.kind = 'mock') as mock,
           (select json_agg(json_build_array(t.assessment_id, t.detail_subject, a.school_year, coalesce(t.grade_at, ''), coalesce(t.school_name_at, ''))) from assess.attempts t
             join assess.assessments a on a.id = t.assessment_id where t.student_id = s.id and t.deleted_at is null) as keys
    from c0 join people.students s on s.id = c0.id left join org.centers ce on ce.id = s.center_id
    order by c0.qid, s.name, s.name_no, s.id`;
  return { qs, rows, cands };
}

/** 줄의 중1 입학 학년도(내신 중n·고n, 모의 초6·중n) — 모르면 null */
export function entryOf(year: number, grade: string): number | null {
  const m = /^([초중고])([1-6])$/.exec(grade);
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "초") return n === 6 ? year + 1 : null;
  return m[1] === "중" ? year - n + 1 : year - n - 2;
}

type Mark = { aid: number; detail: string; year: number; grade: string; school: string };
export type Sure = "" | "over" | "gap" | "school";
/** 두 기록의 겹침(같은 시험·같은 상세 과목에 둘 다 성적)과 엇갈림(같은 해에 학년이 다름 — 한 사람이 한 해에 두 학년일 수 없음) */
function versus(mine: Mark[], theirs: Mark[]): { overlap: number; clash: number } {
  const keys = new Set(mine.map((r) => `${r.aid}|${r.detail}`));
  const overlap = new Set(theirs.filter((r) => keys.has(`${r.aid}|${r.detail}`)).map((r) => r.aid)).size;
  const byYear = (rs: Mark[]) => {
    const m = new Map<number, Set<number>>();
    for (const r of rs) { const e = entryOf(r.year, r.grade); if (e != null) m.set(r.year, (m.get(r.year) ?? new Set<number>()).add(e)); }
    return m;
  };
  const a = byYear(mine), b = byYear(theirs);
  let clash = 0;
  for (const [y, es] of a) { const o = b.get(y); if (o && ![...o].some((e) => es.has(e))) clash++; }
  return { overlap, clash };
}

/** 내신 두 기록이 확실히 다른 사람인가(68번 6-5절). 한 사람이면 중1 입학 학년도가 늘 같다. 다르면 다른 사람이거나 옛 입력에서 학년을 잘못 적은 것이다.
 *  over = 같은 시험·상세 과목에 성적이 따로 · gap = 입학 학년도가 2 이상 다름 · school = 1 다르고 겹치는 학교가 없음(같은 학교급끼리, 또는 같은 해에 중·고 둘 다).
 *  1 다르고 학교가 같거나, 중·고 연결이 1 어긋난 것은 학년을 잘못 적었을 수 있어 확실하지 않음("") */
export function sureOf(mine: Mark[], theirs: Mark[], ea: number | null, eb: number | null, overlap: number, clash: number): Sure {
  if (overlap > 0) return "over";
  const gap = ea == null || eb == null ? 0 : Math.abs(ea - eb);
  if (gap >= 2) return "gap";
  if (gap !== 1 || !mine.length || !theirs.length) return "";
  const all = [...mine, ...theirs], sc = new Set(mine.map((m) => m.school));
  if (all.some((m) => !m.school) || theirs.some((m) => sc.has(m.school))) return "";
  return clash > 0 || new Set(all.map((m) => m.grade[0])).size === 1 ? "school" : "";
}
const SURE_KO = { over: "같은 시험에 두 사람 성적이 따로 있습니다", gap: "학년이 2년 이상 어긋납니다", school: "학년도 학교도 다릅니다" } as const;

/** 후보 하나의 추천 — 확실할 때만:
 *  다른 사람 = 내신은 sureOf, 모의고사는 같은 시험에 둘 다 성적이 따로 있음 · 같은 해에 학년이 다름.
 *  같은 사람 = (명부 학생) 센터·학교·학년(중1 입학 학년도)이 모두 같음. 나머지는 추천 없음(원장님이 보고 고름) */
export function judge(it: { source: Src; center_id: number | null; entry: number | null; school: string },
  c: Pick<Cand, "kind" | "center_id" | "entry" | "school" | "overlap" | "clash" | "sure">): { rec: Cand["rec"]; why: string } {
  if (c.overlap > 0) return { rec: "diff", why: SURE_KO.over };
  if (it.source === "naesin" && c.sure) return { rec: "diff", why: SURE_KO[c.sure] };
  if (it.source === "mock" && c.clash > 0) return { rec: "diff", why: "같은 해에 학년이 다릅니다" };
  if (c.kind === "student" && it.entry != null && it.entry === c.entry && !!it.school && it.school === c.school && it.center_id != null && it.center_id === c.center_id) {
    return { rec: "same", why: "센터·학교·학년이 모두 같습니다" };
  }
  return { rec: "", why: "" };
}

const span = (ys: number[]) => (!ys.length ? "" : Math.min(...ys) === Math.max(...ys) ? `${ys[0]}` : `${Math.min(...ys)}~${Math.max(...ys)}`);
/** 같은 사람 후보로 볼 다른 확인 건의 묶음 키: 내신 = 작업공간·센터·이름·번호(입학 학년도만 다름), 모의 = 이름 */
const groupKey = (it: { ws: string; source: string; key: string }) =>
  `${it.ws}|${it.source}|${it.source === "naesin" ? it.key.replace(/\|[0-9]+$/, "") : it.key.split("⏐")[0]}`;
type Base = Item & { marks: Mark[]; listed: string[] };

/** 확인 목록 건들(후보는 명부 학생만, 건 전체 추천 전) */
async function baseItems(tx: Tx, ids: number[]): Promise<Map<number, Base>> {
  const { qs, rows, cands } = await raw(tx, ids);
  const centers = new Map<number, string>(), okC = new Set<number>();
  const cids = [...new Set([...qs.map((q) => q.ncenter), ...rows.map((r) => r.center_id), ...cands.map((c) => c.center_id)].filter((x) => x != null))] as number[];
  if (cids.length) for (const c of await tx`select id::int as id, name, kind from org.centers where id = any(${cids}::bigint[])`) {
    centers.set(c.id as number, c.name as string);
    if (c.kind === "current") okC.add(c.id as number);
  }
  const out = new Map<number, Base>();
  for (const q of qs) {
    const rs = rows.filter((r) => r.qid === q.id).map(({ qid: _q, ...r }) => r as unknown as Row);
    const ownRaw = cands.find((c) => c.qid === q.id && c.id === q.own);
    const years = rs.map((r) => r.year);
    const last = rs.length ? rs.reduce((a, b) => (b.year > a.year || (b.year === a.year && b.grade > a.grade) ? b : a)) : null;
    const ents = [...new Set(rs.map((r) => entryOf(r.year, r.grade)).filter((x) => x != null))];
    const entry = q.source === "naesin" ? (q.ng as number) : (ents.length === 1 ? ents[0] : (ownRaw?.entry as number | null) ?? null);
    const center_id = q.source === "naesin" ? (q.ncenter as number) : ((ownRaw?.center_id as number | null) ?? rs[0]?.center_id ?? null);
    const school = (last?.school || (ownRaw?.school as string) || "").trim();
    const marks: Mark[] = rs.map((r) => ({ aid: r.aid, detail: r.detail, year: r.year, grade: r.grade, school: r.school }));
    const toCand = (c: Record<string, unknown>): Cand => {
      const theirs = ((c.keys as [number, string, number, string, string][] | null) ?? []).map(([aid, detail, year, grade, school]) => ({ aid, detail, year, grade, school }));
      const v = c.id === q.own ? { overlap: 0, clash: 0 } : versus(marks, theirs);
      const x = { kind: "student" as const, id: c.id as string, name: c.name as string, name_no: c.name_no as number, center_id: c.center_id as number | null,
        center: c.center_id != null ? centers.get(c.center_id as number) ?? "" : "", school: c.school as string, entry: c.entry as number | null,
        naesin: c.naesin as number, mock: c.mock as number, years: span(theirs.map((t) => t.year)), ...v,
        sure: q.source === "naesin" ? sureOf(marks, theirs, entry, c.entry as number | null, v.overlap, v.clash) : "" as const };
      return { ...x, ...(c.id === q.own ? { rec: "" as const, why: "" } : judge({ source: q.source as Src, center_id, entry, school }, x)) };
    };
    const p = q.payload as Record<string, unknown>;
    out.set(q.id, {
      id: q.id, ws: q.ws, source: q.source as Src, key: q.key, reason: q.reason,
      code: q.source === "naesin" ? String(p.kind ?? "") : /숫자/.test(q.reason as string) ? "m_digit" : "m_center",
      status: q.status, done_by: q.done_by, done_at: q.done_at, later: !!p.later_at,
      name: q.name, no: q.no, center_id, center: center_id != null ? centers.get(center_id) ?? "" : "", entry, school,
      schools: [...new Set(rs.map((r) => r.school).filter(Boolean))], exams: new Set(rs.map((r) => r.aid)).size,
      first_year: years.length ? Math.min(...years) : null, last_year: years.length ? Math.max(...years) : null, last_grade: last?.grade ?? "", moved_rows: 0,
      own: ownRaw ? toCand(ownRaw) : null, cands: cands.filter((c) => c.qid === q.id && c.id !== q.own).map(toCand), rec: "", rec_to: "", rows: rs,
      decision: (p.decision as Record<string, unknown>) ?? null, payload_rows: typeof p.rows === "number" ? p.rows : null,
      cut: false, center_ok: center_id != null && okC.has(center_id),
      marks, listed: q.candidates as string[],
    });
  }
  return out;
}

/** 확인 목록 건들을 화면에 낼 모양으로. 후보 = 명부 학생(명단에 있던 후보·같은 이름·이름 끝 숫자 뺀 이름) +
 *  같은 묶음의 다른 남은 확인 건(아직 학생 없는 기록). 한 건에 6개까지 — 명단에 있던 후보·다른 기록·같은 센터·같은 학년이 먼저 */
export async function loadItems(tx: Tx, ids: number[]): Promise<Item[]> {
  const sib = await tx`
    select distinct o.id::int as id from people.merge_queue q
    join people.merge_queue o on o.workspace_id = q.workspace_id and o.source = q.source and o.id <> q.id and o.status = 'open'
      -- 두 줄의 묶음 키를 저마다 만들어 '같다'로 잇는다(case 안에서 견주면 확인 건끼리 모두 곱해 견준다)
      and case when o.source = 'naesin' then regexp_replace(o.source_key, ${GKEY}, '') else split_part(o.source_key, '⏐', 1) end
        = case when q.source = 'naesin' then regexp_replace(q.source_key, ${GKEY}, '') else split_part(q.source_key, '⏐', 1) end
    where q.id = any(${ids}::bigint[]) and q.source in ('naesin', 'mock')`;
  const all = await baseItems(tx, [...new Set([...ids, ...sib.map((s) => s.id as number)])]);
  const groups = new Map<string, number[]>();
  for (const it of all.values()) groups.set(groupKey(it), [...(groups.get(groupKey(it)) ?? []), it.id]);
  return ids.filter((id) => all.has(id)).map((id) => {
    const { marks, listed, ...it } = all.get(id)!;
    const recs: Cand[] = (groups.get(groupKey(it)) ?? []).filter((x) => x !== id).map((x) => all.get(x)!)
      .filter((s) => s.status === "open" && !s.own) // 학생이 이미 있는 건은 그 학생이 명부 후보로 나온다
      .map((s) => {
        const v = versus(marks, s.marks);
        const x = { kind: "record" as const, id: `q:${s.id}`, name: s.name, name_no: s.no, center_id: s.center_id, center: s.center, school: s.school, entry: s.entry,
          naesin: s.source === "naesin" ? s.exams : 0, mock: s.source === "mock" ? s.exams : 0, years: span(s.rows.map((r) => r.year)), ...v,
          sure: s.source === "naesin" ? sureOf(marks, s.marks, it.entry, s.entry, v.overlap, v.clash) : "" as const };
        return { ...x, ...judge(it, x) };
      });
    const ls = new Set(listed);
    const score = (c: Cand) => (c.kind === "record" ? 1 : ls.has(c.id) ? 0 : 4) + (c.center_id === it.center_id ? 0 : 2) + (c.entry === it.entry ? 0 : 1);
    const cs0 = [...it.cands, ...recs].sort((a, b) => score(a) - score(b)), cs = cs0.slice(0, 6);
    const same = cs.filter((c) => c.rec === "same");
    const rec = same.length === 1 ? "same" : cs.length && cs.every((c) => c.rec === "diff") ? "diff" : "";
    return { ...it, cands: cs, cut: cs0.length > 6, rec, rec_to: rec === "same" ? same[0].id : "" };
  });
}

/** 한 작업공간의 확인 목록 번호(남은 것 = open, 끝낸 것 = done·ignored). 나중에로 미룬 건은 뒤로 */
export async function queueIds(tx: Tx, ws: string, source: Src, done: boolean): Promise<number[]> {
  const r = await tx`select id::int as id from people.merge_queue where workspace_id = ${ws} and source = ${source}
                     and (case when ${done} then status <> 'open' else status = 'open' end)
                     order by (payload ? 'later_at'), case when ${done} then done_at end desc nulls last, id`;
  return r.map((x) => x.id as number);
}

/** 탭 숫자: 출처별 남은·끝낸 건수 */
export async function queueCounts(tx: Tx, ws: string): Promise<Record<Src, { open: number; done: number }>> {
  const r = await tx`select source, count(*) filter (where status = 'open')::int as open, count(*) filter (where status <> 'open')::int as done
                     from people.merge_queue where workspace_id = ${ws} and source in ('naesin', 'mock') group by source`;
  const out = { naesin: { open: 0, done: 0 }, mock: { open: 0, done: 0 } };
  for (const x of r) out[x.source as Src] = { open: x.open as number, done: x.done as number };
  return out;
}
