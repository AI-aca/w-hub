// 실전특강 복습 테스트(D2) 읽기·저장 (성적·주말반 권한). 화면 짜임 '실전특강' 1절(주간 기록)·8-2·부록 A2.
// 표 class.review_scores(0038): 학기 × 과목 × 학생 × 차수(1..rules.review_n). 응시 · 미응시 · 빼기. 화면은 점수 칸 하나(원장님 답 12-31): 적은 점수만 셈하고 비우면 안 본 것. 전에 빼기 · 미응시로 둔 점수는 '평균에서 뺌'으로 보이고, 점수를 실제로 바꿀 때만 응시가 되어 평균에 든다(총괄 01-01 — 같은 값을 다시 저장하거나 붙여넣는 것으로는 풀리지 않음).
// 계산(복습 = 응시한 차수 평균, 없으면 0)은 lib/weekly_eval.ts, 읽기는 dashboard.ts termPre 가 이 표를 그대로 읽는다.
// 반 = 본 날(수업 칸이 있으면 그 수업 날, 없으면 오늘)의 반(반 이력). 같이 쓰기: 학생·과목·차수마다 잠금(빈 칸도 from 검사를 차례로).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf, ymdRead } from "../../lib/scope.ts";
import { mustTeach } from "../../lib/class_change.ts";
import { fail, numIn, numOpt, numVal, str, uuidIn } from "../../lib/util.ts";
import { holdEnroll } from "../../lib/class_follow.ts";
import { classFor, membersOf, pausedOn } from "../../lib/class_on.ts";
import { sciSubjects } from "../../lib/class_sci.ts";
import { logChanges, same } from "../../lib/class_change.ts";
import { logRecords } from "../../lib/weekly_cell.ts";
import { marksOn } from "../../lib/week_test.ts";
import { ruleSet } from "../../lib/weekly_rules_used.ts";
import { rules } from "./actions.ts";
import { markedIn } from "../../lib/week_fill.ts";

const MAX_PASTE = 400;
/** 복습 테스트 응시 표시(옛 lib/exam_input.ts 에 있던 것 — 실전특강 시험 점수 입력을 없애며 여기로) */
const STATES = ["응시", "미응시", "빼기"];
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

/** 복습 점수: 빈 값 = null, 0~100, 소수 첫째 자리 */
function reviewScore(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = numVal(v, "점수는 숫자로 넣으세요.");
  if (!Number.isFinite(n) || n < 0 || n > 100) fail("복습 테스트 점수는 0~100 입니다.");
  return Math.round(n * 10) / 10;
}

/** 과목이 이 과정 것인지 · 차수 한도(그 학기가 쓰는 기준의 review_n — 학기 · 과정 · 기본값 2 차례) */
export async function subjectAndN(tx: Tx, t: { id: number; course_id: number }, subjectId: unknown) {
  const sub = numIn(subjectId, "과목");
  const [s] = await tx`select id::int as id, name from class.subjects where id = ${sub} and course_id = ${t.course_id}`;
  if (!s) fail("이 과정의 과목이 아닙니다.");
  const [r] = await tx`select coalesce((select review_n from class.term_rules where term_id = ${t.id}), (select review_n from class.rules where course_id = ${t.course_id}))::int as n`;
  return { sub: s.id as number, name: s.name as string, n: (r?.n as number | null) ?? 2 };
}

/** 본 수업 칸(있으면): 이 학기·이 과목 수업이어야 함. 날짜를 돌려줌 */
async function sessionDate(tx: Tx, termId: number, subjectId: number, sessionId: unknown): Promise<{ id: number | null; date: string }> {
  const id = numOpt(sessionId, "수업");
  if (id == null) return { id: null, date: todayKST() };
  const [s] = await tx`select s.id::int as id, s.on_date::text as d from class.sessions s
                       where s.id = ${id} and s.term_id = ${termId} and exists (select 1 from class.session_cells c where c.session_id = s.id and c.subject_id = ${subjectId}) for share of s`;
  if (!s) fail("이 학기 이 과목의 수업이 아닙니다.");
  return { id: s.id as number, date: s.d as string };
}

interface RevChange { sid: string; no: number; before: number | null; after: number | null; class_id: number | null; session_id: number | null }
/** 복습 점수의 바뀐 내역(전수조사 26번 — 전에는 남지 않았다). 수업 날짜가 붙어 그 수업의 '테스트' 칸에 보이는 점수는 그 칸으로 남겨 되돌릴 수 있고, 나머지는 '복습 n회'로 남겨 보기만.
 *  look = 늘 보기만: 옛 표시와 함께 비운 점수는 되돌리면 응시가 되어 평균에 들므로 되돌리기를 주지 않는다 */
async function logReview(tx: Tx, ws: string, email: string, t: { id: number; course_id: number }, S: { sub: number; name: string }, kind: "edit" | "paste", list: RevChange[], look = false): Promise<void> {
  const L = list.filter((x) => !same(x.before, x.after));
  if (!L.length) return;
  const rev = !look && L.some((x) => x.session_id != null) && ruleSet(await rules(tx, t.course_id, t.id)).test_mode !== "week";
  const names = new Map((await tx`select id::int as id, name from class.classes where course_id = ${t.course_id}`).map((r) => [r.id as number, String(r.name)]));
  const shown = new Map<string, Awaited<ReturnType<typeof marksOn>>>();
  for (const x of L) {
    if (rev && x.session_id != null && x.class_id != null) {
      const c = { session_id: x.session_id, class_id: x.class_id, term_id: t.id, course_id: t.course_id }, k = `${x.session_id}:${x.class_id}`;
      if (!shown.has(k)) shown.set(k, await marksOn(tx, c));
      if (shown.get(k)!.get(x.sid)?.no === x.no) { await logRecords(tx, ws, email, c, kind, [{ student_id: x.sid, field: "test", before: x.before, after: x.after, row_new: false }]); continue; }
    }
    await logChanges(tx, ws, email, [{ course_id: t.course_id, term_id: t.id, target: "record", kind, field: `rv${x.no}`, student_id: x.sid, subject_id: S.sub, class_id: x.class_id, session_id: x.session_id,
      before: x.before, after: x.after, label: `${names.get(x.class_id ?? 0) ?? ""} ${S.name}`.trim() }]);
  }
}

export default [
  /** 복습 테스트 읽기(A2 item = review): { term_id, subject_id, class_id?, on_date? }.
   *  줄 = 그 날(기본 오늘) 그 반 학생(class_id 없으면 과정 수강생 모두, 그만둠 빼고) + 점수가 있는 다른 학생. 열 = 1..review_n 차 */
  defineAction({
    name: "reviewScores", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const S = await subjectAndN(tx, t, body.subject_id);
      const cls = numOpt(body.class_id, "반");
      const day = body.on_date ? ymdRead(body.on_date) : todayKST();
      const mem = await membersOf(tx, t.course_id), sci = (await sciSubjects(tx, t.course_id)).has(S.sub); // 과학 과목은 과학 반(0060)
      const marks = await tx`select v.student_id::text as student_id, v.no::int as no, v.score::float as score, v.state, v.class_id::int as class_id,
                                    v.session_id::int as session_id, v.ver::int as ver
                             from class.review_scores v where v.term_id = ${t.id} and v.subject_id = ${S.sub} order by v.no`;
      type Mk = { student_id: string; no: number; score: number | null; state: string; class_id: number | null; session_id: number | null; ver: number };
      const by = new Map<string, Mk[]>();
      for (const m of marks as unknown as Mk[]) by.set(m.student_id, [...(by.get(m.student_id) ?? []), m]);
      const ids = new Set<string>();
      for (const [sid, m] of mem) if ((m.e.status !== "left" || classFor(m, day, sci) != null) && (cls == null || classFor(m, day, sci) === cls)) ids.add(sid);
      for (const [sid, L] of by) if (cls == null || L.some((x) => x.class_id === cls)) ids.add(sid);
      const names = ids.size
        ? new Map((await tx`select id::text as id, name, name_no::int as name_no from people.students where id = any(${[...ids]}::uuid[])`).map((x) => [x.id as string, x]))
        : new Map();
      const rows = [...ids].map((sid) => {
        const m = mem.get(sid), nm = names.get(sid), L = by.get(sid) ?? [];
        return {
          student: { student_id: sid, name: (nm?.name as string) ?? "", name_no: (nm?.name_no as number) ?? 0 },
          class_id: m ? classFor(m, day, sci) : null, paused: m ? pausedOn(m.e, m.moves, day) : false, out: !m,
          scores: Array.from({ length: Math.max(S.n, ...L.map((x) => x.no as number)) }, (_, i) => {
            const x = L.find((y) => y.no === i + 1);
            return { no: i + 1, score: (x?.score as number | null) ?? null, state: (x?.state as string) ?? "응시", session_id: (x?.session_id as number | null) ?? null, ver: (x?.ver as number) ?? 0 };
          }),
        };
      }).sort((a, b) => a.student.name.localeCompare(b.student.name, "ko") || a.student.name_no - b.student.name_no);
      return { ok: true, subject: { id: S.sub, name: S.name }, review_n: S.n, on_date: day, rows };
    },
  }),

  /** 복습 테스트 한 칸 저장(입력 권한): { term_id, subject_id, student_id, no, score?, state?, session_id?, from? }.
   *  score·state 중 보낸 것만 바꾼다. from = { score, state }(보던 값) — 지금 값과 다르면 쓰지 않고 { conflict, score, state, ver }. */
  defineAction({
    name: "reviewSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      await mustTeach(tx, ws, me, access, t.id);
      const S = await subjectAndN(tx, t, body.subject_id);
      const sid = uuidIn(body.student_id, "학생");
      const no = numIn(body.no, "차수");
      if (!Number.isInteger(no) || no < 1 || no > S.n) fail(`복습 테스트는 1~${S.n}회입니다(평가 설정에서 바꿈).`);
      const hasScore = "score" in body, hasState = "state" in body;
      if (!hasScore && !hasState) fail("바꿀 값이 없습니다.");
      const score = hasScore ? reviewScore(body.score) : undefined;
      const state = hasState ? str(body.state, 4) : undefined;
      if (state !== undefined && !STATES.includes(state)) fail("응시 표시는 응시·미응시·빼기 중 하나입니다.");
      await holdEnroll(tx, t.course_id, [sid]);
      const m = (await membersOf(tx, t.course_id)).get(sid) ?? fail("이 과정의 학생이 아닙니다.");
      const ses = await sessionDate(tx, t.id, S.sub, body.session_id);
      await tx`select pg_advisory_xact_lock(hashtext(${`review|${t.id}|${S.sub}|${sid}|${no}`}))`;
      const [had] = await tx`select score::float as score, state, ver::int as ver from class.review_scores
                             where term_id = ${t.id} and subject_id = ${S.sub} and student_id = ${sid} and no = ${no} for update`;
      const cur = { score: had ? (had.score as number | null) : null, state: had ? (had.state as string) : "응시" };
      const next = { score: score !== undefined ? score : cur.score, state: state ?? (score != null && score !== cur.score ? "응시" : cur.state) };
      if ("from" in body) {
        const f = (body.from ?? {}) as Record<string, unknown>;
        if (had && cur.score === next.score && cur.state === next.state) return { ok: true, ...cur, ver: had.ver };
        // 보던 값 = 화면에 보이는 점수. 응시 표시를 같이 보내는 옛 화면이면 그것도 견준다
        const fs = reviewScore(f.score), fst = f.state == null || f.state === "" ? null : String(f.state);
        if (fs !== cur.score || (fst != null && fst !== cur.state)) return { ok: true, conflict: true, state: cur.state, score: cur.score, ver: had?.ver ?? 0 };
      }
      const cls = classFor(m, ses.date, (await sciSubjects(tx, t.course_id)).has(S.sub));
      const [r] = await tx`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, session_id, updated_by)
                           values (${t.id}, ${S.sub}, ${sid}, ${no}, ${next.score}, ${next.state}, ${cls}, ${ses.id}, ${me.email})
                           on conflict (term_id, subject_id, student_id, no) do update set score = excluded.score, state = excluded.state,
                             class_id = coalesce(excluded.class_id, class.review_scores.class_id), session_id = coalesce(excluded.session_id, class.review_scores.session_id),
                             ver = class.review_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by
                           returning ver::int as ver, class_id::int as class_id, session_id::int as session_id`;
      await log(tx, me.email, "복습 테스트 저장", { term: t.id, subject: S.sub, no, student: sid }, ws, "scores_weekly");
      await logReview(tx, ws, me.email, t, S, "edit", [{ sid, no, before: cur.score, after: next.score, class_id: r.class_id as number | null, session_id: r.session_id as number | null }]);
      return { ok: true, ...next, ver: r.ver };
    },
  }),

  /** 복습 테스트 붙여넣기(입력 권한): { term_id, subject_id, no, session_id?, rows: [{ student_id, score }] } — 한 차수 한 열.
   *  전부 검사한 뒤 쓴다(하나라도 틀리면 하나도 안 씀). 빈 값은 그 칸을 비운다. 평균에서 뺀 칸에 다른 점수가 오면 응시로(같은 점수면 뺀 채로).
   *  줄에 from = { score, state }(보던 값)이 있으면 reviewSave 와 같은 규칙으로 그사이 바뀐 칸만 빼고 저장 → { rows(넣은 줄 수), blocked: [{ student_id, score, state }] }. 없으면 전처럼 */
  defineAction({
    name: "reviewPaste", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      await mustTeach(tx, ws, me, access, t.id);
      const S = await subjectAndN(tx, t, body.subject_id);
      const no = numIn(body.no, "차수");
      if (!Number.isInteger(no) || no < 1 || no > S.n) fail(`복습 테스트는 1~${S.n}회입니다(평가 설정에서 바꿈).`);
      const raw = Array.isArray(body.rows) ? body.rows as Record<string, unknown>[] : [];
      if (!raw.length) fail("붙여넣을 줄이 없습니다.");
      if (raw.length > MAX_PASTE) fail(`한 번에 ${MAX_PASTE}줄까지 붙여넣을 수 있습니다.`);
      await holdEnroll(tx, t.course_id, raw.map((x, i) => uuidIn(x?.student_id, `${i + 1}번째 줄 학생`)));
      const ses = await sessionDate(tx, t.id, S.sub, body.session_id);
      const mem = await membersOf(tx, t.course_id), sci = (await sciSubjects(tx, t.course_id)).has(S.sub);
      const seen = new Set<string>();
      const rows = raw.map((x, i) => {
        const sid = uuidIn(x?.student_id, `${i + 1}번째 줄 학생`);
        if (seen.has(sid)) fail(`${i + 1}번째 줄: 같은 학생이 두 번 있습니다.`);
        seen.add(sid);
        const m = mem.get(sid) ?? fail(`${i + 1}번째 줄: 이 과정의 학생이 아닙니다.`);
        let v: number | null;
        try { v = reviewScore(x?.score); } catch (e) { fail(`${i + 1}번째 줄: ${(e as Error).message}`); }
        const from = "from" in x ? (x.from ?? {}) as Record<string, unknown> : null;
        return { sid, v: v!, cls: classFor(m, ses.date, sci), from: from && { score: reviewScore(from.score), state: from.state == null || from.state === "" ? null : String(from.state) } };
      });
      // 같은 차수 열을 통째로 쓰므로 학생 차례(번호 차례)로 잠가 붙여넣기 둘이 엇갈려도 교착 없이 차례로
      for (const r of [...rows].sort((a, b) => a.sid.localeCompare(b.sid))) await tx`select pg_advisory_xact_lock(hashtext(${`review|${t.id}|${S.sub}|${r.sid}|${no}`}))`;
      const cur = new Map((await tx`select student_id::text as sid, score::float as score, state from class.review_scores
        where term_id = ${t.id} and subject_id = ${S.sub} and no = ${no} and student_id = any(${rows.map((r) => r.sid)}::uuid[])`).map((x) => [x.sid as string, { score: x.score as number | null, state: x.state as string }]));
      const blocked: { student_id: string; score: number | null; state: string }[] = [], put: typeof rows = [];
      for (const r of rows) {
        const had = cur.get(r.sid), now = had ?? { score: null, state: "응시" };
        if (!r.from) { put.push(r); continue; }
        if (had && now.score === r.v) continue; // 이미 그 값
        if (r.from.score !== now.score || (r.from.state != null && r.from.state !== now.state)) blocked.push({ student_id: r.sid, state: now.state, score: now.score });
        else put.push(r);
      }
      const done: RevChange[] = [];
      for (const r of put) {
        const was = cur.get(r.sid), [x] = await tx`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, session_id, updated_by)
                 values (${t.id}, ${S.sub}, ${r.sid}, ${no}, ${r.v}, '응시', ${r.cls}, ${ses.id}, ${me.email})
                 on conflict (term_id, subject_id, student_id, no) do update set score = excluded.score,
                   state = case when excluded.score is not null and excluded.score is distinct from class.review_scores.score then '응시' else class.review_scores.state end,
                   class_id = coalesce(excluded.class_id, class.review_scores.class_id), session_id = coalesce(excluded.session_id, class.review_scores.session_id),
                   ver = class.review_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by
                 returning score::float as score, state, class_id::int as class_id, session_id::int as session_id`;
        done.push({ sid: r.sid, no, before: was ? was.score as number | null : null, after: x.score as number | null, class_id: x.class_id as number | null, session_id: x.session_id as number | null });
      }
      await logReview(tx, ws, me.email, t, S, "paste", done);
      await log(tx, me.email, "복습 테스트 붙여넣기", { term: t.id, subject: S.sub, no, rows: put.length, ...(blocked.length ? { blocked: blocked.length } : {}) }, ws, "scores_weekly");
      return { ok: true, rows: put.length, ...(rows.some((r) => r.from) ? { blocked } : {}) };
    },
  }),

  /** 전에 '미응시' · '빼기'로 둔 복습 칸 비우기(입력 권한): { term_id, session_id, class_id?, told }. 이 회차(반을 보내면 그 반)의 옛 표시와 그 칸에 남은 점수만 지운다 — 응시한 점수는 그대로.
   *  told = 화면이 보여 준 알림 글(400 old_marks). 그사이 칸이 달라졌으면 지우지 않고 409 old_marks 로 새 글을 준다. 비운 값은 관리 기록에 남긴다 */
  defineAction({
    name: "reviewUnmark", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id), id = numIn(body.session_id, "회차"), cls = numOpt(body.class_id, "반");
      await mustTeach(tx, ws, me, access, t.id);
      const [s] = await tx`select 1 from class.sessions where id = ${id} and term_id = ${t.id} for update`;
      if (!s) fail("없는 회차입니다.", 404, "not_found");
      const old = await markedIn(tx, id, cls == null ? {} : { only: cls });
      if (!old) return { ok: true, kids: 0, scores: 0 };
      if (!String(body.told ?? "").includes(old.who)) fail(`그사이 칸이 달라져 비우지 않았습니다. ${old.who}.`, 409, "old_marks");
      await tx`update class.review_scores set score = null, state = '응시', ver = ver + 1, updated_at = now(), updated_by = ${me.email}
               where session_id = ${id} and state <> '응시' ${cls == null ? tx`` : tx`and class_id = ${cls}`}`; // 회차 줄을 잠가 그사이 새 칸이 들지 않는다
      const subs = await tx`select id::int as sub, name from class.subjects where course_id = ${t.course_id}` as unknown as { sub: number; name: string }[];
      for (const S of subs) await logReview(tx, ws, me.email, t, S, "edit", old.rows.filter((x) => x.subject === S.sub).map((x) => ({ sid: x.student, no: x.no, before: x.score, after: null, class_id: x.class_id, session_id: id })), true);
      await log(tx, me.email, "복습 테스트 옛 표시 비우기", { term: t.id, session: id, was: old.rows.map(({ name: _n, ...x }) => x) }, ws, "scores_weekly");
      return { ok: true, kids: old.kids, scores: old.scores };
    },
  }),
];
