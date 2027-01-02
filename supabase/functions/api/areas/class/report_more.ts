// 실전특강 › 성적 › 학생 리포트에 더하는 것(총괄 짜임 승인 12-20, migration 0044): 실행 계획(class.report_plans — 학생 × 차수마다 최대 3줄) · 리포트 발송 기록(class.sends kind report).
// 리포트 본문 계산은 weekly/report.ts reportData. 이 파일은 손으로 적는 칸 · 리포트 기간 보기/저장 · 11월 진단 계산(novData)을 맡는다.
// 실행 계획 칸 저장: 칸 하나씩(제목 · 학원에서 할 일 · 가정에서 할 일 · 목표, from 충돌) — 성적 영역 editor. 발송 기록 저장은 syllabus.ts sendSave(kind report).
// 리포트 기간(0044 class.report_periods — 총괄 승인 12-21): 보기 · 저장(관리) 과 11월 진단 계산(novData — reportData 가 k 0 일 때 부름).
// 11월 진단(리포트 기간 0 — 총괄 승인 12-21). 새학기 전 11월 모의고사(학기에 잇지 않은 모의고사 영역 시험)만으로 낸다.
//   학기 평가(출결·과제·과목 종합)에는 넣지 않는다 — 그래서 최종 종합점수 · 과목 막대 · 습관 · 조치 요약이 없다.
//   셈: 회차마다 환산(200) · 수학 · 과학 = 학기 회차와 같은 시험 계산(examWorld → exam_calc). 반 = 학기 시작일의 반(없으면 오늘).
//   반 평균 = 그 회를 본 학생만. 한 회라도 안 본 학생은 합계 '-', 평균은 본 회만, 안 본 회를 한 줄로 알린다.
//   커트라인 = 고른 시험의 커트라인 줄(assess.cutoffs, 학기 리포트와 같은 cutBySchool). 줄이 없으면 '커트라인 없음'.
//   사이트 11월 진단과는 화면 값 관계(평균 = 본 회 평균, 합계 = 회 합, 차이 = 학생 − 반 평균, 목표 = 1차 점수 올림)로 맞춤 — 코드 대조 아님.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { logChanges, mustOwn, same, teacherScope } from "../../lib/class_change.ts";
import { fail, numIn, str, strIn, uuidIn } from "../../lib/util.ts";
import { guideTexts } from "../../lib/send_guide.ts";
import { sendsOf } from "./syllabus.ts";
import type { Tx } from "../../lib/db.ts";
import { type MockData, mocksLoad, type TermMock, termMocks } from "../../lib/class_mock.ts";
import { K_MAX, periodsReady, termPeriods } from "../../lib/report_periods.ts";
import { termUsed } from "../../lib/weekly_rules_used.ts";
import { type Adm, admission, type Cut, cutBySchool, fullMean, gapOf, judge, mathBySchool, mathShort, SCHOOL_NAMES, SCHOOLS, schoolInRow, schoolOf } from "../../lib/weekly_admit.ts";
import { mean, type Row, type Trend } from "../../lib/weekly_eval.ts";
import { actionPlan, f1, mockTable, type Stats, strengths, vsAvg, vsCut } from "../../lib/weekly_report.ts";
import { R9, round1 } from "../../lib/round1.ts";
import { kstToday } from "../../lib/week_score.ts";
import { EV } from "../../lib/class_words.ts";
import { examWorld } from "../weekly/dashboard.ts";
import { badTook } from "../../lib/exam_calc.ts";
import { badRounds, chartFull, fullIn, noneOf } from "../../lib/report_calc.ts";
import { FULL, fullShort, fullWord } from "../../lib/mock_full.ts";
import { mustReport, reportClass, setOf } from "../../lib/report_range.ts";

/** 리포트 기간 설정 화면 자료: 기간(저장본, 없으면 3회씩 기본 — saved false) · 학기 회차 · 11월 진단에 고를 수 있는 시험 */
async function periodsView(tx: Tx, ws: string, termId: number) {
  const [term] = await tx`select ends_on::text as ends_on from class.terms where id = ${termId}`;
  const ms = await termMocks(tx, termId);
  const rounds = ms.map((m) => ({ round: m.no, date: m.date ?? "", assessment_id: m.assessment_id, title: m.title }));
  const TP = await termPeriods(tx, termId, rounds, term?.ends_on ?? null);
  return { ready: await periodsReady(tx), saved: TP.saved, periods: TP.list, rounds, choices: await novChoices(tx, ws, termId), used: await termUsed(tx, termId) };
}

/** 실행 계획 칸: 화면 이름 · 저장 한도(migration 0044 검사와 같음) */
export const PLAN_FIELDS = { title: ["제목은", 40], academy: ["학원에서 할 일은", 300], home: ["가정에서 할 일은", 300], goal: ["목표는", 120] } as const;
type PlanField = keyof typeof PLAN_FIELDS;

export default [
  /** 리포트 기간 설정(실전특강 설정 › 평가·경보 기준) 보기 */
  defineAction({
    name: "reportPeriods", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      return { ok: true, ...(await periodsView(tx, ws, t.id)) };
    },
  }),

  /** 리포트 기간 저장(관리): { term_id, periods: [{ no, name, ids }], from: [{ no, ver }] } — 전체를 한 번에 바꾼다. 빈 목록 = 3회씩으로 돌아감.
   *  no 1~9 = 학기에 이은 시험만, 0 = 11월 진단(학기에 잇지 않은 모의고사). 한 시험은 한 기간에만. from 이 지금 저장본과 다르면 쓰지 않고 { conflict }. */
  defineAction({
    name: "reportPeriodSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      if (!(await periodsReady(tx))) fail("리포트에 넣는 모의고사를 저장할 곳이 아직 준비되지 않았습니다.");
      if (!Array.isArray(body.periods) || body.periods.length > 10) fail("리포트 목록이 올바르지 않습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`report-sets|${t.course_id}`}))`; // 새 리포트 번호와 부딪치지 않게(weekly/report_set.ts 와 같은 자물쇠)
      await tx`select pg_advisory_xact_lock(hashtext(${`report-periods|${t.id}`}))`;
      const cur = await tx`select no::int as no, name, mock_ids::bigint[] as ids, ver::int as ver from class.report_periods where term_id = ${t.id} order by no`;
      const key = (a: { no: unknown; ver: unknown }[]) => a.map((x) => `${Number(x.no)}:${Number(x.ver)}`).sort().join(",");
      if (!Array.isArray(body.from) || key(body.from as { no: unknown; ver: unknown }[]) !== key(cur as unknown as { no: number; ver: number }[]))
        return { ok: true, conflict: true, ...(await periodsView(tx, ws, t.id)) };
      const termIds = new Set((await termMocks(tx, t.id)).map((m) => m.assessment_id));
      const novIds = new Set((await novChoices(tx, ws, t.id)).map((x) => x.id as number));
      const seenNo = new Set<number>(), seenId = new Set<number>();
      const next = (body.periods as Record<string, unknown>[]).map((p) => {
        const no = numIn(p.no, "리포트 번호", 0);
        if (!Number.isInteger(no) || no < 0 || no > 9) fail("리포트 번호가 올바르지 않습니다.");
        if (seenNo.has(no)) fail("같은 리포트 번호가 두 번 있습니다.");
        seenNo.add(no);
        const name = strIn(p.name, 30, "리포트 이름은", "").trim();
        if (!name) fail("리포트 이름을 넣어 주세요.");
        if (!Array.isArray(p.ids) || !p.ids.length) fail(`${name}: 모의고사를 하나 이상 고르세요.`);
        const ids = [...new Set((p.ids as unknown[]).map((v) => numIn(v, "모의고사")))];
        for (const id of ids) {
          if (no === 0 ? !novIds.has(id) : !termIds.has(id)) fail(no === 0 ? `${name}: 이 학기 평가에 넣지 않은 모의고사만 고를 수 있습니다.` : `${name}: 이 학기 평가에 넣은 모의고사만 고를 수 있습니다.`);
          if (seenId.has(id)) fail("한 모의고사는 한 리포트에만 넣을 수 있습니다.");
          seenId.add(id);
        }
        return { no, name, ids: ids.sort((a, b) => a - b) };
      });
      const had = new Map(cur.map((x) => [x.no as number, x]));
      // 옛 화면이 새로 넣는 번호가 [리포트 만들기]에서 이미 내준 번호면 새 리포트에 가려진다 — 쓰지 않고 알린다
      const [{ last }] = await tx`select report_last_no::int as last from class.terms where id = ${t.id}`;
      if (next.some((p) => p.no > 0 && p.no <= last && !had.has(p.no))) fail("리포트는 이제 학생 리포트의 [리포트 만들기]에서 만듭니다. 화면을 새로 고친 뒤 다시 해 주세요.");
      for (const x of cur) if (!next.some((p) => p.no === x.no)) await tx`delete from class.report_periods where term_id = ${t.id} and no = ${x.no}`;
      for (const p of next) {
        const h = had.get(p.no);
        if (!h) await tx`insert into class.report_periods ${tx({ term_id: t.id, no: p.no, name: p.name, mock_ids: p.ids, updated_by: me.email })}`;
        else if (h.name !== p.name || ((h.ids ?? []) as (string | number)[]).map(Number).join(",") !== p.ids.join(","))
          await tx`update class.report_periods set name = ${p.name}, mock_ids = ${p.ids}::bigint[], ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                   where term_id = ${t.id} and no = ${p.no}`;
      }
      // 바뀐 내역: 앞 기간 → 새 기간(이름 · 묶은 시험 수). 앞이 없으면 3회씩 자동이었다는 뜻
      await log(tx, me.email, "리포트 기간 저장", { term_id: t.id, from: cur.map((x) => ({ no: x.no, name: x.name, n: ((x.ids ?? []) as unknown[]).length })), periods: next.map((p) => ({ no: p.no, name: p.name, n: p.ids.length })) }, ws, "scores_weekly");
      return { ok: true, ...(await periodsView(tx, ws, t.id)) };
    },
  }),

  /** 한 학기 · 한 차수의 실행 계획 줄 · 리포트 발송 기록(학생마다) */
  defineAction({
    name: "reportExtra", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const k = numIn(body.k, "차수", 0);
      const plans = await tx`select student_id::text as student_id, line, title, academy, home, goal, ver from class.report_plans p
                             where term_id = ${t.id} and k = ${k} and not exists (select 1 from class.report_sets s where s.term_id = p.term_id and s.no = p.k and s.deleted_at is not null) order by student_id, line`;
      const g = await guideTexts(tx, t.course_id, t.id);
      return { ok: true, plans, guide: g.term || g.course, sends: (await sendsOf(tx, t, "report")).filter((s) => Number(s.k) === k) };
    },
  }),

  /** 실행 계획 칸 하나: { term_id, student_id, k, line(1~3), field, value, from } → { ver, value } 또는 { conflict, value }. 넷 다 비면 줄을 지운다 */
  defineAction({
    name: "reportPlanSave", who: { area: "scores_weekly", need: "editor" },
    // 담당 강사는 맡은 반 학생만(403 not_mine — from 이 있든 없든) — 총평(reportTextSave)과 같은 확인(총괄 결정 12-28)
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const k = numIn(body.k, "차수", 0), line = numIn(body.line, "줄");
      if (k < 0 || k > K_MAX) fail("리포트 번호가 올바르지 않습니다.");
      if (line < 1 || line > 3) fail("실행 계획은 3줄까지입니다.");
      const [e] = await tx`select class_id::int as class_id from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      if (sc) { const c = await reportClass(tx, t, k, sid, e.class_id as number | null); mustOwn(c != null && sc.classes.has(c)); }
      const f = String(body.field ?? "") as PlanField;
      if (!(f in PLAN_FIELDS)) fail("제목 · 학원 · 가정 · 목표 칸만 고칠 수 있습니다.");
      await mustReport(tx, t.id, k);
      await tx`select pg_advisory_xact_lock(hashtext(${`class-plan|${t.id}|${sid}|${k}|${line}`}))`;
      const [cur] = await tx`select title, academy, home, goal, ver from class.report_plans where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line}`;
      const now = cur ? String(cur[f]) : "";
      const [what, max] = PLAN_FIELDS[f];
      const val = strIn(body.value, max, what, now);
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      let ver = 0;
      if (cur) {
        const next = { title: String(cur.title), academy: String(cur.academy), home: String(cur.home), goal: String(cur.goal), [f]: val };
        if (Object.values(next).every((v) => v === "")) await tx`delete from class.report_plans where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line}`;
        else ver = Number((await tx`update class.report_plans set ${tx({ [f]: val })}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                                    where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line} returning ver`)[0].ver);
      } else {
        await tx`insert into class.report_plans ${tx({ term_id: t.id, student_id: sid, k, line, [f]: val, updated_by: me.email })}`;
        ver = 1;
      }
      await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "report", kind: "edit", field: `p${line}_${f}`, student_id: sid, ref_id: k, before: now, after: val, label: (await setOf(tx, t.id, k))?.name ?? `리포트 ${k}차` }]);
      await log(tx, me.email, "리포트 실행 계획 저장", { term_id: t.id, k, line, field: f }, ws, "scores_weekly");
      return { ok: true, ver, value: val };
    },
  }),
];

/** 11월 진단에 고를 수 있는 시험: 이 작업공간의 모의고사(사용 중) 중 이 학기에 잇지 않은 것. 날짜 늦은 것 먼저 */
export async function novChoices(tx: Tx, ws: string, termId: number) {
  return await tx`select a.id::int as id, a.title, a.date::text as date, a.school_year::int as school_year, a.round::int as round,
                         (select count(*)::int from assess.attempts t where t.assessment_id = a.id and t.kind = 'mock' and t.student_id is not null) as takers,
                         exists (select 1 from assess.cutoffs c where c.assessment_id = a.id) as has_cut
                  from assess.assessments a
                  where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
                    and not exists (select 1 from class.term_rounds m where m.term_id = ${termId} and m.assessment_id = a.id)
                  order by a.date nulls last, a.school_year, a.round, a.id`;
}

/** 회차 이름: 날짜 차례로 'n월 i차'(같은 달 안에서 i). 날짜가 없으면 시험 제목 */
export function novNames(list: { date: string | null; title: string }[]): string[] {
  const seen = new Map<number, number>();
  return list.map((x) => {
    if (!x.date) return x.title;
    const m = +x.date.slice(5, 7), i = (seen.get(m) ?? 0) + 1;
    seen.set(m, i);
    return `${m}월 ${i}차`;
  });
}

/** 회차 이름 묶음 글: 같은 달이면 '11월 1·2차', 아니면 ' · ' 로 잇기 */
export function novTitle(names: string[]): string {
  const m = names.map((n) => /^(\d+)월 (\d+)차$/.exec(n));
  if (names.length > 1 && m.every((x) => x && x[1] === m[0]![1])) return `${m[0]![1]}월 ${m.map((x) => x![2]).join("·")}차`;
  return names.join(" · ");
}

/** 11월 진단 리포트 자료(반 하나). ids = 기간 0 의 시험 번호 */
export async function novData(tx: Tx, ws: string, t: { id: number; course_id: number }, classId: number, ids: number[],
  tch: (sub: number) => string, saved: Map<string, string>, o?: { /** 반을 보는 날 */ on: string; /** 시험 번호 → 이 회차를 뺀 학생 */ skip: Map<number, Set<string>>; /** 만들 때 정한 명단 */ keep?: Set<string> }) {
  const [term] = await tx`select starts_on::text as starts_on from class.terms where id = ${t.id}`;
  const on = o?.on ?? (term?.starts_on as string | null) ?? kstToday();
  const rows = ids.length
    ? await tx`select a.id::int as id, a.title, a.date::text as date, a.school_year::int as school_year, a.round::int as round, a.ver::int as ver
               from assess.assessments a
               where a.id = any(${ids}::bigint[]) and a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
               order by a.date nulls last, a.id`
    : [];
  const names = novNames(rows as unknown as { date: string | null; title: string }[]);
  // 가상 회차 1..n(학기 회차 번호와 섞이지 않게 회차 id 는 900000 부터 — 칸 번호 = id × 1000)
  const list: TermMock[] = rows.map((x, i) => ({
    id: 900000 + i, no: i + 1, assessment_id: x.id as number, title: x.title as string, school_year: x.school_year as number, round: x.round as number,
    date: (x.date as string | null) ?? null, mock_date: (x.date as string | null) ?? null, on_date: null, rank_basis: "course", ver: x.ver as number,
  }));
  const mocks: MockData = (await mocksLoad(tx, list)).map((x) => ({ ...x, skip: o?.skip.get(x.m.assessment_id) ?? new Set<string>() }));
  const W = await examWorld(tx, t, mocks, o?.keep);
  const R = list.map((x) => x.no), nameOf = (m: number) => names[m - 1] ?? `${m}회`;
  const head = { names: Object.fromEntries(R.map((m) => [m, nameOf(m)])), rounds: R, title: novTitle(names) };
  if (!R.length) return { ...head, reports: [], students: [], cut: {}, noCut: true, on };

  // 커트라인(시험마다 줄 → 학교 그룹)
  const cut: Cut = {}, cutMath: Cut = {}, top = (no: number) => W.convMax(no).m ?? 0;
  const cutRows = await tx`select assessment_id::int as aid, name, math::float as math, sci::float as sci, total::float as total
                           from assess.cutoffs where assessment_id = any(${list.map((x) => x.assessment_id)}::bigint[]) order by sort, id`;
  for (const m of list) {
    const rs = cutRows.filter((c) => c.aid === m.assessment_id) as unknown as { name: string; math: number | null; sci: number | null; total: number | null }[];
    if (rs.length) { cut[m.no] = cutBySchool(rs); cutMath[m.no] = mathBySchool(rs); }
  }
  // 지원 가능 표(사이트 11월 진단 꼴): 학교가 아니라 커트라인 줄(그룹) 하나씩 — 안전선 평균 = 학생이 본 회 가운데 그 줄이 있는 회의 값 평균(수학 + 과학, 둘 다 비면 총점)
  const gnames: string[] = [];
  for (const c of cutRows) if (!gnames.includes(c.name as string)) gnames.push(c.name as string);
  const cv = (c: Record<string, unknown>) => c.math != null || c.sci != null ? Number(c.math ?? 0) + Number(c.sci ?? 0) : c.total as number | null;
  const noCut = !cutRows.some((c) => cv(c) != null); // 값이 있는 줄이 아예 없음(줄은 있는데 이름이 학교와 안 이어진 것은 cut 이 말함 — 틀128)
  const grpOfRow = (r: Row & { hope1: string; hope2: string }) => gnames.map((name) => {
    const hope = [r.hope1, r.hope2].map((h, i) => (h && schoolInRow(h, name) ? i + 1 : 0)).filter(Boolean);
    const xs = r.trend.map((t) => ({ t, c: cutRows.find((c) => c.aid === list[t.round - 1]?.assessment_id && c.name === name) })).filter((x) => x.c && cv(x.c) != null);
    if (!xs.length) return { name, cut: null, stu: null, m: null, pv: null, hope };
    const c = mean(xs.map((x) => cv(x.c!) as number))!, s = mean(xs.map((x) => x.t.comp))!;
    const full = fullMean(xs.map((x) => x.t)), m = gapOf(s, c, full);
    return { name, cut: c, stu: s, m, ...judge(m, full, () => mathShort(xs.map((x) => ({ t: x.t, line: x.c!.math as number | null })), top)), hope, ...(full === FULL ? {} : { full }) };
  });

  // 반 학생(학기 시작일의 반) · 회차 값
  const studs = W.enr.filter((e) => W.track.classOn(e.student_id as string, on) === classId)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "ko") || Number(a.name_no) - Number(b.name_no));
  const blank = (s: Record<string, unknown>): Row => ({
    student_id: s.student_id as string, name: s.name as string, name_no: s.name_no as number, comp: {}, sub: {}, math: null, sci: null, final: null, weak: null, rank: 0,
    note: 0, ntM: 0, ntS: 0, ntBy: { m: {}, s: {} }, agg: { att: null, hw: null, test: null, act: 0 }, trend: [], raw: {}, mockMath: null, mockSci: null,
    mockRecent: null, mock100: 0, mockPart: [], nrec: 0,
  });
  const nums = (a: (number | null)[]) => a.filter((v): v is number => v != null);
  const rs: (Row & { hope1: string; hope2: string; adm: Adm[] })[] = studs.map((s) => {
    const r = blank(s);
    for (const no of R) {
      const o = W.ofEval(no, r.student_id);
      if (!o && badTook(W.statsOf(no), r.student_id)) r.raw[no] = {}; // 비율 오류: 성적표에 원점수만
      if (!o || o === "skip") continue;
      r.trend.push({ round: no, math: o.math, sci: o.sci, comp: o.comp, ...(o.part ? { part: o.part } : {}), ...(o.full ? { full: o.full } : {}) });
      r.raw[no] = {};
    }
    r.mockMath = mean(nums(r.trend.map((x) => x.math))); r.mockSci = mean(nums(r.trend.map((x) => x.sci)));
    r.mockRecent = mean(r.trend.map((x) => x.comp));
    return Object.assign(r, { hope1: String(s.hope1 ?? ""), hope2: String(s.hope2 ?? ""), adm: admission(r.trend, cut, SCHOOL_NAMES, { cut: cutMath, top }) });
  });
  const took = rs.filter((r) => r.trend.length);
  const avg = (f: (r: Row) => number | null) => mean(nums(took.map(f)));
  const st: Stats = {
    n: took.length, sub: {}, math: null, sci: null, final: null, mockMath: avg((r) => r.mockMath), mockSci: avg((r) => r.mockSci), mockRecent: avg((r) => r.mockRecent),
    note: null, ntM: null, ntS: null, test: null, hw: null, act: null, att: null, round: {},
  };
  // 반 평균: 그 회를 본 학생만
  for (const no of R) {
    const v = took.map((r) => r.trend.find((x) => x.round === no)).filter((x): x is Trend => !!x);
    if (v.length) st.round[no] = { comp: mean(v.map((x) => x.comp))!, math: mean(nums(v.map((x) => x.math))), sci: mean(nums(v.map((x) => x.sci))) };
  }
  const full = fullIn(W);
  const shorts = names.map((n) => n.replace(/^\d+월 /, "")), sumLabel = `${shorts.join("·").replace(/차·/g, "·")} 합계 (${round1(R.reduce((p, m) => p + full(m), 0))})`;
  const clsSum = R.every((m) => st.round[m]) ? R.reduce((p, m) => p + st.round[m].comp, 0) : null;
  const dateOf = (m: number) => list[m - 1]?.date ?? "";
  const reports: Record<string, unknown>[] = [];
  for (const r of took) {
    const pm = (f: "comp" | "math" | "sci") => mean(nums(r.trend.map((x) => x[f])));
    const pc = (f: "comp" | "math" | "sci") => mean(nums(r.trend.map((x) => st.round[x.round] ? st.round[x.round][f] : null)));
    const none = R.filter((m) => !r.trend.some((x) => x.round === m)), off = none.filter((m) => mocks[m - 1].skip.has(r.student_id)).map(nameOf), err = none.filter((m) => badTook(W.statsOf(m), r.student_id)).map(nameOf), un = none.map(nameOf).filter((x) => !off.includes(x) && !err.includes(x)), miss = none.map(nameOf);
    const part = r.trend.filter((x) => x.part).map((x) => x.round);
    const sum = miss.length ? null : r.trend.reduce((p, x) => p + x.comp, 0);
    const g1 = schoolOf(r.hope1), h1: Adm | null = g1 != null ? r.adm[g1] : null;
    const grp = grpOfRow(r), rec = grp.find((g) => g.pv === "안전") ?? [...grp].filter((g) => g.m != null).sort((a, b) => R9(b.m!) - R9(a.m!))[0];
    const sw = strengths(r, st, [], nameOf, undefined, undefined, undefined, full);
    const x = pm("comp"), y = pc("comp");
    const plan = actionPlan(r, st, r.adm, [], r.hope1, tch, { rn: nameOf, full, keep: `${EV} 종합 ${f1(x)}점 이상 유지` });
    const auto = novSummary(r.name, head.title, x, y, sw, fullWord(r.trend.map((t) => t.round), full, nameOf), !!o);
    reports.push({
      student_id: r.student_id, name: r.name, ...W.track.sciMark(r.student_id, on), n: took.length, hope1: r.hope1, hope2: r.hope2,
      summary: { text: saved.get(r.student_id) ?? auto, auto, saved: saved.has(r.student_id) },
      kpi: [
        { l: `${EV} 환산 총점 (${fullShort(r.trend.map((t) => t.round), full)})`, v: x, c: y, part }, { l: `${EV} 수학 (100)`, v: pm("math"), c: pc("math"), part },
        { l: `${EV} 과학 (100 환산)`, v: pm("sci"), c: pc("sci"), part }, { l: sumLabel, v: sum, c: clsSum, sum: true },
      ],
      miss, missNote: miss.length ? `${[un.length ? `${un.join(" · ")} ${EV}를 보지 않아` : "", off.length ? `${off.join(" · ")} ${EV}는 이 학생 셈에서 빼 두어` : "", err.length ? `${err.join(" · ")} ${EV}는 환산 비율이 잘못돼(비율 오류) 환산 점수를 내지 않아` : ""].filter(Boolean).join(", ")} 평균은 본 회차만으로 냈고, 합계는 비워 두었습니다.` : "",
      chart: {
        rounds: R, from: R[0], to: R[R.length - 1], me: r.trend.map((t) => ({ round: t.round, comp: t.comp })),
        avg: R.filter((m) => st.round[m]).map((m) => ({ round: m, comp: st.round[m].comp })),
        cut: g1 != null ? R.filter((m) => cut[m] && cut[m][g1] != null).map((m) => ({ round: m, value: cut[m][g1] as number })) : [],
        ...chartFull(W, R),
      },
      chartNote: novChartNote(r.trend, st, nameOf, h1, r.hope1),
      good: sw.good.map((s) => s.t), bad: sw.bad.map((s) => s.t),
      mock: mockTable(r, R[0], R[R.length - 1], W.partSubjects, W.statsOf, dateOf, R),
      adm: r.adm, grp, rec: rec ? { gname: rec.name, pv: rec.pv } : null, hopeG: [schoolOf(r.hope1), schoolOf(r.hope2)],
      plan,
    });
  }
  return {
    ...head, on, cut, noCut, groups: SCHOOL_NAMES, schools: SCHOOLS, st: { round: st.round, sum: clsSum },
    students: rs.map((r) => ({ student_id: r.student_id, name: r.name, ...W.track.sciMark(r.student_id, on), has: r.trend.length > 0, ...noneOf(W, R, r.student_id, r.trend.length > 0) })), reports, ...badRounds(W, R, nameOf),
  };
}

/** 총평 자동 문안(사이트 11월 진단 글 꼴) */
function novSummary(name: string, title: string, x: number | null, y: number | null, sw: { good: { s: string }[]; bad: { s: string; g?: string }[] }, full: string, made = false) {
  let s = `${name} 학생은 ${made ? "" : "새학기 전 "}${title} ${EV}에서 ${EV} 종합 평균 ${f1(x)}점(${full})으로 ${vsAvg(x, y)}. `;
  if (sw.good[0]) s += `가장 큰 강점은 ${sw.good[0].s}이고, `;
  if (sw.bad[0]) s += `${sw.bad[0].s} 부분은 보완이 필요합니다. `; else if (sw.good[0]) s += "뚜렷한 약점 없이 고르게 유지되고 있습니다. ";
  s += `${made ? "다음" : "새학기 첫"} 리포트까지 ${sw.bad[0]?.g ?? "지금의 흐름을 유지하는 것"}이 목표입니다.`;
  return s;
}

/** 차트 아래 설명(학기 chartNote 와 같은 꼴, 회차 이름만 11월) */
function novChartNote(trend: Trend[], st: Stats, nameOf: (m: number) => string, h1: Adm | null, hope1: string) {
  const pm = mean(trend.map((t) => t.comp)), c = mean(trend.map((t) => st.round[t.round]?.comp).filter((v): v is number => v != null));
  return `${trend.map((t) => nameOf(t.round)).join(" · ")} ${EV} 환산 총점은 ${trend.map((t) => f1(t.comp)).join(" → ")}점이고, 평균 ${f1(pm)}점은 ${vsAvg(pm, c)}.${vsCut(h1, hope1)}`;
}
