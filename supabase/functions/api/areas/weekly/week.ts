// 주간 기록(실전특강 다시 짜기, 짜임 문서 1절 · 부록 A1~A3): 내 반·내 과목 → 이번 주(학생 × 항목) · 항목별(학생 × 주차) · 입력 현황, 복습 테스트 저장.
// 반 명단은 그 주 날짜의 반(lib/class_on.ts — 반 이동·휴회). 칸 저장은 지금 recordSave(areas/weekly/actions.ts) 그대로 쓰고, 복습 테스트만 여기서 저장한다.
// 학기 주차 = class.weeks 의 수학 줄(0038). 수업의 주차 = sessions.week_id, 비었으면 주차 이름이 같은 수학 줄.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { refsOf, termOf } from "../../lib/scope.ts";
import { fail, numIn, numVal, str, uuidIn } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { mustOwn, same, teacherScope } from "../../lib/class_change.ts";
import { classOn, joinedOn, type Member, membersOf, pausedOn } from "../../lib/class_on.ts";
import { gradeScore, hwScore, kstToday, reviewScore } from "../../lib/week_score.ts";

export interface WeekRow { id: number; no: number; label: string; from: string | null; to: string | null }
interface Sess { id: number; on_date: string; start_t: string; wk: number | null; kind: string }
interface CellRow { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null }

/** 학기의 주차·수업·수업 칸. 주차 기간 = 그 주차 수업(휴강 포함)의 첫날~끝날 */
export async function termWeeks(tx: Tx, termId: number) {
  const ws = await tx`select id::int as id, no::int as no, label from class.weeks where term_id = ${termId} and category = '수학' order by no, id`;
  const ss = await tx`select id::int as id, on_date::text as on_date, start_t, week_id::int as week_id, week_label, kind from class.sessions
                      where term_id = ${termId} order by on_date, start_t, id`;
  const byLabel = new Map(ws.map((w) => [String(w.label).trim(), w.id as number]));
  const sessions: Sess[] = ss.map((s) => ({ id: s.id, on_date: s.on_date, start_t: s.start_t, kind: s.kind, wk: (s.week_id as number | null) ?? byLabel.get(String(s.week_label).trim()) ?? null }));
  const weeks: WeekRow[] = ws.map((w) => {
    const d = sessions.filter((s) => s.wk === w.id).map((s) => s.on_date);
    return { id: w.id, no: w.no, label: w.label, from: d[0] ?? null, to: d.at(-1) ?? null };
  });
  const cells = await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id::text as staff_id
                         from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${termId} and s.kind = 'class'` as unknown as CellRow[];
  return { weeks, sessions, cells };
}

export interface Stu { id: string; name: string; name_no: number; center_id: number | null; school_name: string }
export const stuCols = async (tx: Tx, ids: string[]): Promise<Stu[]> => ids.length
  ? await tx`select id::text as id, name, name_no, center_id::int as center_id, school_name from people.students where id = any(${ids}::uuid[]) order by name, name_no` as unknown as Stu[]
  : [];

/** 이 계정의 강사 번호와, 고칠 수 있는 칸인지(담당 강사는 자기 칸만 — recordSave 와 같은 규칙) */
async function editable(tx: Tx, ws: string, me: Me, access: AreaAccess | null, termId: number, staffId: string | null) {
  const [s] = await tx`select id::text as id from org.staff where workspace_id = ${ws} and email = ${me.email} limit 1`;
  const meStaff = (s?.id as string | undefined) ?? null;
  const editor = me.is_owner || (!!access && ROLE_RANK[access.role] >= ROLE_RANK.editor);
  const sc = editor ? await teacherScope(tx, ws, me, access, { term_id: termId }) : null;
  return { meStaff, mine: meStaff != null && staffId === meStaff, can: editor && (!sc || staffId === sc.staff) };
}

const REC_COLS = ["att", "book", "beh", "nt", "hw", "act_g"] as const;

async function weekSheet(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const r = await refsOf(tx, ws, t.course_id, body);
  if (r.class_id == null || r.subject_id == null) fail("반과 과목을 고르세요.");
  const W = await termWeeks(tx, t.id);
  const week = W.weeks.find((w) => w.id === numIn(body.week_id, "주차")) ?? fail("없는 주차입니다.", 404, "not_found");
  const inWeek = new Set(W.sessions.filter((s) => s.wk === week.id && s.kind === "class").map((s) => s.id));
  const sess = new Map(W.sessions.map((s) => [s.id, s]));
  const cand = W.cells.filter((c) => inWeek.has(c.session_id) && c.class_id === r.class_id && c.subject_id === r.subject_id)
    .sort((a, b) => (sess.get(a.session_id)!.on_date + sess.get(a.session_id)!.start_t).localeCompare(sess.get(b.session_id)!.on_date + sess.get(b.session_id)!.start_t));
  const c = cand[0] ?? null;
  const date = c ? sess.get(c.session_id)!.on_date : week.from ?? "9999-12-31";
  const mem = await membersOf(tx, t.course_id);
  const recs = c ? await tx`select student_id::text as student_id, att, book, beh, nt, hw, act_g, ver from class.records where session_id = ${c.session_id} and class_id = ${c.class_id}` : [];
  const recOf = new Map(recs.map((x) => [x.student_id as string, x]));
  // 그날 이 반 학생 + (반을 옮겼어도) 이 칸에 기록이 이미 있는 학생 — 기록을 숨기지 않는다
  const ids = [...mem].filter(([id, m]) => (m.e.status !== "left" && classOn(m.e, m.moves, date) === r.class_id) || recOf.has(id)).map(([id]) => id);
  const studs = await stuCols(tx, ids);
  const rv = c ? await tx`select student_id::text as student_id, no::int as no, score::float as score, state, ver from class.review_scores
                          where term_id = ${t.id} and subject_id = ${r.subject_id} and session_id = ${c.session_id} order by no` : [];
  const review = [...new Set(rv.map((x) => x.no as number))].map((no) => ({ no, rows: rv.filter((x) => x.no === no).map(({ no: _n, ...x }) => x) }));
  const ed = await editable(tx, ws, me, access, t.id, c?.staff_id ?? null);
  const rows = studs.map((s) => {
    const m = mem.get(s.id)!, x = recOf.get(s.id);
    const jn = joinedOn(m.moves, r.class_id!, date);
    return { student: s, member: classOn(m.e, m.moves, date) === r.class_id, from_week: jn ? weekOfDate(W, jn.on_date) : null, paused: pausedOn(m.e, m.moves, date),
      ...Object.fromEntries(REC_COLS.map((f) => [f, x?.[f] ?? null])), ver: (x?.ver as number | undefined) ?? 0 };
  });
  const done = rows.filter((x) => x.member && REC_COLS.some((f) => (x as Record<string, unknown>)[f] != null)).length;
  return { ok: true, week, cell: c ? { ...c, on_date: date, start_t: sess.get(c.session_id)!.start_t } : null, others: Math.max(0, cand.length - 1),
    rows, review, fill: { done, total: rows.filter((x) => x.member).length }, mine: ed.mine, can_edit: ed.can && !!c };
}

/** 그 날짜부터 적용되는 첫 주차 번호(주차 기간 안이면 그 주, 주 사이면 다음 주 — "6주차부터"). 없으면 null */
export function weekOfDate(W: { weeks: WeekRow[] }, date: string): number | null {
  return W.weeks.find((w) => w.to != null && w.to >= date)?.no ?? null;
}

const ITEMS = ["att", "book", "beh", "hw", "act_g", "review"] as const;
type Item = typeof ITEMS[number];

async function weekItemGrid(tx: Tx, ws: string, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const r = await refsOf(tx, ws, t.course_id, body);
  if (r.class_id == null || r.subject_id == null) fail("반과 과목을 고르세요.");
  const item = str(body.item, 10) as Item;
  if (!ITEMS.includes(item)) fail("알 수 없는 항목입니다.");
  const W = await termWeeks(tx, t.id);
  const sess = new Map(W.sessions.map((s) => [s.id, s]));
  // 주차마다 이 반 이 과목 수업(첫 수업)
  const cols = W.weeks.map((w) => {
    const c = W.cells.filter((x) => x.class_id === r.class_id && x.subject_id === r.subject_id && sess.get(x.session_id)?.wk === w.id)
      .sort((a, b) => sess.get(a.session_id)!.on_date.localeCompare(sess.get(b.session_id)!.on_date))[0];
    return { week: w, session_id: c?.session_id ?? null, on_date: c ? sess.get(c.session_id)!.on_date : w.from };
  });
  const mem = await membersOf(tx, t.course_id);
  const sids = cols.map((c) => c.session_id).filter((x): x is number => x != null);
  const [rl] = await tx`select review_n::int as n from class.rules where course_id = ${t.course_id}`;
  const reviewN = (rl?.n as number | undefined) ?? 2;
  if (item === "review") {
    const rv = await tx`select student_id::text as student_id, no::int as no, score::float as score, state, ver, session_id::int as session_id, class_id::int as class_id
                        from class.review_scores where term_id = ${t.id} and subject_id = ${r.subject_id}`;
    const ids = [...mem].filter(([id, m]) => (m.e.status !== "left" && classOn(m.e, m.moves, kstToday()) === r.class_id) || rv.some((x) => x.student_id === id && x.class_id === r.class_id)).map(([id]) => id);
    const studs = await stuCols(tx, ids);
    const ns = Array.from({ length: Math.max(reviewN, ...rv.map((x) => x.no as number)) }, (_, i) => i + 1);
    return { ok: true, item, review_n: reviewN, cols: ns.map((no) => ({ no })), rows: studs.map((s) => {
      const mine = rv.filter((x) => x.student_id === s.id);
      const at = ns.map((no) => mine.find((x) => x.no === no) ?? null);
      return { student: s, values: at.map((x) => x?.score ?? null), states: at.map((x) => x?.state ?? "응시"), vers: at.map((x) => (x?.ver as number | undefined) ?? 0),
        score: reviewScore(at.map((x) => x ? { score: x.score as number | null, state: x.state as string } : null)) };
    }) };
  }
  const recs = sids.length ? await tx`select session_id::int as session_id, student_id::text as student_id, ${tx(item)} as v, ver from class.records
                                      where class_id = ${r.class_id} and session_id = any(${sids}::bigint[])` : [];
  const key = (s: number, st: string) => `${s}:${st}`;
  const recOf = new Map(recs.map((x) => [key(x.session_id, x.student_id), x]));
  const ids = [...mem].filter(([id, m]) => m.e.status !== "left" && cols.some((c) => c.on_date && classOn(m.e, m.moves, c.on_date) === r.class_id) || recs.some((x) => x.student_id === id)).map(([id]) => id);
  const studs = await stuCols(tx, ids);
  return { ok: true, item, cols: cols.map((c) => ({ week: c.week, session_id: c.session_id })), rows: studs.map((s) => {
    const m: Member = mem.get(s.id)!;
    const member = cols.map((c) => !!c.on_date && classOn(m.e, m.moves, c.on_date) === r.class_id);
    const paused = cols.map((c) => !!c.on_date && pausedOn(m.e, m.moves, c.on_date));
    const at = cols.map((c) => c.session_id == null ? null : recOf.get(key(c.session_id, s.id)) ?? null);
    const values = at.map((x) => (x?.v ?? null) as string | number | boolean | null);
    return { student: s, member, paused, values, vers: at.map((x) => (x?.ver as number | undefined) ?? 0), score: itemScore(item, values.filter((_, i) => member[i] && cols[i].session_id != null && !paused[i])) };
  }) };
}

/** 항목 학기 환산(짜임 문서 7절 — 읽기 화면용 미리 보기. 과목 종합 계산의 주인은 evaluate) */
export function itemScore(item: Exclude<Item, "review">, vals: (string | number | boolean | null)[]): number | null {
  if (item === "att") { const a = vals.filter((v) => v === "결석").length, l = vals.filter((v) => v === "지각").length; return Math.max(0, 100 - 5 * a - 2 * l); }
  if (item === "book") return Math.max(0, 100 - 5 * vals.filter((v) => v === true).length);
  if (item === "beh") return Math.max(0, 100 - 3 * vals.filter((v) => Number(v) >= 1).length);
  if (item === "hw") return hwScore(vals.filter((v): v is string => typeof v === "string"));
  return gradeScore(vals.filter((v): v is string => typeof v === "string"));
}

async function weekStatus(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const W = await termWeeks(tx, t.id);
  const sess = new Map(W.sessions.map((s) => [s.id, s]));
  const mem = await membersOf(tx, t.course_id);
  const ids = W.cells.map((c) => c.session_id);
  const filled = ids.length ? await tx`select session_id::int as s, class_id::int as k, student_id::text as st from class.records
      where session_id = any(${ids}::bigint[]) and (att is not null or book is not null or beh is not null or nt is not null or hw is not null or act_g is not null)` : [];
  const [s] = await tx`select id::text as id from org.staff where workspace_id = ${ws} and email = ${me.email} limit 1`;
  const meStaff = (s?.id as string | undefined) ?? null;
  const onlyMine = body.mine === true && meStaff != null;
  const cells = W.cells.filter((c) => sess.get(c.session_id)?.wk != null && c.subject_id != null && (!onlyMine || c.staff_id === meStaff)).map((c) => {
    const d = sess.get(c.session_id)!.on_date;
    const who = new Set([...mem].filter(([, m]) => m.e.status !== "left" && classOn(m.e, m.moves, d) === c.class_id).map(([id]) => id));
    const done = new Set(filled.filter((f) => f.s === c.session_id && f.k === c.class_id && who.has(f.st)).map((f) => f.st)).size;
    return { week_id: sess.get(c.session_id)!.wk!, class_id: c.class_id, subject_id: c.subject_id!, session_id: c.session_id, staff_id: c.staff_id, done, total: who.size };
  });
  const colKey = (c: { class_id: number; subject_id: number }) => `${c.class_id}:${c.subject_id}`;
  const cols = [...new Map(cells.map((c) => [colKey(c), { class_id: c.class_id, subject_id: c.subject_id, staff_id: c.staff_id }])).values()];
  void access;
  return { ok: true, weeks: W.weeks, cols, cells, me_staff: meStaff };
}

/** 복습 테스트 칸 하나 저장(점수·응시 상태). from = 화면이 본 값({score, state}) — 그사이 바뀌었으면 conflict 로 지금 값 */
async function reviewSave(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const r = await refsOf(tx, ws, t.course_id, body);
  if (r.subject_id == null) fail("과목을 고르세요.");
  const sid = uuidIn(body.student_id, "학생");
  const no = numIn(body.no, "차수");
  const [rl] = await tx`select review_n::int as n from class.rules where course_id = ${t.course_id}`;
  if (no > ((rl?.n as number | undefined) ?? 2)) fail("복습 테스트 차수가 설정보다 큽니다.");
  const mem = await membersOf(tx, t.course_id);
  const m = mem.get(sid) ?? fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
  const session = body.session_id == null || body.session_id === "" ? null : numIn(body.session_id, "수업");
  let classId: number | null = classOn(m.e, m.moves, kstToday());
  if (session != null) {
    const [c] = await tx`select c.class_id::int as class_id, c.staff_id::text as staff_id, s.on_date::text as on_date from class.session_cells c join class.sessions s on s.id = c.session_id
                         where c.session_id = ${session} and s.term_id = ${t.id} and c.subject_id = ${r.subject_id}
                           and c.class_id = coalesce(${r.class_id}::bigint, c.class_id) order by c.class_id limit 1`;
    if (!c) fail("이 과목 수업이 아닙니다.");
    classId = c.class_id as number;
    const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
    if (sc) mustOwn(c.staff_id === sc.staff);
  } else {
    const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
    if (sc) mustOwn(classId != null && sc.cells.has(`${classId}:${r.subject_id}`));
  }
  const hasScore = "score" in body, hasState = "state" in body;
  const score = !hasScore || body.score == null || body.score === "" ? null : numVal(body.score, "점수는 0~100 입니다.");
  if (score != null && (!Number.isFinite(score) || score < 0 || score > 100)) fail("점수는 0~100 입니다.");
  const state = hasState ? str(body.state, 4) : null;
  if (state != null && !["응시", "미응시", "빼기"].includes(state)) fail("응시 상태는 응시·미응시·빼기 입니다.");
  await tx`select pg_advisory_xact_lock(hashtext(${`review|${t.id}|${r.subject_id}|${sid}|${no}`}))`;
  const [cur] = await tx`select score::float as score, state, ver from class.review_scores where term_id = ${t.id} and subject_id = ${r.subject_id} and student_id = ${sid} and no = ${no}`;
  const now = { score: (cur?.score as number | null | undefined) ?? null, state: (cur?.state as string | undefined) ?? "응시" };
  const next = { score: hasScore ? (score == null ? null : Math.round(score * 10) / 10) : now.score, state: state ?? now.state };
  if (same(now, next)) return { ok: true, ver: (cur?.ver as number | undefined) ?? 0, ...now };
  if ("from" in body) {
    const f = (body.from ?? {}) as { score?: unknown; state?: unknown };
    const was = { score: f.score == null || f.score === "" ? null : Number(f.score), state: f.state == null ? "응시" : String(f.state) };
    if (!same(now, was)) return { ok: true, conflict: true, ver: (cur?.ver as number | undefined) ?? 0, ...now };
  }
  const row = { term_id: t.id, subject_id: r.subject_id, student_id: sid, no, score: next.score, state: next.state, class_id: classId, session_id: session, updated_by: me.email };
  const [x] = await tx`insert into class.review_scores ${tx(row)} on conflict (term_id, subject_id, student_id, no) do update
                       set score = excluded.score, state = excluded.state, class_id = excluded.class_id, session_id = coalesce(excluded.session_id, class.review_scores.session_id),
                           updated_by = excluded.updated_by, updated_at = now(), ver = class.review_scores.ver + 1 returning ver`;
  await log(tx, me.email, "복습 테스트 저장", { term_id: t.id, subject_id: r.subject_id, no }, ws, "scores_weekly");
  return { ok: true, ver: x.ver as number, ...next };
}

export default [
  defineAction({ name: "weekSheet", who: { area: "scores_weekly", need: "viewer" }, run: async ({ tx, ws, body, me, access }) => await weekSheet(tx, ws, me, access, body) }),
  defineAction({ name: "weekItemGrid", who: { area: "scores_weekly", need: "viewer" }, run: async ({ tx, ws, body }) => await weekItemGrid(tx, ws, body) }),
  defineAction({ name: "weekStatus", who: { area: "scores_weekly", need: "viewer" }, run: async ({ tx, ws, body, me, access }) => await weekStatus(tx, ws, me, access, body) }),
  defineAction({ name: "reviewSave", who: { area: "scores_weekly", need: "editor" }, run: async ({ tx, ws, body, me, access }) => await reviewSave(tx, ws, me, access, body) }),
];
