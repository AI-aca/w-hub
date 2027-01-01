// 주말반 평가(성적·주말반 권한): 회차 칸 입력표, 입력 현황, 평가 규칙
// 입력표 한 장 = 시간표 상세의 칸 하나(회차 × 반). 칸을 고치면 그 칸만 저장(다른 선생님 칸을 덮지 않음).
// 칸 이름 'mock'·표 class.mock_max 는 실전특강 평가(EV, lib/class_words.ts) 원점수·만점이다. 작업공간 A 모의고사와는 다른 시험이라 성적 › 모의고사와 잇지 않는다(문서 61).
import type { Tx } from "../../lib/db.ts";
import { josa } from "../../lib/josa.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { cellOf, courseOf, termOf } from "../../lib/scope.ts";
import { Fail, fail, numIn, numVal, str, uuidIn } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { EV } from "../../lib/class_words.ts";
<<<<<<< HEAD
import { ruleKo, ruleSet, rulesSent, usedBy } from "../../lib/weekly_rules_used.ts";
import { changeLogReady, logChanges, mustOwnCell, same } from "../../lib/class_change.ts";
=======
import { ruleKo, ruleSet, usedBy } from "../../lib/weekly_rules_used.ts";
import { logChanges, mustOwnCell, same } from "../../lib/class_change.ts";
>>>>>>> origin/redesign
import { pointsOf, RULES_DEF } from "../../lib/weekly_eval.ts";
import { cellDays, holdEnroll, stayed } from "../../lib/class_follow.ts";
import { classFor, lostKid, membersOf, pausedOn, quitOf, stay } from "../../lib/class_on.ts";
import { sciCell, sciSubjects } from "../../lib/class_sci.ts";
import { fillRows } from "../../lib/week_fill.ts";
import { cellVal, checkValue, clean, type Field, FIELDS, lockStudents, logRecords, mustFive, norm, putRecord, putRecords, type RecChange } from "../../lib/weekly_cell.ts";
import { wasIn } from "../../lib/mock_setcell.ts";
import { marksOn, putMark } from "../../lib/week_test.ts";

const DEF = RULES_DEF; // 규칙 줄이 없는 과정 = 구성 정리 방식(항목 186)
/** 평가·경보 기준. termId 를 주면 그 학기에 따로 정한 기준(class.term_rules, 0047), 없으면 과정 기준(class.rules), 그것도 없으면 기본값(DEF).
 *  own = 그 학기에 따로 정한 기준인가. 과목별 기본 만점(mock_default)은 늘 과정 것 */
export async function rules(tx: Tx, courseId: number, termId: number | null = null) {
  const [r] = await tx`select r.weights, r.hw_scale, r.note_penalty::float as note_penalty, r.review_n, r.alert, coalesce((select c.mock_default from class.rules c where c.course_id = ${courseId}), '{}'::jsonb) as mock_default,
                              r.cat_weights, r.mock_mode, r.act_mode, r.test_mode, r.updated_at, r.updated_by, coalesce(u.name, '') as updated_by_name, r.points, r.own
                       from (select weights, hw_scale, note_penalty, review_n, alert, cat_weights, mock_mode, act_mode, test_mode, points, updated_at, updated_by, true as own
                               from class.term_rules where term_id = ${termId}
                             union all select weights, hw_scale, note_penalty, review_n, alert, cat_weights, mock_mode, act_mode, test_mode, points, updated_at, updated_by, false
                               from class.rules where course_id = ${courseId}) r
                       left join core.users u on u.email = r.updated_by order by r.own desc limit 1`;
  if (r) r.points = pointsOf(r.points); // 정하지 않은 감점 · 가점은 고정값으로 채워 준다(0048)
  return r ?? { ...DEF, updated_at: null, updated_by: "", updated_by_name: "", own: false };
}
/** 화면에 보내는 기준: 마지막에 저장한 사람은 이름만. 메일은 본 사람 자기 것일 때만(남의 메일은 관리 › 선생님에서만) */
const rulesOut = <T extends { updated_by?: string }>(r: T, mail: string): T => ({ ...r, updated_by: r.updated_by === mail ? mail : "" });
/** 기준을 따로 정한 학기 번호(과정 안) */
const ownTerms = async (tx: Tx, courseId: number): Promise<number[]> =>
  (await tx`select r.term_id::int as id from class.term_rules r join class.terms t on t.id = r.term_id where t.course_id = ${courseId} order by r.term_id`).map((x) => x.id as number);
/** 요청이 가리키는 범위: term_id 가 있으면 그 학기(과정은 학기에서), 없으면 과정 */
async function rulesAt(tx: Tx, ws: string, body: Record<string, unknown>): Promise<{ cid: number; tid: number | null }> {
  if (body.term_id == null || body.term_id === "") return { cid: await courseOf(tx, ws, body.course_id), tid: null };
  const t = await termOf(tx, ws, body.term_id);
  return { cid: t.course_id, tid: t.id };
}
/** 바뀐 내역에서 학기 기준을 과정 기준과 가르는 말 */
const TERM_LABEL = "이 학기 기준";

/** 과목별 기본 만점 검사: 이 과정 과목만, 0 < 값 ≤ 1000, 빈 값은 뺀다 */
async function mockDefaults(tx: Tx, courseId: number, raw: unknown): Promise<Record<string, number>> {
  const src = (raw ?? {}) as Record<string, unknown>;
  const subs = new Set((await tx`select id::text as id from class.subjects where course_id = ${courseId}`).map((x) => String(x.id)));
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(src)) {
    if (v == null || v === "") continue;
    if (!subs.has(k)) fail("이 과정의 과목이 아닙니다.");
    const n = numVal(v, "기본 만점이 올바르지 않습니다.");
    if (!Number.isFinite(n) || n <= 0 || n > 1000) fail("기본 만점이 올바르지 않습니다.");
    out[k] = n;
  }
  return out;
}

/** 실전특강 평가 만점 = 회차×과목 값, 없으면 과정 설정의 과목 기본 만점(둘 다 없으면 null) */
async function maxOf(tx: Tx, sessionId: number, subjectId: number | null, courseId: number): Promise<number | null> {
  if (subjectId == null) return null;
  const [r] = await tx`select coalesce(
      (select m.max_score::float from class.mock_max m where m.session_id = ${sessionId} and m.subject_id = ${subjectId}),
      (select (x.mock_default ->> ${String(subjectId)})::float from class.rules x where x.course_id = ${courseId})) as mx`;
  return r?.mx ?? null;
}

async function mockMaxRows(tx: Tx, termId: number) {
  return await tx`select s.id::int as session_id, s.on_date::text as on_date, s.start_t, s.week_label, b.id::int as subject_id, b.name as subject,
                         b.category, (select m.max_score::float from class.mock_max m where m.session_id = s.id and m.subject_id = b.id) as max_score,
                         (select (x.mock_default ->> b.id::text)::float from class.rules x where x.course_id = b.course_id) as default_max
                  from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects b on b.id = c.subject_id
                  where s.term_id = ${termId} and s.mock group by s.id, b.id order by s.on_date, s.start_t, b.sort, b.id`;
}

async function sheet(tx: Tx, c: { session_id: number; class_id: number; course_id: number }) {
  const [info] = await tx`select s.on_date::text as on_date, s.start_t, s.end_t, s.week_label, s.mock, sc.subject_id::int as subject_id,
                                 sb.name as subject, sb.category, f.name as staff, k.name as class_name
                          from class.sessions s join class.session_cells sc on sc.session_id = s.id and sc.class_id = ${c.class_id}
                          join class.classes k on k.id = sc.class_id left join class.subjects sb on sb.id = sc.subject_id
                          left join org.staff f on f.id = sc.staff_id where s.id = ${c.session_id}`;
  const sci = info?.subject_id != null && (await sciSubjects(tx, c.course_id)).has(info.subject_id as number); // 과학 과목은 과학 반(0060)
  const students = await tx`select e.student_id, s.name, s.name_no from class.enrollments e join people.students s on s.id = e.student_id
                            where e.course_id = ${c.course_id} and ${sci ? tx`coalesce(e.sci_class_id, e.class_id)` : tx`e.class_id`} = ${c.class_id} and e.status = 'active' order by s.name, s.name_no, s.id`;
  const records = await tx`select student_id, att, book, beh, nt, hw, act, act_g, test::float as test, mock::float as mock, ver
                           from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} order by student_id`; // 차례를 정하지 않으면 읽을 때마다 줄 차례가 달라질 수 있다(저장이 되돌려진 뒤 시험이 흔들렸다)
  info.mock_max = info.mock ? await maxOf(tx, c.session_id, info.subject_id, c.course_id) : null;
  return { ok: true, info, students, records };
}

/** 성적을 쓰기 전에 회차 줄을 잠근다(같이 쓰기 D1). 회차 삭제·회차 고치기는 같은 줄을 for update 로 잠그므로
 *  ① 저장이 먼저면 삭제는 저장이 끝난 뒤 성적을 보고 거절하고 ② 삭제가 먼저면 저장은 '없는 회차 칸'으로 거절된다.
 *  잠근 뒤 칸이 아직 있는지 다시 본다(그사이 회차 고치기로 반 칸이 빠졌을 수 있음). */
export async function lockCell(tx: Tx, c: { session_id: number; class_id: number }) {
  const [ok] = await tx`select 1 from class.sessions s join class.session_cells sc on sc.session_id = s.id and sc.class_id = ${c.class_id}
                        where s.id = ${c.session_id} for share of s`;
  if (!ok) fail("없는 회차 칸입니다. 그사이 회차가 삭제됐거나 반 칸이 빠졌습니다. 다시 불러오세요.", 404, "not_found");
}
/** 그 회차 날짜에 이 반이던 학생(반 이력 lib/class_on.ts — 주간 기록 weekSheet 명단과 같음) → 그날 휴회였는가. 반을 옮겼지만 이 칸에 남은 기록이 있는 학생도(장의 '반 옮김' 줄 — lib/class_follow.ts).
 *  날짜 없이 그만둔 학생은 그만두기 전 반으로 본다(지난 칸 고치기 — 옛 recordSave 는 과정 수강생이면 받았다). */
export async function onRoster(tx: Tx, c: { session_id: number; class_id: number; course_id: number }): Promise<Map<string, boolean>> {
  const [s] = await tx`select on_date::text as d from class.sessions where id = ${c.session_id}`;
  const out = new Map<string, boolean>(), sci = await sciCell(tx, c);
  const left = new Set((await tx`select student_id::text as sid from class.records where session_id = ${c.session_id} and class_id = ${c.class_id}
                             union select student_id::text from class.review_scores where session_id = ${c.session_id} and class_id = ${c.class_id}`).map((r) => r.sid as string)), days = await cellDays(tx, c, s.d);
  for (const [sid, m] of await membersOf(tx, c.course_id)) {
    if (classFor({ ...m, e: stay(m.e) }, s.d, sci) === c.class_id || (left.has(sid) && stayed(m, c.class_id, s.d, sci, days, c.session_id))) out.set(sid, !lostKid(m) && pausedOn(m.e, m.moves, s.d));
  }
  return out;
}

/** 칸 하나 저장: 그 수업 날 이 반 학생만(반 이력 — 붙여넣기와 같은 명단, 총괄 결정 msg_1c12b0de1a7e). 아니면 400 not_in_class 에
 *  그날 반(class_id·class_name, 반에 없던 날이면 null·빈 글)과 수업 날(on_date)을 붙인다 — 화면이 "그날은 W2반 학생입니다" 꼴 글을 쓰게. */
async function mustBeOnRoster(tx: Tx, c: { session_id: number; class_id: number; course_id: number }, sid: string) {
  if ((await onRoster(tx, c)).has(sid)) return;
  const [s] = await tx`select on_date::text as d from class.sessions where id = ${c.session_id}`;
  const m = (await membersOf(tx, c.course_id)).get(sid);
  const k = m ? classFor({ ...m, e: stay(m.e) }, s.d, await sciCell(tx, c)) : null;
  const [n] = k == null ? [] : await tx`select name from class.classes where id = ${k}`, q = m ? quitOf(m.moves) : null;
  const name = n ? String(n.name) : "";
  throw new Fail(name ? `그날(${s.d})은 ${name} 학생입니다. 옮긴 날짜가 다르면 반편성에서 이동 날짜를 고치세요.` : q && q.on_date <= s.d ? `${s.d} 수업 전에 그만둔 학생입니다(그만둔 날 ${q.on_date}). 날짜가 다르면 반편성에서 그만둔 날을 고치세요.` : `그날(${s.d})은 아직 반에 없던 학생입니다. 들어온 날짜가 다르면 반편성에서 날짜를 고치세요.`,
    400, "not_in_class", { class_id: k, class_name: name, on_date: s.d });
}

export async function mockInfo(tx: Tx, c: { session_id: number; class_id: number; course_id: number }) {
  const [m] = await tx`select s.mock, sc.subject_id::int as subject_id from class.sessions s join class.session_cells sc on sc.session_id = s.id
                       where s.id = ${c.session_id} and sc.class_id = ${c.class_id}`;
  return { mock: m.mock as boolean, max: m.mock ? await maxOf(tx, c.session_id, m.subject_id, c.course_id) : null };
}

/** 이 칸을 읽고 쓰는 법: 발표를 0~5점으로 넣는 학기인가(five) · 복습 테스트로도 세는 학기인가(rev — 날짜 붙은 복습 점수를 '테스트' 칸으로 읽고 씀) */
export async function cellWay(tx: Tx, c: { course_id: number; term_id: number }, f: Field) {
  if (f !== "act" && f !== "act_g" && f !== "test") return { five: false, rev: false };
  const r = ruleSet(await rules(tx, c.course_id, c.term_id));
  return { five: r.act_mode !== "count", rev: f === "test" && r.test_mode !== "week" };
}

export default [
  defineAction({
    name: "weeklySheet", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => await sheet(tx, await cellOf(tx, ws, body.session_id, body.class_id)),
  }),

  /** 칸 하나 저장. 없던 줄이면 만든다. 담당 강사는 그 회차·반 칸의 강사가 자기일 때만(403 not_mine — from 이 있든 없든, 되돌리기와 같은 규칙. 검수 높음-1).
   *  from = 화면이 보던 고치기 전 값(모의고사 mockCell 과 같은 방식). 지금 값과 다르면 그사이 다른 분이 고친 것이라 거절(409).
   *  이미 보내려는 값이면 그대로 통과(다시 보내기). from 을 아예 보내지 않는 옛 화면은 확인 없이 저장(배포 순서: 서버 → 화면). */
  defineAction({
    name: "recordSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const c = await cellOf(tx, ws, body.session_id, body.class_id);
      const f = str(body.field, 10) as Field;
      if (!FIELDS.includes(f)) fail("알 수 없는 항목입니다.");
      const sid = uuidIn(body.student_id, "학생");
      await mustOwnCell(tx, ws, me, access, c);
      if (!(await tx`select 1 from class.enrollments where course_id = ${c.course_id} and student_id = ${sid}`).length) fail("이 과정의 수강생이 아닙니다.");
      await holdEnroll(tx, c.course_id, [sid]);
      await lockCell(tx, c); await mustBeOnRoster(tx, c, sid); // 회차를 잠근 뒤에 그날의 반을 본다(그사이 회차 날짜가 바뀔 수 있다)
      await lockStudents(tx, c, [sid]);
      const way = await cellWay(tx, c, f), mk = way.rev ? (await marksOn(tx, c, sid, true)).get(sid) : undefined;
      const [cur] = mk ? [{ v: mk.score, ver: mk.ver }] : await tx`select ${tx(f)} as v, act_g, ver from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${sid}`;
      const now = cellVal(f, cur, way.five);
      if ("from" in body) {
        const v = clean(f, body.value);
        // 이미 같은 값이면 그대로 둔다. 비교는 저장된 값 그대로(same) — 빈칸과 '출석'·'지참'은 보기에만 같고 저장은 다르다
        // (norm 으로 비교하면 빈칸에 출석·지참을 골라도 저장되지 않아 칸이 '-'로 돌아가고 'N명 입력'이 늘지 않았다 — 셋째 찾기 시험 A37)
        if (same(now, v)) return { ok: true, ver: (cur?.ver as number) ?? 0, value: now };
        if (norm(f, now) !== norm(f, body.from)) {
          const shown = now == null ? "빈칸" : f === "book" ? (now ? "미지참" : "지참") : now;
          fail(`이 칸을 그사이 다른 분이 ${josa(String(shown), "으로")} 바꿨습니다. 새 값을 확인한 뒤 다시 넣어 주세요.`, 409, "cell_conflict");
        }
      }
      if (mk) { const v = clean(f, body.value) as number | null; return { ok: true, ver: await putMark(tx, ws, me.email, c, mk, v), value: v }; }
      const r = await putRecord(tx, c, sid, f, body.value, me.email, await mockInfo(tx, c), way.five);
      // 바뀐 내역(0020): 값이 바뀌었거나 이 저장이 기록 줄을 처음 만들었으면 한 줄(응답은 그대로)
      if (!cur || !same(now, r.value)) await logRecords(tx, ws, me.email, c, "edit", [{ student_id: sid, field: f, before: now, after: r.value, row_new: !cur }]);
      return { ok: true, ver: r.ver, value: r.value };
    },
  }),

  /** 엑셀에서 붙여넣기: 한 항목을 여러 학생에게 한꺼번에. 하나라도 틀리면 아무것도 넣지 않는다.
   *  줄에 from(화면이 보던 값)이 있으면 칸 하나 저장(recordSave)과 같은 규칙으로 그 칸만 견준다: 그사이 바뀐 칸은 넣지 않고 나머지는 저장,
   *  답에 blocked(막은 칸 = 학생 · 지금 값)를 붙인다. 이미 그 값인 칸은 그대로 둔다. from 이 없는 줄(옛 화면)은 견주지 않고 전처럼 저장.
   *  줄의 was(답을 잃은 앞 값들) 가운데 하나가 지금 값이면 앞서 보낸 내 값이 들어간 것이라 막지 않는다(틀193). */
  defineAction({
    name: "recordsPaste", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const c = await cellOf(tx, ws, body.session_id, body.class_id);
      await mustOwnCell(tx, ws, me, access, c); // 담당 강사는 자기 칸만(recordSave 와 같음)
      const f = str(body.field, 10) as Field;
      if (!FIELDS.includes(f) || f === "book") fail("붙여넣을 수 없는 항목입니다.");
      const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 200) as unknown[];
      if (!rows.length) fail("넣을 값이 없습니다.");
      const cleanRows = rows.map((r) => {
        if (!r || typeof r !== "object" || Array.isArray(r)) fail("붙여넣기 줄 모양이 올바르지 않습니다.");
        const o = r as { student_id?: unknown; value?: unknown; from?: unknown; was?: unknown };
        return { student_id: uuidIn(o.student_id, "학생"), value: o.value, was: wasIn(o.was), ...("from" in o ? { from: o.from } : {}) };
      });
      await holdEnroll(tx, c.course_id, cleanRows.map((r) => r.student_id));
      await lockCell(tx, c);
      // 그 수업 날 이 반이던 학생(반 이력), 그날 휴회 학생은 뺀다(옛 규칙 = 지금 반·수강 중만)
      const ok = new Set([...await onRoster(tx, c)].filter(([, p]) => !p).map(([sid]) => sid));
      if (cleanRows.some((r) => !ok.has(r.student_id))) fail("이 반 수강생이 아닌 학생이 있습니다. 아무것도 넣지 않았습니다.");
      await lockStudents(tx, c, cleanRows.map((r) => r.student_id));
      const mi = await mockInfo(tx, c);
      // 붙이기 전 값(바뀐 내역용): 학생마다 그 칸의 지금 값과 기록 줄이 있는지
      const way = await cellWay(tx, c, f), marks = way.rev ? await marksOn(tx, c, null, true) : new Map();
      const prev = new Map((await tx`select student_id::text as sid, ${tx(f)} as v, act_g from class.records where session_id = ${c.session_id} and class_id = ${c.class_id}`)
        .map((x) => [x.sid as string, cellVal(f, x, way.five)]));
      for (const [sid, m] of marks) prev.set(sid, m.score);
      const changes: RecChange[] = [];
      const all = cleanRows.map((r) => ({ ...r, value: checkValue(f, r.value, mi) })); // 하나라도 틀리면 여기서 멈춤(넣기 전)
      for (const r of all) mustFive(f, r.value, way.five);
      // 견주는 값은 붙이기 전 값(같은 학생이 두 번 와도 첫 줄이 넣은 값을 남이 고친 것으로 보지 않게). 막힌 학생은 그 학생 줄 모두 넣지 않음
      const blocked = new Map<string, unknown>();
      for (const r of all) {
        const now = prev.get(r.student_id) ?? null;
        if ("from" in r && !same(now, r.value) && ![r.from, ...r.was].some((x) => norm(f, x) === norm(f, now))) blocked.set(r.student_id, now);
      }
      const vals: { student_id: string; value: unknown }[] = [];
      for (const r of all) {
        const sid = r.student_id, value = r.value, had = prev.has(sid), was = had ? prev.get(sid) : null;
        if (blocked.has(sid) || ("from" in r && same(was, value))) continue;
        const mk = marks.get(sid);
        if (mk) { await putMark(tx, ws, me.email, c, mk, value as number | null); prev.set(sid, value); continue; } // 날짜 붙은 복습 점수는 그 줄을 고친다
        vals.push({ student_id: sid, value });
        if (!had || !same(was, value)) changes.push({ student_id: sid, field: f, before: was ?? null, after: value, row_new: !had });
        prev.set(sid, value); // 같은 학생이 두 번 오면 두 번째는 첫 번째 값에서
      }
      await putRecords(tx, c, f, vals, me.email, way.five);
      await logRecords(tx, ws, me.email, c, "paste", changes);
      await log(tx, me.email, "성적 붙여넣기", { session_id: c.session_id, class_id: c.class_id, field: f, count: cleanRows.length, ...(blocked.size ? { blocked: blocked.size } : {}) }, ws, "scores_weekly");
      const out = await sheet(tx, c);
      return cleanRows.some((r) => "from" in r) ? { ...out, blocked: [...blocked].map(([student_id, value]) => ({ student_id, value })) } : out;
    },
  }),

  /** 실전특강 평가 만점 목록: 학기의 평가 회차 × 그 회차에 들어 있는 과목 */
  defineAction({
    name: "mockMaxList", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => ({ ok: true, rows: await mockMaxRows(tx, (await termOf(tx, ws, body.term_id)).id) }),
  }),

  /** 실전특강 평가 만점 저장(관리 권한). 빈 값이면 지운다. */
  defineAction({
    name: "mockMaxSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = numIn(body.session_id, "회차"), sub = numIn(body.subject_id, "과목");
      const [ok] = await tx`select 1 from class.sessions s join class.session_cells c on c.session_id = s.id
                            where s.id = ${sid} and s.term_id = ${t.id} and s.mock and c.subject_id = ${sub} limit 1`;
      if (!ok) fail(`이 학기의 ${EV} 회차·과목이 아닙니다.`);
      const mx = body.max_score == null || body.max_score === "" ? null : numVal(body.max_score, "만점이 올바르지 않습니다.");
      if (mx != null && (!Number.isFinite(mx) || mx <= 0 || mx > 1000)) fail("만점이 올바르지 않습니다."); // from 비교보다 먼저(검수 낮음-3)
      // 같은 회차·과목 만점 저장은 차례로(동시에 두 분이 고쳐도 비교·쓰기 사이에 끼지 않게). 지금 값 = 바뀐 내역의 이전 값 · from 비교
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-max|${sid}|${sub}`}))`;
      // 회차 줄을 for update 로 잠근다: 성적 저장(recordSave·붙여넣기·되돌리기)은 같은 줄을 for share 로 잡으므로(lockCell) 만점 줄이기와 원점수 넣기가
      //   차례로 된다 — 어느 쪽이 먼저든 '만점을 넘는 원점수'가 남지 않음(검수 3절 참고)
      await tx`select 1 from class.sessions where id = ${sid} for update`;
      const [old] = await tx`select max_score::float as m from class.mock_max where session_id = ${sid} and subject_id = ${sub}`;
      const cur = (old?.m as number | undefined) ?? null;
      // from(새 화면, 칸 자동 저장): 보던 값과 지금 값이 다르면 쓰지 않고 지금 값으로 답한다(200 conflict — 내신 방식). 이미 그 값이면 그대로 성공
      if ("from" in body) {
        if (same(cur, mx)) return { ok: true, rows: await mockMaxRows(tx, t.id), max_score: cur };
        if (!same(cur, body.from)) return { ok: true, conflict: true, max_score: cur, rows: await mockMaxRows(tx, t.id) };
      }
      if (mx == null) await tx`delete from class.mock_max where session_id = ${sid} and subject_id = ${sub}`;
      else {
        const [over] = await tx`select 1 from class.records r join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
                                where r.session_id = ${sid} and c.subject_id = ${sub} and r.mock > ${mx} limit 1`;
        if (over) fail(`이미 입력된 원점수 중 ${mx}점보다 큰 것이 있습니다.`);
        await tx`insert into class.mock_max (session_id, subject_id, max_score, updated_by) values (${sid}, ${sub}, ${mx}, ${me.email})
                 on conflict (session_id, subject_id) do update set max_score = excluded.max_score, updated_by = excluded.updated_by, updated_at = now()`;
      }
      await log(tx, me.email, `${EV} 만점`, { session_id: sid, subject_id: sub, max_score: mx }, ws, "scores_weekly");
      if (!same(cur, mx)) {
        const [lb] = await tx`select s.on_date::text as d, b.name from class.sessions s, class.subjects b where s.id = ${sid} and b.id = ${sub}`;
        await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "mock_max", kind: "edit", field: "max_score", session_id: sid, subject_id: sub,
          before: cur, after: mx, label: lb ? `${lb.d} ${lb.name}` : "" }]);
      }
      return { ok: true, rows: await mockMaxRows(tx, t.id), ...("from" in body ? { max_score: mx } : {}) };
    },
  }),

  /** 학기의 수업 칸마다 그 수업 날 학생 수 · 입력한 학생 수(셈 = lib/week_fill.ts — 입력 현황 화면 weekStatus · 홈과 같음) */
  defineAction({
    name: "weeklyStatus", who: { area: "scores_weekly", need: "viewer" },
    // 줄마다 회차 날짜·시작·주차 이름·과목·담당 강사를 더 준다(더하기만 — 화면이 '내 칸만'을 짐작하지 않게, 총괄 결정 1).
    // mine = 처음 '내 칸만'으로 볼 강사 번호: 편집까지인 담당 강사(강사로 이어져 있고 이 학기에 맡은 칸이 있음)면 그 번호, 원장·관리·그 밖은 null(전체).
    //   첫 화면 '실전특강 성적 미입력' 카드(areas/core/home.ts)와 같은 규칙 — 카드 숫자 = 눌러 간 화면 숫자. me_staff = 이 계정과 이어진 강사(없으면 null).
    run: async ({ tx, ws, body, me, access }) => {
      const rows = await fillRows(tx, await termOf(tx, ws, body.term_id));
      const [s] = await tx`select id from org.staff where workspace_id = ${ws} and email = ${me.email} limit 1`;
      const meStaff = (s?.id as string | undefined) ?? null;
      const teacher = meStaff != null && rows.some((r) => r.staff_id === meStaff && r.subject_id != null);
      const mine = teacher && !me.is_owner && ROLE_RANK[access!.role] < ROLE_RANK.admin ? meStaff : null;
      return {
        ok: true, mine, me_staff: meStaff,
        rows: rows.map((r) => ({ session_id: r.session_id, class_id: r.class_id, total: r.total, filled: r.filled,
          on_date: r.on_date, start_t: r.start_t, week_label: r.week_label, subject_id: r.subject_id, staff_id: r.staff_id })),
      };
    },
  }),

  defineAction({
    name: "rulesGet", who: { area: "scores_weekly", need: "viewer" },
    // used = 이 과정에 이미 쌓인 기록(학기 수 · 학생 수) — 기준을 바꾸면 이 평가 값이 다시 계산된다고 화면이 묻는 데 씀(총괄 결정 12-23)
    // term_id 를 주면 그 학기가 쓰는 기준(own = 따로 정함). 과정 기준의 used 는 따로 정한 학기를 뺀다(과정 기준을 바꿔도 그 학기는 그대로)
    run: async ({ tx, ws, body, me }) => {
      const { cid, tid } = await rulesAt(tx, ws, body);
      const r = await rules(tx, cid, tid);
      // used_course = 이 학기가 과정 기준을 쓸 때, 과정 기준을 바꾸면 다시 계산되는 것(화면이 과정 기준으로 열림)
      return { ok: true, rules: rulesOut(r, me.email), used: await usedBy(tx, cid, tid), ...(tid != null && r.own !== true ? { used_course: await usedBy(tx, cid) } : {}), own_terms: await ownTerms(tx, cid) };
    },
  }),

  defineAction({
    name: "rulesSave", who: { area: "scores_weekly", need: "admin" },
    // term_id 를 주면 그 학기에 따로 둔다(0047 — 처음 저장할 때 그 학기 줄이 생김). 없으면 과정 기준
    run: async ({ tx, ws, body, me }) => {
      const { cid, tid } = await rulesAt(tx, ws, body), rs = await rulesSent(tx, ws, me.email, body, cid, tid);
      // 옛 화면이 연 기준(from)에는 감점 · 가점(points)이 없다 — 그 칸은 견주지 않는다
      const seen = (f: unknown, now: ReturnType<typeof ruleSet>) => JSON.stringify(ruleSet({ points: now.points, ...(f as Record<string, unknown>) }));
      // 평가·경보 기준은 한 번에 적용하는 묶음(총괄 결정 2). 같은 과정 저장은 차례로, from(화면이 연 기준)을 보내면 그사이 바뀌었는지 본다 → 409 conflict
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-rules|${cid}`}))`;
      const was = ruleSet(await rules(tx, cid, tid));
      if (body.from != null && seen(body.from, was) !== JSON.stringify(was) && !(await rs.mine(was))) {
        fail("화면을 연 뒤에 다른 분이 평가·경보 기준을 바꿨습니다. 다시 불러온 뒤 적용해 주세요.", 409, "conflict");
      }
      // 틀린 칸은 이름으로 알린다(실전특강 걷기 12-23: 어느 칸인지 말하지 않던 것)
      const modes = { act_mode: body.act_mode || was.act_mode, test_mode: body.test_mode || was.test_mode }; // 칸 이름은 화면이 고른 셈 방식대로
      const pick = (src: unknown, keys: string[], max: number, group = "") => {
        if (src == null || typeof src !== "object" || Array.isArray(src)) fail("설정 값이 올바르지 않습니다.");
        const o = src as Record<string, unknown>, out: Record<string, number> = {};
        for (const k of keys) { const w = `${group} ${ruleKo(k, modes)} 칸은 0~${max} 사이 수로 넣어 주세요.`.trim(), n = numVal(o[k], w); if (!Number.isFinite(n) || n < 0 || n > max) fail(w, 400, "bad_field"); out[k] = n; }
        return out;
      };
      const weights = pick(body.weights, Object.keys(DEF.weights), 100, "항목 가중치");
      // 비율 합 = 100(기록표 과목종합은 비율을 곱해 더할 뿐 나누지 않는다 — 총괄 결정). 이미 저장된 합 100 이 아닌 비율은 그대로 두면 받아 준다
      //   (다른 기준만 고칠 때 막히지 않게. 계산은 lib/weekly_eval.ts 가 지금처럼 합으로 나눠 값이 바뀌지 않음)
      const wsum = Math.round(Object.values(weights).reduce((a, b) => a + b, 0) * 1000) / 1000;
      const kept = Object.keys(DEF.weights).every((k) => Number((was.weights as Record<string, unknown>)[k] ?? NaN) === weights[k]);
      if (wsum !== 100 && !kept) fail(`항목 가중치 합이 100 이어야 합니다(지금 ${wsum}). 합을 100 으로 맞춘 뒤 저장해 주세요.`, 400, "weights_sum");
      const cw = pick(body.cat_weights ?? DEF.cat_weights, ["수학", "과학"], 100, "총점 비율");
      if (cw["수학"] + cw["과학"] <= 0) fail("수학·과학 비율 합이 0 입니다.");
      // 셈 방식 셋 · 복습 차수(review_n): 보내지 않으면 지금 값 그대로(옛 화면이 보내지 않아도 바뀌지 않게)
      const mode = (k: "mock_mode" | "act_mode" | "test_mode", ok: string[]) => {
        if (body[k] == null || body[k] === "") return was[k];
        const x = str(body[k], 10);
        if (!ok.includes(x)) fail("셈 방식이 올바르지 않습니다.");
        return x;
      };
      const rn = body.review_n == null || body.review_n === "" ? was.review_n : numVal(body.review_n, "복습 테스트 횟수가 올바르지 않습니다.");
      if (!Number.isInteger(rn) || rn < 1 || rn > 20) fail("복습 테스트 횟수는 1~20 입니다.");
      const v = {
        weights: tx.json(weights), hw_scale: tx.json(pick(body.hw_scale, ["A", "B", "C", "D"], 100, "과제 등급")),
        mock_mode: mode("mock_mode", ["avg", "subject"]), act_mode: mode("act_mode", ["grade", "count"]), test_mode: mode("test_mode", ["review", "week"]), review_n: rn,
        points: tx.json(body.points == null ? was.points : pick(body.points, Object.keys(DEF.points), 100, "감점 · 가점")),
        note_penalty: pick({ p: body.note_penalty }, ["p"], 20).p, alert: tx.json(pick(body.alert, ["drop", "gap", "rep", "days"], 100, "경보 기준")),
        cat_weights: tx.json(cw), updated_by: me.email,
      };
      if (tid != null) {
        await tx`insert into class.term_rules ${tx({ term_id: tid, ...v })} on conflict (term_id) do update set weights = excluded.weights, hw_scale = excluded.hw_scale,
                 note_penalty = excluded.note_penalty, alert = excluded.alert, cat_weights = excluded.cat_weights,
                 mock_mode = excluded.mock_mode, act_mode = excluded.act_mode, test_mode = excluded.test_mode, review_n = excluded.review_n, points = excluded.points, updated_by = excluded.updated_by, updated_at = now()`;
      } else await tx`insert into class.rules ${tx({ course_id: cid, mock_default: tx.json(await mockDefaults(tx, cid, body.mock_default)), ...v })} on conflict (course_id) do update set weights = excluded.weights, hw_scale = excluded.hw_scale,
               note_penalty = excluded.note_penalty, alert = excluded.alert, mock_default = excluded.mock_default, cat_weights = excluded.cat_weights,
               mock_mode = excluded.mock_mode, act_mode = excluded.act_mode, test_mode = excluded.test_mode, review_n = excluded.review_n, points = excluded.points, updated_by = excluded.updated_by, updated_at = now()`;
      await log(tx, me.email, "평가 규칙 저장", { course_id: cid, ...(tid != null ? { term_id: tid } : {}), weights }, ws, "scores_weekly");
      const now = await rules(tx, cid, tid), after = ruleSet(now);
      if (JSON.stringify(after) !== JSON.stringify(was)) await logChanges(tx, ws, me.email, [{ course_id: cid, term_id: tid, target: "rules", kind: "edit", field: "*", before: was, after, label: tid != null ? TERM_LABEL : "" }]);
      return { ok: true, rules: await rs.keep(after, rulesOut(now, me.email)), own_terms: await ownTerms(tx, cid) };
    },
  }),

  /** 학기에 따로 정한 기준을 지우고 과정 기준을 따르게 함: { term_id, from } — from(화면이 연 기준)과 다르면 409. 지운 값은 바뀐 내역에 남는다 */
  defineAction({
    name: "rulesTermClear", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-rules|${t.course_id}`}))`;
      const r0 = await rules(tx, t.course_id, t.id), was = ruleSet(r0);
      if (r0.own !== true) return { ok: true, rules: rulesOut(r0, me.email), own_terms: await ownTerms(tx, t.course_id) };
      if (JSON.stringify(ruleSet({ points: was.points, ...((body.from ?? {}) as Record<string, unknown>) })) !== JSON.stringify(was)) fail("화면을 연 뒤에 다른 분이 평가·경보 기준을 바꿨습니다. 다시 불러온 뒤 적용해 주세요.", 409, "conflict");
      await tx`delete from class.term_rules where term_id = ${t.id}`;
      await log(tx, me.email, "학기 평가 규칙 삭제", { course_id: t.course_id, term_id: t.id }, ws, "scores_weekly");
      const now = await rules(tx, t.course_id, t.id);
      await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "rules", kind: "delete", field: "*", before: was, after: ruleSet(now), label: TERM_LABEL }]);
      return { ok: true, rules: rulesOut(now, me.email), own_terms: await ownTerms(tx, t.course_id) };
    },
  }),
];
