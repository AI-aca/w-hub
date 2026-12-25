// 온라인 진단 옮기기 — 문항별상세(응시마다 문항 점수 줄) 쓰기와 그 미리보기 셈(diag_sql_write.ts · diag_store_sql.ts 가 씀).
//   이미 옮긴 응시를 다시 옮길 때는 문항 점수 줄을 지우고 새로 넣지 않는다. 같은 차례·번호의 점수 줄을 알맞은 문항 줄(assess.items)에 고쳐 잇는다.
//   그 뒤 점수 줄이 하나도 없는 옮긴 꼴 문항 줄만 지운다(답·점수 없는 빈 껍데기 — 문제은행 문항과 이은 줄은 지우지 않음).
//   미리보기(planDetails)는 읽기만 하고 아래 여섯 수를 낸다. 넣을 때(DetailWriter)도 같은 여섯 수를 세어, 다르면 diag_store.ts 가 멈추고 되돌린다.
import type { Rec } from "./diag_sheet.ts";
import type { Ledger, Tx } from "./diag_sql_read.ts";
import type { DetailImpact, SplitLeft } from "./diag_store.ts";

type D = Record<string, unknown>;
type J = Parameters<Tx["json"]>[0];

export const noImpact = (): DetailImpact => ({ scores_relinked: 0, scores_changed: 0, scores_inserted: 0, scores_deleted: 0, items_inserted: 0, items_deleted: 0 });

const attKey = (detKey: string) => detKey.replace(/^det:/, "att:");
const paperOf = (detKey: string) => detKey.match(/^det:((?:paper|bak):[^:]+):/)?.[1] ?? "";
const itemKey = (aid: unknown, sort: unknown, no: unknown, area: unknown, max: unknown, dif: unknown) => JSON.stringify([String(aid), Number(sort), String(no), String(area), Number(max), String(dif)]);
const VALS = ["score", "answer", "correct", "ai_graded", "feedback"] as const;
const vals = (r: D) => JSON.stringify(VALS.map((k) => r[k] ?? null));

/** 미리보기 셈(읽기만): 이 상세들을 넣고(put) 빼면(del) 무엇이 몇 줄 바뀌는지. relinked 를 주면 응시(상세 key)마다 고쳐 이을 점수 줄 수를 담는다 */
export async function planDetails(tx: Tx, l: Ledger, put: Rec[], del: string[], relinked?: Map<string, number>): Promise<DetailImpact> {
  const out = noImpact();
  if (!put.length && !del.length) return out;
  const pid = (key: string) => (l.get("papers")!.get(key) ?? l.get("deleted_papers")!.get(key))?.wid ?? null;
  const papers = [...new Set([...put.map((r) => r.key), ...del].map(paperOf))].map((k) => [k, pid(k)] as const).filter((x): x is readonly [string, number] => x[1] != null);
  const aids = new Map((await tx`select id::float8 as id, assessment_id::float8 as a from bank.papers where id = any(${papers.map((x) => x[1])}::bigint[])`).map((r) => [Number(r.id), Number(r.a)]));
  const aidOf = new Map(papers.map(([k, id]) => [k, aids.get(id)]));
  const items = await tx`select i.id::float8 as id, i.assessment_id::float8 as a, i.sort, i.no, i.area, i.max::float8 as max, i.difficulty, (select count(*)::int from assess.item_scores s where s.item_id = i.id) as n
    from assess.items i join assess.sections c on c.id = i.section_id
    where i.assessment_id = any(${[...aids.values()]}::bigint[]) and c.key = 'diag' and i.bank_question_id is null order by i.id`;
  const byKey = new Map<string, string>(), left = new Map<string, number>(); // 문항 줄(있는 것은 번호, 새로 넣을 것은 'new:…') → 남는 점수 줄 수
  for (const i of items) {
    const k = itemKey(i.a, i.sort, i.no, i.area, i.max, i.difficulty);
    if (!byKey.has(k)) byKey.set(k, String(i.id));
    left.set(String(i.id), Number(i.n));
  }
  const add = (id: string, n: number) => { if (left.has(id)) left.set(id, left.get(id)! + n); };
  const wid = (key: string) => l.get("attempts")!.get(attKey(key))?.wid ?? null;
  const wids = [...put.map((r) => r.key), ...del].map(wid).filter((x): x is number => x != null);
  const now = new Map<number, Map<string, D>>();
  for (const r of await tx`select s.attempt_id::float8 as att, s.item_id::float8 as item, i.sort, i.no, s.score::float8 as score, s.answer, s.correct, s.ai_graded, s.feedback
      from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = any(${wids}::bigint[])`) {
    const a = Number(r.att);
    if (!now.has(a)) now.set(a, new Map());
    now.get(a)!.set(`${r.sort}|${r.no}`, r);
  }
  for (const r of put) {
    const cur = now.get(wid(r.key) ?? -1) ?? new Map<string, D>(), aid = aidOf.get(paperOf(r.key)) ?? paperOf(r.key);
    ((r.data.items ?? []) as D[]).forEach((x, i) => {
      const k = itemKey(aid, i, x.no, x.section, x.max, x.difficulty);
      if (!byKey.has(k)) { byKey.set(k, `new:${k}`); left.set(`new:${k}`, 0); out.items_inserted++; }
      const to = byKey.get(k)!, at = `${i}|${x.no}`, was = cur.get(at);
      add(to, 1);
      if (!was) { out.scores_inserted++; return; }
      cur.delete(at);
      add(String(was.item), -1);
      if (String(was.item) !== to) { out.scores_relinked++; relinked?.set(r.key, (relinked.get(r.key) ?? 0) + 1); }
      if (vals(was) !== vals(x)) out.scores_changed++;
    });
    for (const was of cur.values()) { add(String(was.item), -1); out.scores_deleted++; }
  }
  for (const key of del) for (const was of now.get(wid(key) ?? -1)?.values() ?? []) { add(String(was.item), -1); out.scores_deleted++; }
  for (const n of left.values()) if (n === 0) out.items_deleted++;
  return out;
}

/** 건너뛰는 응시(skip — 학생과 이었거나 사람이 고침) 때문에 문항이 두 줄로 남는 수(읽기만). '건너뛰지 않았다면'의 셈에서 지금 셈(now)을 뺀다 */
export async function splitLeft(tx: Tx, l: Ledger, put: Rec[], del: string[], skip: Rec[], now: DetailImpact): Promise<SplitLeft> {
  if (!skip.length) return { attempts: 0, linked: 0, scores: 0, items: 0 };
  const by = new Map<string, number>(), all = await planDetails(tx, l, [...put, ...skip], del, by);
  const left = skip.filter((r) => by.has(r.key)), wids = left.map((r) => l.get("attempts")!.get(attKey(r.key))?.wid).filter((x): x is number => x != null);
  const [{ n }] = await tx`select count(*)::int as n from assess.attempts where id = any(${wids}::bigint[]) and student_id is not null`;
  return { attempts: left.length, linked: Number(n), scores: left.reduce((a, r) => a + by.get(r.key)!, 0), items: Math.max(0, all.items_deleted - now.items_deleted) };
}

/** 쓰기. 부른 쪽(Writer)이 상세를 모두 쓴 뒤 sweep 을 한 번 부른다. done = 실제로 바뀐 줄 수 */
export class DetailWriter {
  done = noImpact();
  private dirty = new Set<number>();
  constructor(private tx: Tx, private by: string) {}

  /** 응시 하나의 문항 점수 줄을 원본에 맞춘다: 문항 줄 찾기(없으면 넣기) → 있던 점수 줄 고쳐 잇기 → 원본에 없는 줄 지우기 → 새 줄 넣기.
   *  문항(assess.items)은 시험마다 'diag' 과목 아래 (차례·번호·영역·만점·난이도)가 같으면 함께 씀 */
  async write(aid: number, att: number, list: D[]): Promise<void> {
    const { tx, by, done } = this;
    await tx`insert into assess.sections (assessment_id, key, name) values (${aid}, 'diag', '진단') on conflict (assessment_id, key) do nothing`;
    const [{ id: sec }] = await tx`select id::float8 as id from assess.sections where assessment_id = ${aid} and key = 'diag'`;
    const src = tx.json(list.map((x, i) => ({ ...x, i })) as unknown as J);
    this.dirty.add(aid);
    done.items_inserted += (await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort, difficulty)
      select ${aid}, ${sec}, x.no, x.section, x.max, x.i, x.difficulty
      from jsonb_to_recordset(${src}::jsonb) as x(i int, no text, section text, max numeric, difficulty text)
      where not exists (select 1 from assess.items t where t.assessment_id = ${aid} and t.section_id = ${sec} and t.sort = x.i and t.no = x.no and t.area = x.section
        and t.max = x.max and t.difficulty = x.difficulty and t.bank_question_id is null) returning 1 as x`).length;
    const want = tx`select t.id as item_id, x.* from jsonb_to_recordset(${src}::jsonb)
        as x(i int, no text, section text, max numeric, difficulty text, score numeric, answer text, correct boolean, ai_graded boolean, feedback text)
      cross join lateral (select t.id from assess.items t where t.assessment_id = ${aid} and t.section_id = ${sec} and t.sort = x.i and t.no = x.no and t.area = x.section
        and t.max = x.max and t.difficulty = x.difficulty and t.bank_question_id is null order by t.id limit 1) t`;
    const fixed = await tx`with w as (${want}), c as (
        select s.item_id as old_id, i.sort, i.no, s.score, s.answer, s.correct, s.ai_graded, s.feedback from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${att}),
      p as (select w.*, c.old_id, c.old_id <> w.item_id as moved, (c.score, c.answer, c.correct, c.ai_graded, c.feedback) is distinct from (w.score, w.answer, w.correct, w.ai_graded, w.feedback) as changed
        from w join c on c.sort = w.i and c.no = w.no)
      update assess.item_scores s set item_id = p.item_id, score = p.score, answer = p.answer, correct = p.correct, ai_graded = p.ai_graded, feedback = p.feedback,
        ai_failed = false, ver = s.ver + 1, updated_at = now(), updated_by = ${by}
      from p where s.attempt_id = ${att} and s.item_id = p.old_id and (p.moved or p.changed) returning p.moved, p.changed`;
    for (const r of fixed) { if (r.moved) done.scores_relinked++; if (r.changed) done.scores_changed++; }
    done.scores_deleted += (await tx`with w as (${want}) delete from assess.item_scores s where s.attempt_id = ${att} and not exists (select 1 from w where w.item_id = s.item_id) returning 1 as x`).length;
    done.scores_inserted += (await tx`with w as (${want}) insert into assess.item_scores (attempt_id, item_id, score, answer, correct, ai_graded, feedback, updated_by)
      select ${att}, w.item_id, w.score, w.answer, w.correct, w.ai_graded, w.feedback, ${by} from w
      where not exists (select 1 from assess.item_scores s where s.attempt_id = ${att} and s.item_id = w.item_id) returning 1 as x`).length;
  }

  /** 응시들의 문항 점수 줄 지우기(원본에서 없어진 상세 · 되돌리기) */
  async remove(atts: number[]): Promise<void> {
    for (const r of await this.tx`select distinct assessment_id::float8 as a from assess.attempts where id = any(${atts}::bigint[])`) this.dirty.add(Number(r.a));
    this.done.scores_deleted += (await this.tx`delete from assess.item_scores where attempt_id = any(${atts}::bigint[]) returning 1 as x`).length;
    await this.sweep();
  }

  /** 손댄 시험의 'diag' 과목 아래 점수 줄이 하나도 없는 옮긴 꼴 문항 줄(문제은행 문항과 잇지 않은 것)을 지운다 */
  async sweep(): Promise<void> {
    if (!this.dirty.size) return;
    this.done.items_deleted += (await this.tx`delete from assess.items i using assess.sections c where c.id = i.section_id and c.assessment_id = any(${[...this.dirty]}::bigint[]) and c.key = 'diag'
      and i.bank_question_id is null and not exists (select 1 from assess.item_scores s where s.item_id = i.id) returning 1 as x`).length;
    this.dirty.clear();
  }
}
