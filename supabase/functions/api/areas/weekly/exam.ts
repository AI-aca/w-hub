// 실전특강 시험(모의고사) 회차·점수와 결과 보기 (성적·주말반 권한). 화면 짜임 '실전특강' 3절(시험)·4절(결과)·부록 A7·A8.
// 시험은 수업(시간표)과 따로 — class.eval_rounds(학기마다 번호 고정) · eval_parts(칸: 수학 총점·물리 …, 만점) · eval_scores(학생 × 칸, 응시·미응시·빼기).
// 계산은 lib/exam_calc.ts(회차) · lib/weekly_eval.ts(평가), 읽기는 dashboard.ts examWorld·evalData 한 곳.
// 같이 쓰기: 회차 고치기·지우기는 회차 줄을 for update 로, 점수 저장은 for share 로 잠근다 —
//   ① 점수 저장이 먼저면 지우기는 저장이 끝난 뒤 점수를 보고 거절, ② 지우기가 먼저면 저장은 '없는 회차'로 거절. 만점 낮추기와 점수 저장도 같은 줄로 차례가 정해진다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { sameVer, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, numVal, str, uuidIn } from "../../lib/util.ts";
import { classOn, membersOf } from "../../lib/class_on.ts";
import { pctOf } from "../../lib/weekly_report.ts";
import { same } from "../../lib/class_change.ts";
import { EV } from "../../lib/class_words.ts";
import { evalData, examWorld, groupRank, termPre, type World } from "./dashboard.ts";
import { alertsCalc, focusTop } from "./focus.ts";
import { isOpen } from "../../lib/weekly_alerts.ts";

const STATES = ["응시", "미응시", "빼기"];
const CATS = ["수학", "과학"];
const BASIS = ["course", "all"];
/** 지난 회차가 없을 때 새 회차 칸 기본 구성(기록표: 수학 총점 한 칸 · 과학 네 과목) */
export const DEFAULT_PARTS = [
  { label: "수학", category: "수학", max_score: 100 }, { label: "물리", category: "과학", max_score: 30 }, { label: "화학", category: "과학", max_score: 30 },
  { label: "생명", category: "과학", max_score: 30 }, { label: "지구", category: "과학", max_score: 30 },
];

/** 회차 목록(A7 rounds): 칸·본 학생 수·입력 전 수·환산 평균 */
function roundList(W: World) {
  return W.rounds.map((x) => {
    const S = W.statsOf(x.round);
    const taken = Object.values(S.by).filter((o) => o.conv != null).length;
    const waiting = W.enr.filter((e) => !S.by[e.student_id as string] && !W.track.pausedOn(e.student_id as string, x.date) && W.track.classOn(e.student_id as string, x.date) != null).length;
    return {
      id: x.id, no: x.round, name: x.name, on_date: x.date, rank_basis: x.rank_basis, ver: x.ver, has: x.has,
      parts: W.parts.filter((p) => p.round_id === x.id).map((p) => ({ id: p.id, label: p.label, category: p.category, max_score: p.max, on_date: p.on_date })),
      taken, waiting, avg_conv: S.conv.avg,
    };
  });
}

/** 한 회차 입력표(A7 sheet): 줄 = 그 날 수강생(휴회 포함) + 점수가 있는 다른 학생(옛 수강생·특강 밖 응시자). 반 = 점수 칸의 반, 없으면 그 날의 반 */
function sheetOf(W: World, no: number, classId: number | null) {
  const R = W.rounds.find((x) => x.round === no);
  if (!R) return null;
  const S = W.statsOf(no), parts = W.parts.filter((p) => p.round_id === R.id);
  const pids = new Set(parts.map((p) => p.id as number));
  const marks = new Map<string, Map<number, { score: number | null; state: string; ver: number }>>();
  for (const x of W.scores) if (pids.has(x.part_id as number)) {
    const m = marks.get(x.student_id as string) ?? new Map();
    marks.set(x.student_id as string, m);
    m.set(x.part_id as number, { score: x.score as number | null, state: x.state as string, ver: x.ver as number });
  }
  const ids = new Set<string>([...W.enr.filter((e) => W.track.classOn(e.student_id as string, R.date) != null).map((e) => e.student_id as string), ...marks.keys()]);
  const rows = [...ids].map((sid) => {
    const m = marks.get(sid), o = S.by[sid], nm = W.names.get(sid);
    const cls = S.cls[sid] ?? W.track.classOn(sid, R.date);
    const st = m ? [...m.values()] : [];
    const state = st.some((x) => x.state === "빼기") ? "빼기" : st.length && st.every((x) => x.state === "미응시") ? "미응시" : "응시";
    const ranked = S.ranked.has(sid) && o?.conv != null;
    return {
      student: { student_id: sid, name: nm?.name ?? "", name_no: nm?.name_no ?? 0 }, class_id: cls, out: !W.course.has(sid), paused: W.track.pausedOn(sid, R.date),
      scores: Object.fromEntries(parts.map((p) => [p.id, m?.get(p.id as number)?.score ?? null])),
      vers: Object.fromEntries(parts.map((p) => [p.id, m?.get(p.id as number)?.ver ?? 0])), state,
      math_sum: o?.ms ?? null, sci_sum: o?.ss ?? null, conv: o?.conv ?? null,
      rank: ranked ? S.rank(o!.conv!) : null, top_pct: ranked ? pctOf(S.conv.vals, o!.conv!) : null,
    };
  }).filter((r) => classId == null || r.class_id === classId)
    .sort((a, b) => (b.conv ?? -1) - (a.conv ?? -1) || a.student.name.localeCompare(b.student.name, "ko"));
  return { round_no: no, round_id: R.id, on_date: R.date, rank_basis: R.rank_basis, cnt: S.cnt, avg_conv: S.conv.avg, rows };
}

/** 회차 줄을 잠그고 읽는다(점수 저장 = for share, 고치기·지우기 = for update) */
async function lockRound(tx: Tx, termId: number, roundId: number, mode: "share" | "update") {
  const [r] = mode === "update"
    ? await tx`select id::int as id, no::int as no, name, on_date::text as on_date, rank_basis, ver::int as ver from class.eval_rounds where id = ${roundId} and term_id = ${termId} for update`
    : await tx`select id::int as id, no::int as no, name, on_date::text as on_date, rank_basis, ver::int as ver from class.eval_rounds where id = ${roundId} and term_id = ${termId} for share`;
  if (!r) fail(`이 학기의 ${EV} 회차가 아닙니다. 화면을 새로 불러오세요.`, 404, "not_found");
  return r as { id: number; no: number; name: string; on_date: string; rank_basis: string; ver: number };
}

/** 점수를 넣을 수 있는 학생인가: 이 과정 수강 등록(그만둔 학생 포함) 또는 '응시자 전체' 회차의 이 작업공간 학생 */
async function mayScore(tx: Tx, ws: string, courseId: number, basis: string, sids: string[]) {
  const enrolled = new Set((await tx`select student_id from class.enrollments where course_id = ${courseId} and student_id = any(${sids}::uuid[])`).map((x) => x.student_id as string));
  const rest = sids.filter((s) => !enrolled.has(s));
  if (!rest.length) return;
  if (basis !== "all") fail("이 과정의 학생이 아닙니다. 특강 밖 학생은 석차 기준이 '응시자 전체'인 회차에만 넣을 수 있습니다.");
  const okIds = new Set((await tx`select id::text as id from people.students where id = any(${rest}::uuid[]) and workspace_id = ${ws}`).map((x) => x.id as string));
  if (rest.some((s) => !okIds.has(s))) fail("없는 학생입니다.");
}

/** 학생들의 그 날 반(반 이력 → 없으면 지금 반) */
async function classesOn(tx: Tx, courseId: number, sids: string[], date: string) {
  const mem = await membersOf(tx, courseId), want = new Set(sids);
  return (sid: string) => { const x = want.has(sid) ? mem.get(sid) : undefined; return x ? classOn(x.e, x.moves, date) : null; };
}

/** 점수 값: 빈 값 = null, 0 ~ 만점, 소수 첫째 자리 */
function scoreIn(v: unknown, max: number): number | null {
  if (v == null || v === "") return null;
  const n = numVal(v, "점수는 숫자로 넣으세요.");
  if (!Number.isFinite(n) || n < 0) fail("점수는 0 이상입니다.");
  if (n > max) fail(`만점(${max})을 넘을 수 없습니다.`);
  return Math.round(n * 10) / 10;
}

interface PartIn { id: number | null; label: string; category: string; max: number; on_date: string | null }
function partsIn(raw: unknown): PartIn[] {
  if (!Array.isArray(raw) || !raw.length) fail("시험 칸을 하나 이상 넣으세요.");
  const arr = raw as unknown[];
  if (arr.length > 12) fail("시험 칸은 12개까지입니다.");
  const out = arr.map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const label = str(o.label, 40);
    if (!label || [...label].length > 20) fail("칸 이름은 1~20자입니다.");
    const category = str(o.category, 4);
    if (!CATS.includes(category)) fail("칸 갈래는 수학·과학 중 하나입니다.");
    const max = numVal(o.max_score, "만점을 넣으세요.");
    if (!Number.isFinite(max) || max <= 0 || max > 1000) fail("만점은 0보다 크고 1000 이하입니다.");
    return { id: numOpt(o.id, "칸 번호"), label, category, max: Math.round(max * 10) / 10, on_date: o.on_date == null || o.on_date === "" ? null : ymdDate(o.on_date) };
  });
  if (new Set(out.map((p) => p.label)).size !== out.length) fail("칸 이름이 겹칩니다.");
  return out;
}

export default [
  /** 시험 회차 목록(A7 rounds) + 새 회차 기본값(다음 번호·지난 회차 칸 구성) */
  defineAction({
    name: "evalRounds", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const W = await examWorld(tx, t);
      const rounds = roundList(W), last = rounds.at(-1);
      const next = { no: (last?.no ?? 0) + 1, parts: last ? last.parts.map((p) => ({ label: p.label, category: p.category, max_score: p.max_score })) : DEFAULT_PARTS };
      return { ok: true, rounds, next };
    },
  }),

  /** 한 회차 입력표(A7 sheet). round_no 없으면 점수가 있는 마지막 회차(없으면 첫 회차). class_id 로 거름 */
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

  /** 시험 회차 만들기·고치기(관리 권한). 보냄 { term_id, id?(고치기), ver?(고치기), no?, name, on_date, rank_basis, parts: [{ id?, label, category, max_score, on_date? }] }.
   *  번호를 바꾸면 그 번호의 커트라인도 같이 옮긴다(새 번호에 커트라인이 있으면 거절). 점수가 있는 칸은 지우지 못하고, 만점은 넣은 점수보다 낮출 수 없다. */
  defineAction({
    name: "evalRoundSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const id = numOpt(body.id, "회차");
      const name = str(body.name, 60);
      if ([...name].length > 30) fail("회차 이름은 30자까지입니다.");
      const on = ymdDate(body.on_date);
      const basis = body.rank_basis == null || body.rank_basis === "" ? "course" : str(body.rank_basis, 10);
      if (!BASIS.includes(basis)) fail("석차 기준이 올바르지 않습니다.");
      const parts = partsIn(body.parts);
      // 같은 학기 회차 번호 정하기는 차례로(다음 번호 두 개가 같은 번호를 받지 않게)
      await tx`select pg_advisory_xact_lock(hashtext(${`eval-round|${t.id}`}))`;
      if (id == null) {
        const [mx] = await tx`select coalesce(max(no), 0)::int as n from class.eval_rounds where term_id = ${t.id}`;
        const no = body.no == null || body.no === "" ? (mx.n as number) + 1 : numIn(body.no, "회차 번호");
        if (no > 99) fail("회차 번호는 1~99 입니다.");
        if ((await tx`select 1 from class.eval_rounds where term_id = ${t.id} and no = ${no}`).length) fail(`${no}회가 이미 있습니다.`);
        if (parts.some((p) => p.id != null)) fail("새 회차의 칸에는 번호를 붙이지 않습니다.");
        const [r] = await tx`insert into class.eval_rounds (term_id, no, name, on_date, rank_basis, updated_by)
                             values (${t.id}, ${no}, ${name}, ${on}, ${basis}, ${me.email}) returning id::int as id, ver::int as ver`;
        for (const [i, p] of parts.entries()) {
          await tx`insert into class.eval_parts (round_id, label, category, max_score, on_date, sort) values (${r.id}, ${p.label}, ${p.category}, ${p.max}, ${p.on_date}, ${i})`;
        }
        await log(tx, me.email, `${EV} 회차 만들기`, { term: t.id, no, parts: parts.length }, ws, "scores_weekly");
        return { ok: true, id: r.id, no, ver: r.ver };
      }
      const cur = await lockRound(tx, t.id, id, "update");
      sameVer(cur.ver, body.ver);
      const no = body.no == null || body.no === "" ? cur.no : numIn(body.no, "회차 번호");
      if (no > 99) fail("회차 번호는 1~99 입니다.");
      if (no !== cur.no) {
        if ((await tx`select 1 from class.eval_rounds where term_id = ${t.id} and no = ${no}`).length) fail(`${no}회가 이미 있습니다.`);
        if ((await tx`select 1 from class.cutlines where term_id = ${t.id} and round = ${no}`).length) fail(`${no}회에 커트라인이 남아 있습니다. 커트라인을 먼저 비우세요.`);
      }
      const had = await tx`select p.id::int as id, p.label, max(s.score)::float as top, count(s.*)::int as n
                           from class.eval_parts p left join class.eval_scores s on s.part_id = p.id where p.round_id = ${id} group by p.id`;
      const byId = new Map(had.map((x) => [x.id as number, x]));
      for (const p of parts) {
        if (p.id == null) continue;
        const h = byId.get(p.id) ?? fail("이 회차의 칸이 아닙니다. 화면을 새로 불러오세요.");
        if (h.top != null && (h.top as number) > p.max) fail(`${p.label}: 넣은 점수(${h.top})보다 만점을 낮출 수 없습니다.`);
      }
      const keep = new Set(parts.filter((p) => p.id != null).map((p) => p.id));
      const gone = had.filter((x) => !keep.has(x.id as number));
      if (gone.some((x) => (x.n as number) > 0)) fail(`점수가 있는 칸(${gone.filter((x) => (x.n as number) > 0).map((x) => x.label).join("·")})은 지울 수 없습니다. 점수를 먼저 비우세요.`);
      if (gone.length) await tx`delete from class.eval_parts where id = any(${gone.map((x) => x.id as number)}::bigint[])`;
      // 이름을 서로 바꾸는 경우(unique(round_id,label))를 위해 남는 칸 이름을 먼저 임시 이름으로
      for (const p of parts) if (p.id != null) await tx`update class.eval_parts set label = ${"#" + p.id} where id = ${p.id}`;
      for (const [i, p] of parts.entries()) {
        if (p.id != null) await tx`update class.eval_parts set label = ${p.label}, category = ${p.category}, max_score = ${p.max}, on_date = ${p.on_date}, sort = ${i} where id = ${p.id}`;
        else await tx`insert into class.eval_parts (round_id, label, category, max_score, on_date, sort) values (${id}, ${p.label}, ${p.category}, ${p.max}, ${p.on_date}, ${i})`;
      }
      if (no !== cur.no) await tx`update class.cutlines set round = ${no} where term_id = ${t.id} and round = ${cur.no}`;
      const [r] = await tx`update class.eval_rounds set no = ${no}, name = ${name}, on_date = ${on}, rank_basis = ${basis}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where id = ${id} returning ver::int as ver`;
      await log(tx, me.email, `${EV} 회차 고치기`, { term: t.id, id, no, was: cur.no, parts: parts.length, removed: gone.length }, ws, "scores_weekly");
      return { ok: true, id, no, ver: r.ver };
    },
  }),

  /** 시험 회차 지우기(관리 권한). 점수가 하나라도 있으면 거절. 그 회차의 커트라인도 지운다. */
  defineAction({
    name: "evalRoundDelete", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const cur = await lockRound(tx, t.id, numIn(body.id, "회차"), "update");
      sameVer(cur.ver, body.ver);
      const [n] = await tx`select count(*)::int as n from class.eval_scores s join class.eval_parts p on p.id = s.part_id where p.round_id = ${cur.id}`;
      if ((n.n as number) > 0) fail(`점수가 있는 회차는 지울 수 없습니다(${n.n}칸). 점수를 먼저 비우세요.`);
      await tx`delete from class.cutlines where term_id = ${t.id} and round = ${cur.no}`;
      await tx`delete from class.eval_rounds where id = ${cur.id}`;
      await log(tx, me.email, `${EV} 회차 지우기`, { term: t.id, id: cur.id, no: cur.no }, ws, "scores_weekly");
      return { ok: true };
    },
  }),

  /** 점수 한 칸 또는 응시 표시 저장(입력 권한).
   *  점수: { term_id, part_id, student_id, value(빈 값 = 비움), from? } · 응시 표시: { term_id, round_id, student_id, state, from? } — 그 회 모든 칸에 같은 표시.
   *  from(보던 값)이 지금 값과 다르면 쓰지 않고 200 { conflict, value(지금 값) }. 반 = 그 칸 날짜(없으면 회차 날)의 반 */
  defineAction({
    name: "evalScoreSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const partId = numOpt(body.part_id, "시험 칸");
      if (partId == null) {
        const R = await lockRound(tx, t.id, numIn(body.round_id, "회차"), "share");
        const state = str(body.state, 4);
        if (!STATES.includes(state)) fail("응시 표시는 응시·미응시·빼기 중 하나입니다.");
        await mayScore(tx, ws, t.course_id, R.rank_basis, [sid]);
        await tx`select pg_advisory_xact_lock(hashtext(${`eval-score|${R.id}|${sid}`}))`;
        const parts = await tx`select id::int as id, coalesce(on_date, ${R.on_date}::date)::text as d from class.eval_parts where round_id = ${R.id} order by sort, id`;
        const rows = await tx`select part_id::int as part_id, state from class.eval_scores where student_id = ${sid} and part_id = any(${parts.map((p) => p.id as number)}::bigint[])`;
        const curState = rows.some((x) => x.state === "빼기") ? "빼기" : rows.length === parts.length && rows.every((x) => x.state === "미응시") ? "미응시" : "응시";
        if ("from" in body) {
          if (curState === state) return { ok: true, value: curState };
          if (curState !== str(body.from, 4)) return { ok: true, conflict: true, value: curState };
        }
        const on = await classesOn(tx, t.course_id, [sid], R.on_date);
        for (const p of parts) {
          await tx`insert into class.eval_scores (part_id, student_id, state, class_id, updated_by) values (${p.id}, ${sid}, ${state}, ${on(sid)}, ${me.email})
                   on conflict (part_id, student_id) do update set state = excluded.state, ver = class.eval_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
        }
        await log(tx, me.email, `${EV} 응시 표시`, { term: t.id, round: R.no, state }, ws, "scores_weekly");
        return { ok: true, value: state };
      }
      const [p] = await tx`select p.id::int as id, p.round_id::int as round_id, p.max_score::float as max, p.on_date::text as on_date
                           from class.eval_parts p join class.eval_rounds x on x.id = p.round_id where p.id = ${partId} and x.term_id = ${t.id}`;
      if (!p) fail(`이 학기의 ${EV} 칸이 아닙니다. 화면을 새로 불러오세요.`, 404, "not_found");
      const R = await lockRound(tx, t.id, p.round_id as number, "share");
      const [p2] = await tx`select max_score::float as max from class.eval_parts where id = ${partId}`; // 잠근 뒤 다시 읽음(그사이 만점·칸이 바뀌었을 수 있다)
      if (!p2) fail(`이 학기의 ${EV} 칸이 아닙니다. 화면을 새로 불러오세요.`, 404, "not_found");
      const v = scoreIn(body.value, p2.max as number);
      await mayScore(tx, ws, t.course_id, R.rank_basis, [sid]);
      await tx`select pg_advisory_xact_lock(hashtext(${`eval-score|${R.id}|${sid}`}))`; // 빈 칸(줄 없음)도 from 검사·쓰기를 차례로
      const [had] = await tx`select score::float as score, state, ver::int as ver from class.eval_scores where part_id = ${partId} and student_id = ${sid} for update`;
      const cur = had ? had.score as number | null : null;
      if ("from" in body) {
        if (had && same(cur, v)) return { ok: true, value: cur, ver: had.ver };
        if (!same(cur, body.from)) return { ok: true, conflict: true, value: cur };
      }
      const on = await classesOn(tx, t.course_id, [sid], (p.on_date as string | null) ?? R.on_date);
      const [r] = await tx`insert into class.eval_scores (part_id, student_id, score, class_id, updated_by) values (${partId}, ${sid}, ${v}, ${on(sid)}, ${me.email})
                           on conflict (part_id, student_id) do update set score = excluded.score,
                             state = case when excluded.score is not null and class.eval_scores.state = '미응시' then '응시' else class.eval_scores.state end,
                             class_id = coalesce(class.eval_scores.class_id, excluded.class_id),
                             ver = class.eval_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by
                           returning ver::int as ver`;
      await log(tx, me.email, `${EV} 점수 저장`, { term: t.id, round: R.no, part: partId }, ws, "scores_weekly");
      return { ok: true, value: v, ver: r.ver };
    },
  }),

  /** 엑셀에서 붙여넣기(입력 권한): { term_id, round_id, rows: [{ student_id, scores: { [part_id]: 값 | "" }, state? }] }.
   *  하나라도 틀리면 전부 취소(값 검사를 다 한 뒤 쓴다). 빈 값은 그 칸을 비운다. 넣지 않은 칸은 그대로. */
  defineAction({
    name: "evalScoresPaste", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const R = await lockRound(tx, t.id, numIn(body.round_id, "회차"), "share");
      if (!Array.isArray(body.rows) || !body.rows.length) fail("붙여넣을 줄이 없습니다.");
      const raw = body.rows as Record<string, unknown>[];
      if (raw.length > 400) fail("한 번에 400줄까지 붙여넣을 수 있습니다.");
      const parts = await tx`select id::int as id, label, max_score::float as max from class.eval_parts where round_id = ${R.id}`;
      const pmap = new Map(parts.map((p) => [p.id as number, p]));
      const rows = raw.map((x, i) => {
        const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        const sid = uuidIn(o.student_id, `${i + 1}째 줄 학생`);
        const sc = (o.scores && typeof o.scores === "object" ? o.scores : {}) as Record<string, unknown>;
        const vals: [number, number | null][] = [];
        for (const [k, v] of Object.entries(sc)) {
          const p = pmap.get(Number(k));
          if (!p) fail(`${i + 1}째 줄: 이 회차의 칸이 아닙니다.`);
          try { vals.push([p!.id as number, scoreIn(v, p!.max as number)]); } catch (e) { fail(`${i + 1}째 줄 ${p!.label}: ${(e as Error).message}`); }
        }
        const state = o.state == null || o.state === "" ? null : str(o.state, 4);
        if (state != null && !STATES.includes(state)) fail(`${i + 1}째 줄: 응시 표시는 응시·미응시·빼기 중 하나입니다.`);
        return { sid, vals, state };
      });
      if (new Set(rows.map((r) => r.sid)).size !== rows.length) fail("같은 학생이 두 줄에 있습니다.");
      await mayScore(tx, ws, t.course_id, R.rank_basis, rows.map((r) => r.sid));
      const on = await classesOn(tx, t.course_id, rows.map((r) => r.sid), R.on_date);
      let n = 0;
      for (const r of [...rows].sort((a, b) => a.sid.localeCompare(b.sid))) { // 학생 차례로 써서 동시 붙여넣기가 서로 기다리다 막히지 않게
        for (const [pid, v] of r.vals) {
          await tx`insert into class.eval_scores (part_id, student_id, score, state, class_id, updated_by) values (${pid}, ${r.sid}, ${v}, ${r.state ?? "응시"}, ${on(r.sid)}, ${me.email})
                   on conflict (part_id, student_id) do update set score = excluded.score, state = ${r.state ?? tx`class.eval_scores.state`},
                     class_id = coalesce(class.eval_scores.class_id, excluded.class_id), ver = class.eval_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
          n++;
        }
        if (r.state != null) {
          for (const p of parts) if (!r.vals.some(([pid]) => pid === p.id)) {
            await tx`insert into class.eval_scores (part_id, student_id, state, class_id, updated_by) values (${p.id}, ${r.sid}, ${r.state}, ${on(r.sid)}, ${me.email})
                     on conflict (part_id, student_id) do update set state = excluded.state, ver = class.eval_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
          }
        }
      }
      await log(tx, me.email, `${EV} 점수 붙여넣기`, { term: t.id, round: R.no, rows: rows.length, cells: n }, ws, "scores_weekly");
      return { ok: true, rows: rows.length, cells: n };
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
