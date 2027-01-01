// 같은 학생 확인(항목 67) — 고르기 쓰기. 읽기는 lib/merge_review.ts.
//   같은 사람(same):
//     · 명부 학생을 고르면 이 기록의 성적 줄을 그 학생에 잇는다.
//     · 같은 묶음의 다른 확인 건(아직 학생 없는 기록, 후보 id 'q:<번호>')을 고르면 새 학생 하나를 만들어 두 기록의 줄을 모두 잇고 두 건을 함께 끝낸다
//       (새 학생의 학교·학년·센터 = 마지막 기록이 더 늦은 쪽, 그 센터가 지금 운영 센터가 아니면 다른 쪽).
//     모의는 옛 키 별칭(source 'mock')도 그 학생으로 — 옮기기 도구를 다시 돌려도 같은 결과.
//     모의의 '이 기록' 학생이 옮기기 도구가 만든 학생이고 달린 자료(lib/merge_refs.ts 의 표 전부)가 더 없으면 보관(지우지 않음).
//     자료가 남으면 보관하지 않고 무엇이 남았는지 돌려준다(화면이 알림 — 같은 사람의 자료가 두 학생에 나뉘어 있음).
//   다른 사람(separate): 이 기록에 학생이 이미 있으면 그대로. 학생 없는 보존용 줄이면 새 학생을 만들어 잇는다(옮기기 도구의 기본과 같음).
//     과거 자료용 센터 기록이면 학생을 만들 수 없어 표시만 한다.
//   두 사람으로 나눔(split, 내신): 학교가 둘인 기록을 학교마다 새 학생 하나씩으로(lib/merge_plan.ts schoolsToSplit 이 되는 것만).
//   나중에(later): 목록 뒤로 미룸(고른 것 없음, 변경 기록에는 남김).
//   고른 것은 확인 목록 줄 payload.decision 에 '바뀌기 전 값'과 함께 남기고(되돌리기 재료), core.audit_log 에도 남긴다. 새 표·새 칸 없음.
//   되돌리기(undo): 남긴 값으로 성적 줄·별칭·보관을 되돌리고 확인 목록을 다시 '남은 것'으로(함께 끝낸 건도). 그사이 그 줄을 누가 바꿨으면 막는다.
//     고를 때 만든 새 학생은 지우지 않고 보관한다. 그사이 그 학생에 다른 건이 합쳐졌거나 다른 자료(반 배정 등)가 생겼으면
//     되돌리기를 막고 까닭과 먼저 되돌릴 건을 알린다(보관한 학생에 자료가 남지 않게).
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { fail } from "./util.ts";
import { type Item, loadItems, type Src } from "./merge_review.ts";
import { schoolsToSplit } from "./merge_plan.ts";
import { attached } from "./merge_refs.ts";
import { liveStudents } from "./student_live.ts";

export type Kind = "same" | "separate" | "split" | "later";
interface Moved { id: number; aid: number; sid: string | null; tn: string; tno: number }
interface Decision {
  kind: "same" | "separate" | "split"; to: string | null; at: string; by: string; rows: Moved[];
  aliases: { key: string; prev: string | null }[]; archived: string | null; created: string | null;
  /** 같은 사람으로 함께 끝낸 다른 확인 건(그 건의 decision 은 by_queue 로 이 건을 가리킨다) */
  sib: number | null; by_queue?: number;
  /** 나눔(split)의 둘째 사람 */ more?: Part;
  /** 한 번에 확정한 묶음 번호(lib/merge_bulk.ts) */ batch?: string;
}
interface Part { to: string; created: string; rows: Moved[] }
const KO = { same: "같은 학생 합치기", separate: "다른 학생으로 두기", split: "두 학생으로 나누기" } as const;
const SRC_KO = { naesin: "내신", mock: "모의고사" } as const;
const nm = (it: Item) => (it.no ? `${it.name}${it.no}` : it.name);

/** 확인 목록 한 줄을 잠그고 지금 모양으로 읽는다. 성적 줄도 잠근 뒤 다시 읽어 그사이 바뀌지 않았는지 본다 */
async function lockItem(tx: Tx, ws: string, id: number): Promise<Item> {
  const [q] = await tx`select id from people.merge_queue where id = ${id} and workspace_id = ${ws} and source in ('naesin', 'mock') for update`;
  if (!q) fail("확인 목록에 없는 건입니다. 다시 불러오세요.", 404, "not_found");
  const first = (await loadItems(tx, [id]))[0];
  const ids = first.rows.map((r) => r.id);
  if (ids.length) await tx`select id from assess.attempts where id = any(${ids}::bigint[]) order by id for update`;
  const it = (await loadItems(tx, [id]))[0];
  if (it.rows.map((r) => r.id).join() !== ids.join()) fail("그사이 성적이 바뀌었습니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
  return it;
}

/** 성적 줄의 학생을 바꾼다(내신은 변경 번호 올림·칸 기록 'student_id', 모의는 칸 기록 link/relink/unlink — 옮기기 도구와 같은 이름). old = 바꾸기 전 학생 */
async function moveRows(tx: Tx, source: Src, rows: (Moved & { old: string | null })[], by: string): Promise<void> {
  for (const r of rows) {
    await tx`update assess.attempts set student_id = ${r.sid}::uuid, taker_name = ${r.sid ? "" : r.tn}, taker_no = ${r.sid ? 0 : r.tno},
             ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${r.id}`.catch((e) => {
      if ((e as { code?: string }).code === "23505") fail("같은 시험에 그 학생의 성적이 이미 있어 바꿀 수 없습니다.", 409, "conflict");
      throw e;
    });
    if (source === "naesin") {
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action)
               values (${r.aid}, ${r.id}, 'student_id', ${tx.json((r.old ? { id: r.old } : null) as never)}, ${tx.json((r.sid ? { id: r.sid } : null) as never)}, ${by}, 'edit')`;
    } else {
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email)
               values (${r.aid}, ${r.id}, ${!r.old ? "link" : !r.sid ? "unlink" : "relink"}, ${tx.json(r.old as never)}, ${tx.json(r.sid as never)}, ${by})`;
    }
  }
  if (source === "naesin" && rows.length) {
    const aids = [...new Set(rows.map((r) => r.aid))];
    await tx`update assess.assessments set rev = rev + 1, updated_at = now(), updated_by = ${by} where id = any(${aids}::bigint[])`;
  }
}

/** 모의 옛 키 별칭을 student 로(null 이면 지움). 바뀌기 전 학생 번호를 돌려준다 */
async function setAlias(tx: Tx, key: string, student: string | null): Promise<string | null> {
  const [a] = await tx`select student_id::text as sid from people.student_aliases where source = 'mock' and source_key = ${key} for update`;
  if (student) {
    await tx`insert into people.student_aliases (student_id, source, source_key) values (${student}::uuid, 'mock', ${key})
             on conflict (source, source_key) do update set student_id = excluded.student_id`;
  } else await tx`delete from people.student_aliases where source = 'mock' and source_key = ${key}`;
  return (a?.sid as string | undefined) ?? null;
}

/** 새 학생(학생 없는 기록을 잇을 때). 차례대로 센터가 지금 운영 센터인 첫 기록의 이름·번호·센터·학교·학년으로.
 *  같은 이름·번호·센터·학교가 이미 있으면 다음 번호. 그런 기록이 없으면 null */
async function newStudent(tx: Tx, from: Item[], by: string): Promise<string | null> {
  let it: Item | null = null;
  for (const x of from) {
    if (x.center_id == null) continue;
    const [c] = await tx`select kind from org.centers where id = ${x.center_id} and workspace_id = ${x.ws}`;
    if (c?.kind === "current") { it = x; break; }
  }
  if (!it) return null;
  // 성적 줄에는 옮길 때의 학교 이름 글자가 남아 있다 — 그 뒤 학교 이름을 바꿨으면 지금 이름으로(명부에 없는 옛 이름의 학생이 생기지 않게)
  const [sc] = await tx`select s.name from assess.attempts t join org.schools s on s.id = t.school_id where t.id = any(${it.rows.filter((r) => r.school.trim() === it.school).map((r) => r.id)}::bigint[]) order by t.id desc limit 1 for share of s`;
  const name = it.name.slice(0, 40), school = String(sc?.name ?? it.school).slice(0, 60);
  const [d] = await tx`select exists (select 1 from people.students where workspace_id = ${it.ws} and status = 'active' and name = ${name}
                         and name_no = ${it.no} and center_id = ${it.center_id} and school_name = ${school}) as taken,
                       coalesce((select max(name_no) + 1 from people.students where workspace_id = ${it.ws} and name = ${name}), 0)::int as next`;
  const no = d.taken ? d.next as number : it.no;
  if (no > 99) fail("같은 이름 학생이 너무 많아 새 번호를 정할 수 없습니다.");
  const [s] = await tx`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
                       values (${it.ws}, ${name}, ${no}, ${it.center_id}, ${school}, ${it.entry}, ${by}, ${by}) returning id::text as id`;
  return s.id as string;
}

const movedOf = (it: Pick<Item, "rows">): Moved[] => it.rows.map((r) => ({ id: r.id, aid: r.aid, sid: r.sid, tn: r.tn, tno: r.tno }));

/** 고르기. later 는 목록 뒤로만 */
export async function decide(tx: Tx, ws: string, id: number, kind: Kind, to: string | null, by: string): Promise<{ moved: number; created: boolean; archived: boolean; kept: string[] }> {
  const it = await lockItem(tx, ws, id);
  if (it.status !== "open") fail("이미 고른 건입니다. 다시 불러오세요.", 409, "conflict");
  if (kind === "later") {
    await tx`update people.merge_queue set payload = payload || jsonb_build_object('later_at', now()) where id = ${id}`;
    await log(tx, by, "같은 학생 확인 나중에", { queue: id, source: it.source }, ws, "students");
    return { moved: 0, created: false, archived: false, kept: [] };
  }
  const r = await settle(tx, ws, it, kind, to, by);
  await log(tx, by, KO[kind], { queue: id, with_queue: r.dec.sib, source: it.source, to: r.dec.to, ...(r.dec.more ? { to2: r.dec.more.to } : {}), rows: r.moved, created: r.dec.created, archived: r.dec.archived, kept: r.kept }, ws, "students");
  return { moved: r.moved, created: !!r.dec.created, archived: !!r.dec.archived, kept: r.kept };
}

/** 잠근 한 건을 고른 대로 바꾸고 확인 목록 줄에 되돌릴 값을 남긴다(변경 기록은 부르는 쪽). 한 건 고르기와 한 번에 확정(lib/merge_bulk.ts)이 같이 쓴다 */
export async function settle(tx: Tx, ws: string, it: Item, kind: Exclude<Kind, "later">, to: string | null, by: string, batch?: string): Promise<{ dec: Decision; moved: number; kept: string[] }> {
  const id = it.id;
  const dec: Decision = { kind, to: null, at: new Date().toISOString(), by, rows: [], aliases: [], archived: null, created: null, sib: null, ...(batch ? { batch } : {}) };
  const groups: Item[] = [it];
  if (kind === "same") {
    const c = it.cands.find((x) => x.id === to);
    if (!c) fail("후보에 없는 학생입니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
    if (c!.overlap > 0) fail("같은 시험에 두 사람 성적이 따로 있어 합칠 수 없습니다(다른 사람으로 보입니다).", 409, "conflict");
    if (c!.kind === "record") {
      const sib = await lockItem(tx, ws, Number(c!.id.slice(2)));
      if (sib.status !== "open" || sib.own) fail("그 기록은 그사이 정리됐습니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
      groups.push(sib);
      dec.sib = sib.id;
      dec.created = await newStudent(tx, [...groups].sort((a, b) => (b.last_year ?? 0) - (a.last_year ?? 0)), by);
      if (!dec.created) fail("두 기록 모두 과거 자료용 센터라 새 학생을 만들 수 없습니다. 명부 학생 후보와 합치거나 나중에 보세요.", 409, "conflict");
      dec.to = dec.created;
    } else {
      if (!it.rows.length && it.source !== "mock") fail("옮길 성적이 없습니다. 다시 불러오세요.", 409, "conflict");
      dec.to = c!.id;
      await liveStudents(tx, ws, [dec.to!]); // 후보 목록을 읽은 뒤 보관됐으면 막음(줄 잠금)
    }
  } else if (kind === "split") {
    const two = schoolsToSplit(it);
    if (!two || !it.center_ok) fail("학교별로 두 사람으로 나눌 수 없는 기록입니다.", 409, "conflict");
    const parts: Part[] = [];
    for (const school of two!) {
      const rows = it.rows.filter((r) => r.school === school), sid = (await newStudent(tx, [{ ...it, school, rows }], by))!;
      parts.push({ to: sid, created: sid, rows: movedOf({ rows }) });
      await moveRows(tx, it.source, movedOf({ rows }).map((m) => ({ ...m, old: m.sid, sid })), by);
    }
    [dec.to, dec.created, dec.rows, dec.more] = [parts[0].to, parts[0].created, parts[0].rows, parts[1]];
  } else if (!it.own && it.rows.length) {
    dec.created = await newStudent(tx, [it], by);
    dec.to = dec.created;
  }
  if (dec.to && kind !== "split") {
    for (const g of groups) {
      const ms = movedOf(g);
      dec.rows.push(...ms);
      await moveRows(tx, g.source, ms.map((m) => ({ ...m, old: m.sid, sid: dec.to })), by);
      if (g.source === "mock") dec.aliases.push({ key: g.key, prev: await setAlias(tx, g.key, dec.to) });
    }
  }
  // 모의: 이 기록 학생이 옮기기 도구가 만든 학생이고 달린 자료가 더 없으면 보관(명부에 빈 학생이 남지 않게). 남았으면 그 목록을 알림
  let kept: string[] = [];
  if (kind === "same" && it.own && it.own.id !== dec.to) {
    const [o] = await tx`select status, created_by from people.students where id = ${it.own.id}::uuid for update`;
    kept = o?.status === "active" ? await attached(tx, it.own.id) : [];
    if (!kept.length && o?.status === "active" && String(o.created_by).startsWith("migrate:")) {
      await tx`update people.students set status = 'archived', ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${it.own.id}::uuid`;
      dec.archived = it.own.id;
    }
  }
  await tx`update people.merge_queue set status = 'done', done_by = ${by}, done_at = now(),
           payload = (payload - 'later_at') || jsonb_build_object('decision', ${tx.json(dec as never)}::jsonb) where id = ${id}`;
  if (dec.sib) {
    const link = { kind: "same", to: dec.to, at: dec.at, by, rows: [], aliases: [], archived: null, created: null, sib: null, by_queue: id };
    await tx`update people.merge_queue set status = 'done', done_by = ${by}, done_at = now(),
             payload = (payload - 'later_at') || jsonb_build_object('decision', ${tx.json(link as never)}::jsonb) where id = ${dec.sib}`;
  }
  return { dec, moved: dec.rows.length + (dec.more?.rows.length ?? 0), kept };
}

/** 되돌리기: 남긴 '바뀌기 전 값'으로. 함께 끝낸 건이면 처음 고른 건을 되돌린다 */
export async function undo(tx: Tx, ws: string, id: number, by: string): Promise<{ moved: number }> {
  const [q] = await tx`select id, status, source, payload->'decision' as d from people.merge_queue
                       where id = ${id} and workspace_id = ${ws} and source in ('naesin', 'mock') for update`;
  if (!q) fail("확인 목록에 없는 건입니다. 다시 불러오세요.", 404, "not_found");
  const d = q.d as Decision | null;
  if (q.status !== "done" || !d) fail("되돌릴 것이 없습니다. 다시 불러오세요.", 409, "conflict");
  if (d!.by_queue) return await undo(tx, ws, d!.by_queue, by);
  // 나눔(split)이면 두 사람 몫을 함께
  const back = [...d!.rows.map((r) => ({ ...r, old: d!.to })), ...(d!.more?.rows ?? []).map((r) => ({ ...r, old: d!.more!.to as string | null }))];
  const ids = back.map((r) => r.id), now = new Map(back.map((r) => [r.id, r.old]));
  if (ids.length) {
    const cur = await tx`select id::int as id, student_id::text as sid from assess.attempts where id = any(${ids}::bigint[]) order by id for update`;
    if (cur.length !== ids.length || cur.some((c) => c.sid !== now.get(c.id as number))) fail("고른 뒤 그 성적이 바뀌어 되돌릴 수 없습니다. 성적 화면에서 직접 고쳐 주세요.", 409, "conflict");
  }
  await moveRows(tx, q.source as Src, back, by);
  // 옛 모양(aliases 대신 alias 하나)도 읽는다
  const old = (d as unknown as { alias?: { key: string; prev: string | null } | null }).alias;
  for (const a of [...(d!.aliases ?? []), ...(old ? [old] : [])]) await setAlias(tx, a.key, a.prev);
  if (d!.archived) {
    await tx`update people.students set status = 'active', ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${d!.archived}::uuid and status = 'archived'`
      .catch((e) => {
        if ((e as { code?: string }).code === "23505") fail("같은 이름·번호의 학생이 이미 있어 명단에서 뺀 학생을 되살릴 수 없습니다.", 409, "conflict");
        throw e;
      });
  }
  for (const made of [d!.created, d!.more?.created]) {
    if (!made) continue;
    // 새 학생에 남은 자료(이 건의 줄·별칭은 위에서 되돌림)가 있으면 보관하지 않고 막는다(트랜잭션째 되돌아감).
    // 먼저 학생 줄을 FOR UPDATE 로 잠근다 — 자료를 잇는 쪽(lib/student_live.ts 의 FOR SHARE)과 차례가 정해져, 센 뒤 커밋 전에 끼어들지 못한다
    await tx`select id from people.students where id = ${made}::uuid for update`;
    const left = await attached(tx, made);
    if (left.length) {
      const oq = (await tx`select id::int as id from people.merge_queue where workspace_id = ${ws} and status = 'done'
                         and payload->'decision'->>'to' = ${made} and id <> ${id} and id <> ${d!.sib ?? 0} order by id`).map((r) => r.id as number);
      const others = oq.length ? (await loadItems(tx, oq)).map((x) => `${SRC_KO[x.source]} ${nm(x)}`) : [];
      if (oq.length) for (const x of await tx`select split_part(source_key, '⏐', 1) as name from people.merge_queue where id = any(${oq}::bigint[]) and source = 'diag' order by id`) others.push(`온라인 진단 ${x.name}`);
      const [s] = await tx`select name, name_no::int as no from people.students where id = ${made}::uuid`;
      fail(`이때 새로 만든 학생 ${s.no ? s.name + s.no : s.name}에 그 뒤 다른 자료가 이어져 되돌릴 수 없습니다(${left.join(", ")}). ` +
        (others.length ? `[고른 것]에서 같은 학생에 합친 ${others.join(", ")} 건을 먼저 되돌리세요.` : "그 학생 화면에서 그 자료를 먼저 정리한 뒤 되돌리세요."), 409, "conflict");
    }
    await tx`update people.students set status = 'archived', ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${made}::uuid`;
  }
  await tx`update people.merge_queue set status = 'open', done_by = '', done_at = null,
           payload = (payload - 'decision') || jsonb_build_object('undone_at', now())
           where id = ${id} or (${d!.sib ?? 0}::bigint > 0 and id = ${d!.sib ?? 0} and status = 'done' and (payload->'decision'->>'by_queue')::bigint = ${id})`;
  await log(tx, by, "같은 학생 확인 되돌리기", { queue: id, with_queue: d!.sib, source: q.source, was: d!.kind, rows: ids.length, row_ids: ids, to: d!.to, created: d!.created, archived: d!.archived }, ws, "students");
  return { moved: ids.length };
}
