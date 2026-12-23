// 실전특강 주간 기록 읽기 — 학기 주차 기준 세 보기(화면 짜임 '실전특강' 1절 · 부록 A1·A2·A3). 성적·주말반 권한.
//   weekSheet    = 이번 주(반 × 과목 × 주차 한 장: 그 주 수업 칸의 학생 줄 · 복습 차수)
//   weekItemGrid = 항목별(학생 × 1..12주차 + 그 항목 학기 점수, item = review 면 열 = 1..n 차)
//   weekStatus   = 입력 현황(주차 × 반·과목 칸마다 넣은 학생 n/m)
// 주차 = 학기 주차 표(class.weeks 의 수학 줄, 0038 — 짜임 8-2). 수업 칸은 sessions.week_id 로 주차에 붙는다(주차가 없는 수업은 이 보기들에 나오지 않음).
// 명단 = 그 수업 날 그 반 학생(반 이력 lib/class_on.ts, 그만둔 학생 빼고 휴회 포함 — 휴회는 표시). 저장은 지금 recordSave·recordsPaste·reviewSave.
// 학기 점수(항목별 score) = 평가 계산(dashboard.ts evalOf → lib/weekly_eval.ts) 의 그 과목 항목 값 — 결과 화면과 같은 숫자.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, str } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { classOn, joinedOn, type Member, membersOf, pausedOn } from "../../lib/class_on.ts";
import { teacherScope } from "../../lib/class_change.ts";
import { kstToday } from "../../lib/week_score.ts";
import { evalOf, termPre } from "./dashboard.ts";
import { meStaff } from "./focus.ts";
import { subjectAndN } from "./review.ts";
import { rules, ruleSet } from "./actions.ts";

type T = { id: number; course_id: number };
export interface Week { id: number; no: number; label: string; from: string; to: string }
interface Sess { session_id: number; on_date: string; start_t: string; week_id: number; class_id: number; subject_id: number; staff_id: string | null }
type Student = { id: string; name: string; name_no: number; center_id: number | null; school_name: string };

/** 학기 주차(수학 줄). from·to = 그 주차에 붙은 수업(휴강 줄 포함) 날짜의 처음·끝(없으면 빈 글) */
export async function termWeeks(tx: Tx, termId: number): Promise<Week[]> {
  return await tx`select w.id::int as id, w.no::int as no, w.label,
                         coalesce(min(s.on_date)::text, '') as from, coalesce(max(s.on_date)::text, '') as to
                  from class.weeks w left join class.sessions s on s.week_id = w.id
                  where w.term_id = ${termId} and w.category = '수학' group by w.id order by w.no, w.id` as unknown as Week[];
}
/** 학기의 수업 칸(주차가 붙은 것만), 날짜·시작 순 */
async function termCells(tx: Tx, termId: number, f: { class_id?: number; subject_id?: number } = {}): Promise<Sess[]> {
  return await tx`select c.session_id::int as session_id, s.on_date::text as on_date, s.start_t, s.week_id::int as week_id, c.class_id::int as class_id,
                         c.subject_id::int as subject_id, c.staff_id::text as staff_id
                  from class.session_cells c join class.sessions s on s.id = c.session_id
                  where s.term_id = ${termId} and s.kind = 'class' and s.week_id is not null and c.subject_id is not null
                    ${f.class_id != null ? tx`and c.class_id = ${f.class_id}` : tx``} ${f.subject_id != null ? tx`and c.subject_id = ${f.subject_id}` : tx``}
                  order by s.on_date, s.start_t, s.id, c.class_id` as unknown as Sess[];
}
/** 주차 → 그 주 첫 수업 칸 */
const firstByWeek = (cells: Sess[]) => {
  const m = new Map<number, Sess>();
  for (const c of cells) if (!m.has(c.week_id)) m.set(c.week_id, c);
  return m;
};
async function studentsOf(tx: Tx, ids: string[]): Promise<Map<string, Student>> {
  const rs = await tx`select id::text as id, name, name_no::int as name_no, center_id::int as center_id, coalesce(school_name, '') as school_name
                      from people.students where id = any(${ids}::uuid[])`;
  return new Map(rs.map((r) => [r.id as string, r as unknown as Student]));
}
const byName = (S: Map<string, Student>) => (a: string, b: string) =>
  (S.get(a)?.name ?? "").localeCompare(S.get(b)?.name ?? "", "ko") || (S.get(a)?.name_no ?? 0) - (S.get(b)?.name_no ?? 0);
const inClass = (m: Member, cls: number, d: string) => m.e.status !== "left" && classOn(m.e, m.moves, d) === cls;
/** 기록 줄에 값이 하나라도 있는가(입력 현황 statusRows 와 같은 칸들) */
const FILLED = (r: Record<string, unknown>) => ["att", "book", "beh", "nt", "hw", "act", "act_g", "test", "mock"].some((k) => r[k] != null);
/** 복습 테스트 칸에 값이 있는가(점수, 또는 응시가 아닌 표시) — 복습만 넣은 학생도 '입력'으로 센다(총괄 12-22: 복습만 넣으면 '0/2명 입력'으로 보였음) */
const REV_FILLED = (v: Record<string, unknown>) => v.score != null || (v.state != null && v.state !== "응시");

async function classSub(tx: Tx, t: T, body: Record<string, unknown>) {
  const cls = numIn(body.class_id, "반");
  if (!(await tx`select 1 from class.classes where id = ${cls} and course_id = ${t.course_id}`).length) fail("이 과정의 반이 아닙니다.");
  const S = await subjectAndN(tx, t.course_id, body.subject_id);
  return { cls, sub: S.sub, review_n: S.n };
}

const ITEMS = ["att", "book", "beh", "hw", "act_g", "act", "test", "review"] as const;
/** 항목 → 평가 계산(Comp)의 칸 */
const COMP_KEY: Record<typeof ITEMS[number], "attendance" | "textbook" | "attitude" | "homework" | "activity" | "test"> =
  { att: "attendance", book: "textbook", beh: "attitude", hw: "homework", act_g: "activity", act: "activity", test: "test", review: "test" };
/** 과정 셈 방식(평가·경보 기준) 가운데 주간 기록 칸을 정하는 것: 발표 칸 act(횟수) 또는 수업 참여 act_g(A~C) · 테스트 칸 test(수업마다 점수) 또는 복습 n차, 과제 환산 */
async function sheetModes(tx: Tx, courseId: number) {
  const r = ruleSet(await rules(tx, courseId));
  return { act: r.act_mode === "count" ? "count" : "grade", test: r.test_mode === "week" ? "week" : "review", hw_scale: r.hw_scale };
}

export default [
  /** 이번 주: { term_id, class_id, subject_id, week_id, session_id? } → 부록 A1 모양. 명단 = 고른 수업 날(수업이 없으면 주차 첫날, 그것도 없으면 오늘) 그 반 학생.
   *  한 주에 이 반 · 과목 수업 칸이 둘 이상이면 session_id 로 고른 칸(없거나 그 주 칸이 아니면 첫 칸)의 기록을 준다. sessions = 그 주 칸 모두(날짜 · 시작 순) — 화면의 회차 고르기(총괄 결정 12-22: 한 주 2회면 2회로 셈) */
  defineAction({
    name: "weekSheet", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { cls, sub, review_n } = await classSub(tx, t, body);
      const wid = numIn(body.week_id, "주차");
      const weeks = await termWeeks(tx, t.id);
      const week = weeks.find((w) => w.id === wid);
      if (!week) return fail("이 학기의 주차가 아닙니다.");
      const cells = (await termCells(tx, t.id, { class_id: cls, subject_id: sub })).filter((c) => c.week_id === wid);
      const pickSid = body.session_id == null || body.session_id === "" ? null : numIn(body.session_id, "회차");
      const c0 = cells.find((c) => c.session_id === pickSid) ?? cells[0] ?? null;
      const day = c0?.on_date ?? (week.from || kstToday());
      const mem = await membersOf(tx, t.course_id);
      const ids = [...mem].filter(([, m]) => inClass(m, cls, day)).map(([id]) => id);
      const S = await studentsOf(tx, ids);
      ids.sort(byName(S));
      const recs = c0 ? await tx`select student_id::text as student_id, att, book, beh, nt, hw, act, act_g, test, mock, ver::int as ver
                                 from class.records where session_id = ${c0.session_id} and class_id = ${cls}` : [];
      const rec = new Map(recs.map((r) => [r.student_id as string, r]));
      /** 옮겨 온 주: 이 반에 들어온 반 이동 줄(lib/class_on.ts joinedOn) 날짜 뒤 첫 수업이 든 학기 주차(첫 주 수업 전에 옮겼으면 null — 학기 처음부터) */
      const first = weeks.find((w) => w.from)?.from ?? "";
      const weekOfDate = (d: string) => (!first || d <= first ? null : weeks.find((w) => w.to && w.to >= d)?.no ?? null);
      const rows = ids.map((sid) => {
        const m = mem.get(sid)!, r = rec.get(sid), j = joinedOn(m.moves, cls, day);
        return {
          student: S.get(sid) ?? { id: sid, name: "", name_no: 0, center_id: null, school_name: "" },
          from_week: j ? weekOfDate(j.on_date) : null, paused: pausedOn(m.e, m.moves, day),
          att: (r?.att as string | null) ?? null, book: (r?.book as boolean | null) ?? null, beh: r?.beh == null ? null : Number(r.beh),
          nt: r?.nt == null ? null : Number(r.nt), hw: (r?.hw as string | null) ?? null, act_g: (r?.act_g as string | null) ?? null,
          act: r?.act == null ? null : Number(r.act), test: r?.test == null ? null : Number(r.test),
          ver: (r?.ver as number | undefined) ?? 0,
        };
      });
      // 복습: 이 수업 칸이 본 날로 적힌 차수만
      const marks = c0 ? await tx`select v.no::int as no, v.student_id::text as student_id, v.score::float as score, v.state, v.ver::int as ver
                                  from class.review_scores v where v.term_id = ${t.id} and v.subject_id = ${sub} and v.session_id = ${c0.session_id}
                                  order by v.no, v.student_id` : [];
      const nos = [...new Set(marks.map((x) => x.no as number))];
      const review = nos.map((no) => ({ no, rows: marks.filter((x) => x.no === no).map(({ student_id, score, state, ver }) => ({ student_id, score, state, ver })) }));
      // 다음 차수 빈 칸(총괄 결정 12-22): 이 반 학생이 이 과목에서 넣은 가장 큰 차수 + 1 — 한도(review_n)를 넘거나 이미 이 칸의 차수면 없음(null).
      //   넣으면 reviewSave(항목별 › 복습 테스트와 같은 자료)로 저장되고, 다시 읽으면 위 review 에 들어가 그다음 차수가 빈 칸이 된다. 계산(weekly_eval)은 그대로.
      const [top] = c0 && ids.length ? await tx`select coalesce(max(no), 0)::int as n from class.review_scores
                                     where term_id = ${t.id} and subject_id = ${sub} and student_id = any(${ids}::uuid[]) and (score is not null or state <> '응시')` : [{ n: 0 }];
      const nx = Number(top?.n ?? 0) + 1;
      const review_next = c0 && nx <= review_n && !nos.includes(nx) ? nx : null;
      const live = rows.filter((r) => !r.paused);
      const revDone = new Set(marks.filter(REV_FILLED).map((x) => x.student_id as string));
      const done = live.filter((r) => { const x = rec.get(r.student.id); return (!!x && FILLED(x)) || revDone.has(r.student.id); }).length;
      const staff = await meStaff(tx, ws, me.email);
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      const editor = !!access && ROLE_RANK[access.role] >= ROLE_RANK.editor;
      return {
        ok: true, week, on_date: day, modes: await sheetModes(tx, t.course_id),
        cell: c0 ? { session_id: c0.session_id, class_id: cls, subject_id: sub, staff_id: c0.staff_id, on_date: c0.on_date, start_t: c0.start_t } : null,
        more_cells: cells.filter((c) => c !== c0).map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t, staff_id: c.staff_id })),
        sessions: cells.map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t, staff_id: c.staff_id })),
        rows, review, review_next, fill: { done, total: live.length },
        mine: !!c0 && staff != null && c0.staff_id === staff,
        can_edit: !!c0 && editor && (!sc || c0.staff_id === sc.staff),
      };
    },
  }),

  /** 항목별: { term_id, class_id, subject_id, item: att|book|beh|hw|act_g|act|test|review } → 부록 A2 모양.
   *  줄 = 학기 중 한 주라도 이 반이던 학생(그만둔 학생 빼고). member[i] = 그 주 수업 날 이 반이었는가, 수업이 없는 주는 주차 첫날로 본다.
   *  item = review: 열 = 1..review_n 차(values = 점수, states = 응시·미응시·빼기, sessions = 본 수업 칸). 줄 = 오늘(학기 끝 뒤면 마지막 주 끝날) 이 반 학생 + 이 반에서 본 점수가 있는 학생. */
  defineAction({
    name: "weekItemGrid", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { cls, sub, review_n } = await classSub(tx, t, body);
      const item = str(body.item, 8) as typeof ITEMS[number];
      if (!ITEMS.includes(item)) fail("알 수 없는 항목입니다.");
      const [weeks, cells, mem] = await Promise.all([termWeeks(tx, t.id), termCells(tx, t.id, { class_id: cls, subject_id: sub }), membersOf(tx, t.course_id)]);
      const first = firstByWeek(cells);
      const cols = weeks.map((w) => ({ week: w, session_id: first.get(w.id)?.session_id ?? null, day: first.get(w.id)?.on_date ?? w.from,
        all: cells.filter((c) => c.week_id === w.id).map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t })) }));
      let ids: string[];
      type Cell = { session_id: number; v: string | number | boolean | null; ver: number; member: boolean; paused: boolean };
      let grid: (sid: string) => { member: boolean[]; paused: boolean[]; values: (string | number | boolean | null)[]; vers: number[]; states?: string[]; sessions?: (number | null)[]; cells?: Cell[][] };
      if (item === "review") {
        const last = weeks.map((w) => w.to).filter(Boolean).sort().at(-1);
        const today = kstToday(), ref = last && last < today ? last : today;
        const marks = await tx`select v.student_id::text as student_id, v.no::int as no, v.score::float as score, v.state, v.class_id::int as class_id,
                                      v.session_id::int as session_id, v.ver::int as ver
                               from class.review_scores v where v.term_id = ${t.id} and v.subject_id = ${sub}`;
        const mk = new Map(marks.map((x) => [`${x.student_id}|${x.no}`, x]));
        ids = [...new Set([...[...mem].filter(([, m]) => inClass(m, cls, ref)).map(([id]) => id),
          ...marks.filter((x) => x.class_id === cls && mem.get(x.student_id as string)?.e.status !== "left").map((x) => x.student_id as string)])];
        const ns = Array.from({ length: review_n }, (_, i) => i + 1);
        grid = (sid) => {
          const m = mem.get(sid), xs = ns.map((no) => mk.get(`${sid}|${no}`));
          return {
            member: xs.map((x) => (x ? x.class_id === cls : !!m && inClass(m, cls, ref))), paused: ns.map(() => !!m && pausedOn(m.e, m.moves, ref)),
            values: xs.map((x) => (x?.score as number | null | undefined) ?? null), vers: xs.map((x) => (x?.ver as number | undefined) ?? 0),
            states: xs.map((x) => (x?.state as string | undefined) ?? "응시"), sessions: xs.map((x) => (x?.session_id as number | null | undefined) ?? null),
          };
        };
      } else {
        ids = [...mem].filter(([, m]) => cols.some((c) => (c.day && inClass(m, cls, c.day)) || c.all.some((x) => inClass(m, cls, x.on_date)))).map(([id]) => id);
        const sess = cols.flatMap((c) => c.all.map((x) => x.session_id));
        const recs = sess.length ? await tx`select session_id::int as session_id, student_id::text as student_id, ${tx(item)} as v, ver::int as ver
                                            from class.records where class_id = ${cls} and session_id = any(${sess}::bigint[])` : [];
        const rk = new Map(recs.map((r) => [`${r.session_id}|${r.student_id}`, r]));
        const val = (r: Record<string, unknown> | undefined) => (r?.v == null ? null : item === "beh" || item === "act" || item === "test" ? Number(r.v) : r.v as string | boolean);
        grid = (sid) => {
          const m = mem.get(sid)!;
          const rs = cols.map((c) => (c.session_id != null ? rk.get(`${c.session_id}|${sid}`) : undefined));
          return {
            member: cols.map((c) => !!c.day && inClass(m, cls, c.day)), paused: cols.map((c) => !!c.day && pausedOn(m.e, m.moves, c.day)),
            values: rs.map(val), vers: rs.map((r) => (r?.ver as number | undefined) ?? 0),
            // 주마다 그 주 수업 칸 모두(한 주 2회면 둘 — 화면이 한 칸 안에 회차마다 값을 따로 보임). 첫 칸은 values · vers · member · paused 와 같음
            cells: cols.map((c) => c.all.map((x) => {
              const r = rk.get(`${x.session_id}|${sid}`);
              return { session_id: x.session_id, v: val(r), ver: (r?.ver as number | undefined) ?? 0, member: inClass(m, cls, x.on_date), paused: pausedOn(m.e, m.moves, x.on_date) };
            })),
          };
        };
      }
      const S = await studentsOf(tx, ids);
      ids.sort(byName(S));
      // 학기 점수: 결과 화면과 같은 계산(학기 전체 기록, 반과 무관)
      const ev = ids.length ? evalOf(await termPre(tx, t), ids.map((id) => ({ student_id: id, name: S.get(id)?.name ?? "", name_no: S.get(id)?.name_no ?? 0 }))) : null;
      const score = new Map((ev?.rows ?? []).map((r) => [r.student_id, r.comp[sub]?.[COMP_KEY[item]] ?? null]));
      return {
        ok: true, item, modes: await sheetModes(tx, t.course_id),
        weeks: cols.map(({ week, session_id, all }) => ({ week, session_id, sessions: all })),
        rows: ids.map((sid) => ({ student: S.get(sid) ?? { id: sid, name: "", name_no: 0, center_id: null, school_name: "" }, ...grid(sid), score: score.get(sid) ?? null })),
        ...(item === "review" ? { review_n } : {}),
      };
    },
  }),

  /** 입력 현황: { term_id, mine? } → 부록 A3 모양. 칸 = 주차 × 반·과목, done/total = 그 주 그 반 · 과목 수업마다(한 주 2회면 둘 다 — 총괄 결정 12-22) 그 수업 날 이 반 학생(휴회 빼고) 수와
   *  값을 하나라도 넣은 학생 수를 더한 것. session_id = 그 주 첫 수업, sessions = 수업 수.
   *  열 staff_id = 그 반·과목의 마지막 수업 칸 강사. mine = 이 계정과 이어진 강사가 맡은 칸이 있는 열만. */
  defineAction({
    name: "weekStatus", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const [weeks, cells, mem, staff, order] = await Promise.all([termWeeks(tx, t.id), termCells(tx, t.id), membersOf(tx, t.course_id), meStaff(tx, ws, me.email),
        tx`select (select coalesce(json_object_agg(id, rn), '{}') from (select id, row_number() over (order by sort, name, id) as rn from class.classes where course_id = ${t.course_id}) k) as cls,
                  (select coalesce(json_object_agg(id, rn), '{}') from (select id, row_number() over (order by sort, id) as rn from class.subjects where course_id = ${t.course_id}) s) as sub`]);
      const filled = new Set((await tx`select r.session_id::int as s, r.class_id::int as k, r.student_id::text as st, r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock
                                       from class.records r join class.sessions x on x.id = r.session_id where x.term_id = ${t.id}`)
        .filter(FILLED).map((r) => `${r.s}|${r.k}|${r.st}`));
      // 복습 테스트 칸만 넣은 학생도 그 수업(회차 · 과목)에서 '입력'으로(weekSheet 와 같은 셈)
      const revFilled = new Set((await tx`select v.session_id::int as s, v.subject_id::int as sub, v.student_id::text as st, v.score::float as score, v.state
                                         from class.review_scores v where v.term_id = ${t.id} and v.session_id is not null`)
        .filter(REV_FILLED).map((r) => `${r.s}|${r.sub}|${r.st}`));
      const colKey = (c: { class_id: number; subject_id: number }) => `${c.class_id}|${c.subject_id}`;
      const colMap = new Map<string, { class_id: number; subject_id: number; staff_id: string | null; mine: boolean }>();
      for (const c of cells) {
        const k = colKey(c), x = colMap.get(k) ?? { class_id: c.class_id, subject_id: c.subject_id, staff_id: null, mine: false };
        if (c.staff_id) x.staff_id = c.staff_id; // 날짜 순이라 마지막 강사가 남는다
        if (staff && c.staff_id === staff) x.mine = true;
        colMap.set(k, x);
      }
      const ko = order[0].cls as Record<string, number>, so = order[0].sub as Record<string, number>;
      const mine = body.mine === true;
      const cols = [...colMap.values()].filter((c) => !mine || c.mine)
        .sort((a, b) => (ko[a.class_id] ?? 0) - (ko[b.class_id] ?? 0) || (so[a.subject_id] ?? 0) - (so[b.subject_id] ?? 0));
      const keep = new Set(cols.map(colKey));
      const seen = new Map<string, { week_id: number; class_id: number; subject_id: number; session_id: number; sessions: number; done: number; total: number }>();
      const out: { week_id: number; class_id: number; subject_id: number; session_id: number; sessions: number; done: number; total: number }[] = [];
      for (const c of cells) {
        const k = `${c.week_id}|${colKey(c)}`;
        if (!keep.has(colKey(c))) continue;
        let x = seen.get(k);
        if (!x) { x = { week_id: c.week_id, class_id: c.class_id, subject_id: c.subject_id, session_id: c.session_id, sessions: 0, done: 0, total: 0 }; seen.set(k, x); out.push(x); }
        const ids = [...mem].filter(([, m]) => inClass(m, c.class_id, c.on_date) && !pausedOn(m.e, m.moves, c.on_date)).map(([id]) => id);
        x.sessions++;
        x.done += ids.filter((id) => filled.has(`${c.session_id}|${c.class_id}|${id}`) || revFilled.has(`${c.session_id}|${c.subject_id}|${id}`)).length;
        x.total += ids.length;
      }
      // no_week: 주차에 이어지지 않은 수업 회차 수(휴강 빼고) — 이 보기들에 나오지 않으므로 화면이 알린다(총괄 결정 12-21)
      const [nw] = await tx`select count(*)::int as n from class.sessions where term_id = ${t.id} and kind = 'class' and week_id is null`;
      return { ok: true, weeks, cols: cols.map(({ class_id, subject_id, staff_id }) => ({ class_id, subject_id, staff_id })), cells: out, me_staff: staff, modes: await sheetModes(tx, t.course_id), no_week: nw.n as number };
    },
  }),
];
