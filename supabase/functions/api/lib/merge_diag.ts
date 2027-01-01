// 같은 학생 확인 › 온라인 진단: 학생과 이어지지 않은 진단 응시를 이름·학년이 같은 명부 학생과 잇는다. 내신·모의는 lib/merge_review.ts·merge_apply.ts.
//   한 건 = 이름 + 중1 입학 학년도가 같은 응시 묶음(people.merge_queue, source 'diag'). 옮기기 도구가 아니라 [후보 찾기](findDiag)가 넣는다.
//     명부에 같은 이름이 없는 응시는 넣지 않는다('응시자'로만 남음 — 결정 Q-01).
//   학년 해: 응시일로 센다(학년은 3월에 오름). 1·2월 응시는 그때 적은 학년이 지난 학년인지 새 학년인지 알 수 없어 두 해를 모두 후보로 보고 'd_season' 으로 표시한다.
//   한 번에 잇기(bulk_to) = 이름·학년이 같은 명부 학생이 꼭 한 명인 건만. 1·2월 응시(unsure)는 화면이 기본으로 고르지 않는다. 자동으로 잇지 않는다.
//   이으면 응시 줄의 student_id 만 채운다. 이름·학년 글자는 그대로(진단 목록·성적표가 쓴다). '다른 사람'은 새 학생을 만들지 않고 본 응시 번호만 남긴다(seen).
//   같은 시험지를 두 번 본 응시(재응시)가 있어도 막지 않는다.
//   잠금 차례: 이 일 전체(advisory) → 확인 목록 줄(번호 차례) → 응시 줄(번호 차례) → 학생(번호 차례). 진단 쪽 잠금(lib/diag_locks.ts)의 9 만 잡는다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { fail } from "./util.ts";
import { normGrade } from "./diag_calc.ts";

const SRC = "diag";
export const MAX_LINK = 500;

export interface DiagTest { id: number; title: string; date: string; grade: string; cls: string }
export interface DiagCand { kind: "student"; id: string; name: string; name_no: number; center_id: null; center: ""; school: string; entry: number | null; naesin: 0; mock: 0; years: ""; overlap: 0; clash: 0; rec: "" | "same"; why: string }
interface Attempt { id: number; sid: string | null; name: string; grade: string; date: string; title: string; cls: string }
interface Student { id: string; name: string; no: number; school: string; entry: number | null; status: string }
interface Decision { kind: "same" | "separate"; to: string | null; at: string; by: string; rows: { id: number; sid: string | null }[]; seen: number[] }
interface Queue { id: number; key: string; status: string; done_at: string | null; done_by: string; later: boolean; d: Decision | null }
export interface DiagItem {
  id: number; source: "diag"; code: string; status: string; done_by: string; done_at: string | null; later: boolean; name: string; no: 0; center_id: null; center: "";
  /** entries = 볼 수 있는 입학 학년도 모두(1·2월 응시는 둘) */
  entry: number | null; entries: number[]; school: ""; schools: string[]; exams: number; first_year: null; last_year: null; last_grade: string; own: null; cands: DiagCand[];
  rec: "" | "same"; rec_to: string; decision: Decision | null; attempts: number[]; tests: DiagTest[]; bulk_to: string; unsure: boolean;
}

export const nameOf = (s: string) => s.normalize("NFC").replace(/\s+/g, "");
/** 응시 하나의 중1 입학 학년도로 볼 수 있는 해(보통 하나, 1·2월 응시는 둘, 모르면 없음). 초5 = 2년 뒤 중1 */
export function entriesOf(date: string, grade: string): number[] {
  const d = /^(\d{4})-(\d{2})-\d{2}$/.exec(date), g = /^([초중고])([1-6])$/.exec(normGrade(grade));
  if (!d || !g) return [];
  const n = Number(g[2]) + (g[1] === "초" ? -6 : g[1] === "고" ? 3 : 0); // 중1 = 1
  const e = Number(d[1]) - n + 1;
  return Number(d[2]) >= 3 ? [e] : [e - 1, e];
}
/** 묶음 열쇠: 이름⏐입학 학년도 · 1·2월 응시는 이름⏐앞 해~뒤 해 · 모르면 이름⏐? */
const keyOf = (a: Attempt) => { const e = entriesOf(a.date, a.grade); return `${nameOf(a.name)}⏐${e.length === 1 ? e[0] : e.length ? `${e[0]}~${e[1]}` : "?"}`; };
const splitKey = (key: string) => {
  const [name, e = "?"] = key.split("⏐");
  return { name, entries: e === "?" ? [] : e.split("~").map(Number) };
};

/** 진단 응시(제출함·지우지 않음): 이어지지 않은 것 전부 + ids */
async function attemptsOf(tx: Tx, ws: string, ids: number[]): Promise<Attempt[]> {
  return (await tx`select a.id::int as id, a.student_id::text as sid, a.taker_name as name, coalesce(a.grade_at, '') as grade, coalesce(to_char(a.test_date, 'YYYY-MM-DD'), '') as date,
      coalesce(p.name, '') as title, a.class_name as cls
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id and x.workspace_id = ${ws} left join bank.papers p on p.assessment_id = x.id
    where a.kind = 'diag' and ((a.student_id is null and a.deleted_at is null and a.status = 'submitted') or a.id = any(${ids}::bigint[])) order by a.id`) as unknown as Attempt[];
}
const studentsOf = async (tx: Tx, ws: string): Promise<Map<string, Student[]>> => {
  const m = new Map<string, Student[]>();
  for (const s of await tx`select id::text as id, name, name_no::int as no, school_name as school, entry_year as entry, status from people.students where workspace_id = ${ws} order by name, name_no, id`) {
    const k = nameOf(s.name as string);
    m.set(k, [...(m.get(k) ?? []), s as unknown as Student]);
  }
  return m;
};
const queueOf = async (tx: Tx, ws: string): Promise<Queue[]> =>
  (await tx`select id::int as id, source_key as key, status, done_at, done_by, payload ? 'later_at' as later, payload->'decision' as d
    from people.merge_queue where workspace_id = ${ws} and source = ${SRC} order by id`) as unknown as Queue[];

interface Pool { queue: Queue[]; byId: Map<number, Attempt>; groups: Map<string, Attempt[]>; students: Map<string, Student[]> }
/** 지금 모양 전부: 확인 목록 · 아직 이을 응시 묶음('다른 사람'으로 이미 본 응시는 뺌) · 명부. 잠근 뒤에 부르면 그 순간 값 */
async function pool(tx: Tx, ws: string): Promise<Pool> {
  const queue = await queueOf(tx, ws), done = queue.filter((q) => q.status !== "open" && q.d);
  const all = await attemptsOf(tx, ws, [...new Set(done.flatMap((q) => q.d!.rows.map((r) => r.id).concat(q.d!.seen)))]);
  const seen = new Set(done.flatMap((q) => q.d!.seen)), groups = new Map<string, Attempt[]>();
  // 이은 응시·삭제한 응시도 all 에 있을 수 있다(고른 것 목록용) — 묶음에는 이을 것만
  const live = new Set((await tx`select id::int as id from assess.attempts where id = any(${all.map((a) => a.id)}::bigint[]) and student_id is null and deleted_at is null and status = 'submitted'`).map((r) => r.id as number));
  for (const a of all) if (live.has(a.id) && !seen.has(a.id)) groups.set(keyOf(a), [...(groups.get(keyOf(a)) ?? []), a]);
  return { queue, byId: new Map(all.map((a) => [a.id, a])), groups, students: await studentsOf(tx, ws) };
}

/** 후보와 까닭. 명부 학생(보관 안 함)만 후보, 보관한 학생이 같은 이름·학년이면 '한 명뿐'으로 보지 않는다 */
function judge(p: Pool, key: string): { cands: DiagCand[]; code: string; to: string; unsure: boolean } {
  const { name, entries } = splitKey(key), same = p.students.get(name) ?? [];
  const live = same.filter((s) => s.status === "active"), fits = (s: Student) => s.entry != null && entries.includes(s.entry);
  const hit = live.filter(fits), season = entries.length > 1;
  const code = !entries.length ? "d_nograde" : !hit.length ? "d_grade" : hit.length > 1 ? "d_multi" : same.some((s) => s.status !== "active" && fits(s)) ? "d_arch" : season ? "d_season" : "d_one";
  const to = code === "d_one" || code === "d_season" ? hit[0].id : "";
  const cands = live.map((s): DiagCand => ({
    kind: "student", id: s.id, name: s.name, name_no: s.no, center_id: null, center: "", school: s.school, entry: s.entry, naesin: 0, mock: 0, years: "", overlap: 0, clash: 0,
    rec: code === "d_one" && s.id === to ? "same" : "", why: "",
  })).sort((a, b) => Number(hit.some((s) => s.id === b.id)) - Number(hit.some((s) => s.id === a.id)));
  return { cands, code, to, unsure: code === "d_season" };
}

function itemOf(p: Pool, q: Queue): DiagItem {
  const rows = q.status === "open" ? p.groups.get(q.key) ?? [] : (q.d ? (q.d.kind === "same" ? q.d.rows.map((r) => r.id) : q.d.seen) : []).map((id) => p.byId.get(id)).filter((a): a is Attempt => !!a);
  const { name, entries } = splitKey(q.key), j = judge(p, q.key);
  const tests = rows.map((a) => ({ id: a.id, title: a.title, date: a.date, grade: a.grade, cls: a.cls })).sort((a, b) => b.date.localeCompare(a.date));
  return {
    id: q.id, source: SRC, code: j.code, status: q.status, done_by: q.done_by, done_at: q.done_at, later: q.later, name, no: 0, center_id: null, center: "",
    entry: entries.length === 1 ? entries[0] : null, entries, school: "", schools: [], exams: rows.length, first_year: null, last_year: null, last_grade: tests[0]?.grade ?? "", own: null,
    cands: j.cands, rec: j.code === "d_one" ? "same" : "", rec_to: j.code === "d_one" ? j.to : "", decision: q.d, attempts: rows.map((a) => a.id), tests,
    bulk_to: q.status === "open" && rows.length ? j.to : "", unsure: j.unsure,
  };
}

/** 이 작업공간에 온라인 진단이 있는가(없으면 화면이 그 탭을 그리지 않는다) */
export const hasDiag = async (tx: Tx, ws: string): Promise<boolean> =>
  (await tx`select 1 from core.workspace_areas where workspace_id = ${ws} and area = 'scores_diag'`).length > 0;
export async function diagCounts(tx: Tx, ws: string): Promise<{ open: number; done: number }> {
  const [r] = await tx`select count(*) filter (where status = 'open')::int as open, count(*) filter (where status <> 'open')::int as done from people.merge_queue where workspace_id = ${ws} and source = ${SRC}`;
  return { open: r.open as number, done: r.done as number };
}
/** 화면 목록. 남은 것 = 이름 차례(나중에로 미룬 건은 뒤), 고른 것 = 최근에 고른 차례 */
export async function diagItems(tx: Tx, ws: string, done: boolean): Promise<DiagItem[]> {
  const p = await pool(tx, ws);
  const out = p.queue.filter((q) => (q.status !== "open") === done).map((q) => itemOf(p, q));
  return done ? out.sort((a, b) => +new Date(b.done_at ?? 0) - +new Date(a.done_at ?? 0) || a.id - b.id)
    : out.sort((a, b) => Number(a.later) - Number(b.later) || a.name.localeCompare(b.name, "ko") || a.id - b.id);
}

export const lockDiagLinks = (tx: Tx, ws: string) => tx`select pg_advisory_xact_lock(hashtext(${`merge:diag|${ws}`}))`;

/** [후보 찾기]: 이어지지 않은 응시 묶음 가운데 명부에 같은 이름이 있고 아직 목록에 없는 것을 넣는다. 고르지 않은 건 가운데 이을 응시나 후보가 없어진 것은 뺀다 */
export async function findDiag(tx: Tx, ws: string, by: string): Promise<{ added: number; removed: number }> {
  await lockDiagLinks(tx, ws);
  const p = await pool(tx, ws), hasName = (key: string) => (p.students.get(splitKey(key).name) ?? []).some((s) => s.status === "active");
  const open = p.queue.filter((q) => q.status === "open"), keys = new Set(open.map((q) => q.key));
  const gone = open.filter((q) => !p.groups.has(q.key) || !hasName(q.key)).map((q) => q.id);
  const add = [...p.groups.keys()].filter((k) => !keys.has(k) && hasName(k)).sort((a, b) => a.localeCompare(b, "ko"));
  if (gone.length) await tx`delete from people.merge_queue where id = any(${gone}::bigint[]) and status = 'open'`;
  if (add.length) await tx`insert into people.merge_queue (workspace_id, source, source_key, reason) select ${ws}, ${SRC}, k, '온라인 진단 응시와 같은 이름' from unnest(${add}::text[]) with ordinality as t(k, n) order by n`;
  if (add.length || gone.length) await log(tx, by, "같은 학생 확인 후보 찾기", { source: SRC, added: add.length, removed: gone.length }, ws, "students");
  return { added: add.length, removed: gone.length };
}

/** 확인 목록 줄과 그 응시를 잠그고 잠근 뒤의 모양으로 읽는다 */
async function lockItems(tx: Tx, ws: string, ids: number[]): Promise<Map<number, DiagItem>> {
  await lockDiagLinks(tx, ws);
  await tx`select id from people.merge_queue where id = any(${ids}::bigint[]) and workspace_id = ${ws} and source = ${SRC} order by id for update`;
  const read = async () => { const p = await pool(tx, ws), want = new Set(ids); return new Map(p.queue.filter((q) => want.has(q.id)).map((q) => [q.id, itemOf(p, q)])); };
  const aids = [...(await read()).values()].flatMap((x) => x.attempts);
  if (aids.length) await tx`select id from assess.attempts where id = any(${aids}::bigint[]) order by id for update`;
  // 잠그는 사이에 이름·학년을 고쳤거나 지웠으면 다시 읽은 묶음에서 빠지거나 옮겨 간다. 잠그지 않은 응시는 잇지 않는다
  const now = await read(), locked = new Set(aids);
  for (const it of now.values()) if (it.attempts.some((a) => !locked.has(a))) fail("그사이 응시가 바뀌었습니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
  return now;
}
/** 고른 건들의 응시를 학생과 잇고 확인 목록을 끝낸다(바뀌기 전 값은 payload.decision) */
async function link(tx: Tx, picks: { it: DiagItem; to: string }[], by: string): Promise<number> {
  const rows = picks.flatMap(({ it, to }) => it.attempts.map((id) => ({ id, to }))), at = new Date().toISOString();
  await tx`update assess.attempts a set student_id = v.to, ver = a.ver + 1, updated_at = now(), updated_by = ${by}
    from jsonb_to_recordset(${tx.json(rows as never)}) as v(id bigint, "to" uuid) where a.id = v.id`;
  const decs = picks.map(({ it, to }) => ({ id: it.id, d: { kind: "same", to, at, by, rows: it.attempts.map((id) => ({ id, sid: null })), seen: [] } satisfies Decision }));
  await tx`update people.merge_queue q set status = 'done', done_by = ${by}, done_at = now(), payload = (q.payload - 'later_at') || jsonb_build_object('decision', v.d)
    from jsonb_to_recordset(${tx.json(decs as never)}) as v(id bigint, d jsonb) where q.id = v.id`;
  return rows.length;
}
/** 고른 학생 가운데 지금 보관 안 한 이 작업공간 학생(FOR SHARE — 보관과 차례를 정한다, lib/student_live.ts 와 같은 까닭) */
const liveOf = async (tx: Tx, ws: string, ids: string[]) =>
  new Set((await tx`select id::text as id, status from people.students where id = any(${[...new Set(ids)]}::uuid[]) and workspace_id = ${ws} order by id for share`).filter((s) => s.status === "active").map((s) => s.id as string));

/** 이음을 푼 응시 하나를 '고른 것'에서 뺀다(남겨 두면 그 건의 되돌리기가 늘 막힌다). 남은 응시가 없으면 그 건도 뺀다. lockDiagLinks 를 잡고 부른다 */
export async function dropFromDecision(tx: Tx, ws: string, attempt: number): Promise<void> {
  const qs = await tx`select id::int as id, payload->'decision' as d from people.merge_queue where workspace_id = ${ws} and source = ${SRC} and status = 'done'
    and payload->'decision'->'rows' @> ${tx.json([{ id: attempt }] as never)}::jsonb order by id for update`;
  for (const q of qs) {
    const d = q.d as Decision, rows = d.rows.filter((r) => r.id !== attempt);
    if (rows.length) await tx`update people.merge_queue set payload = payload || jsonb_build_object('decision', ${tx.json({ ...d, rows } as never)}::jsonb) where id = ${q.id}`;
    else await tx`delete from people.merge_queue where id = ${q.id}`;
  }
}

/** 한 건 고르기. only = 묶음 가운데 고른 응시만(없으면 묶음 전체) — 이름 · 학년이 같은 두 학생의 응시가 한 묶음일 때. 남은 응시는 바로 새 건으로 남는다 */
export async function decideDiag(tx: Tx, ws: string, id: number, kind: "same" | "separate" | "later", to: string | null, by: string, only: number[] | null = null): Promise<{ moved: number; created: false; archived: false; kept: string[]; rest?: number }> {
  const out = (moved: number, rest = 0) => ({ moved, created: false as const, archived: false as const, kept: [], ...(rest ? { rest } : {}) });
  let it = (await lockItems(tx, ws, [id])).get(id);
  if (!it) return fail("확인 목록에 없는 건입니다. 다시 불러오세요.", 404, "not_found");
  if (it.status !== "open") fail("이미 고른 건입니다. 다시 불러오세요.", 409, "conflict");
  if (kind === "later") {
    await tx`update people.merge_queue set payload = payload || jsonb_build_object('later_at', now()) where id = ${id}`;
    await log(tx, by, "같은 학생 확인 나중에", { queue: id, source: SRC }, ws, "students");
    return out(0);
  }
  if (!it.attempts.length) fail("이을 응시가 없습니다. [후보 찾기]를 눌러 목록을 새로 고치세요.", 409, "conflict");
  const all = it.attempts;
  if (only) {
    if (only.some((x) => !all.includes(x))) fail("그사이 응시가 바뀌었습니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
    it = { ...it, attempts: only };
  }
  // 고르지 않은 응시는 같은 열쇠의 새 건으로(후보 찾기를 다시 누르지 않아도 이어서 고르게). 되돌리면 그 건은 빠지고 다시 한 묶음이 된다. 새 건의 번호를 돌려준다(화면이 이어서 연다)
  const rest = async (): Promise<number> => it!.attempts.length < all.length
    ? (await tx`insert into people.merge_queue (workspace_id, source, source_key, reason) select workspace_id, source, source_key, reason from people.merge_queue where id = ${id} returning id::int as id`)[0].id as number : 0;
  if (kind === "same") {
    if (!to || !it.cands.some((c) => c.id === to) || !(await liveOf(tx, ws, [to])).has(to)) fail("후보에 없는 학생입니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
    const n = await link(tx, [{ it, to: to! }], by);
    const left = await rest();
    await log(tx, by, "같은 학생 합치기", { queue: id, source: SRC, to, rows: n }, ws, "students");
    return out(n, left);
  }
  const d: Decision = { kind: "separate", to: null, at: new Date().toISOString(), by, rows: [], seen: it.attempts };
  await tx`update people.merge_queue set status = 'done', done_by = ${by}, done_at = now(), payload = (payload - 'later_at') || jsonb_build_object('decision', ${tx.json(d as never)}::jsonb) where id = ${id}`;
  const left = await rest();
  await log(tx, by, "다른 학생으로 두기", { queue: id, source: SRC, to: null, rows: 0 }, ws, "students");
  return out(0, left);
}

/** 한 번에 잇기: 화면에서 고른 건(번호 + 보고 있던 학생). 그사이 바뀌어 '한 명뿐'이 아니거나 다른 학생이 된 건은 잇지 않고 개수로 알린다(나머지는 잇는다) */
export async function linkMany(tx: Tx, ws: string, picks: { id: number; to: string }[], by: string): Promise<{ linked: number; rows: number; skipped: number }> {
  const items = await lockItems(tx, ws, picks.map((p) => p.id)), live = await liveOf(tx, ws, picks.map((p) => p.to));
  const good = picks.flatMap((p) => { const it = items.get(p.id); return it && it.status === "open" && it.bulk_to === p.to && live.has(p.to) ? [{ it, to: p.to }] : []; });
  const rows = good.length ? await link(tx, good, by) : 0;
  if (good.length) await log(tx, by, "같은 학생 한 번에 잇기", { source: SRC, queues: good.map((g) => g.it.id), rows, skipped: picks.length - good.length }, ws, "students");
  return { linked: good.length, rows, skipped: picks.length - good.length };
}

/** 되돌리기: 이은 응시의 학생을 비우고 다시 '남은 것'으로. 그사이 다른 학생으로 바뀐 응시가 있으면 막는다 */
export async function undoDiag(tx: Tx, ws: string, id: number, by: string): Promise<{ moved: number }> {
  await lockDiagLinks(tx, ws);
  const [q] = await tx`select status, source_key as key, payload->'decision' as d from people.merge_queue where id = ${id} and workspace_id = ${ws} and source = ${SRC} for update`;
  if (!q) fail("확인 목록에 없는 건입니다. 다시 불러오세요.", 404, "not_found");
  const d = q.d as Decision | null;
  if (q.status !== "done" || !d) fail("되돌릴 것이 없습니다. 다시 불러오세요.", 409, "conflict");
  const ids = d!.rows.map((r) => r.id);
  if (ids.length) {
    const cur = await tx`select student_id::text as sid from assess.attempts where id = any(${ids}::bigint[]) order by id for update`;
    if (cur.length !== ids.length || cur.some((c) => c.sid !== d!.to)) fail("고른 뒤 그 응시가 바뀌어 되돌릴 수 없습니다.", 409, "conflict");
    await tx`update assess.attempts set student_id = null, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = any(${ids}::bigint[])`;
  }
  // 고른 뒤 같은 묶음의 새 응시로 [후보 찾기]가 넣은 건은 이 건과 같은 것이 되므로 뺀다
  await tx`delete from people.merge_queue where workspace_id = ${ws} and source = ${SRC} and source_key = ${q.key} and status = 'open'`;
  await tx`update people.merge_queue set status = 'open', done_by = '', done_at = null, payload = (payload - 'decision') || jsonb_build_object('undone_at', now()) where id = ${id}`;
  await log(tx, by, "같은 학생 확인 되돌리기", { queue: id, source: SRC, was: d!.kind, rows: ids.length, row_ids: ids, to: d!.to }, ws, "students");
  return { moved: ids.length };
}
