// 학생 리포트 만들기(원장님 12-29 "어디부터 어디까지의 기록으로 나갈지와 모의고사 반영될 내용을 선택" · "학생별, 반별, 전체를 만들수 있게", 0052 class.report_sets).
// 목록 · 만들기 · 범위 고치기 · 삭제와 그 리포트의 자료(setData — reportData 가 부름). 범위와 학생 = lib/report_range.ts, 글과 표 = lib/report_calc.ts, 모의고사만 = report_more.ts novData.
// 번호(no)는 총평 · 실행 계획 · 발송 기록의 k 와 같다. 지운 번호는 다시 쓰지 않는다(발송 기록이 남아 있을 수 있음 — 학기마다 마지막으로 내준 번호 class.terms.report_last_no, 0053).
// 학생 명단과 반은 만들 때 정해 저장한다(student_ids · class_on, 0053). 나중에 반을 옮기거나 그만둬도, 새 학생이 들어와도 그 리포트의 사람은 그대로다. 범위나 대상을 바꿔 저장하면 다시 뽑는다.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { log } from "../../lib/audit.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, strIn, uuidIn } from "../../lib/util.ts";
import { SCHOOL_NAMES, SCHOOLS } from "../../lib/weekly_admit.ts";
import { courseYear, yearMocks } from "../../lib/class_year.ts";
import { sameNames, tagged } from "../../lib/same_name.ts";
import { K_MAX, termPeriods } from "../../lib/report_periods.ts";
import { type MockData, termMocks } from "../../lib/class_mock.ts";
import type { Carried, Session } from "../../lib/weekly_eval.ts";
import { EV } from "../../lib/class_words.ts";
import { novData } from "../class/report_more.ts";
import { evalData, type TermPre, termPre, termRows, type XRow } from "./dashboard.ts";
import { followsOf } from "./focus.ts";
import { reportsOf, tchOf } from "../../lib/report_calc.ts";
import { courseWeeks, dayOf, inTarget, kidsOf, pickedMocks, rangeLabel, type RSet, setOf, setsOf, type TermWeeks } from "../../lib/report_range.ts";

type T = { id: number; course_id: number };

interface RangePre { pre: TermPre; /** 날짜 없는 자료를 뺀 학생 */ cutCar: Set<string>; cutRev: Set<string>; /** 과목 → 범위 안에 그 수업이 있던 학기 이름 */ subTerms: Map<number, string[]>; /** 범위 안에 수업이 있던 학기 이름 */ terms: string[] }

/** 범위의 평가 바탕 자료. 한 학기 처음 ~ 끝을 고르면 그 학기 평가와 같은 자료가 된다 */
async function rangePre(tx: Tx, t: { id: number; course_id: number }, s: RSet, terms: TermWeeks[], mocks: MockData, keep?: Set<string>): Promise<RangePre> {
  const end = terms.findIndex((x) => x.id === t.id), a = terms.findIndex((x) => x.id === s.from_term_id), from = s.from_on!, to = s.to_on!;
  const span = terms.slice(Math.min(a < 0 ? end : a, end), end + 1);
  const base = await termPre(tx, t, mocks, keep);
  const cutCar = new Set<string>(), cutRev = new Set<string>(), subTerms = new Map<number, string[]>(), active: string[] = [];
  const sessions: Session[] = [], records = [], reviews = [], cells = [], car = new Map<string, Carried>();
  for (const x of span) {
    const R = x.id === t.id ? base : await termRows(tx, x.id), inr = (d: string) => d >= from && d <= to;
    const S = R.sessions.filter((z) => inr(z.on_date)), ids = new Set(S.map((z) => z.id));
    const whole = !R.records.some((r) => !ids.has(r.session_id));
    sessions.push(...S.map((z) => (span.length > 1 && z.week_label.trim() ? { ...z, week_label: `${x.name} ${z.week_label}` } : z))); // 학기마다 같은 주 이름이 한 주로 섞이지 않게
    records.push(...R.records.filter((r) => ids.has(r.session_id)));
    for (const v of R.reviews) if (v.on_date == null ? whole : inr(v.on_date as string)) reviews.push(v); else if (v.on_date == null) cutRev.add(v.student_id as string);
    const C = R.cells.filter((c) => inr(c.on_date as string));
    cells.push(...C);
    if (C.length) active.push(x.name);
    for (const id of new Set(C.map((c) => c.subject_id as number | null))) if (id != null) subTerms.set(id, [...(subTerms.get(id) ?? []), x.name]);
    for (const c of R.carried) {
      if (!(c.abs || c.late || c.book || c.beh)) continue;
      if (!whole) { cutCar.add(c.student_id); continue; }
      const k = `${c.student_id}|${c.subject_id}`, h = car.get(k);
      car.set(k, h ? { ...h, abs: h.abs + c.abs, late: h.late + c.late, book: h.book + c.book, beh: h.beh + c.beh } : c);
    }
  }
  return { pre: { ...base, sessions, records, reviews, cells, carried: [...car.values()], picked: true } as unknown as TermPre, cutCar, cutRev, subTerms, terms: active };
}

/** 만든 리포트 하나의 반 자료(reportData 응답) */
export async function setData(tx: Tx, ws: string, t: T, classId: number, s: RSet) {
  const terms = await courseWeeks(tx, t.course_id), term = terms.find((x) => x.id === t.id)!, on = dayOf(s, term), label = rangeLabel(terms, s);
  const keep = s.class_on ? new Set(s.student_ids) : undefined, mocks = await pickedMocks(tx, ws, t, s.mock_ids);
  // 선생님 = 고른 범위 안에서 맡은 분(여러 학기면 그 학기들 모두). 모의고사만이면 수업 범위가 없어 기준일에 맡고 있던 분
  const at = terms.indexOf(term), first = terms.findIndex((x) => x.id === s.from_term_id), only = s.mocks_only || !s.from_on || !s.to_on;
  const tch = await tchOf(tx, terms.slice(only || first < 0 ? at : Math.min(first, at), at + 1).map((x) => x.id), classId, only ? on : s.from_on!, only ? on : s.to_on!);
  const saved = new Map((await tx`select student_id, body from class.reports where term_id = ${t.id} and k = ${s.no}`).map((x) => [x.student_id as string, x.body as string]));
  const mine = <K extends { student_id: string }>(xs: K[]) => xs.filter((x) => inTarget(s, x.student_id, classId)); // 반 평균 · 석차는 반 전체로 낸 뒤 고른 학생만 싣는다
  const rounds = mocks.map((x) => x.m.no), head = { ok: true, set: { no: s.no, name: s.name, mocks_only: s.mocks_only, label }, wins: [], k: s.no, saved: true, mockCount: rounds.length,
    periods: [{ no: s.no, name: s.name, ids: s.mock_ids, rounds, ver: s.ver }] };
  if (s.mocks_only) {
    const N = await novData(tx, ws, t, classId, s.mock_ids, tch, saved, { on, keep, skip: new Map(mocks.map((x) => [x.m.assessment_id, x.skip])) });
    return { ...head, nov: true, win: null, ...N, students: mine(N.students), reports: mine(N.reports as { student_id: string }[]) };
  }
  const G = await rangePre(tx, t, s, terms, mocks, keep), W = G.pre.world;
  const d = await evalData(tx, t.id, t.course_id, classId, { upto: s.to_on!, on, pre: G.pre });
  const span = new Set([...terms.slice(0, terms.indexOf(term) + 1).map((x) => x.id)]);
  const follows = (await Promise.all([...span].map((id) => followsOf(tx, id)))).flat() as unknown as { student_id: string; on_date: string; kind: string }[];
  const notesOf = (r: XRow): string[] => {
    const out: string[] = [], c = G.cutCar.has(r.student_id), v = G.cutRev.has(r.student_id);
    if (c || v) out.push(`${[c && "옮겨 온 횟수", v && "수업 날을 모르는 복습 테스트 점수"].filter(Boolean).join("와 ")}는 이 기간에 넣지 않았습니다.`);
    for (const sb of d.subjects) { const has = G.subTerms.get(sb.id) ?? []; if (r.comp[sb.id] && has.length && has.length < G.terms.length) out.push(`${sb.name} 수업은 ${has.join(" · ")}에만 있어 그 기록으로 계산했습니다.`); }
    return out;
  };
  const skipped = new Set(mocks.flatMap((x) => [...x.skip].map((sid) => `${sid}|${x.m.no}`)));
  const reports = await reportsOf(tx, ws, { t, d, W, R: rounds, RR: rounds, k: s.no, pname: s.name, saved, tch, wins: [], follows, range: { from: s.from_on!, to: s.to_on!, label, skipped, notesOf } });
  const has = new Set(reports.map((x) => x.student_id as string));
  return { ...head, win: { k: s.no, upto: s.to_on!, from: s.from_on!, to: s.to_on!, label }, students: mine(d.rows.map((r) => ({ student_id: r.student_id, name: r.name, has: has.has(r.student_id) }))),
    reports: mine(reports as { student_id: string }[]), cut: d.cut, groups: SCHOOL_NAMES, schools: SCHOOLS, act_mode: d.rules.act_mode, test_mode: d.rules.test_mode };
}

const day1 = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
/** 새 리포트의 처음 범위: 앞 리포트(가장 나중에 만든 것)의 끝 다음 주 ~ 기록이 있는 가장 최근 주. 앞 리포트가 없으면 이 학기 첫 주부터 */
function nextRange(terms: TermWeeks[], sets: RSet[], termId: number) {
  const L = terms.flatMap((t) => t.weeks.map((w) => ({ ...w, term_id: t.id })));
  if (!L.length) return null;
  const prev = sets.find((s) => !s.mocks_only && s.to_on), last = L.findLastIndex((w) => w.rec);
  let a = prev ? L.findIndex((w) => w.from >= day1(prev.to_on!)) : L.findIndex((w) => w.term_id === termId);
  if (a < 0) a = L.length - 1;
  const b = Math.max(a, last);
  return { from: { term_id: L[a].term_id, on: L[a].from }, to: { term_id: L[b].term_id, on: L[b].to } };
}

async function listOf(tx: Tx, ws: string, t: T) {
  const terms = await courseWeeks(tx, t.course_id), sets = await setsOf(tx, terms.map((x) => x.id)), kidsAt = await kidsOf(tx, t.course_id);
  const [classes, names, year, tm] = await Promise.all([
    tx`select id::int as id, name, active from class.classes where course_id = ${t.course_id} order by sort, name, id`,
    tx`select s.id::text as id, s.name, s.name_no from people.students s join class.enrollments e on e.student_id = s.id where e.course_id = ${t.course_id} order by s.name, s.name_no`,
    courseYear(tx, t.course_id), termMocks(tx, t.id)]);
  const tags = await sameNames(tx, t.course_id), nameOf = new Map(names.map((x) => [x.id as string, tagged(tags, x.id as string, x.name as string)]));
  const mocks = (await yearMocks(tx, ws, t, year, tm.map((m) => ({ no: m.no, assessment_id: m.assessment_id, on_date: m.date, has: true })))).map((m) => ({ id: m.assessment_id, year: m.school_year, round: m.mock_round, name: m.name, date: m.on_date, on: m.on, has: m.takers > 0 }));
  const edits = await tx`select term_id::int as term_id, k::int as k, count(distinct student_id)::int as n from (select term_id, k, student_id from class.reports union select term_id, k, student_id from class.report_plans) x where term_id = any(${terms.map((x) => x.id)}::bigint[]) group by term_id, k`;
  const rows = sets.map((s) => {
    const term = terms.find((x) => x.id === s.term_id)!, K = kidsAt.of(s, dayOf(s, term));
    return { ...s, term: term.name, label: rangeLabel(terms, s), edited: (edits.find((x) => x.term_id === s.term_id && x.k === s.no)?.n as number | undefined) ?? 0, n: K.length,
      who: s.target === "student" ? s.student_ids.map((id) => nameOf.get(id) ?? "").filter(Boolean) : [], classes: classes.map((c) => ({ id: c.id, name: c.name, n: K.filter((x) => x.cls === c.id).length })).filter((c) => c.n) };
  });
  // 전에 '리포트 기간'으로 저장해 둔 것(0044)도 열 수 있게 목록에 둔다(고치지는 않음)
  const [me] = await tx`select ends_on::text as ends_on from class.terms where id = ${t.id}`;
  const TP = await termPeriods(tx, t.id, tm.map((m) => ({ round: m.no, date: m.date ?? "", assessment_id: m.assessment_id })), me?.ends_on ?? null);
  const today = kidsAt.on(dayOf({ mocks_only: true, to_on: null }, terms.find((x) => x.id === t.id)!));
  return { sets: rows, old: TP.saved ? TP.list.map((p) => ({ no: p.no, name: p.name, mock_ids: p.ids })) : [], terms, mocks, year, next: { name: `${sets.length + 1}번째 리포트`, range: nextRange(terms, sets, t.id) },
    classes: classes.filter((c) => c.active), kids: today.filter((x) => x.cls != null).map((x) => ({ id: x.sid, name: nameOf.get(x.sid) ?? "", class_id: x.cls })) };
}

/** 겹치는 리포트를 가장 먼저 만든 것 하나로 합친다. 나머지에 있던 총평 · 실행 계획 · 보낸 기록은 그 학생 것을 따라 옮기고, 나머지 리포트는 없앤다 */
async function mergeSets(tx: Tx, term: number, hits: { s: RSet; kids: string[] }[], row: { target: string; class_ids: number[]; student_ids: string[]; mock_ids: number[]; class_on: string | null }, by: string): Promise<number> {
  const [first, ...others] = hits, no = first.s.no, T = [row, ...hits.map((x) => x.s)];
  for (const { s, kids } of others) {
    for (const tb of ["reports", "report_plans", "sends"]) {
      const kind = tb === "sends" ? tx`and kind = 'report'` : tx``;
      // 합쳐질 리포트에 남아 있던, 지금 그 명단에 없는 학생의 옛 글은 비켜 준다(살아 있는 글이 이긴다). 보낸 기록은 지우지 않는다
      if (tb !== "sends") await tx`delete from ${tx(`class.${tb}`)} where term_id = ${term} and k = ${no} and student_id = any(${kids.filter((x) => !first.kids.includes(x))}::uuid[])`;
      const had = (await tx`select distinct student_id::text as sid from ${tx(`class.${tb}`)} where term_id = ${term} and k = ${no} ${kind}`).map((x) => x.sid as string);
      await tx`update ${tx(`class.${tb}`)} set k = ${no} where term_id = ${term} and k = ${s.no} ${kind} and student_id = any(${kids.filter((x) => !had.includes(x))}::uuid[])`;
    }
    await tx`delete from class.report_sets where term_id = ${term} and no = ${s.no}`;
  }
  const target = T.some((x) => x.target === "all") ? "all" : T.every((x) => x.target === "class") ? "class" : "student";
  await tx`update class.report_sets set mock_ids = ${row.mock_ids}::bigint[], target = ${target}, class_ids = ${target === "class" ? [...new Set(T.flatMap((x) => x.class_ids))] : []}::bigint[], student_ids = ${row.student_ids}::uuid[], class_on = ${row.class_on},
             ver = ver + 1, updated_at = now(), updated_by = ${by} where term_id = ${term} and no = ${no}`;
  return no;
}

const ids = (v: unknown, what: string): number[] => { if (!Array.isArray(v)) return fail(`${what} 고른 것이 올바르지 않습니다.`); return [...new Set(v.map((x) => numIn(x, what)))].sort((a, b) => a - b); };

export default [
  /** 만든 리포트 목록과 [리포트 만들기] 창의 고를 거리(과정의 학기 · 주 · 학년도 모의고사 · 반 · 학생 · 처음 값) */
  defineAction({
    name: "reportSets", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => ({ ok: true, ...(await listOf(tx, ws, await termOf(tx, ws, body.term_id))) }),
  }),

  /** 리포트 만들기 · 범위 고치기(관리): { term_id, no?, ver?, name, mocks_only, from: { term_id, on }, to: { term_id, on }, mock_ids, target, class_ids, student_ids, remake? }.
   *  term_id = 만들 때는 보던 학기, 고칠 때는 그 리포트의 학기. 저장 자리는 끝 주의 학기(고쳐서 끝 학기가 바뀌면 총평 · 실행 계획 · 발송 기록도 따라 옮긴다).
   *  같은 이름 · 같은 범위의 리포트(여럿일 수 있음)에 이미 든 학생이 있으면 쓰지 않고 { dup: 겹치는 리포트 모두 · 사람 수 }. 답을 받아 다시 보낸다: how = 'merge'(겹치는 리포트를 모두 하나로 합침 — 고른 모의고사는 이번 것, 고친 글과 보낸 기록은 그대로)
   *  또는 'apart'(겹치지 않는 학생만 따로 만듦), seen = 물을 때 보인 { no, ver }. 그사이 달라졌으면 쓰지 않고 다시 묻는다({ dup: { again } }). */
  defineAction({
    name: "reportSetSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const name = strIn(body.name, 30, "리포트 이름은", "").trim();
      if (!name) fail("리포트 이름을 넣어 주세요.");
      const only = body.mocks_only === true, terms = await courseWeeks(tx, t.course_id);
      const pt = (v: unknown, what: string) => {
        const o = (v && typeof v === "object" ? v : {}) as { term_id?: unknown; on?: unknown }, i = terms.findIndex((x) => x.id === o.term_id), w = terms[i]?.weeks.find((x) => x.from <= String(o.on) && String(o.on) <= x.to);
        return w ? { i, ...w } : fail(`${what} 주를 골라 주세요.`);
      };
      const a = only ? null : pt(body.from, "시작"), b = only ? null : pt(body.to, "끝");
      if (a && b && (a.i > b.i || a.from > b.to)) fail("끝 주가 시작 주보다 앞입니다. 범위를 다시 골라 주세요.");
      const end = b ? terms[b.i].id : t.id;
      const mock_ids = ids(body.mock_ids, "모의고사");
      if (only && !mock_ids.length) fail("모의고사를 하나 이상 고르세요.");
      const okM = new Set([...(await yearMocks(tx, ws, t, await courseYear(tx, t.course_id), [])), ...(await termMocks(tx, t.id))].map((m) => m.assessment_id)); // 목록(listOf)에 보이는 시험
      if (mock_ids.some((id) => !okM.has(id))) fail(`이 과정 학년도의 ${EV}만 고를 수 있습니다. 다시 불러온 뒤 골라 주세요.`);
      const target = body.target === "class" || body.target === "student" ? body.target : "all";
      const class_ids = target === "class" ? ids(body.class_ids, "반") : [];
      const student_ids = target === "student" ? [...new Set((Array.isArray(body.student_ids) ? body.student_ids : []).map((x) => uuidIn(x, "학생")))].sort() : [];
      if (target === "class" && (!class_ids.length || (await tx`select id from class.classes where course_id = ${t.course_id} and id = any(${class_ids}::bigint[])`).length !== class_ids.length)) fail("반을 하나 이상 고르세요.");
      if (target === "student" && (!student_ids.length || (await tx`select 1 from class.enrollments where course_id = ${t.course_id} and student_id = any(${student_ids}::uuid[])`).length !== student_ids.length)) fail("학생을 한 명 이상 고르세요.");

      await tx`select pg_advisory_xact_lock(hashtext(${`report-sets|${t.course_id}`}))`;
      const no0 = body.no == null ? null : numIn(body.no, "리포트 번호");
      const cur = no0 == null ? null : await setOf(tx, t.id, no0);
      if (no0 != null && !cur) return { ok: true, gone: true, ...(await listOf(tx, ws, t)) };
      if (cur && cur.ver !== Number(body.ver)) return { ok: true, conflict: true, ...(await listOf(tx, ws, t)) };
      const row = { term_id: end, name, mocks_only: only, from_term_id: a ? terms[a.i].id : null, from_on: a?.from ?? null, to_on: b?.to ?? null, mock_ids, target, class_ids, student_ids, class_on: null as string | null };
      const kidsAt = await kidsOf(tx, t.course_id), termAt = (id: number) => terms.find((x) => x.id === id)!;
      const roster = (s: RSet) => kidsAt.of(s, dayOf(s, termAt(s.term_id))).map((k) => k.sid);
      // 명단과 반을 정하는 날. 범위 · 대상을 그대로 두고 이름이나 모의고사만 고치면 만든 때의 명단을 그대로 둔다
      const list = (x: readonly unknown[]) => [...x].sort().join(","), same = !!cur?.class_on && cur.target === target && cur.mocks_only === only && cur.term_id === end && cur.from_term_id === row.from_term_id && cur.from_on === row.from_on && cur.to_on === row.to_on
        && (target === "all" || (target === "class" ? list(cur.class_ids) === list(class_ids) : list(cur.student_ids) === list(student_ids)));
      const want = { ...row, no: 0, ver: 0 } as RSet;
      row.class_on = same ? cur!.class_on : dayOf(want, termAt(end));
      row.student_ids = same ? cur!.student_ids : roster({ ...want, class_on: null }).sort();
      const mine = new Set(row.student_ids);
      if (!mine.size) fail("고른 대상에 학생이 없습니다. 반 · 학생을 다시 골라 주세요.");
      // 같은 이름 · 같은 범위에 같은 학생이 두 번 들지 않게
      const hits = (await setsOf(tx, [end])).filter((s) => !(cur && s.term_id === cur.term_id && s.no === cur.no) && s.name === name && s.mocks_only === only && s.from_on === row.from_on && s.to_on === row.to_on && s.from_term_id === row.from_term_id)
        .map((s) => ({ s, kids: roster(s) })).filter((x) => x.kids.some((k) => mine.has(k))).sort((x, y) => x.s.no - y.s.no);
      if (hits.length) {
        if (cur) fail("같은 이름 · 같은 범위의 리포트에 이 학생들이 이미 있습니다. 이름이나 범위를 바꾸세요.");
        const inAny = new Set(hits.flatMap((x) => x.kids)), rest = row.student_ids.filter((k) => !inAny.has(k)), every = [...new Set([...inAny, ...mine])].sort();
        const seen = (Array.isArray(body.seen) ? body.seen : []).map((x) => `${(x as { no?: unknown })?.no}:${(x as { ver?: unknown })?.ver}`), how = body.how === "merge" || body.how === "apart" ? body.how : null;
        if (!how || list(seen) !== list(hits.map((x) => `${x.s.no}:${x.s.ver}`))) {
          const cn = new Map((await tx`select id::int as id, name from class.classes where course_id = ${t.course_id} order by sort, name, id`).map((x) => [x.id as number, x.name as string]));
          return { ok: true, dup: { again: !!how, total: mine.size, in: mine.size - rest.length, rest: rest.length, merged: every.length,
            sets: hits.map(({ s, kids }) => { const on = new Set(kidsAt.of(s, dayOf(s, termAt(s.term_id))).map((k) => k.cls)); return { no: s.no, ver: s.ver, n: kids.length, both: kids.filter((k) => mine.has(k)).length, mocks: list(s.mock_ids) !== list(mock_ids), classes: [...cn].filter(([id]) => on.has(id)).map(([, x]) => x) }; }) } };
        }
        if (how === "apart") {
          if (!rest.length) fail("고른 학생이 모두 이미 있는 리포트에 들어 있어 따로 만들 학생이 없습니다.");
          Object.assign(row, { target: "student", class_ids: [], student_ids: rest });
        } else {
          const no = await mergeSets(tx, end, hits, { ...row, student_ids: every }, me.email);
          await log(tx, me.email, "학생 리포트 만들기", { term_id: end, no, name, merged: hits.map((x) => x.s.no), students: every.length, mocks: mock_ids.length }, ws, "scores_weekly");
          return { ok: true, made: { term_id: end, no }, ...(await listOf(tx, ws, t)) };
        }
      }
      const freshNo = async () => {
        const [x] = await tx`update class.terms set report_last_no = 1 + greatest(report_last_no, coalesce((select max(no) from class.report_sets where term_id = ${end}), 0), coalesce((select max(no) from class.report_periods where term_id = ${end}), 0)) where id = ${end} returning report_last_no::int as no`;
        return (x.no as number) > K_MAX ? fail("이 학기에 만들 수 있는 리포트 수를 넘었습니다.") : x.no as number;
      };
      let no: number;
      if (!cur) {
        no = await freshNo();
        await tx`insert into class.report_sets ${tx({ ...row, no, created_by: me.email, updated_by: me.email })}`;
      } else {
        no = cur.term_id === end ? cur.no : await freshNo();
        await tx`update class.report_sets set ${tx({ ...row, no, updated_by: me.email })}, ver = ver + 1, updated_at = now() where term_id = ${cur.term_id} and no = ${cur.no}`;
        if (cur.term_id !== end) for (const tb of ["reports", "report_plans", "sends"]) await tx`update ${tx(`class.${tb}`)} set term_id = ${end}, k = ${no} where term_id = ${cur.term_id} and k = ${cur.no} ${tb === "sends" ? tx`and kind = 'report'` : tx``}`;
      }
      await log(tx, me.email, cur ? "학생 리포트 범위 고치기" : "학생 리포트 만들기", { term_id: end, no, name, from: row.from_on, to: row.to_on, mocks_only: only, mocks: mock_ids.length, target: { all: "전체", class: "반", student: "학생" }[target], students: mine.size }, ws, "scores_weekly");
      return { ok: true, made: { term_id: end, no }, ...(await listOf(tx, ws, t)) };
    },
  }),

  /** 리포트 삭제(관리): { term_id, no, ver, sure? }. 손으로 고친 총평 · 실행 계획이 있으면 먼저 { ask: 학생 수 }. 발송 기록은 남긴다 */
  defineAction({
    name: "reportSetDelete", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id), no = numIn(body.no, "리포트 번호");
      await tx`select pg_advisory_xact_lock(hashtext(${`report-sets|${t.course_id}`}))`;
      const cur = await setOf(tx, t.id, no);
      if (!cur) return { ok: true, gone: true, ...(await listOf(tx, ws, t)) };
      if (cur.ver !== Number(body.ver)) return { ok: true, conflict: true, ...(await listOf(tx, ws, t)) };
      await tx`select 1 from class.report_sets where term_id = ${t.id} and no = ${no} for update`; // 총평 · 실행 계획 저장(mustReport)이 끝난 뒤에 센다
      const [{ n }] = await tx`select count(distinct student_id)::int as n from (select student_id from class.reports where term_id = ${t.id} and k = ${no} union all select student_id from class.report_plans where term_id = ${t.id} and k = ${no}) x`;
      if (n && body.sure !== true) return { ok: true, ask: n };
      await tx`delete from class.reports where term_id = ${t.id} and k = ${no}`;
      await tx`delete from class.report_plans where term_id = ${t.id} and k = ${no}`;
      await tx`delete from class.report_sets where term_id = ${t.id} and no = ${no}`;
      await log(tx, me.email, "학생 리포트 삭제", { term_id: t.id, no, name: cur.name, edited: n }, ws, "scores_weekly");
      return { ok: true, ...(await listOf(tx, ws, t)) };
    },
  }),
];
