// 평가 대시보드(성적·주말반 열람): 학기 × 반의 평가 계산 결과. 계산 규칙은 lib/weekly_eval.ts(원장님 기록표 기준, 화면 짜임 '실전특강' 7절).
// 반 = 기준일(기본 오늘)에 그 반에 있는 학생(class_moves 로 정함, lib/class_on.ts). 학생 점수는 학기 전체 기록(반과 무관 — 6절).
// 시험(모의) = class.eval_rounds·eval_parts·eval_scores(examWorld). 회차 번호는 시험 표의 no(커트라인 round 와 같은 번호).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numMsg } from "../../lib/util.ts";
import { type Adm, admission, type Cut, GROUPS, grpOf, recommend, SCHOOLS } from "../../lib/weekly_admit.ts";
import { evaluate, rankOf, type Rec, type Review, type Row, type Session, type Subject } from "../../lib/weekly_eval.ts";
import { type EPart, type EScore, type ExamS, examOf, examStats } from "../../lib/exam_calc.ts";
import { membersOf } from "../../lib/class_on.ts";
import { trackOf } from "../../lib/class_track.ts";
import { kstToday as todayKST } from "../../lib/week_score.ts";
import { rules } from "./actions.ts";

/** 학기의 실전특강 평가 커트라인 표(회차 → 그룹 → 값). 회차 키가 있으면 그 회차에 커트라인 줄이 있다는 뜻(원본 cut[회차]). 입력은 평가 대시보드 한 곳. */
export async function cutOf(tx: Tx, termId: number): Promise<Cut> {
  const cut: Cut = {};
  for (const x of await tx`select round::int as round, grp::int as grp, value::float as value from class.cutlines where term_id = ${termId} order by round, grp`)
    (cut[x.round as number] = cut[x.round as number] ?? {})[x.grp as number] = x.value as number | null;
  return cut;
}
export type XRow = Row & {
  hope1: string; hope2: string; adm: Adm[]; h1: Adm | null; rec: Adm | null;
  /** 기준일의 반 · 휴회 중 · 옮겨 온 표시(기준일 전 마지막 반 이동) */
  class_id: number; paused: boolean; moved_in: { on_date: string; from_class: number | null } | null;
};
export const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;

/** 학기의 시험(모의) 자료와 회차 계산. 평가·결과·리포트·성적표·엑셀 백업·경보가 모두 이 계산 하나를 쓴다.
 *  칸 번호(key) = 학기 안 시험 칸 이름의 번호(1부터, 회차 번호·칸 차례 순으로 처음 나온 차례) — 성적표·리포트 표가 과목 대신 칸을 줄로 쓴다(partSubjects).
 *  학생의 '그 회차 반' = 점수 칸에 적힌 반(시험 날의 반). 회차 석차는 반과 무관(rank_basis 기준 인원 안에서). */
export async function examWorld(tx: Tx, t: { id: number; course_id: number }) {
  // 서로 기대지 않는 읽기는 한꺼번에 보낸다(같은 연결에 차례로 쌓여 결과는 같고, 왕복 기다림만 준다 — 첫 화면 속도)
  const [r, subjects, classes, enr, mem, rounds0, parts0, scores0] = await Promise.all([
    rules(tx, t.course_id),
    tx`select id::int as id, name, category, sort from class.subjects where course_id = ${t.course_id} order by sort, id` as unknown as Promise<Subject[]>,
    tx`select id::int as id, name, sort, rank_grp, cap from class.classes where course_id = ${t.course_id} order by sort, name, id`,
    tx`select e.student_id, s.name, s.name_no, e.class_id::int as class_id, k.name as class_name, e.hope1, e.hope2, e.status
                       from class.enrollments e join people.students s on s.id = e.student_id left join class.classes k on k.id = e.class_id
                       where e.course_id = ${t.course_id} and e.status in ('active', 'paused') order by k.sort nulls last, s.name, s.name_no`,
    membersOf(tx, t.course_id),
    tx`select id::int as id, no::int as no, name, on_date::text as on_date, rank_basis, ver::int as ver
       from class.eval_rounds where term_id = ${t.id} order by no`,
    tx`select p.id::int as id, p.round_id::int as round_id, p.label, p.category, p.subject_id::int as subject_id, p.max_score::float as max,
                                 p.on_date::text as on_date, p.sort::int as sort
                          from class.eval_parts p join class.eval_rounds x on x.id = p.round_id where x.term_id = ${t.id} order by x.no, p.sort, p.id`,
    tx`select s.part_id::int as part_id, s.student_id, s.score::float as score, s.state, s.class_id::int as class_id, s.ver::int as ver
                           from class.eval_scores s join class.eval_parts p on p.id = s.part_id join class.eval_rounds x on x.id = p.round_id
                           where x.term_id = ${t.id} order by s.part_id, s.student_id`,
  ]);
  const cw = { m: Number(r.cat_weights?.["수학"] ?? 60), s: Number(r.cat_weights?.["과학"] ?? 40) };
  const track = trackOf(mem);
  // 특강 학생 = 이 과정에 수강 등록이 있는 학생(그만둔 학생 포함 — 그 회차에 수강생이었을 수 있다)
  const course = new Set(mem.keys());
  const keyOf = new Map<string, number>(), catOf = new Map<string, string>();
  for (const p of parts0) if (!keyOf.has(p.label as string)) { keyOf.set(p.label as string, keyOf.size + 1); catOf.set(p.label as string, p.category as string); }
  const partSubjects: Subject[] = [...keyOf].map(([name, id]) => ({ id, name, category: catOf.get(name)!, sort: id }));
  const keyName = (k: number) => partSubjects[k - 1]?.name ?? "";
  const partsOf = (roundId: number): EPart[] => parts0.filter((p) => p.round_id === roundId)
    .map((p) => ({ id: p.id as number, key: keyOf.get(p.label as string)!, label: p.label as string, category: p.category as string, max: p.max as number, sort: p.sort as number }));
  const roundOfPart = new Map(parts0.map((p) => [p.id as number, p.round_id as number]));
  const hasRound = new Set(scores0.filter((x) => x.score != null).map((x) => roundOfPart.get(x.part_id as number)));
  // 이름: 수강생 + 특강 밖 응시자(응시자 전체 석차 회차)
  const names = new Map<string, { name: string; name_no: number }>(enr.map((e) => [e.student_id as string, { name: e.name as string, name_no: e.name_no as number }]));
  const outs = [...new Set(scores0.map((x) => x.student_id as string))].filter((id) => !names.has(id));
  if (outs.length) for (const x of await tx`select id::text as id, name, name_no from people.students where id = any(${outs}::uuid[])`) names.set(x.id as string, { name: x.name as string, name_no: x.name_no as number });
  const cache = new Map<number, ExamS>();
  const roundOf = (no: number) => rounds0.find((x) => x.no === no);
  /** 시험 no 회 전체 계산(lib/exam_calc.ts) */
  const statsOf = (no: number): ExamS => {
    const hit = cache.get(no);
    if (hit) return hit;
    const x = roundOf(no), P = x ? partsOf(x.id as number) : [];
    const ids = new Set(P.map((p) => p.id));
    const S = examStats(P, scores0.filter((s) => ids.has(s.part_id as number)) as unknown as EScore[], cw, x?.rank_basis === "all" ? null : course);
    cache.set(no, S);
    return S;
  };
  const rounds = rounds0.map((x) => ({ round: x.no as number, id: x.id as number, name: x.name as string, date: x.on_date as string, label: md(x.on_date as string),
    rank_basis: x.rank_basis as string, ver: x.ver as number, has: hasRound.has(x.id as number) }));
  /** 평가 계산(evaluate)용 그 회 학생 값. 안 봤는데 시험 날 휴회 중이면 '빼기'(6절 — 휴회 기간 빈 칸은 0점으로 세지 않음) */
  const ofEval = (no: number, sid: string) => {
    const o = examOf(statsOf(no), sid, keyName);
    if (o == null) { const x = roundOf(no); if (x && track.pausedOn(sid, x.on_date as string)) return "skip" as const; }
    return o;
  };
  return { rules: r, cw, subjects, classes, enr, track, rounds, parts: parts0, scores: scores0, partsOf, partSubjects, keyName, names, course, statsOf, ofEval,
    max: (no: number) => statsOf(no).max };
}
export type World = Awaited<ReturnType<typeof examWorld>>;

/** 한 학기의 평가 바탕 자료를 한 번에 읽어 둔 것. 평가(evalData)·결과·집중관리·경보·첫 화면이 같은 자료로 센다(반마다 다시 읽지 않게). */
export async function termPre(tx: Tx, t: { id: number; course_id: number }) {
  const [world, sessions, records, reviews, cells, cut] = await Promise.all([examWorld(tx, t), tx`select id::int as id, on_date::text as on_date, start_t, week_label from class.sessions where term_id = ${t.id} and kind = 'class' order by on_date, start_t, id` as unknown as Promise<Session[]>, // sessionsOf 와 같은 순서
    // 기록은 학기 전체(수천 줄)라 줄을 배열로 받아 직접 객체로 만든다(드라이버가 줄마다 객체를 만드는 것보다 빠름 — 첫 화면 속도, 값은 같음)
    tx`select r.session_id::int, r.class_id::int, r.student_id, c.subject_id::int, c.session_id is not null,
                                  r.att, r.book, r.beh, r.nt, r.hw, r.act_g
                           from class.records r join class.sessions s on s.id = r.session_id
                           left join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id where s.term_id = ${t.id}
                           order by s.on_date, s.start_t, r.session_id, r.class_id, r.student_id`.values().then((rows) => rows.map((x) => ({
      session_id: x[0] as number, class_id: x[1] as number, student_id: x[2] as string, subject_id: x[3] as number | null, hc: x[4] as boolean,
      att: x[5] as string | null, book: x[6] as boolean | null, beh: x[7] as number | null, nt: x[8] as number | null, hw: x[9] as string | null, act_g: x[10] as string | null,
    }))),
    tx`select v.student_id, v.subject_id::int as subject_id, v.no::int as no, v.score::float as score, v.state, v.class_id::int as class_id,
                                  s.on_date::text as on_date, (v.updated_at at time zone 'Asia/Seoul')::date::text as upd
                           from class.review_scores v left join class.sessions s on s.id = v.session_id where v.term_id = ${t.id}
                           order by v.student_id, v.subject_id, v.no`,
    tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, s.on_date::text as on_date
                         from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${t.id} and s.kind = 'class'
                         order by c.session_id, c.class_id, c.subject_id, c.staff_id`, // 늘 같은 순서(경보 줄 순서가 흔들리지 않게)
    cutOf(tx, t.id)]);
  return { r: world.rules, subjects: world.subjects, sessions, students: world.enr, records, reviews, cells, cut, world };
}
export type TermPre = Awaited<ReturnType<typeof termPre>>;

/** 학생 몇 명의 평가(학기 전체 기록 — 반과 무관, 6절). upto: 이 날짜까지의 기록·시험만. 반 평가(evalData)·주간 기록 항목별 학기 점수(week.ts)가 같이 쓴다. */
export function evalOf(P: TermPre, students: readonly Record<string, unknown>[], upto = "9999-12-31") {
  const W = P.world, tr = W.track;
  const sessions = P.sessions.filter((s) => s.on_date <= upto), sIds = new Set(sessions.map((s) => s.id));
  const idSet = new Set(students.map((s) => s.student_id as string));
  const records = P.records.filter((x) => x.hc && idSet.has(x.student_id as string) && sIds.has(x.session_id as number));
  const reviews = P.reviews.filter((x) => idSet.has(x.student_id as string) && (x.on_date == null || x.on_date <= upto));
  const subs = new Map<number, Set<number>>();
  for (const c of P.cells) if (c.subject_id != null && (c.on_date as string) <= upto) {
    const s = subs.get(c.class_id as number) ?? new Set<number>();
    subs.set(c.class_id as number, s);
    s.add(c.subject_id as number);
  }
  const subjectsOf = (sid: string) => [...new Set(tr.classesOf(sid).flatMap((c) => [...(subs.get(c) ?? [])]))];
  const r = W.rules;
  return evaluate({
    rules: { weights: r.weights, hw_scale: r.hw_scale, note_penalty: Number(r.note_penalty), cat_weights: r.cat_weights ?? { 수학: 60, 과학: 40 } },
    subjects: W.subjects, sessions,
    students: students as unknown as { student_id: string; name: string; name_no: number }[],
    records: records as unknown as Rec[], reviews: reviews as unknown as Review[],
    exam: { rounds: W.rounds.filter((x) => x.date <= upto).map((x) => x.round), of: W.ofEval },
    subjectsOf,
  });
}

/** 반 하나의 평가. upto: 이 날짜까지의 기록·시험만(집중관리·리포트 n차 기준), 없으면 전체.
 *  on: 기준일(반 명단 = 그 날 그 반 학생, 6절). 없으면 upto 가 오늘 전이면 upto, 아니면 오늘.
 *  pre: 같은 학기의 termPre 를 이미 읽었으면 넘긴다(반마다 다시 읽지 않게 — 결과는 같음). */
export async function evalData(tx: Tx, termId: number, courseId: number, classId: number, o: { upto?: string; on?: string; pre?: TermPre } = {}) {
  const [k] = await tx`select id from class.classes where id = ${classId} and course_id = ${courseId}`;
  if (!k) fail("이 과정의 반이 아닙니다.");
  const P = o.pre ?? await termPre(tx, { id: termId, course_id: courseId });
  const W = P.world, tr = W.track, today = todayKST();
  const upto = o.upto ?? "9999-12-31";
  const on = o.on ?? (o.upto && o.upto < today ? o.upto : today);
  const students = W.enr.filter((e) => tr.classOn(e.student_id as string, on) === classId)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "ko") || Number(a.name_no) - Number(b.name_no));
  const r = W.rules;
  const out = evalOf(P, students, upto);
  const hopes = new Map(students.map((s) => [s.student_id as string, { hope1: String(s.hope1 ?? ""), hope2: String(s.hope2 ?? "") }]));
  // 커트라인·1지망 판단: 학생마다 모의 종합 최근 3회(커트라인이 있는 회차)와 그룹별 안전선 비교
  for (const row of out.rows) {
    const x = row as unknown as XRow;
    Object.assign(x, hopes.get(row.student_id) ?? { hope1: "", hope2: "" }, { adm: admission(row.trend, P.cut) });
    const g = grpOf(x.hope1);
    x.h1 = g != null ? x.adm[g] : null; x.rec = recommend(x.adm); // 1지망 판단(원본 r.h1)·우리 판단(원본 recommend)
    x.class_id = classId; x.paused = tr.pausedOn(row.student_id, on); x.moved_in = tr.movedIn(row.student_id, on);
  }
  return { ...out, rules: r, cut: P.cut, on, upto: o.upto ?? null, rows: out.rows as XRow[], list: out.list as XRow[], rounds: W.rounds.map((x) => ({ round: x.round, date: x.date, has: x.has })) };
}
export type EvalD = Awaited<ReturnType<typeof evalData>>;

/** 합친 석차(결과 '합친 석차' 보기, 기록표의 합친 석차 시트): 묶음(classes.rank_grp 가 같은 반들, 비면 그 반 혼자)의 학생을 한 줄에 모아
 *  최종·과목마다 같은 점수 같은 석차(1,1,3). */
export async function groupRank(tx: Tx, t: { id: number; course_id: number }, grp: { rank_grp?: string; class_id?: number }, on: string | undefined, pre?: TermPre) {
  const P = pre ?? await termPre(tx, t);
  const cls = grp.rank_grp ? P.world.classes.filter((k) => k.rank_grp === grp.rank_grp) : P.world.classes.filter((k) => k.id === grp.class_id);
  if (!cls.length) fail("석차 묶음을 고르세요.");
  const ds: EvalD[] = [];
  for (const k of cls) ds.push(await evalData(tx, t.id, t.course_id, k.id as number, { on, pre: P }));
  const list = ds.flatMap((d) => d.list);
  const finals = list.map((r) => r.final!);
  const subIds = P.world.subjects.map((s) => s.id);
  const subVals = new Map(subIds.map((id) => [id, list.filter((r) => r.sub[id] != null).map((r) => r.sub[id])]));
  const rows = list.map((r) => ({
    row: r, rank: rankOf(finals, r.final!),
    sub: Object.fromEntries(subIds.filter((id) => r.sub[id] != null).map((id) => [id, { total: r.sub[id], rank: rankOf(subVals.get(id)!, r.sub[id]) }])) as Record<number, { total: number; rank: number }>,
  })).sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name, "ko"));
  return { on: ds[0]?.on ?? on ?? todayKST(), classes: cls.map((k) => k.id as number), rows, subjects: ds[0]?.subjects ?? [] };
}

export default [
  defineAction({
    name: "evalClass", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const classId = numMsg(body.class_id, "반을 골라 주세요."); // 반 번호 없이 부르면 DB 오류(500) 대신 쉬운 말(400)
      const on = body.on_date == null || body.on_date === "" ? undefined : ymdDate(body.on_date);
      const d = await evalData(tx, t.id, t.course_id, classId, { on });
      return { ok: true, on_date: d.on, rows: d.rows, cut: d.cut, groups: GROUPS, schools: SCHOOLS, st: d.st, weeks: d.weeks, rounds: d.rounds, subjects: d.subjects, cat_weights: d.rules.cat_weights, weights: d.rules.weights };
    },
  }),
];
