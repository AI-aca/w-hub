// 평가 대시보드(성적·주말반 열람): 학기 × 반의 평가 계산 결과. 계산 규칙은 lib/weekly_eval.ts(참고사이트와 같음).
// 반 = 지금 그 반 수강생. 반을 옮긴 학생은 예전 반에서 받은 기록도 함께 센다(원본과 같음). 실전특강 평가 추이는 성적표 계산(mockWorld)과 같은 값.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail } from "../../lib/util.ts";
import { type Adm, admission, type Cut, GROUPS, grpOf, recommend, SCHOOLS } from "../../lib/weekly_admit.ts";
import { evaluate, type Rec, type Row, type Session, type Subject, weeksOf } from "../../lib/weekly_eval.ts";
import { type MockS, mockStats } from "../../lib/weekly_report.ts";
import { rules } from "./actions.ts";

/** 학기의 실전특강 평가 커트라인 표(회차 → 그룹 → 값). 회차 키가 있으면 그 회차에 커트라인 줄이 있다는 뜻(원본 cut[회차]). 입력은 평가 대시보드 한 곳. */
export async function cutOf(tx: Tx, termId: number): Promise<Cut> {
  const cut: Cut = {};
  for (const x of await tx`select round::int as round, grp::int as grp, value::float as value from class.cutlines where term_id = ${termId} order by round, grp`)
    (cut[x.round as number] = cut[x.round as number] ?? {})[x.grp as number] = x.value as number | null;
  return cut;
}
export type XRow = Row & { hope1: string; hope2: string; adm: Adm[]; h1: Adm | null; rec: Adm | null };

/** 학기의 실전특강 평가 회차 자료(칸 이름은 옛 그대로 mock): 주차·과목·수강생·원점수·만점. 회차(1부터)마다 그 회차를 본 학생 모두 기준 성적표 계산(mockStats).
 *  평가 대시보드·학생 리포트·성적표·엑셀 백업이 모두 이 계산 하나를 쓴다(문서 61 1-3, 검수 M-2).
 *  학생의 '그 회차 반' = 그 회차 기록의 반(class_id). 지금 수강 반이 아니다 — 반을 옮긴 학생의 옛 회차도 그때 반의 과목으로 계산(검수 M-1). */
export async function mockWorld(tx: Tx, t: { id: number; course_id: number }) {
  const sessions = await tx`select id::int as id, on_date::text as on_date, start_t, week_label, mock from class.sessions
                            where term_id = ${t.id} and kind = 'class'` as unknown as Session[];
  const { weeks, weekOf } = weeksOf(sessions);
  const r = await rules(tx, t.course_id);
  const subjects = await tx`select id::int as id, name, category, sort from class.subjects where course_id = ${t.course_id} order by sort, id` as unknown as Subject[];
  const classes = await tx`select id::int as id, name, sort from class.classes where course_id = ${t.course_id} order by sort, name, id`;
  const enr = await tx`select e.student_id, s.name, s.name_no, e.class_id::int as class_id, k.name as class_name, e.hope1, e.hope2
                       from class.enrollments e join people.students s on s.id = e.student_id left join class.classes k on k.id = e.class_id
                       where e.course_id = ${t.course_id} and e.status = 'active' order by k.sort nulls last, s.name, s.name_no`;
  // 원점수가 있는 기록 + 원점수 없이 출결이 '결석'인 기록(그 과목 '안 봄', 검수 M-1). 결석이 아닌 빈칸은 '입력 전'
  const all = await tx`select r.session_id::int as session_id, r.student_id, r.class_id::int as class_id, c.subject_id::int as subject_id, r.mock::float as value
                       from class.records r join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
                       join class.sessions s on s.id = r.session_id
                       where s.term_id = ${t.id} and (r.mock is not null or r.att = '결석') and c.subject_id is not null`;
  const recs = all.filter((x) => x.value != null), offs = all.filter((x) => x.value == null);
  const maxes = await tx`select m.session_id::int as session_id, m.subject_id::int as subject_id, m.max_score::float as m from class.mock_max m
                         join class.sessions s on s.id = m.session_id where s.term_id = ${t.id}`;
  const mm = new Map(maxes.map((x) => [`${x.session_id}:${x.subject_id}`, x.m as number]));
  const def = (r.mock_default ?? {}) as Record<string, number>;
  const maxOf = (sid: number, sub: number) => mm.get(`${sid}:${sub}`) ?? (def[String(sub)] != null ? Number(def[String(sub)]) : null);
  const ord = new Map(sessions.map((s) => [s.id, s.on_date + s.start_t]));
  const bySess = new Map<number, Session[]>();
  for (const s of [...sessions].sort((a, b) => (ord.get(a.id)!).localeCompare(ord.get(b.id)!))) {
    const w = weekOf.get(s.id)!;
    bySess.set(w, [...(bySess.get(w) ?? []), s]);
  }
  const cw = { m: Number(r.cat_weights?.["수학"] ?? 60), s: Number(r.cat_weights?.["과학"] ?? 40) };
  const cache = new Map<number, MockS>();
  const mockWeeks = weeks.filter((w) => w.mock);
  /** 모의 n회 전체 수강생 성적표 계산. 같은 주 같은 과목이 두 번이면 나중 회차 값(원본도 덮어씀) */
  const statsOf = (round: number): MockS => {
    const hit = cache.get(round);
    if (hit) return hit;
    const w = mockWeeks.find((x) => x.round === round);
    const last = new Map<string, { student_id: string; subject_id: number; value: number }>();
    const clsOf: Record<string, number | null> = Object.fromEntries(enr.map((e) => [e.student_id as string, e.class_id as number | null]));
    if (w) {
      for (const x of [...recs].sort((a, b) => (ord.get(a.session_id as number) ?? "").localeCompare(ord.get(b.session_id as number) ?? ""))) {
        if (weekOf.get(x.session_id as number) !== w.no) continue;
        last.set(`${x.student_id}:${x.subject_id}`, { student_id: x.student_id as string, subject_id: x.subject_id as number, value: x.value as number });
        clsOf[x.student_id as string] = x.class_id as number; // 그 회차에 점수를 받은 반(나중 기록 기준)
      }
    }
    const abs: { student_id: string; subject_id: number }[] = [];
    const scored = new Set([...last.values()].map((y) => y.student_id));
    if (w) for (const x of offs) if (weekOf.get(x.session_id as number) === w.no) {
      abs.push({ student_id: x.student_id as string, subject_id: x.subject_id as number });
      if (!scored.has(x.student_id as string)) clsOf[x.student_id as string] = x.class_id as number; // 점수 없이 결석만 있는 학생의 그 회차 반
    }
    const max: Record<number, number | null> = {};
    for (const sb of subjects) {
      max[sb.id] = null;
      for (const s of (w ? bySess.get(w.no) ?? [] : [])) {
        const v = maxOf(s.id, sb.id);
        if (v != null) { max[sb.id] = v; break; }
      }
    }
    const S = mockStats({ students: enr.map((e) => e.student_id as string), subjects, recs: [...last.values()], max, cw, cls: clsOf, abs });
    cache.set(round, S);
    return S;
  };
  const rounds = mockWeeks.map((w) => ({ round: w.round!, date: w.from, label: md(w.from), has: [...recs].some((x) => weekOf.get(x.session_id as number) === w.no) }));
  /** 평가 대시보드 추이용: 그 회차 그 학생의 수학·과학 백분율과 환산 총점(성적표와 같은 값, 본 과목만), 결석 과목 이름(part, '일부 과목' 표시). 환산 총점이 없으면 null */
  const mockOf = (round: number, sid: string) => {
    const o = statsOf(round).by[sid];
    return o && o.conv != null ? { math: o.pm ?? null, sci: o.ps ?? null, comp: o.conv, part: o.miss ? o.miss.map((id) => subjects.find((s) => s.id === id)?.name ?? "") : null } : null;
  };
  return { sessions, weeks, mockWeeks, subjects, classes, enr, rules: r, cw, statsOf, mockOf, rounds, max: (round: number) => statsOf(round).max };
}
export const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;

export type World = Awaited<ReturnType<typeof mockWorld>>;

/** 한 학기의 평가 바탕 자료를 한 번에 읽어 둔 것(첫 화면 areas/core/home.ts 가 과목 경보·집중관리를 한 요청에서 같이 셀 때,
 *  반마다·계산마다 같은 표를 다시 읽지 않게). 질의마다 evalData·alertsCalc 가 따로 읽던 것과 같은 표·같은 조건이고, 거르기만 여기서 JS 로 한다.
 *  records 는 학기의 모든 기록 + 그 칸(session_cells)이 있는지(hc)·칸의 과목. evalData 는 칸이 있는 기록만(원래의 join), alertsCalc 는 모두. 화면 동작은 이것을 넘기지 않는다. */
export async function termPre(tx: Tx, t: { id: number; course_id: number }) {
  const r = await rules(tx, t.course_id);
  const subjects = await tx`select id::int as id, name, category, sort from class.subjects where course_id = ${t.course_id}`;
  const sessions = await tx`select id::int as id, on_date::text as on_date, start_t, week_label, mock from class.sessions where term_id = ${t.id} and kind = 'class'` as unknown as Session[];
  const students = await tx`select e.student_id, s.name, s.name_no, e.hope1, e.hope2, e.class_id::int as class_id from class.enrollments e join people.students s on s.id = e.student_id
                            where e.course_id = ${t.course_id} and e.status = 'active' order by s.name, s.name_no`;
  const records = await tx`select r.session_id::int as session_id, r.class_id::int as class_id, r.student_id, c.subject_id::int as subject_id, c.session_id is not null as hc,
                                  r.att, r.book, r.beh, r.nt, r.hw, r.act, r.test::float as test, r.mock::float as mock
                           from class.records r join class.sessions s on s.id = r.session_id
                           left join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id where s.term_id = ${t.id}`;
  const maxes = await tx`select session_id::int as session_id, subject_id::int as subject_id, max_score::float as m from class.mock_max m
                         join class.sessions s on s.id = m.session_id where s.term_id = ${t.id}`;
  return { r, subjects, sessions, students, records, maxes, cut: await cutOf(tx, t.id) };
}
export type TermPre = Awaited<ReturnType<typeof termPre>>;

/** upto: 이 주(회차 번호)까지의 기록만으로 계산(집중관리 n차 리포트 기준). 없으면 전체.
 *  world: 같은 학기의 mockWorld 를 이미 만들었으면 넘긴다(반마다 다시 만들지 않게 — 집중관리처럼 반을 차례로 계산할 때). 학기만으로 정해지는 값이라 결과는 같다.
 *  pre: 같은 학기의 termPre(첫 화면만). 주면 표를 다시 읽지 않고 그 반·그 학생 것만 골라 같은 계산을 한다. */
export async function evalData(tx: Tx, termId: number, courseId: number, classId: number, upto?: number, world?: World, pre?: TermPre) {
  const [k] = await tx`select id from class.classes where id = ${classId} and course_id = ${courseId}`;
  if (!k) fail("이 과정의 반이 아닙니다.");
  const r = pre ? pre.r : await rules(tx, courseId);
  const subjects = pre ? pre.subjects : await tx`select id::int as id, name, category, sort from class.subjects where course_id = ${courseId}`;
  let sessions = pre ? pre.sessions : await tx`select id::int as id, on_date::text as on_date, start_t, week_label, mock from class.sessions where term_id = ${termId} and kind = 'class'` as unknown as Session[];
  if (upto != null) { const { weekOf } = weeksOf(sessions); sessions = sessions.filter((s) => (weekOf.get(s.id) ?? 0) <= upto); }
  const students = pre ? pre.students.filter((s) => s.class_id === classId)
    : await tx`select e.student_id, s.name, s.name_no, e.hope1, e.hope2 from class.enrollments e join people.students s on s.id = e.student_id
               where e.course_id = ${courseId} and e.class_id = ${classId} and e.status = 'active' order by s.name, s.name_no`;
  const ids = students.map((s) => s.student_id as string), idSet = new Set(ids);
  const records = pre ? pre.records.filter((x) => x.hc && idSet.has(x.student_id as string))
    : await tx`select r.session_id::int as session_id, r.student_id, c.subject_id::int as subject_id, r.att, r.book, r.beh, r.nt, r.hw, r.act,
                      r.test::float as test, r.mock::float as mock
               from class.records r join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
               join class.sessions s on s.id = r.session_id where s.term_id = ${termId} and r.student_id = any(${ids})`;
  const maxes = pre ? pre.maxes : await tx`select session_id::int as session_id, subject_id::int as subject_id, max_score::float as m from class.mock_max m
                         join class.sessions s on s.id = m.session_id where s.term_id = ${termId}`;
  const mm = new Map(maxes.map((x) => [`${x.session_id}:${x.subject_id}`, x.m as number]));
  const def = (r.mock_default ?? {}) as Record<string, number>;
  const cut = pre ? pre.cut : await cutOf(tx, termId);
  const hopes = new Map(students.map((s) => [s.student_id as string, { hope1: String(s.hope1 ?? ""), hope2: String(s.hope2 ?? "") }]));
  const W = world ?? await mockWorld(tx, { id: termId, course_id: courseId });
  const out = evaluate({
    rules: { weights: r.weights, hw_scale: r.hw_scale, note_penalty: Number(r.note_penalty), cat_weights: r.cat_weights ?? { 수학: 60, 과학: 40 } },
    subjects: subjects as unknown as { id: number; name: string; category: string; sort: number }[],
    sessions,
    students: students as unknown as { student_id: string; name: string; name_no: number }[],
    records: records as unknown as Rec[],
    maxOf: (sid, sub) => mm.get(`${sid}:${sub}`) ?? (def[String(sub)] != null ? Number(def[String(sub)]) : null),
    // 모의 종합 추이는 성적표와 같은 계산(반마다 과목·기록의 반·회차 만점)으로 — 같은 학생·같은 회차는 어느 화면에서나 같은 숫자(검수 M-2)
    mockOf: W.mockOf,
  });
  // 커트라인·1지망 판단: 학생마다 모의 종합 최근 3회(커트라인이 있는 회차)와 그룹별 안전선 비교
  for (const row of out.rows) {
    Object.assign(row, hopes.get(row.student_id) ?? { hope1: "", hope2: "" }, { adm: admission(row.trend, cut) });
    const x = row as unknown as XRow, g = grpOf(x.hope1);
    x.h1 = g != null ? x.adm[g] : null; x.rec = recommend(x.adm); // 1지망 판단(원본 r.h1)·우리 판단(원본 recommend)
  }
  return { ...out, rules: r, cut, rows: out.rows as XRow[], list: out.list as XRow[] };
}

export default [
  defineAction({
    name: "evalClass", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const classId = Number(body.class_id);
      if (!Number.isInteger(classId) || classId <= 0) fail("반을 골라 주세요."); // 반 번호 없이 부르면 DB 오류(500) 대신 쉬운 말(400)
      const d = await evalData(tx, t.id, t.course_id, classId);
      return { ok: true, rows: d.rows, cut: d.cut, groups: GROUPS, schools: SCHOOLS, st: d.st, weeks: d.weeks, missingMax: d.missingMax, subjects: d.subjects, cat_weights: d.rules.cat_weights, weights: d.rules.weights };
    },
  }),
];
