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
import { stayed, subjectDays } from "../../lib/class_follow.ts";
import { classFor, joinedFor, lostKid, type Member, membersOf, pausedOn } from "../../lib/class_on.ts";
import { sciSubjects } from "../../lib/class_sci.ts";
import { fillRows, pendingSessions } from "../../lib/week_fill.ts";
import { FILLED, REV_FILLED } from "../../lib/week_has.ts";
import { teacherScope } from "../../lib/class_change.ts";
import { kstToday, leftOut } from "../../lib/week_score.ts";
import { evalOf, termPre } from "./dashboard.ts";
import { meStaff } from "./focus.ts";
import { subjectAndN } from "./review.ts";
import { rules } from "./actions.ts";
import { weekFrom } from "../../lib/week_days.ts";
import { ruleSet } from "../../lib/weekly_rules_used.ts";
import { cellVal } from "../../lib/weekly_cell.ts";
import { type Mark, marksOn } from "../../lib/week_test.ts";

type T = { id: number; course_id: number };
export interface Week { id: number; no: number; label: string; from: string; to: string; /** 수업 날(이른 날부터) — 어느 주인지는 from ~ to 가 아니라 이것으로(lib/week_days.ts) */ days: string[] }
interface Sess { session_id: number; on_date: string; start_t: string; week_id: number; class_id: number; subject_id: number; staff_id: string | null }
type Student = { id: string; name: string; name_no: number; center_id: number | null; school_name: string };

/** 학기 주차(수학 줄). from·to = 그 주차에 붙은 수업(휴강 줄 포함) 날짜의 처음·끝(없으면 빈 글) */
export async function termWeeks(tx: Tx, termId: number): Promise<Week[]> {
  return await tx`select w.id::int as id, w.no::int as no, w.label,
                         coalesce(min(s.on_date)::text, '') as from, coalesce(max(s.on_date)::text, '') as to,
                         coalesce(array_agg(distinct s.on_date::text order by s.on_date::text) filter (where s.id is not null), '{}') as days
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
/** sci = 과학 과목의 장(과학 반으로 본다 — 0060, 켜지 않은 과정은 늘 false) */
const inClass = (m: Member, cls: number, d: string, sci: boolean) => classFor(m, d, sci) === cls;

async function classSub(tx: Tx, t: T, body: Record<string, unknown>) {
  const cls = numIn(body.class_id, "반");
  if (!(await tx`select 1 from class.classes where id = ${cls} and course_id = ${t.course_id}`).length) fail("이 과정의 반이 아닙니다.");
  const S = await subjectAndN(tx, t, body.subject_id);
  return { cls, sub: S.sub, review_n: S.n, sci: (await sciSubjects(tx, t.course_id)).has(S.sub) };
}

const ITEMS = ["att", "book", "beh", "hw", "act_g", "act", "test", "review"] as const;
/** 항목 → 평가 계산(Comp)의 칸 */
const COMP_KEY: Record<typeof ITEMS[number], "attendance" | "textbook" | "attitude" | "homework" | "activity" | "test"> =
  { att: "attendance", book: "textbook", beh: "attitude", hw: "homework", act_g: "activity", act: "activity", test: "test", review: "test" };
/** 이 학기 셈 방식(평가·경보 기준 — 학기에 따로 정했으면 own) 가운데 주간 기록 칸을 정하는 것: 발표 칸 act(count = 횟수, grade = 0~5점 — 전에 든 act_g A · B · C 는 5 · 3 · 1 로 읽음), 발표 1회 점수, 과제 환산.
 *  테스트 칸은 늘 test(수업마다 점수). test = review 인 학기는 복습 테스트와 함께 평균하고, 날짜가 붙은 복습 점수도 그 수업의 테스트 칸에 보인다(lib/week_test.ts) */
async function sheetModes(tx: Tx, t: T) {
  const r0 = await rules(tx, t.course_id, t.id), r = ruleSet(r0);
  return { act: r.act_mode === "count" ? "count" : "grade", test: r.test_mode === "week" ? "week" : "review", hw_scale: r.hw_scale, act_pt: r.points.act, own: r0.own === true };
}

export default [
  /** 이번 주: { term_id, class_id, subject_id, week_id, session_id? } → 부록 A1 모양. 명단 = 고른 수업 날(수업이 없으면 주차 첫날, 그것도 없으면 오늘) 그 반 학생.
   *  한 주에 이 반 · 과목 수업 칸이 둘 이상이면 session_id 로 고른 칸(없거나 그 주 칸이 아니면 첫 칸)의 기록을 준다. sessions = 그 주 칸 모두(날짜 · 시작 순) — 화면의 회차 고르기(총괄 결정 12-22: 한 주 2회면 2회로 셈) */
  defineAction({
    name: "weekSheet", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { cls, sub, sci } = await classSub(tx, t, body);
      const wid = numIn(body.week_id, "주차");
      const weeks = await termWeeks(tx, t.id);
      const week = weeks.find((w) => w.id === wid);
      if (!week) return fail("이 학기의 주차가 아닙니다.");
      const cells = (await termCells(tx, t.id, { class_id: cls, subject_id: sub })).filter((c) => c.week_id === wid);
      const pickSid = body.session_id == null || body.session_id === "" ? null : numIn(body.session_id, "회차");
      const c0 = cells.find((c) => c.session_id === pickSid) ?? cells[0] ?? null;
      const day = c0?.on_date ?? (week.from || kstToday());
      const mem = await membersOf(tx, t.course_id);
      const recs = c0 ? await tx`select student_id::text as student_id, att, book, beh, nt, hw, act, act_g, test, mock, ver::int as ver
                                 from class.records where session_id = ${c0.session_id} and class_id = ${cls}` : [];
      const rec = new Map(recs.map((r) => [r.student_id as string, r])), modes = await sheetModes(tx, t), five = modes.act === "grade";
      const tests = c0 && modes.test === "review" ? await marksOn(tx, { session_id: c0.session_id, class_id: cls, term_id: t.id }) : new Map<string, Mark>();
      // 반을 옮겼지만 새 반에 그날 이 과목 수업이 없어 이 칸에 남은 기록(이 반에서 본 복습 점수도)이 있는 학생(lib/class_follow.ts)도 줄로 보인다 — moved_out. 인원 · 완료 셈에서는 뺀다
      const here = [...mem].filter(([, m]) => inClass(m, cls, day, sci)).map(([id]) => id), was = new Set(here);
      const kept = [...new Set([...[...rec].filter(([, r]) => FILLED(r)).map(([id]) => id), ...[...tests].filter(([, k]) => k.class_id === cls && k.score != null).map(([id]) => id)])].filter((id) => !was.has(id));
      const days = kept.length ? await subjectDays(tx, t.id, sub, day) : new Map();
      const ids = [...here, ...kept.filter((id) => stayed(mem.get(id), cls, day, sci, days, c0!.session_id))];
      const S = await studentsOf(tx, ids);
      ids.sort(byName(S));
      /** 옮겨 온 주: 이 반에 들어온 반 이동 줄(lib/class_on.ts joinedFor) 날짜 뒤 첫 수업이 든 학기 주차(첫 주 수업 전에 옮겼으면 null — 학기 처음부터) */
      const first = weeks.find((w) => w.from)?.from ?? "";
      const weekOfDate = (d: string) => (!first || d <= first ? null : weekFrom(weeks, d)?.no ?? null);
      const rows = ids.map((sid) => {
        const m = mem.get(sid)!, r = rec.get(sid), k = tests.get(sid), j = joinedFor(m, cls, day, sci);
        return {
          student: S.get(sid) ?? { id: sid, name: "", name_no: 0, center_id: null, school_name: "" },
          from_week: j ? weekOfDate(j.on_date) : null, paused: pausedOn(m.e, m.moves, day),
          att: (r?.att as string | null) ?? null, book: (r?.book as boolean | null) ?? null, beh: r?.beh == null ? null : Number(r.beh),
          nt: r?.nt == null ? null : Number(r.nt), hw: (r?.hw as string | null) ?? null, act_g: (r?.act_g as string | null) ?? null,
          act: cellVal("act", { v: r?.act, act_g: r?.act_g }, five) as number | null, test: k ? k.score : r?.test == null ? null : Number(r.test),
          ver: (r?.ver as number | undefined) ?? 0, ...(k && leftOut(k) ? { test_cut: true } : {}), ...(was.has(sid) ? {} : { moved_out: true }),
        };
      });
      // 복습: 이 수업 칸이 본 날로 적힌 차수만(입력한 학생 셈 · 화면은 위 test 칸 하나로 보임)
      const marks = c0 ? await tx`select v.no::int as no, v.student_id::text as student_id, v.score::float as score, v.state, v.ver::int as ver
                                  from class.review_scores v where v.term_id = ${t.id} and v.subject_id = ${sub} and v.session_id = ${c0.session_id}
                                  order by v.no, v.student_id` : [];
      const nos = [...new Set(marks.map((x) => x.no as number))];
      const review = nos.map((no) => ({ no, rows: marks.filter((x) => x.no === no).map(({ student_id, score, state, ver }) => ({ student_id, score, state, ver })) }));
      const live = rows.filter((r) => !r.paused && !("moved_out" in r));
      const revDone = new Set(marks.filter(REV_FILLED).map((x) => x.student_id as string));
      const done = live.filter((r) => { const x = rec.get(r.student.id); return (!!x && FILLED(x)) || revDone.has(r.student.id); }).length;
      const staff = await meStaff(tx, ws, me.email);
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      const editor = !!access && ROLE_RANK[access.role] >= ROLE_RANK.editor;
      return {
        ok: true, week, on_date: day, modes,
        cell: c0 ? { session_id: c0.session_id, class_id: cls, subject_id: sub, staff_id: c0.staff_id, on_date: c0.on_date, start_t: c0.start_t } : null,
        more_cells: cells.filter((c) => c !== c0).map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t, staff_id: c.staff_id })),
        sessions: cells.map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t, staff_id: c.staff_id })),
        rows, review, fill: { done, total: live.length },
        mine: !!c0 && staff != null && c0.staff_id === staff,
        can_edit: !!c0 && editor && (!sc || c0.staff_id === sc.staff),
      };
    },
  }),

  /** 항목별: { term_id, class_id, subject_id, item: att|book|beh|hw|act_g|act|test|review } → 부록 A2 모양.
   *  줄 = 학기 중 한 주라도 이 반이던 학생(그만둔 날부터는 빼고). member[i] = 그 주 수업 날 이 반이었는가, 수업이 없는 주는 주차 첫날로 본다.
   *  item = review: 열 = 1..review_n 회(values = 저장된 점수, states = 응시 표시 — 점수가 있는데 응시가 아니면 화면이 '평균에서 뺌', sessions = 본 수업 칸). 줄 = 오늘(학기 끝 뒤면 마지막 주 끝날) 이 반 학생 + 이 반에서 본 점수가 있는 학생. */
  defineAction({
    name: "weekItemGrid", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { cls, sub, review_n, sci } = await classSub(tx, t, body);
      const item = str(body.item, 8) as typeof ITEMS[number];
      if (!ITEMS.includes(item)) fail("알 수 없는 항목입니다.");
      const [weeks, cells, mem] = await Promise.all([termWeeks(tx, t.id), termCells(tx, t.id, { class_id: cls, subject_id: sub }), membersOf(tx, t.course_id)]);
      const first = firstByWeek(cells), modes = await sheetModes(tx, t);
      const cols = weeks.map((w) => ({ week: w, session_id: first.get(w.id)?.session_id ?? null, day: first.get(w.id)?.on_date ?? w.from,
        all: cells.filter((c) => c.week_id === w.id).map((c) => ({ session_id: c.session_id, on_date: c.on_date, start_t: c.start_t })) }));
      let ids: string[];
      type Cell = { session_id: number; v: string | number | boolean | null; ver: number; member: boolean; paused: boolean };
      let grid: (sid: string) => { moved_out?: true; member: boolean[]; paused: boolean[]; values: (string | number | boolean | null)[]; vers: number[]; states?: string[]; sessions?: (number | null)[]; cells?: Cell[][] };
      if (item === "review") {
        const last = weeks.map((w) => w.to).filter(Boolean).sort().at(-1);
        const today = kstToday(), ref = last && last < today ? last : today;
        const marks = await tx`select v.student_id::text as student_id, v.no::int as no, v.score::float as score, v.state, v.class_id::int as class_id,
                                      v.session_id::int as session_id, v.ver::int as ver
                               from class.review_scores v where v.term_id = ${t.id} and v.subject_id = ${sub}`;
        const mk = new Map(marks.map((x) => [`${x.student_id}|${x.no}`, x]));
        ids = [...new Set([...[...mem].filter(([, m]) => inClass(m, cls, ref, sci)).map(([id]) => id),
          ...marks.filter((x) => x.class_id === cls && !(mem.has(x.student_id as string) && lostKid(mem.get(x.student_id as string)!))).map((x) => x.student_id as string)])];
        const ns = Array.from({ length: review_n }, (_, i) => i + 1);
        grid = (sid) => {
          const m = mem.get(sid), xs = ns.map((no) => mk.get(`${sid}|${no}`));
          return {
            member: xs.map((x) => (x ? x.class_id === cls : !!m && inClass(m, cls, ref, sci))), paused: ns.map(() => !!m && pausedOn(m.e, m.moves, ref)),
            values: xs.map((x) => (x?.score as number | null | undefined) ?? null), vers: xs.map((x) => (x?.ver as number | undefined) ?? 0),
            states: xs.map((x) => (x?.state as string | undefined) ?? "응시"), sessions: xs.map((x) => (x?.session_id as number | null | undefined) ?? null),
          };
        };
      } else {
        const sess = cols.flatMap((c) => c.all.map((x) => x.session_id));
        const five = modes.act === "grade";
        const recs = sess.length ? await tx`select session_id::int as session_id, student_id::text as student_id, ${tx(item)} as v, act_g, att, ver::int as ver
                                            from class.records where class_id = ${cls} and session_id = any(${sess}::bigint[])` : [];
        const rk = new Map(recs.map((r) => [`${r.session_id}|${r.student_id}`, r]));
        // 날짜 붙은 복습 점수도 그 수업의 테스트 칸에(주간 입력과 같음). cls = 본 반(같은 회차에 이 과목이 두 반이면 남은 기록을 그 반 장에만 보이게)
        if (item === "test" && modes.test === "review") for (const ses of sess) for (const [k, m] of await marksOn(tx, { session_id: ses, class_id: cls, term_id: t.id })) rk.set(`${ses}|${k}`, { session_id: ses, student_id: k, v: m.score, ver: m.ver, cls: m.class_id, cut: leftOut(m) });
        // 이 반 장이 다루는 학생 = 한 주라도 이 반이던 학생 + 반을 옮겼지만 새 반에 그날 이 과목 수업이 없어 이 칸에 값이 남은 학생(moved_out — 그 칸은 member 로 쳐 보이고 고친다)
        const val = (r: Record<string, unknown> | undefined) => cellVal(item, r, five);
        const days = await subjectDays(tx, t.id, sub), dayOf = new Map(cells.map((c) => [c.session_id, c.on_date]));
        const over = (sid: string, ses: number | null | undefined) => { const r = ses == null ? undefined : rk.get(`${ses}|${sid}`); return r != null && (r.cls ?? cls) === cls && val(r) != null && stayed(mem.get(sid), cls, dayOf.get(ses!)!, sci, days, ses!); };
        const left = new Set([...rk.values()].filter((r) => over(r.student_id as string, r.session_id as number)).map((r) => r.student_id as string));
        ids = [...mem].filter(([id, m]) => left.has(id) || cols.some((c) => (c.day && inClass(m, cls, c.day, sci)) || c.all.some((x) => inClass(m, cls, x.on_date, sci)))).map(([id]) => id);
        grid = (sid) => {
          const m = mem.get(sid)!;
          const rs = cols.map((c) => (c.session_id != null ? rk.get(`${c.session_id}|${sid}`) : undefined));
          return {
            ...(left.has(sid) ? { moved_out: true } : {}),
            member: cols.map((c) => over(sid, c.session_id) || (!!c.day && inClass(m, cls, c.day, sci))), paused: cols.map((c) => !!c.day && pausedOn(m.e, m.moves, c.day)),
            values: rs.map(val), vers: rs.map((r) => (r?.ver as number | undefined) ?? 0),
            // 주마다 그 주 수업 칸 모두(한 주 2회면 둘 — 화면이 한 칸 안에 회차마다 값을 따로 보임). 첫 칸은 values · vers · member · paused 와 같음
            cells: cols.map((c) => c.all.map((x) => {
              const r = rk.get(`${x.session_id}|${sid}`);
              return { session_id: x.session_id, v: val(r), ver: (r?.ver as number | undefined) ?? 0, member: over(sid, x.session_id) || inClass(m, cls, x.on_date, sci), paused: pausedOn(m.e, m.moves, x.on_date), ...(item === "hw" && r?.att === "결석" ? { abs: true } : {}), ...(r?.cut === true ? { cut: true } : {}) };
            })),
          };
        };
      }
      const S = await studentsOf(tx, ids);
      ids.sort(byName(S));
      // 학기 점수: 결과 화면과 같은 계산(학기 전체 기록, 반과 무관)
      const pre = ids.length ? await termPre(tx, t) : null;
      const ev = pre ? evalOf(pre, ids.map((id) => ({ student_id: id, name: S.get(id)?.name ?? "", name_no: S.get(id)?.name_no ?? 0 }))) : null;
      const score = new Map((ev?.rows ?? []).map((r) => [r.student_id, r.comp[sub]?.[COMP_KEY[item]] ?? null]));
      // 옮겨 온 횟수(날짜 없음 — 주차 칸이 아니라 학기 점수 옆에 따로): 출결 = 결석 · 지각, 교재 = 미지참, 태도 = 지적
      const car = new Map(item === "att" || item === "book" || item === "beh" ? (pre?.carried ?? []).filter((c) => c.subject_id === sub)
        .map((c) => [c.student_id, item === "att" ? { abs: c.abs, late: c.late } : item === "book" ? { book: c.book } : { beh: c.beh }] as const).filter(([, c]) => Object.values(c).some((n) => n > 0)) : []);
      return {
        ok: true, item, modes,
        weeks: cols.map(({ week, session_id, all }) => ({ week, session_id, sessions: all })),
        rows: ids.map((sid) => ({ student: S.get(sid) ?? { id: sid, name: "", name_no: 0, center_id: null, school_name: "" }, ...grid(sid), score: score.get(sid) ?? null, ...(car.has(sid) ? { car: car.get(sid) } : {}) })),
        ...(item === "review" ? { review_n } : {}),
      };
    },
  }),

  /** 입력 현황: { term_id, mine? } → 부록 A3 모양. 칸 = 주차 × 반·과목, done/total = 그 주 그 반 · 과목 수업마다(한 주 2회면 둘 다 — 총괄 결정 12-22) 그 수업 날 이 반 학생(휴회 빼고) 수와
   *  값을 하나라도 넣은 학생 수를 더한 것. session_id = 그 주 첫 수업, sessions = 수업 수.
   *  열 staff_id = 그 반·과목의 마지막 수업 칸 강사, 칸 staff_ids = 그 주에 맡은 강사(학기 도중 바뀌면 전 주는 앞 선생님 — 화면은 칸의 것을 보임). mine = 이 계정과 이어진 강사가 맡은 칸이 있는 열만. */
  defineAction({
    name: "weekStatus", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const [weeks, rows, staff, order] = await Promise.all([termWeeks(tx, t.id), fillRows(tx, t), meStaff(tx, ws, me.email),
        tx`select (select coalesce(json_object_agg(id, rn), '{}') from (select id, row_number() over (order by sort, name, id) as rn from class.classes where course_id = ${t.course_id}) k) as cls,
                  (select coalesce(json_object_agg(id, rn), '{}') from (select id, row_number() over (order by sort, id) as rn from class.subjects where course_id = ${t.course_id}) s) as sub`]);
      // 이 표는 주차에 이어지고 과목을 정한 수업 칸만(나머지는 todo 로 따로 알림). 수업마다의 셈은 홈 '성적 미입력'과 같은 줄
      const cells = rows.filter((c): c is typeof c & { week_id: number; subject_id: number } => c.week_id != null && c.subject_id != null);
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
      type Out = { week_id: number; class_id: number; subject_id: number; session_id: number; sessions: number; done: number; total: number; staff_ids: string[] };
      const seen = new Map<string, Out>(), out: Out[] = [];
      for (const c of cells) {
        const k = `${c.week_id}|${colKey(c)}`;
        if (!keep.has(colKey(c))) continue;
        let x = seen.get(k);
        if (!x) { x = { week_id: c.week_id, class_id: c.class_id, subject_id: c.subject_id, session_id: c.session_id, sessions: 0, done: 0, total: 0, staff_ids: [] }; seen.set(k, x); out.push(x); }
        x.sessions++;
        if (c.staff_id && !x.staff_ids.includes(c.staff_id)) x.staff_ids.push(c.staff_id);
        x.done += c.filled;
        x.total += c.total;
      }
      // 정할 것이 남은 수업 회차(주차 · 과목) — 이 보기들에 나오지 않으므로 화면이 알린다(총괄 결정 12-21 · 12-26). 홈 할 일과 같은 줄
      const pend = await pendingSessions(tx, t.id), todo = { n: pend.length, week: pend.filter((p) => p.no_week).length, subject: pend.filter((p) => p.no_subject.length).length };
      return { ok: true, weeks, cols: cols.map(({ class_id, subject_id, staff_id }) => ({ class_id, subject_id, staff_id })), cells: out, me_staff: staff, modes: await sheetModes(tx, t), no_week: todo.week, todo };
    },
  }),
];
