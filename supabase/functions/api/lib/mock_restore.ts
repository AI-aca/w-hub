// 성적 › 모의고사 › 성적 입력: 한 과목(수학 또는 과학)을 고른 시점의 점수로 되돌리기(옛 '저장 기록' 되돌리기).
// 새 표 없이 바뀐 내역(assess.attempt_log)으로 셈한다: 고른 기록 뒤에 바뀐 칸마다, 그 뒤 첫 기록의 '이전' 값이 그때의 값이다.
//   그래서 최근 10개 저장본이 아니라 남아 있는 기록 어디로나 갈 수 있다. 다른 과목 점수는 건드리지 않는다.
// 그 뒤에 삭제한 응시자(명부 학생)는 삭제할 때 남긴 점수와 함께 다시 넣는다. 그 뒤에 삭제한 문항도 점수와 함께 다시 넣고,
// 그 뒤 바뀐 문항 설정(번호·영역·배점·차례)은 고른 사람만(setup: true) 함께 되돌린다(lib/mock_restore_items.ts).
// 지금 값도 칸마다 'revert' 기록으로 남아, 되돌린 것을 같은 창에서 다시 되돌릴 수 있다.
// 새 서버 동작을 만들지 않고 바뀐 내역(mockLog restore)·되돌리기(mockRevert subj)에 붙인다(areas/mock/scores.ts).
// 권한은 칸 되돌리기(mockRevert)와 같다: 입력 권한, 담당 센터, 과목 선생님은 자기 과목 칸, 보존용 기록은 관리. 고칠 수 없는 칸은 그대로 두고 몇 칸인지 알린다.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { log } from "./audit.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "./perm.ts";
import { fail, numIn, sha256 } from "./util.ts";
import { checkScore, R9 } from "./mock_calc.ts";
import { bump, type Exam, examOf, examTags, type Subj } from "./mock_data.ts";
import { tagged } from "./same_name.ts";
import { UNDO_FIELDS } from "./mock_log.ts";
import { mockOwn, ownArea } from "./mock_own.ts";
import { type Change, type ItemPlan, itemPlan, putItems, type Slot, slotScores } from "./mock_restore_items.ts";
import { bumpExam, MAX_ITEMS, sameNum } from "./mock_setup.ts";

/** 한 번에 보여 주는 시점 수 · 확인 창에 적어 주는 칸 수 */
const POINTS = 30, SHOW = 300;
/** 한 번에 여러 칸을 바꾸는 기록 */
const BULK = ["paste", "import", "revert"];
const subjOf = (v: unknown): Subj => (v === "math" || v === "sci" ? v : fail("과목(수학·과학)을 고르세요."));

interface Cell { a: number; i: number; who: string; no: string; now: number | null; to: number | null; by_name: string; email: string; other: boolean }
interface Back { sid: string; name: string; center_id: number | null; center: string; grade: string | null; scores: { i: number; v: number }[] }
/** cells 의 i 가 음수면 되살리는 문항의 점수 · changes = 그 뒤 바뀐 문항 설정(kept = 그때 배점을 넘는 점수가 있어 두는 배점) · full = 수학·과학 만점 지금 → 뒤 · lost = 어느 문항 것인지 몰라 못 넣는 점수 */
interface Plan { cells: Cell[]; back: Back[]; over: string[]; locked: number; gone: number; lost: number; ip: ItemPlan; val: (s: Slot) => Slot["now"]; changes: Change[]; kept: string[]; many: number; full: [number, number]; sig: string }

/** 고른 기록(pivot) 바로 뒤의 상태로 가려면 무엇이 바뀌는지. 미리 보기와 되돌리기가 이 함수 하나를 쓴다 */
async function planOf(tx: Tx, ws: string, e: Exam, key: Subj, pivot: number, me: Me, access: AreaAccess, setup: boolean): Promise<Plan> {
  const own = await mockOwn(tx, ws, e.id, me, access), adm = ROLE_RANK[access.role] >= ROLE_RANK.admin;
  let locked = 0, gone = 0, lost = 0;
  const ip = await itemPlan(tx, e, key, pivot, setup), drop = (out: Slot[]) => { ip.dead = ip.dead.filter((s) => !out.includes(s)); ip.order = ip.order.filter((s) => !out.includes(s)); ip.changes = ip.changes.filter((c) => !out.some((s) => s.id === c.id)); };
  const notMine = ip.dead.filter((s) => own && !ownArea(own, key, s.now.area)); // 과목 선생님은 자기 과목 문항만 되살린다
  locked += notMine.length; drop(notMine);
  const many = ip.live.length + ip.dead.length > MAX_ITEMS ? ip.dead.length : 0;
  if (many) drop(ip.dead);
  const val = (s: Slot) => (setup ? s.was : s.now), slots = [...ip.live, ...ip.dead], slotBy = new Map(slots.map((s) => [s.id, s]));
  const items = [...ip.order.map((s) => ({ id: s.id, key: key as string, ...val(s) })),
    ...await tx`select i.id::int as id, i.no, i.area, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id where i.assessment_id = ${e.id} and s.key <> ${key} order by i.sort, i.id`];
  const itemBy = new Map(items.map((i) => [i.id as number, i]));
  const atts = await tx`select x.id::int as id, x.student_id::text as sid, x.center_id::int as center_id,
                               s.name
                        from assess.attempts x left join people.students s on s.id = x.student_id where x.assessment_id = ${e.id} order by x.id`;
  const tags = await examTags(tx, e.id), whoOf = (t: Record<string, unknown>): string => (t.sid ? tagged(tags, t.sid, t.name) : "보존용 기록");
  const attBy = new Map(atts.map((t) => [t.id as number, t])), attOf = new Map(atts.filter((t) => t.sid).map((t) => [t.sid as string, t.id as number]));
  // 칸마다: 고른 기록 뒤 첫 기록의 '이전' 값(그때 값)
  const first = await tx`select distinct on (l.attempt_id, l.item_id) l.attempt_id::int as a, l.item_id::int as i, l.before from assess.attempt_log l
                         where l.assessment_id = ${e.id} and l.id > ${pivot} and l.attempt_id is not null and l.item_id is not null and l.field = any(${UNDO_FIELDS})
                         order by l.attempt_id, l.item_id, l.id`;
  const want = new Map<string, number | null>();
  for (const f of first) if (itemBy.get(f.i as number)?.key === key && !slotBy.get(f.i as number)?.del) want.set(`${f.a}:${f.i}`, f.before == null ? null : Number(f.before));
  for (const s of slots) { // 그 뒤에 삭제한(또는 삭제했다가 되살린) 문항
    if (!s.del) continue;
    const m = await slotScores(tx, s, pivot, UNDO_FIELDS);
    for (const t of atts) want.set(`${t.id}:${s.id}`, m.get(t.id as number) ?? null);
  }
  // 고른 기록 뒤에 삭제한 응시자: 그때 있던 학생이면 삭제할 때 점수로. 그 뒤에 처음 넣은 학생은 그때 없었으므로 뺀다
  const moves = await tx`select l.id::int as id, l.field, coalesce(l.after, l.before) as v, l.email from assess.attempt_log l
                         where l.assessment_id = ${e.id} and l.id > ${pivot} and l.field in ('taker_add', 'taker_remove') order by l.id`;
  const back: Back[] = [], seen = new Set<string>();
  for (const m of moves) {
    const v = m.v as Record<string, unknown>, sid = typeof v?.student_id === "string" ? v.student_id : "";
    if (!sid) { if (m.field === "taker_remove") gone++; continue; } // 보존용 기록은 누구인지 남아 있지 않다
    if (seen.has(sid)) continue;
    seen.add(sid);
    if (m.field === "taker_add") continue;
    const rows = await tx`select id::int as id, item_id::int as i, before from assess.attempt_log where assessment_id = ${e.id} and field = 'taker_delete' and id > ${m.id} and email = ${m.email}
                           and at = (select r.at from assess.attempt_log r where r.id = ${m.id})`;
    const got = new Map<number, number>();
    for (const x of rows) { const i = x.i ?? slots.find((s) => s.del?.logs?.has(x.id as number))?.id; if (i == null) lost++; else got.set(i as number, Number(x.before)); }
    for (const s of slots) { const o = s.del?.base.get(Number(v.id)) ?? (s.del && !s.del.logs ? s.del.base.get(attOf.get(sid) ?? 0) : undefined); if (o != null && !got.has(s.id)) got.set(s.id, o); } // 문항을 먼저 삭제한 뒤 응시자를 삭제함
    const sc = [...got].map(([i, n]) => ({ i, v: n })), live = attOf.get(sid);
    if (live != null) { // 그 뒤에 다시 넣은 학생: 이 과목 칸을 삭제하기 전 점수로
      const old = new Map(sc.map((x) => [x.i, x.v]));
      for (const it of items) if (it.key === key) want.set(`${live}:${it.id}`, old.get(it.id as number) ?? null);
      continue;
    }
    const [s] = await tx`select s.name, s.center_id::int as center_id, coalesce(c.name, '') as center
                         from people.students s left join org.centers c on c.id = s.center_id where s.id = ${sid}::uuid and s.workspace_id = ${ws} and s.status = 'active'`;
    if (!s) { gone++; continue; }
    if (own || !inCenters(access, s.center_id as number | null)) { locked++; continue; }
    back.push({ sid, name: tagged(await examTags(tx, e.id, [sid]), sid, s.name), center_id: s.center_id, center: s.center, grade: v.grade ? String(v.grade) : null, scores: sc.filter((x) => itemBy.has(x.i) && checkScore(x.v, itemBy.get(x.i)!.max as number).ok) });
  }
  const aids = [...new Set([...want.keys()].map((k) => Number(k.split(":")[0])))];
  const now = new Map((await tx`select attempt_id::int as a, item_id::int as i, score::float as v from assess.item_scores where attempt_id = any(${aids}) and score is not null`).map((r) => [`${r.a}:${r.i}`, r.v as number]));
  const last = new Map((await tx`select distinct on (l.attempt_id, l.item_id) l.attempt_id::int as a, l.item_id::int as i, l.email, coalesce(u.name, '') as name
                                 from assess.attempt_log l left join core.users u on u.email = l.email
                                 where l.assessment_id = ${e.id} and l.id > ${pivot} and l.attempt_id = any(${aids}) and l.item_id is not null order by l.attempt_id, l.item_id, l.id desc`).map((r) => [`${r.a}:${r.i}`, r]));
  const cells: Cell[] = [], over: string[] = [];
  for (const [k, to] of want) {
    const [a, i] = k.split(":").map(Number), t = attBy.get(a), it = itemBy.get(i)!, n = now.get(k) ?? null;
    if (!t || sameNum(n, to)) continue;
    if (!inCenters(access, t.center_id as number | null) || (!t.sid && !adm) || (own && !ownArea(own, key, it.area as string))) { locked++; continue; }
    if (!checkScore(to, it.max as number).ok) { over.push(`${whoOf(t)} ${it.no}번(${to}점, 지금 배점 ${it.max}점)`); continue; }
    const w = last.get(k);
    cells.push({ a, i, who: whoOf(t), no: it.no, now: n, to, by_name: w?.name ?? "", email: w?.email ?? "", other: !!w && w.email !== me.email });
  }
  const kept: string[] = [], down = setup ? ip.changes.filter((c) => c.f === "max" && c.id > 0 && Number(c.to) < Number(c.now)) : [];
  if (down.length) { // 배점을 줄이면 되돌린 뒤에도 넘는 점수가 남는 문항은 배점을 그대로 둔다(점수를 깎지 않음)
    const to = new Map(cells.map((c) => [`${c.a}:${c.i}`, c.to]));
    const sc = await tx`select attempt_id::int as a, item_id::int as i, score::float as v from assess.item_scores where item_id = any(${down.map((c) => c.id)}::bigint[]) and score is not null`;
    for (const c of down) {
      if (!sc.some((x) => x.i === c.id && Number(to.has(`${x.a}:${x.i}`) ? to.get(`${x.a}:${x.i}`) ?? 0 : x.v) > Number(c.to))) continue;
      kept.push(`${c.no}번(지금 ${c.now}점, 그때 ${c.to}점)`);
      const s = slotBy.get(c.id)!;
      s.was = { ...s.was, max: s.now.max };
      ip.changes = ip.changes.filter((x) => x !== c);
    }
  }
  const sum = (l: number[]) => R9(l.reduce((x, y) => x + y, 0)), full: [number, number] = [sum(ip.live.map((s) => s.now.max)), sum(ip.order.map((s) => val(s).max))];
  const at = new Map(atts.map((t, n) => [t.id as number, n])), pos = new Map(items.map((it, n) => [it.id as number, n]));
  cells.sort((x, y) => at.get(x.a)! - at.get(y.a)! || pos.get(x.i)! - pos.get(y.i)!);
  const sig = await sha256(JSON.stringify([key, pivot, cells.map((c) => [c.a, c.i, c.now, c.to]), back.map((b) => [b.sid, b.scores.length]), setup, ip.order.map((s) => [s.id, val(s)]), ip.changes, kept]));
  return { cells, back, over, locked, gone, lost, ip, val, changes: ip.changes, kept, many, full, sig };
}

type J = Record<string, unknown>;
/** 되돌아갈 수 있는 시점: 같은 사람이 10분 안에 이어 **친** 것은 하나로 묶는다(옛 저장 기록과 같은 묶음). 새것부터.
 *  붙여넣기 · 엑셀 가져오기 · 되돌리기는 한 번이 한 줄(by) — 손으로 친 것과 묶으면 방금 잘못한 붙여넣기 · 되돌리기 바로 앞으로 갈 수 없다(12-31).
 *  문항 삭제는 점수 입력과 묶지 않는다(잘못 삭제하기 바로 앞으로 돌아갈 수 있게) */
export async function restorePoints(tx: Tx, ws: string, body: J) {
  const e = await examOf(tx, ws, body.id), key = subjOf(body.subj);
  const rows = await tx`
    with dead as (select jsonb_array_elements_text(before -> 'logs')::bigint as id from assess.attempt_log where assessment_id = ${e.id} and field = 'item_delete' and before ->> 's' = ${key}),
         l as (select l.id, l.at, l.email, l.field, lag(l.email) over w as pe, lag(l.at) over w as pa, lag(l.field = 'item_delete') over w as pd,
                      b.k, lag(b.k) over w as pk
               from assess.attempt_log l left join assess.items i on i.id = l.item_id left join assess.sections s on s.id = i.section_id
                 cross join lateral (select case when l.field = 'item_add' then 'revert' when l.field = any(${BULK}) then l.field else '' end as k) b
               where l.assessment_id = ${e.id} and ((l.field = any(${UNDO_FIELDS}) and (s.key = ${key} or (l.item_id is null and l.id in (select id from dead))) and l.attempt_id is not null) or l.field = 'taker_remove'
                 or (l.field = 'item_delete' and l.before ->> 's' = ${key}) or (l.field = 'item_add' and l.after ->> 's' = ${key} and l.after ->> 'back' is not null))
               window w as (order by l.id)),
         g as (select *, sum(case when pe = email and (at = pa or (k = '' and pk = '' and at - pa <= interval '10 minutes')) and pd = (field = 'item_delete') then 0 else 1 end) over (order by id) as n from l)
    select max(g.id)::int as id, max(g.at) as at, max(g.k) as by, g.email, coalesce(u.name, '') as by_name,
           count(*) filter (where g.field = any(${UNDO_FIELDS}))::int as cells, count(*) filter (where g.field = 'item_delete')::int as items, count(*) filter (where g.field = 'item_add')::int as revived, count(*) filter (where g.field = 'taker_remove')::int as removed
    from g left join core.users u on u.email = g.email group by g.n, g.email, u.name order by max(g.id) desc limit ${POINTS + 1}`;
  return { ok: true, rows: rows.slice(0, POINTS), more: rows.length > POINTS };
}
/** 고른 시점으로 가면 무엇이 바뀌는지(아무것도 바꾸지 않음). log_id 0 = 남아 있는 첫 기록 앞 */
export async function restorePreview(tx: Tx, ws: string, body: J, me: Me, access: AreaAccess) {
  const e = await examOf(tx, ws, body.id), key = subjOf(body.subj);
  const p = await planOf(tx, ws, e, key, numIn(body.log_id, "기록 번호", 0), me, access, body.setup === true);
  const cells = p.cells.filter((c) => c.i > 0), nos = p.ip.order.map((s) => p.val(s).no);
  // 되살리는 문항마다: 어느 번호로 어디에(after = 바로 앞 문항번호, 빈 글자 = 맨 앞) · 번호가 겹치는지 · 점수 몇 칸 · 고른 시점의 점수인지(exact)
  const items = p.ip.dead.map((s) => ({ n: p.ip.order.indexOf(s), s })).sort((a, b) => a.n - b.n).map(({ n, s }) => ({
    ...p.val(s), after: n ? nos[n - 1] : "", dup: nos.filter((x) => x === nos[n]).length > 1, exact: !!s.del!.logs,
    scores: p.cells.filter((c) => c.i === s.id).length + p.back.filter((b) => b.scores.some((x) => x.i === s.id)).length,
  }));
  return {
    ok: true, total: cells.length, others: cells.filter((c) => c.other).length, items, changes: p.changes.map(({ no, what, now, to }) => ({ no, what, now, to })), kept: p.kept, many: p.many, later: p.ip.later, full: p.full, lost: p.lost,
    cells: [...cells].sort((a, b) => Number(b.other) - Number(a.other)).slice(0, SHOW),
    back: p.back.map((b) => ({ name: b.name, center: b.center, scores: b.scores.length })), over: p.over, locked: p.locked, gone: p.gone, sig: p.sig,
  };
}
/** 되돌리기. sig = 미리 보기가 준 지문 — 그사이 누가 그 칸을 바꿔 결과가 달라졌으면 아무것도 바꾸지 않고 다시 보게 한다 */
export async function restoreTo(tx: Tx, ws: string, body: J, me: Me, access: AreaAccess) {
  const e = await examOf(tx, ws, body.id, true), key = subjOf(body.subj), pivot = numIn(body.log_id, "기록 번호", 0), setup = body.setup === true;
  const p = await planOf(tx, ws, e, key, pivot, me, access, setup);
  if (p.sig !== body.sig) fail("그사이 점수가 바뀌어 되돌리지 않았습니다. 바뀌는 칸을 다시 확인한 뒤 해 주세요.", 409, "stale");
  const changes = setup ? p.changes : [], items = p.ip.dead.length + changes.length > 0;
  if (!p.cells.length && !p.back.length && !items) fail("바뀌는 칸이 없습니다.");
  const made = items ? await putItems(tx, e, key, p.ip, changes, me.email) : new Map<number, number>(), idOf = (i: number) => made.get(i) ?? i;
  const back: { a: number; i: number; v: number }[] = [];
  for (const b of p.back) {
    const [live] = await tx`select 1 from people.students where id = ${b.sid}::uuid and status = 'active' for share`;
    if (!live) fail("그사이 명부가 바뀌어 되돌리지 않았습니다. 바뀌는 칸을 다시 확인한 뒤 해 주세요.", 409, "stale");
    const [t] = await tx`insert into assess.attempts (assessment_id, center_id, student_id, grade_at, created_by, updated_by)
                         values (${e.id}, ${b.center_id}, ${b.sid}::uuid, ${b.grade}, ${me.email}, ${me.email}) returning id::int as id`;
    await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, after, email)
             values (${e.id}, ${t.id}, 'taker_add', ${tx.json({ student_id: b.sid, center: b.center, back: 1, ...(b.grade ? { grade: b.grade } : {}) } as never)}, ${me.email})`;
    for (const s of b.scores) back.push({ a: t.id, i: idOf(s.i), v: s.v });
  }
  const all = [...p.cells.map((c) => ({ a: c.a, i: idOf(c.i), b: c.now, v: c.to })), ...back.map((x) => ({ ...x, b: null as number | null }))];
  const ups = all.filter((x) => x.v != null), dels = all.filter((x) => x.v == null);
  if (ups.length) {
    await tx`insert into assess.item_scores (attempt_id, item_id, score, updated_by)
             select u.a, u.i, u.s, ${me.email} from unnest(${ups.map((x) => x.a)}::bigint[], ${ups.map((x) => x.i)}::bigint[], ${ups.map((x) => x.v)}::numeric[]) as u(a, i, s)
             on conflict (attempt_id, item_id) do update set score = excluded.score, ver = assess.item_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
  }
  if (dels.length) {
    await tx`delete from assess.item_scores sc using unnest(${dels.map((x) => x.a)}::bigint[], ${dels.map((x) => x.i)}::bigint[]) as u(a, i) where sc.attempt_id = u.a and sc.item_id = u.i`;
  }
  if (all.length) {
    await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
             select ${e.id}, u.a, u.i, 'revert', to_jsonb(u.b), to_jsonb(u.v), ${me.email}
             from unnest(${all.map((x) => x.a)}::bigint[], ${all.map((x) => x.i)}::bigint[], ${all.map((x) => x.b)}::numeric[], ${all.map((x) => x.v)}::numeric[]) as u(a, i, b, v)`;
  }
  await bump(tx, e.id, key, me.email);
  if (p.back.length) await bump(tx, e.id, key === "math" ? "sci" : "math", me.email); // 다시 넣은 응시자는 두 과목 점수가 함께 돌아온다
  if (items) await bumpExam(tx, e.id, me.email); // 문항이 바뀌었음을 다른 선생님 화면이 알아채게(과목 변경 번호는 위 bump 가 올림)
  const cells = p.cells.filter((c) => c.i > 0).length;
  await log(tx, me.email, "모의 과목 되돌리기", { id: e.id, subj: key, log_id: pivot, cells, back: p.back.length, ...(items ? { items: p.ip.dead.length, setup: changes.length } : {}) }, ws, "scores_mock");
  return { ok: true, changed: cells, back: p.back.length, items: p.ip.dead.length, setup: changes.length };
}
