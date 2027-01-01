// 평가 대시보드(성적·주말반 열람): 학기 × 반의 평가 계산 결과. 계산 규칙은 lib/weekly_eval.ts(원장님 기록표 기준, 화면 짜임 '실전특강' 7절).
// 반 = 기준일(기본 오늘)에 그 반에 있는 학생(class_moves 로 정함, lib/class_on.ts). 학생 점수는 학기 전체 기록(반과 무관 — 6절).
// 시험 = 모의고사(점수는 모의고사 영역 assess.*, 학기 회차 = 보기 class.term_rounds — lib/class_mock.ts, examWorld). 회차 번호 = term_rounds.no(커트라인 round 와 같은 번호).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf, ymdRead } from "../../lib/scope.ts";
import { fail, numMsg } from "../../lib/util.ts";
import { type Adm, admission, type Cut, cutBySchool, recommend, SCHOOL_NAMES, SCHOOLS, schoolOf } from "../../lib/weekly_admit.ts";
import type { SciSplit } from "../../lib/class_sci.ts";
import { type Carried, evaluate, mean, rankOf, type Rec, type Review, type Row, type Session, type Subject } from "../../lib/weekly_eval.ts";
import { type EPart, type EScore, type ExamS, areasOf, badTook, examOf, examStats } from "../../lib/exam_calc.ts";
import { FULL, fullOf } from "../../lib/mock_full.ts";
import { type MockData, skipNotes, termMockData } from "../../lib/class_mock.ts";
import { keepOf, lostKid, membersOf } from "../../lib/class_on.ts";
import { type SubCell, subjectsOn, trackOf } from "../../lib/class_track.ts";
import { withDefaults } from "../../lib/week_default.ts";
import { otherHas } from "../../lib/week_has.ts";
import { kstToday as todayKST } from "../../lib/week_score.ts";
import { rules } from "./actions.ts";
import { sameSubj } from "../../lib/subject_name.ts";

/** 학기의 커트라인 표(이은 회차 번호 → 학교 번호(SCHOOLS 차례) → 값). 커트라인 = 그 회 모의고사의 커트라인 줄(assess.cutoffs, 모의고사 › 시험 설정에서 넣음 — 총괄 결정 12-19).
 *  회차 키가 있으면 그 회 모의고사에 커트라인 줄이 있다는 뜻(원본 cut[회차]). 학교와 줄은 줄 이름의 학교 글자로 잇는다(lib/weekly_admit.ts cutBySchool — 맞는 줄이 없거나 둘 이상이면 null).
 *  실전특강 class.cutlines(옛 입력)는 지우지 않되 읽지 않는다. */
export async function cutOf(tx: Tx, termId: number, given?: MockData): Promise<Cut> {
  const no = new Map((given ?? []).map((x) => [x.m.assessment_id, x.m.no])); // 고른 시험의 회차 번호(고른 범위의 리포트)
  const rows = given ? (await tx`select c.assessment_id::int as aid, c.name, c.math::float as math, c.sci::float as sci, c.total::float as total
                        from assess.cutoffs c where c.assessment_id = any(${[...no.keys()]}::bigint[]) order by c.sort, c.id`).map((c) => ({ ...c, round: no.get(c.aid as number)! }) as Record<string, unknown>)
    : await tx`select m.no::int as round, c.name, c.math::float as math, c.sci::float as sci, c.total::float as total
                        from class.term_rounds m join assess.assessments a on a.id = m.assessment_id
                        join assess.cutoffs c on c.assessment_id = a.id where m.term_id = ${termId} order by m.no, c.sort, c.id`;
  const by = new Map<number, { name: string; math: number | null; sci: number | null; total: number | null }[]>();
  for (const x of rows) by.set(x.round as number, [...(by.get(x.round as number) ?? []), { name: x.name as string, math: x.math as number | null, sci: x.sci as number | null, total: x.total as number | null }]);
  const cut: Cut = {};
  for (const [round, rs] of by) cut[round] = cutBySchool(rs);
  return cut;
}
export type XRow = Row & {
  hope1: string; hope2: string; adm: Adm[]; h1: Adm | null; rec: Adm | null;
  /** 기준일의 반 · 휴회 중 · 옮겨 온 표시(기준일 전 마지막 반 이동) */
  class_id: number; paused: boolean; moved_in: { on_date: string; from_class: number | null } | null;
  /** 휴회로 안 본 회(시험 날 휴회 중이고 점수 없음 — 셈에서는 결시처럼 뺌, ofEval). 있을 때만 싣는다(없는 학생 응답은 전과 글자까지 같게 — class_golden) */
  pause?: number[];
};
export const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;

/** 학기의 시험(= 모의고사) 자료와 회차 계산. 평가·결과·리포트·성적표·엑셀 백업·경보가 모두 이 계산 하나를 쓴다.
 *  회차 = 이 학기 평가에 들어가는 모의고사(class.term_rounds), 칸·점수 = 모의고사 영역의 과목 칸 점수(lib/class_mock.ts — 읽기만).
 *  칸 번호(key) = 학기 안 시험 칸 이름의 번호(1부터, 회차 번호·칸 차례 순으로 처음 나온 차례) — 성적표·리포트 표가 과목 대신 칸을 줄로 쓴다(partSubjects).
 *  학생의 '그 회차 반' = 시험 날(모의고사 날짜, 비면 학기 칸 날짜)의 반(반 이력). 회차 석차는 반과 무관(rank_basis 기준 인원 안에서).
 *  빼기(class.course_mock_skips) = 그 회를 그 학생 셈에서 뺌. */
/** mocks: 회차 자료를 따로 줄 때(11월 진단 — 학기에 잇지 않은 시험). 없으면 학기 회차(termMockData) */
export async function examWorld(tx: Tx, t: { id: number; course_id: number }, given?: MockData, /** 그만뒀어도 넣을 학생(만든 리포트의 명단) */ keep?: Set<string>) {
  const kept = [...(keep ?? [])];
  // 서로 기대지 않는 읽기는 한꺼번에 보낸다(같은 연결에 차례로 쌓여 결과는 같고, 왕복 기다림만 준다 — 첫 화면 속도)
  const [r, subjects, classes, enr0, mem, mocks] = await Promise.all([
    rules(tx, t.course_id, t.id),
    tx`select id::int as id, name, category, sort from class.subjects where course_id = ${t.course_id} order by sort, id` as unknown as Promise<Subject[]>,
    tx`select id::int as id, name, sort, rank_grp, cap from class.classes where course_id = ${t.course_id} order by sort, name, id`,
    tx`select e.student_id, s.name, s.name_no, e.class_id::int as class_id, k.name as class_name, e.hope1, e.hope2, e.status
                       from class.enrollments e join people.students s on s.id = e.student_id left join class.classes k on k.id = e.class_id
                       where e.course_id = ${t.course_id} order by k.sort nulls last, s.name, s.name_no`,
    membersOf(tx, t.course_id),
    given ?? termMockData(tx, t.id),
  ]);
  const cw = { m: Number(r.cat_weights?.["수학"] ?? 60), s: Number(r.cat_weights?.["과학"] ?? 40) };
  for (const sid of kept) { const m = mem.get(sid); if (m) mem.set(sid, { ...m, e: keepOf(m.e) }); }
  const enr = enr0.filter((e) => { const m = mem.get(e.student_id as string); return !!m && !lostKid(m); }); // 그만둔 날이 있는 학생도 든다 — 쓰는 곳이 그 날의 반(classOn)으로 거른다
  const track = trackOf(mem);
  // 특강 학생 = 이 과정에 수강 등록이 있는 학생(그만둔 학생 포함 — 그 회차에 수강생이었을 수 있다)
  const course = new Set(mem.keys());
  const rounds0 = mocks.map((x) => x.m);
  const parts0 = mocks.flatMap((x) => x.parts.map((p) => ({ ...p, round_id: x.m.id })));
  const scores0: (EScore & { round_id: number })[] = [];
  for (const x of mocks) {
    const d = x.m.date;
    const cls = new Map<string, number | null>();
    const clsOf = (sid: string) => { if (!cls.has(sid)) cls.set(sid, d ? track.classOn(sid, d) : null); return cls.get(sid)!; };
    for (const sc of x.scores) scores0.push({ ...sc, state: x.skip.has(sc.student_id) ? "빼기" : sc.state, class_id: clsOf(sc.student_id), round_id: x.m.id });
    const had = new Set(x.scores.map((sc) => sc.student_id));
    for (const sid of x.skip) if (!had.has(sid) && x.parts.length) scores0.push({ part_id: x.parts[0].id, student_id: sid, score: null, state: "빼기", class_id: clsOf(sid), round_id: x.m.id });
  }
  // null = 환산 비율이 잘못 저장된 회(비율 오류 — 환산 · 석차를 내지 않음)
  const convOf = new Map(mocks.map((x) => [x.m.no, x.conv])), badOf = new Map(mocks.filter((x) => x.bad.length).map((x) => [x.m.no, x.bad]));
  const ratioOf = (no: number) => { const c = convOf.get(no); return c === undefined ? { km: 1.2, ks: 2 / 3 } : c; };
  const keyOf = new Map<string, number>(), catOf = new Map<string, string>();
  for (const p of parts0) if (!keyOf.has(p.label)) { keyOf.set(p.label, keyOf.size + 1); catOf.set(p.label, p.category); }
  const partSubjects: Subject[] = [...keyOf].map(([name, id]) => ({ id, name, category: catOf.get(name)!, sort: id }));
  const keyName = (k: number) => partSubjects[k - 1]?.name ?? "";
  // 평가가 과목마다 모의 몫을 찾을 때 쓰는 이름: 글자가 같은 과목이 없으면 같은 과목으로 보는 이름(생물 = 생명과학 — lib/subject_name.ts, 점수 입력과 같은 규칙)을 그 과목 이름으로
  const evalNames = partSubjects.map((p) => subjects.some((s) => s.name === p.name) ? p.name : subjects.find((s) => s.category === p.category && sameSubj(s.name, p.name))?.name ?? p.name);
  const evalName = (k: number) => evalNames[k - 1] ?? "";
  const partsOf = (roundId: number): EPart[] => parts0.filter((p) => p.round_id === roundId).map((p) => ({ ...p, key: keyOf.get(p.label)! }));
  const hasRound = new Set(scores0.filter((x) => x.score != null).map((x) => x.round_id));
  // 이름: 수강생 + 특강 밖 응시자(응시자 전체 석차 회차)
  const names = new Map<string, { name: string; name_no: number }>(enr.map((e) => [e.student_id as string, { name: e.name as string, name_no: e.name_no as number }]));
  const outs = [...new Set(scores0.map((x) => x.student_id))].filter((id) => !names.has(id));
  if (outs.length) for (const x of await tx`select id::text as id, name, name_no from people.students where id = any(${outs}::uuid[])`) names.set(x.id as string, { name: x.name as string, name_no: x.name_no as number });
  const cache = new Map<number, ExamS>();
  const roundOf = (no: number) => rounds0.find((x) => x.no === no);
  /** 시험 no 회 전체 계산(lib/exam_calc.ts) */
  const statsOf = (no: number): ExamS => {
    const hit = cache.get(no);
    if (hit) return hit;
    const x = roundOf(no), P = x ? partsOf(x.id) : [];
    const S = examStats(P, scores0.filter((s) => s.round_id === x?.id), ratioOf(no), x?.rank_basis === "all" ? null : course);
    cache.set(no, S);
    return S;
  };
  /** 환산 만점이 200 이 아닌 회에만 싣는 칸(화면 알림 · 종이의 만점) */
  const fullAt = (x: { id: number; no: number }): { full?: number } => {
    const sum = (cat: string) => partsOf(x.id).filter((p) => p.category === cat).reduce((a, p) => a + p.max, 0), full = fullOf(sum("수학"), sum("과학"), ratioOf(x.no));
    return full === FULL ? {} : { full };
  };
  const rounds = rounds0.map((x) => ({ round: x.no, id: x.id, name: x.title, date: x.date ?? "", label: x.date ? md(x.date) : "",
    rank_basis: x.rank_basis, ver: x.ver, has: hasRound.has(x.id), assessment_id: x.assessment_id, mock_date: x.mock_date, on_date: x.on_date,
    school_year: x.school_year, mock_round: x.round, ...(badOf.has(x.no) ? { bad: badOf.get(x.no)! } : {}), ...fullAt(x) }));
  /** 평가 계산(evaluate)용 그 회 학생 값. 안 봤는데 시험 날 휴회 중이면 '빼기'(6절 — 휴회 기간 빈 칸은 0점으로 세지 않음) */
  const ofEval = (no: number, sid: string) => {
    const o = examOf(statsOf(no), sid, evalName);
    if (o == null) { const x = roundOf(no); if (x?.date && track.pausedOn(sid, x.date)) return "skip" as const; }
    return o;
  };
  /** 그 회 과목 칸 100점(환산이 없는 회도 — 수학을 아무도 넣기 전인 회의 과학 점수가 그 과목에 들게, 항목 186) */
  const areasEval = (no: number, sid: string) => areasOf(statsOf(no), sid, evalName);
  /** 그 회 환산 만점(수학 · 과학) — 모의고사 만점 × 환산 비율 */
  const convMax = (no: number) => { const S = statsOf(no), c = ratioOf(no); return { m: c && (S.mx ?? 0) * c.km, s: c && (S.sx ?? 0) * c.ks }; };
  // 과학 반으로 세는 과목(0060): 과학 반을 따로 둔 학생이 있을 때만 — 없으면 빈 묶음이라 모든 셈이 전과 같다
  const sciIds = new Set(track.split ? subjects.filter((s) => s.category === "과학").map((s) => s.id) : []);
  return { sciIds, rules: r, cw, subjects, classes, enr, track, rounds, parts: parts0, scores: scores0, partsOf, partSubjects, keyName, evalNames, names, course, statsOf, ofEval, areasEval, convMax,
    max: (no: number) => statsOf(no).max, courseId: t.course_id }; // courseId: classes 를 읽은 과정(evalData 가 반 확인에 씀)
}
export type World = Awaited<ReturnType<typeof examWorld>>;

/** 한 학기의 수업 · 기록 · 복습 테스트 · 수업 칸 · 옮겨 온 횟수. 고른 범위의 리포트는 학기마다 이것을 읽어 잇는다(weekly/report_range.ts) */
export async function termRows(tx: Tx, termId: number) {
  const [sessions, records, reviews, cells, carried] = await Promise.all([tx`select id::int as id, on_date::text as on_date, start_t, week_label from class.sessions where term_id = ${termId} and kind = 'class' order by on_date, start_t, id` as unknown as Promise<Session[]>, // sessionsOf 와 같은 순서
    // 기록은 학기 전체(수천 줄)라 줄을 배열로 받아 직접 객체로 만든다(드라이버가 줄마다 객체를 만드는 것보다 빠름 — 첫 화면 속도, 값은 같음)
    tx`select r.session_id::int, r.class_id::int, r.student_id, c.subject_id::int, c.session_id is not null,
                                  r.att, r.book, r.beh, r.nt, r.hw, r.act_g, r.act, r.test::float
                           from class.records r join class.sessions s on s.id = r.session_id
                           left join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id where s.term_id = ${termId}
                           order by s.on_date, s.start_t, r.session_id, r.class_id, r.student_id`.values().then((rows) => rows.map((x) => ({
      session_id: x[0] as number, class_id: x[1] as number, student_id: x[2] as string, subject_id: x[3] as number | null, hc: x[4] as boolean,
      att: x[5] as string | null, book: x[6] as boolean | null, beh: x[7] as number | null, nt: x[8] as number | null, hw: x[9] as string | null, act_g: x[10] as string | null,
      act: x[11] as number | null, test: x[12] as number | null,
    }))),
    tx`select v.student_id, v.subject_id::int as subject_id, v.no::int as no, v.score::float as score, v.state, v.class_id::int as class_id,
                                  s.on_date::text as on_date, (v.updated_at at time zone 'Asia/Seoul')::date::text as upd
                           from class.review_scores v left join class.sessions s on s.id = v.session_id where v.term_id = ${termId}
                           order by v.student_id, v.subject_id, v.no`,
    tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, s.on_date::text as on_date
                         from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${termId} and s.kind = 'class'
                         order by c.session_id, c.class_id, c.subject_id, c.staff_id`, // 늘 같은 순서(경보 줄 순서가 흔들리지 않게)
    tx`select student_id::text as student_id, subject_id::int as subject_id, abs::int as abs, late::int as late, book::int as book, beh::int as beh
                         from class.carried_counts where term_id = ${termId} order by student_id, subject_id` as unknown as Promise<Carried[]>]);
  return { sessions, records, reviews, cells, carried };
}

/** 학기 기록에 과제 기본값을 채운 것(lib/week_default.ts — 빈 과제 B · 결석 D). 셈에 드는 기록은 모두 이것을 거친다 */
export const defaulted = (rows: Awaited<ReturnType<typeof termRows>>, world: World) =>
  withDefaults(rows.records, rows.cells as unknown as { session_id: number; class_id: number; subject_id: number | null; on_date: string }[], [...world.course], world.track, world.sciIds, otherHas(world.rules.test_mode, rows.reviews as unknown as { student_id: string }[], rows.carried));

/** 한 학기의 평가 바탕 자료를 한 번에 읽어 둔 것. 평가(evalData)·결과·집중관리·경보·첫 화면이 같은 자료로 센다(반마다 다시 읽지 않게). */
export async function termPre(tx: Tx, t: { id: number; course_id: number }, given?: MockData, keep?: Set<string>) {
  const [world, rows, cut] = await Promise.all([examWorld(tx, t, given, keep), termRows(tx, t.id), cutOf(tx, t.id, given)]);
  return { r: world.rules, subjects: world.subjects, students: world.enr, cut, world, ...rows, records: defaulted(rows, world) } as { r: World["rules"]; subjects: Subject[]; students: World["enr"]; cut: Cut; world: World;
    /** 고른 범위의 자료(weekly/report_range.ts): 넣은 시험을 날짜로 다시 거르지 않는다 */ picked?: boolean } & Awaited<ReturnType<typeof termRows>>;
}
export type TermPre = Awaited<ReturnType<typeof termPre>>;

/** 본 모의고사가 한 회도 없음(점수도 없고 시험 날이 지난 회도 없음) — 모의고사 몫을 빼고 셈(원장님 12-31). 고른 범위의 리포트는 거기 넣은 모의고사만 본다. 화면 evaltext.ts anyMock 과 같은 규칙 */
export const noMock = (rounds: World["rounds"]): boolean => !rounds.some((x) => x.has || (x.date && x.date <= todayKST()));

/** 학생 몇 명의 평가(학기 전체 기록 — 반과 무관, 6절). upto: 이 날짜까지의 기록·시험만. 반 평가(evalData)·주간 기록 항목별 학기 점수(week.ts)가 같이 쓴다. */
export function evalOf(P: TermPre, students: readonly Record<string, unknown>[], upto = "9999-12-31") {
  const W = P.world, tr = W.track;
  const sessions = P.sessions.filter((s) => s.on_date <= upto), sIds = new Set(sessions.map((s) => s.id));
  const idSet = new Set(students.map((s) => s.student_id as string));
  const records = P.records.filter((x) => x.hc && idSet.has(x.student_id as string) && sIds.has(x.session_id as number));
  const reviews = P.reviews.filter((x) => idSet.has(x.student_id as string) && (x.on_date == null || x.on_date <= upto));
  const cells = (P.cells as unknown as SubCell[]).filter((c) => c.on_date <= upto).sort((a, b) => a.on_date.localeCompare(b.on_date)), today = todayKST();
  const subjectsOf = (sid: string) => subjectsOn(tr, sid, cells, upto, today, W.sciIds.size ? (id) => W.sciIds.has(id) : undefined);
  const r = W.rules;
  return evaluate({
    rules: { weights: r.weights, hw_scale: r.hw_scale, note_penalty: Number(r.note_penalty), cat_weights: r.cat_weights ?? { 수학: 60, 과학: 40 },
      mock_mode: r.mock_mode, act_mode: r.act_mode, test_mode: r.test_mode, points: r.points },
    subjects: W.subjects, sessions,
    students: students as unknown as { student_id: string; name: string; name_no: number }[],
    records: records as unknown as Rec[], reviews: reviews as unknown as Review[],
    carried: P.carried, // 날짜가 없으므로 upto 와 상관없이 그 학기 전체에 더한다
    exam: { none: noMock(W.rounds), rounds: W.rounds.filter((x) => P.picked || x.date <= upto).map((x) => x.round), of: W.ofEval, areasOf: W.areasEval, badOf: (no, sid) => badTook(W.statsOf(no), sid) },
    subjectsOf,
  });
}

/** 과학 과목의 반 자료(0060 — 과학 반을 따로 둔 학생이 있을 때만 부른다): 그 날의 과학 반마다 평가가 있는 학생. 수학 반이 다른 학생도 과학 반이 같으면 함께 든다.
 *  학생 차례는 반 → 이름(집중관리 가벼운 길 focusLight 와 같음). 반마다 부르므로 한 번 센 것을 기억한다 */
type SciOut = { by: Map<number, Row[]>; of: Map<string, number> };
const sciMemo = new WeakMap<TermPre, Map<string, SciOut>>();
function sciClasses(P: TermPre, on: string, upto: string): SciOut {
  const M = sciMemo.get(P) ?? new Map<string, SciOut>(), key = `${on}|${upto}`, hit = M.get(key);
  sciMemo.set(P, M);
  if (hit) return hit;
  const W = P.world, at = new Map(W.classes.map((k, i) => [k.id as number, i])), home = (s: Record<string, unknown>) => at.get(W.track.classOn(s.student_id as string, on)!) ?? -1;
  const of = new Map<string, number>(), by = new Map<number, Row[]>();
  const all = W.enr.filter((e) => home(e) >= 0).sort((a, b) => home(a) - home(b) || String(a.name).localeCompare(String(b.name), "ko") || Number(a.name_no) - Number(b.name_no));
  for (const e of all) { const k = W.track.sciOn(e.student_id as string, on); if (k != null) of.set(e.student_id as string, k); }
  for (const r of evalOf(P, all, upto).list) { const k = of.get(r.student_id); if (k != null) by.set(k, [...(by.get(k) ?? []), r]); }
  const out = { by, of };
  M.set(key, out);
  return out;
}

/** 반 하나의 평가. upto: 이 날짜까지의 기록·시험만(집중관리·리포트 n차 기준), 없으면 전체.
 *  on: 기준일(반 명단 = 그 날 그 반 학생, 6절). 없으면 upto 가 오늘 전이면 upto, 아니면 오늘.
 *  pre: 같은 학기의 termPre 를 이미 읽었으면 넘긴다(반마다 다시 읽지 않게 — 결과는 같음). */
export async function evalData(tx: Tx, termId: number, courseId: number, classId: number, o: { upto?: string; on?: string; pre?: TermPre } = {}) {
  // 반이 이 과정의 것인지: 같은 과정으로 읽은 pre 가 있으면 그 반 목록(과정의 모든 반 — 숨긴 반 포함, examWorld)에서 본다(반마다 질의 1번을 줄임 — 같은 거래 · 같은 조건).
  //   pre 가 없거나 다른 과정으로 읽은 것이면 예전처럼 DB 에 묻는다
  const ok = o.pre && o.pre.world.courseId === courseId ? o.pre.world.classes.some((c) => Number(c.id) === classId)
    : (await tx`select id from class.classes where id = ${classId} and course_id = ${courseId}`).length > 0;
  if (!ok) fail("이 과정의 반이 아닙니다.");
  const P = o.pre ?? await termPre(tx, { id: termId, course_id: courseId });
  const W = P.world, tr = W.track, today = todayKST();
  const upto = o.upto ?? "9999-12-31";
  const on = o.on ?? (o.upto && o.upto < today ? o.upto : today);
  const students = W.enr.filter((e) => tr.classOn(e.student_id as string, on) === classId)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "ko") || Number(a.name_no) - Number(b.name_no));
  const r = W.rules;
  const out = evalOf(P, students, upto);
  const hopes = new Map(students.map((s) => [s.student_id as string, { hope1: String(s.hope1 ?? ""), hope2: String(s.hope2 ?? "") }]));
  // 커트라인·1지망 판단: 학생마다 모의 종합 최근 3회(커트라인이 있는 회차)와 학교별 안전선 비교
  for (const row of out.rows) {
    const x = row as unknown as XRow;
    Object.assign(x, hopes.get(row.student_id) ?? { hope1: "", hope2: "" }, { adm: admission(row.trend, P.cut, SCHOOL_NAMES) });
    const g = schoolOf(x.hope1);
    x.h1 = g != null ? x.adm[g] : null; x.rec = recommend(x.adm); // 1지망 판단(원본 r.h1)·우리 판단(원본 recommend)
    x.class_id = classId; x.paused = tr.pausedOn(row.student_id, on); x.moved_in = tr.movedIn(row.student_id, on);
    const pz = W.rounds.filter((m) => m.has && m.date && (P.picked || m.date <= upto) && !row.trend.some((t) => t.round === m.round) && tr.pausedOn(row.student_id, m.date)).map((m) => m.round);
    if (pz.length) x.pause = pz;
  }
  // 모의 몫이 과목마다일 때, 이은 모의고사에 같은 이름의 과목 칸이 없는 과목(그 과목은 모의 몫 없이 셈 — 화면이 알린다)
  const named = new Set(W.evalNames);
  const mockMiss = r.mock_mode === "subject" && named.size ? out.subjects.filter((s) => !named.has(s.name) && out.rows.some((x) => x.comp[s.id])).map((s) => s.name) : [];
  // 과목마다의 반(0060): 과학 과목은 이 반을 과학 반으로 둔 학생끼리. 과목 반 평균(st.sub)도 그 학생들로 — 과학 반을 따로 둔 학생이 없으면 전과 같다
  const far = W.sciIds.size ? sciClasses(P, on, upto) : null, listIn = (k: number, sub: number): Row[] => far!.by.get(k)?.filter((x) => x.sub[sub] != null) ?? [];
  const subsAt = (k: number): typeof out.st.sub => ({ ...out.st.sub, ...Object.fromEntries([...W.sciIds].map((id) => [id, mean(listIn(k, id).map((x) => x.sub[id]))])) });
  const st = far ? { ...out.st, sub: subsAt(classId) } : out.st;
  // 과학 반이 다른 학생이 견줄 과목 반 평균(subs) · 이 반의 과학 과목마다 듣는 학생(lists) · 글에 함께 적을 과학 반(marks). lib/class_sci.ts subListOf · stOf · sciMarkOf 로 읽는다
  const other = far ? out.rows.filter((x) => (far.of.get(x.student_id) ?? classId) !== classId) : [];
  const split: SciSplit | null = far ? { subs: new Map(other.map((x) => [x.student_id, subsAt(far.of.get(x.student_id)!)])), lists: new Map([...W.sciIds].map((id) => [id, listIn(classId, id)])),
    marks: new Map(other.map((x) => [x.student_id, tr.sciMark(x.student_id, on)])) } : null;
  return { ...out, st, mockMiss, rules: r, ...(split ? { split } : {}),
    cut: P.cut, on, upto: o.upto ?? null, rows: out.rows as XRow[], list: out.list as XRow[], rounds: W.rounds.map((x) => ({ round: x.round, id: x.id, name: x.name, date: x.date, has: x.has, ...(x.bad ? { bad: x.bad } : {}), ...(x.full ? { full: x.full } : {}) })) };
}
export type EvalD = Awaited<ReturnType<typeof evalData>>;

/** 합친 석차(결과 '합친 석차' 보기, 기록표의 합친 석차 시트): 묶음(classes.rank_grp 가 같은 반들, 비면 그 반 혼자)의 학생을 한 줄에 모아
 *  최종·과목마다 같은 점수 같은 석차(1,1,3). */
export async function groupRank(tx: Tx, t: { id: number; course_id: number }, grp: { rank_grp?: string; class_id?: number }, on: string | undefined, pre?: TermPre) {
  const P = pre ?? await termPre(tx, t);
  const cls = grp.rank_grp ? P.world.classes.filter((k) => k.rank_grp === grp.rank_grp) : P.world.classes.filter((k) => k.id === grp.class_id);
  if (!cls.length) fail("같이 석차 낼 반을 고르세요.");
  const ds: EvalD[] = [];
  for (const k of cls) ds.push(await evalData(tx, t.id, t.course_id, k.id as number, { on, pre: P }));
  const list = ds.flatMap((d) => d.list);
  const finals = list.map((r) => r.final!);
  const subIds = P.world.subjects.map((s) => s.id);
  const subVals = new Map(subIds.map((id) => [id, list.filter((r) => r.sub[id] != null).map((r) => r.sub[id])]));
  // 과학 과목의 석차는 그 학생의 과학 반(묶음이면 과학 반이 든 묶음)끼리(0060 — 과학 반을 따로 둔 학생이 있을 때만)
  const W = P.world, day = ds[0]?.on ?? on ?? todayKST(), far = W.sciIds.size ? sciClasses(P, day, "9999-12-31") : null, pool = new Map<string, number[]>();
  const grpOf = (k: number) => (grp.rank_grp ? String(W.classes.find((c) => c.id === k)?.rank_grp || `c:${k}`) : `c:${k}`);
  const valsOf = (sid: string, id: number): number[] => {
    const k = W.sciIds.has(id) ? far!.of.get(sid) : undefined;
    if (k == null) return subVals.get(id)!;
    const key = `${grpOf(k)}|${id}`;
    if (!pool.has(key)) pool.set(key, [...far!.by].filter(([c]) => grpOf(c) === grpOf(k)).flatMap(([, L]) => L.filter((r) => r.sub[id] != null).map((r) => r.sub[id])));
    return pool.get(key)!;
  };
  const rows = list.map((r) => ({
    row: r, rank: rankOf(finals, r.final!),
    sub: Object.fromEntries(subIds.filter((id) => r.sub[id] != null).map((id) => [id, { total: r.sub[id], rank: rankOf(valsOf(r.student_id, id), r.sub[id]) }])) as Record<number, { total: number; rank: number }>,
  })).sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name, "ko"));
  return { on: ds[0]?.on ?? on ?? todayKST(), classes: cls.map((k) => k.id as number), rows, subjects: ds[0]?.subjects ?? [] };
}

/** 반 명단 '전체'(원장님 12-31): 과정의 보이는 반마다 evalData 를 그대로 돌려 한 줄로 잇는다. rank = 모두 가운데 석차, crank = 반 석차(반 하나를 볼 때와 같은 값), st = 모두의 평균, class_st = 반마다의 평균(학생 상세의 '반 평균') */
export async function evalAll(tx: Tx, t: { id: number; course_id: number }, on?: string) {
  const [P, vis] = await Promise.all([termPre(tx, t), tx`select id::int as id from class.classes where course_id = ${t.course_id} and active order by sort, id`]);
  if (!vis.length) fail("이 과정에 보이는 반이 없습니다.");
  const ds: { id: number; d: EvalD }[] = [];
  for (const k of vis) ds.push({ id: k.id as number, d: await evalData(tx, t.id, t.course_id, k.id as number, { on, pre: P }) });
  const rows0 = ds.flatMap((x) => x.d.rows), ids = new Set(rows0.map((r) => r.student_id));
  const all = evalOf(P, P.world.enr.filter((e) => ids.has(e.student_id as string))), rank = new Map(all.rows.map((r) => [r.student_id, r.rank]));
  return { ...ds[0].d, rows: rows0.map((r) => ({ ...r, crank: r.rank, rank: rank.get(r.student_id) ?? 0 })), st: all.st, subjects: all.subjects, mockMiss: [...new Set(ds.flatMap((x) => x.d.mockMiss))],
    class_st: Object.fromEntries(ds.map((x) => [x.id, x.d.st])) as Record<number, EvalD["st"]> };
}

export default [
  defineAction({
    name: "evalClass", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const on = body.on_date == null || body.on_date === "" ? undefined : ymdRead(body.on_date);
      const all = body.class_id === "all" ? await evalAll(tx, t, on) : null; // 반 명단 '전체'
      const d = all ?? await evalData(tx, t.id, t.course_id, numMsg(body.class_id, "반을 골라 주세요."), { on }); // 반 번호 없이 부르면 DB 오류(500) 대신 쉬운 말(400)
      // skips = 이 반 학생들의 모의고사 빼기와 까닭(학생 상세의 회차 표 — 뺀 회는 흐리게 · 까닭 한 줄). mock_mode = 학생 상세 머리글 안내를 셈 방식에 맞춤
      const skips = await skipNotes(tx, ws, t.id, d.rows.map((r) => r.student_id));
      return { ok: true, on_date: d.on, rows: d.rows, cut: d.cut, groups: SCHOOL_NAMES, schools: SCHOOLS, st: d.st, weeks: d.weeks, rounds: d.rounds, subjects: d.subjects, cat_weights: d.rules.cat_weights, weights: d.rules.weights,
        mock_mode: d.rules.mock_mode, act_mode: d.rules.act_mode, test_mode: d.rules.test_mode, points: d.rules.points, mock_miss: d.mockMiss, skips, ...(all ? { class_st: all.class_st } : {}) }; // 셈 방식 셋 = 항목 이름 · 계산식 글을 맞춤
    },
  }),
];
