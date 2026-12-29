// 실전특강의 시험 = 모의고사(원장님 확정 2026-12-19). 점수는 성적 › 모의고사 한 곳에서만 넣는다 — 여기에는 점수 넣기가 없다.
// 여기서 하는 일: 이 학기에 반영하는 모의고사 회차 잇기(class.term_mocks, 관리 권한) · 빼기 표시(class.mock_skips, 입력 권한) · 회차 목록 · 회차 표 · 결과 보기(열람).
// 계산은 lib/exam_calc.ts(회차) · lib/weekly_eval.ts(평가), 읽기는 dashboard.ts examWorld·evalData 한 곳(모의고사 점수는 lib/class_mock.ts 로 읽기만).
// 같이 쓰기: 회차 고치기·지우기는 회차 줄을 for update 로, 빼기 저장은 for share 로 잠근다(지우기와 빼기 저장이 겹쳐도 차례로).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { sameVer, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, str, uuidIn, strIn } from "../../lib/util.ts";
import { pctOf } from "../../lib/weekly_report.ts";
import { EV } from "../../lib/class_words.ts";
import { evalData, examWorld, groupRank, termPre, type World } from "./dashboard.ts";
import { alertsCalc, focusTop } from "./focus.ts";
import { isOpen } from "../../lib/weekly_alerts.ts";
import { SKIP_ACTION, SKIP_WHY_MAX } from "../../lib/class_mock.ts";
import { courseYear, yearMocks } from "../../lib/class_year.ts";

const BASIS = ["course", "all"];

/** 회차 목록(A7 rounds): 이은 모의고사·칸·본 학생 수·입력 전 수·환산 평균 */
function roundList(W: World) {
  return W.rounds.map((x) => {
    const S = W.statsOf(x.round);
    const taken = Object.values(S.by).filter((o) => o.conv != null).length;
    const waiting = x.date ? W.enr.filter((e) => !S.by[e.student_id as string] && !W.track.pausedOn(e.student_id as string, x.date) && W.track.classOn(e.student_id as string, x.date) != null).length : 0;
    return {
      id: x.id, no: x.round, name: x.name, on_date: x.date, rank_basis: x.rank_basis, ver: x.ver, has: x.has,
      assessment_id: x.assessment_id, school_year: x.school_year, mock_round: x.mock_round, mock_date: x.mock_date, own_date: x.on_date,
      parts: W.partsOf(x.id).map((p) => ({ id: p.id, label: p.label, category: p.category, max_score: p.max })),
      taken, waiting, skipped: S.skip.size, avg_conv: S.conv.avg,
    };
  });
}

/** 한 회차 표(A7 sheet, 읽기만): 줄 = 그 날 수강생(휴회 포함) + 점수가 있는 다른 학생(옛 수강생·특강 밖 응시자). 반 = 그 날의 반 */
function sheetOf(W: World, no: number, classId: number | null) {
  const R = W.rounds.find((x) => x.round === no);
  if (!R) return null;
  const S = W.statsOf(no), parts = W.partsOf(R.id);
  const pids = new Set(parts.map((p) => p.id));
  const marks = new Map<string, Map<number, { score: number | null; state: string }>>();
  for (const x of W.scores) if (pids.has(x.part_id)) {
    const m = marks.get(x.student_id) ?? new Map();
    marks.set(x.student_id, m);
    m.set(x.part_id, { score: x.score, state: x.state });
  }
  const ids = new Set<string>([...(R.date ? W.enr.filter((e) => W.track.classOn(e.student_id as string, R.date) != null).map((e) => e.student_id as string) : []), ...marks.keys()]);
  const rows = [...ids].map((sid) => {
    const m = marks.get(sid), o = S.by[sid], nm = W.names.get(sid);
    const cls = S.cls[sid] ?? (R.date ? W.track.classOn(sid, R.date) : null);
    const st = m ? [...m.values()] : [];
    const state = st.some((x) => x.state === "빼기") ? "빼기" : st.some((x) => x.score != null) ? "응시" : "미응시";
    const ranked = S.ranked.has(sid) && o?.conv != null;
    return {
      student: { student_id: sid, name: nm?.name ?? "", name_no: nm?.name_no ?? 0 }, class_id: cls, out: !W.course.has(sid), paused: R.date ? W.track.pausedOn(sid, R.date) : false,
      scores: Object.fromEntries(parts.map((p) => [p.id, m?.get(p.id)?.score ?? null])), state,
      math_sum: o?.ms ?? null, sci_sum: o?.ss ?? null, conv: o?.conv ?? null,
      rank: ranked ? S.rank(o!.conv!) : null, top_pct: ranked ? pctOf(S.conv.vals, o!.conv!) : null,
    };
  }).filter((r) => classId == null || r.class_id === classId)
    .sort((a, b) => (b.conv ?? -1) - (a.conv ?? -1) || a.student.name.localeCompare(b.student.name, "ko"));
  return { round_no: no, round_id: R.id, on_date: R.date, rank_basis: R.rank_basis, cnt: S.cnt, avg_conv: S.conv.avg, rows };
}

/** 회차 줄을 잠그고 읽는다(빼기 저장 = for share, 고치기·지우기 = for update) */
async function lockRound(tx: Tx, termId: number, id: number, mode: "share" | "update") {
  const [r] = mode === "update"
    ? await tx`select id::int as id, no::int as no, assessment_id::int as assessment_id, ver::int as ver from class.term_mocks where id = ${id} and term_id = ${termId} for update`
    : await tx`select id::int as id, no::int as no, assessment_id::int as assessment_id, ver::int as ver from class.term_mocks where id = ${id} and term_id = ${termId} for share`;
  if (!r) fail(`이 학기의 ${EV} 회차가 아닙니다. 화면을 다시 불러오세요.`, 404, "not_found");
  return r as { id: number; no: number; assessment_id: number; ver: number };
}

/** 이을 수 있는 모의고사(이 작업공간 · 지우지 않은 것, 최근 학년도·회차부터) */
async function mockOptions(tx: Tx, ws: string) {
  return await tx`select a.id::int as id, a.school_year::int as school_year, a.round::int as round, a.title, a.date::text as date,
                         (select count(*)::int from assess.attempts t where t.assessment_id = a.id and t.kind = 'mock' and t.student_id is not null) as takers
                  from assess.assessments a where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
                  order by a.school_year desc, a.round desc, a.id desc limit 60`;
}

export default [
  /** 시험 회차 목록(A7 rounds) + 평가에 넣을 수 있는 모의고사 + 새 회차 기본 번호 + 과정의 학년도(year) · 그 학년도 모의고사 전부(year_mocks — 실전특강 › 모의고사 점수 목록, 학기와 상관없음) */
  defineAction({
    name: "evalRounds", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const W = await examWorld(tx, t);
      // cuts · skips = 풀기(termMockDelete)를 누르면 함께 지워지는 이 회의 커트라인 칸 · 빼기 표시 수(확인 창에 씀 — 지우기 훑기 12-23)
      const cs = await tx`select m.id::int as id, (select count(*)::int from class.cutlines c where c.term_id = m.term_id and c.round = m.no) as cuts,
          (select count(*)::int from class.mock_skips k where k.mock_id = m.id) as skips from class.term_mocks m where m.term_id = ${t.id}`;
      const bound = new Map(cs.map((x) => [x.id as number, x]));
      const rounds = roundList(W).map((r) => ({ ...r, cuts: Number(bound.get(r.id as number)?.cuts ?? 0), skips: Number(bound.get(r.id as number)?.skips ?? 0) }));
      const year = await courseYear(tx, t.course_id);
      return { ok: true, rounds, mocks: await mockOptions(tx, ws), next: { no: (rounds.at(-1)?.no ?? 0) + 1 }, year, year_mocks: await yearMocks(tx, ws, year, rounds) };
    },
  }),

  /** 한 회차 표(A7 sheet, 읽기만). round_no 없으면 점수가 있는 마지막 회차(없으면 첫 회차). class_id 로 거름 */
  defineAction({
    name: "evalScores", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const W = await examWorld(tx, t);
      const want = numOpt(body.round_no, "회차"), cls = numOpt(body.class_id, "반");
      const no = (want != null ? W.rounds.find((x) => x.round === want) : null)?.round ?? W.rounds.filter((x) => x.has).at(-1)?.round ?? W.rounds[0]?.round ?? null;
      return { ok: true, rounds: roundList(W), sheet: no != null ? sheetOf(W, no, cls) : null, classes: W.classes.map((k) => ({ id: k.id, name: k.name })) };
    },
  }),

  /** 이 학기에 반영하는 모의고사 회차 잇기·고치기(관리 권한). 보냄 { term_id, id?(고치기), ver?(고치기), no?, assessment_id, on_date?, rank_basis?, review_on? }.
   *  on_date: 모의고사 날짜가 비었을 때 쓰는 날짜(시험 날의 반을 찾는 데 씀) — 모의고사 날짜도 이 칸도 비면 거절.
   *  review_on: 손으로 정한 해설 날(0045). 보내지 않으면 지금 값 그대로, 빈 값이면 지움(다음 수업 날로 보임). 모의고사 날보다 앞이면 거절. 다른 모의고사로 바꾸면 지움.
   *  번호를 바꾸면 그 번호의 커트라인도 같이 옮긴다(새 번호에 커트라인이 있으면 거절). 점수는 모의고사 영역에 그대로 있다. */
  defineAction({
    name: "termMockSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const id = numOpt(body.id, "회차");
      const aid = numIn(body.assessment_id, "모의고사");
      const on = body.on_date == null || body.on_date === "" ? null : ymdDate(body.on_date);
      const review = body.review_on == null || body.review_on === "" ? null : ymdDate(body.review_on);
      const basis = body.rank_basis == null || body.rank_basis === "" ? "course" : str(body.rank_basis, 10);
      if (!BASIS.includes(basis)) fail("석차 기준이 올바르지 않습니다.");
      const [a] = await tx`select id, date::text as date from assess.assessments where id = ${aid} and workspace_id = ${ws} and kind = 'mock' and status = 'active' for share`;
      if (!a) fail("없는 모의고사입니다.", 404, "not_found");
      if (a.date == null && on == null) fail("이 모의고사에는 날짜가 없습니다. 시험 날짜를 넣으세요(시험 날의 반을 찾는 데 씁니다).");
      const day = (a.date ?? on) as string;
      if (review != null && review < day) fail(`해설 날은 모의고사 날(${day})보다 앞일 수 없습니다.`);
      // 같은 학기 회차 번호 정하기는 차례로(다음 번호 두 개가 같은 번호를 받지 않게)
      await tx`select pg_advisory_xact_lock(hashtext(${`term-mock|${t.id}`}))`;
      const dup = await tx`select id::int as id from class.term_mocks where term_id = ${t.id} and assessment_id = ${aid}`;
      if (dup.length && dup[0].id !== id) fail("이미 이 학기 평가에 넣은 모의고사입니다.");
      if (id == null) {
        const [mx] = await tx`select coalesce(max(no), 0)::int as n from class.term_mocks where term_id = ${t.id}`;
        const no = body.no == null || body.no === "" ? (mx.n as number) + 1 : numIn(body.no, "회차 번호");
        if (no < 1 || no > 99) fail("회차 번호는 1~99 입니다.");
        if ((await tx`select 1 from class.term_mocks where term_id = ${t.id} and no = ${no}`).length) fail(`${no}회가 이미 있습니다.`);
        const [r] = await tx`insert into class.term_mocks (term_id, no, assessment_id, on_date, rank_basis, review_on, updated_by)
                             values (${t.id}, ${no}, ${aid}, ${on}, ${basis}, ${review}, ${me.email}) returning id::int as id, ver::int as ver`;
        await log(tx, me.email, `${EV} 회차 잇기`, { term: t.id, no, assessment: aid }, ws, "scores_weekly");
        return { ok: true, id: r.id, no, ver: r.ver };
      }
      const cur = await lockRound(tx, t.id, id, "update");
      sameVer(cur.ver, body.ver);
      const no = body.no == null || body.no === "" ? cur.no : numIn(body.no, "회차 번호");
      if (no < 1 || no > 99) fail("회차 번호는 1~99 입니다.");
      if (no !== cur.no) {
        if ((await tx`select 1 from class.term_mocks where term_id = ${t.id} and no = ${no}`).length) fail(`${no}회가 이미 있습니다.`);
        if ((await tx`select 1 from class.cutlines where term_id = ${t.id} and round = ${no}`).length) fail(`${no}회에 커트라인이 남아 있습니다. 커트라인을 먼저 비우세요.`);
        await tx`update class.cutlines set round = ${no} where term_id = ${t.id} and round = ${cur.no}`;
      }
      // 다른 모의고사로 바꾸면 그 회의 빼기 표시는 앞 시험 것이라 지운다
      if (aid !== cur.assessment_id) await tx`delete from class.mock_skips where mock_id = ${id}`;
      const [was] = await tx`select review_on::text as v from class.term_mocks where id = ${id}`;
      const rv = body.review_on !== undefined ? review : aid !== cur.assessment_id ? null : was.v as string | null;
      const [r] = await tx`update class.term_mocks set no = ${no}, assessment_id = ${aid}, on_date = ${on}, rank_basis = ${basis}, review_on = ${rv}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where id = ${id} returning ver::int as ver`;
      await log(tx, me.email, `${EV} 회차 고치기`, { term: t.id, id, no, was: cur.no, assessment: aid, ...(rv !== was.v ? { review_on: rv, review_was: was.v } : {}) }, ws, "scores_weekly");
      return { ok: true, id, no, ver: r.ver };
    },
  }),

  /** 이은 회차 풀기(관리 권한). 모의고사 점수는 그대로(모의고사 영역). 그 회차의 커트라인 · 빼기 표시도 지운다. */
  defineAction({
    name: "termMockDelete", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const cur = await lockRound(tx, t.id, numIn(body.id, "회차"), "update");
      sameVer(cur.ver, body.ver);
      // 함께 지워지는 커트라인 값 · 빼기 표시는 변경 기록에 그대로 남긴다(되살릴 근거 — 지우기 훑기 12-23. 전에는 값이 남지 않았다)
      const cuts = await tx`delete from class.cutlines where term_id = ${t.id} and round = ${cur.no} returning *`;
      const skips = await tx`select student_id from class.mock_skips where mock_id = ${cur.id}`;
      await tx`delete from class.term_mocks where id = ${cur.id}`;
      await log(tx, me.email, `${EV} 회차 풀기`, { term: t.id, id: cur.id, no: cur.no, assessment_id: cur.assessment_id, cutlines: cuts.map((c) => ({ round: c.round, grp: c.grp, value: c.value })), skips: skips.map((x) => x.student_id) }, ws, "scores_weekly");
      return { ok: true };
    },
  }),

  /** 빼기(그 회를 그 학생 셈에서 뺌) 켜기·끄기(입력 권한): { term_id, mock_id, student_id, skip: true|false, reason?(한 줄 · 비워도 됨) }. 이 과정 수강생만.
   *  까닭은 칸이 따로 없어(migration 없이 — 총괄 결정 12-22) 변경 기록(core.audit_log) detail 에 학생 · 회차 id 와 같이 남긴다.
   *  평가(evalClass skips)와 [바뀐 내역](classLog)이 그 학생 · 회차의 마지막 빼기 기록에서 읽는다. */
  defineAction({
    name: "mockSkipSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const R = await lockRound(tx, t.id, numIn(body.mock_id, "회차"), "share");
      const sid = uuidIn(body.student_id, "학생");
      if (typeof body.skip !== "boolean") fail("빼기는 켬·끔(true·false)입니다.");
      if (!(await tx`select 1 from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`).length) fail("이 과정의 학생이 아닙니다.");
      if (body.skip) await tx`insert into class.mock_skips (mock_id, student_id, updated_by) values (${R.id}, ${sid}, ${me.email}) on conflict do nothing`;
      else await tx`delete from class.mock_skips where mock_id = ${R.id} and student_id = ${sid}`;
      const reason = body.skip ? strIn(body.reason, SKIP_WHY_MAX, "까닭은") : "";
      await log(tx, me.email, SKIP_ACTION, { term: t.id, round: R.no, mock_id: R.id, student_id: sid, skip: body.skip, reason }, ws, "scores_weekly");
      return { ok: true, skip: body.skip };
    },
  }),

  /** 결과(A8): view = class(반) · group(합친 석차) · mock(모의 환산석차). on_date = 기준일(기본 오늘 — 반 명단·반 석차를 그 날의 반으로) */
  defineAction({
    name: "evalResult", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const view = str(body.view, 8) || "class";
      const on = body.on_date == null || body.on_date === "" ? undefined : ymdDate(body.on_date);
      const P = await termPre(tx, t), W = P.world;
      const stu = (sid: string) => { const n = W.names.get(sid); return { student_id: sid, name: n?.name ?? "", name_no: n?.name_no ?? 0 }; };
      if (view === "class") {
        const d = await evalData(tx, t.id, t.course_id, numIn(body.class_id, "반"), { on, pre: P });
        const items = (c: { attendance: number; textbook: number; attitude: number; homework: number | null; activity: number | null; test: number | null; mock: number | null }) =>
          ({ att: c.attendance, book: c.textbook, beh: c.attitude, hw: c.homework, act: c.activity, review: c.test, mock: c.mock });
        const rows = d.rows.map((r) => ({
          student: stu(r.student_id), rank: r.rank, final: r.final, weak: r.weak, paused: r.paused, moved_in: r.moved_in, hope1: r.hope1, h1: r.h1,
          sub: Object.fromEntries(Object.entries(r.comp).map(([k, c]) => [k, { total: c.total, items: items(c), off: c.off }])),
        })).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || a.student.name.localeCompare(b.student.name, "ko"));
        const alerts = (await alertsCalc(tx, t, P)).alerts.filter((a) => isOpen(a) && d.rows.some((r) => r.student_id === a.student_id));
        const trend = W.rounds.filter((x) => d.st.round[x.round]).map((x) => ({ round_no: x.round, conv_avg: d.st.round[x.round].comp }));
        const comps = d.list.flatMap((r) => r.trend.map((x) => x.comp));
        return {
          ok: true, on_date: d.on, subjects: d.subjects,
          cards: { n: d.rows.length, final_avg: d.st.final, mock_avg: comps.length ? comps.reduce((a, b) => a + b, 0) / comps.length : null,
            paused: d.rows.filter((r) => r.paused).length, hope_ok: d.rows.filter((r) => r.h1 && r.h1.m != null && r.h1.m >= 0).length },
          rows, avg: { sub: d.st.sub, final: d.st.final },
          side: { focus: focusTop(d.list).map((r) => ({ student_id: r.student_id, reason: r.weak != null ? d.subjects.find((s) => s.id === r.weak)?.name ?? "" : "" })), alerts_open: alerts.length, trend },
        };
      }
      if (view === "group") {
        const g = await groupRank(tx, t, { rank_grp: str(body.rank_grp, 20), class_id: numOpt(body.class_id, "반") ?? undefined }, on, P);
        return {
          ok: true, on_date: g.on, classes: g.classes, subjects: g.subjects,
          rows: g.rows.map((x) => ({ student: stu(x.row.student_id), class_id: x.row.class_id, rank: x.rank, sub: x.sub, final: x.row.final, sci100: x.row.mockSci, paused: x.row.paused })),
        };
      }
      if (view === "mock") {
        const day = on ?? new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
        const rounds = W.rounds.filter((x) => x.has);
        const ids = new Set<string>();
        for (const x of rounds) for (const sid of W.statsOf(x.round).ranked) ids.add(sid);
        const rows = [...ids].map((sid) => {
          const by: Record<number, { conv: number | null; rank: number | null }> = {};
          let sum: number | null = null;
          for (const x of rounds) {
            const S = W.statsOf(x.round), o = S.by[sid], ok = S.ranked.has(sid) && o?.conv != null;
            by[x.round] = { conv: ok ? o!.conv! : null, rank: ok ? S.rank(o!.conv!) : null };
            if (ok) sum = (sum ?? 0) + o!.conv!;
          }
          const enrolled = W.enr.some((e) => e.student_id === sid);
          return { student: stu(sid), class_id: enrolled ? W.track.classOn(sid, day) : null, by, sum, sum_rank: null as number | null, paused: enrolled && W.track.pausedOn(sid, day), out: !W.course.has(sid) };
        });
        const sums = rows.filter((r) => r.sum != null).map((r) => r.sum!);
        for (const r of rows) if (r.sum != null) r.sum_rank = 1 + sums.filter((v) => v > r.sum!).length;
        rows.sort((a, b) => (a.sum_rank ?? 1e9) - (b.sum_rank ?? 1e9) || a.student.name.localeCompare(b.student.name, "ko"));
        return { ok: true, on_date: day, rounds: rounds.map((x) => ({ no: x.round, on_date: x.date, name: x.name, basis: x.rank_basis })), rows };
      }
      return fail("보기가 올바르지 않습니다.");
    },
  }),
];
