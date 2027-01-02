// 성적 › 모의고사 › 성적 추이(영역 scores_mock, 열람 이상): 한 학년도의 모든 시험을 한 번에 보낸다. 원본 trendData(L1485~L1496)가 시험마다 examGet 하던 것과 같은 자료.
// 계산은 화면이 계산 파일(lib/mock_calc.ts — 서버와 같은 파일)로 한다(원본도 화면에서 calc). 서버는 계산하지 않고 자료와 학생 정보만 준다.
// 학생은 명부 학생 번호로 묶는다(D-01). 보존용 기록은 학생 목록에 넣지 않지만 그 시험의 석차·백분위 계산에는 들어가야 하므로 점수는 보낸다
// (이름은 mockGet 과 같게 입력·관리 권한에게만). 반 = 지금 쓰는 실전특강 과정에서 수강 중인 반(반 배정), 센터 = 학생의 지금 센터.
// mockScoresOf: 수업 화면(평가 대시보드·학생 리포트)이 학생의 모의고사 성적을 읽기만 한다(문서 61). 회차 연결 없이 학생·시험 기준.
//   점수 입력은 성적 › 모의고사 한 곳. 권한도 성적·모의고사 열람이라 수업 권한만으로는 모의고사 점수가 보이지 않는다.
//   석차·백분위는 성적 › 모의고사 종합성적과 같은 계산(calc, 시험 전체 응시자 — 보존용 기록 포함).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail } from "../../lib/util.ts";
import { calc } from "../../lib/mock_calc.ts";
import { type Exam, examOf, loadSheets, sheetsOut, stuSum, toCalc } from "../../lib/mock_data.ts";
import { sameNamesOf } from "../../lib/same_name.ts";
import { yearOf } from "./exams.ts";
import { classTextCol, examClassSum, ready0060 } from "../../lib/class_sci.ts";

const AREA = "scores_mock";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_STUDENTS = 60, MAX_EXAMS = 30;

export default [
  defineAction({
    name: "mockTrend", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const year = yearOf(body.school_year);
      const seeKeep = ROLE_RANK[access!.role] >= ROLE_RANK.editor;
      const list = await tx`select id::int as id, workspace_id, school_year, round, title, date::text as date, config, in_mock_total, status, ver, updated_at, updated_by
                             from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active' and school_year = ${year} order by round, id`;
      const people = await stuSum(tx, list.map((e) => e.id as number)); // 이름보다 먼저 읽는다(나중에 읽으면 그사이 고친 이름이 빠진 채 새 번호만 간다)
      // 시험들을 한꺼번에 읽는다(sheetsOut — 질의 수가 시험 수와 상관없음). 응답 순서·값은 차례로 읽을 때와 같다(시험으로 고정)
      const exams = await sheetsOut(tx, list as unknown as Exam[], seeKeep);
      // 종합성적(반 칸)이 보고 있는 시험, 또는 성적 추이("year" = 이 학년도 시험 전부): 그 응시자들의 반을 줄인 값. 반보다 먼저 읽는다(나중에 읽으면 그사이 옮긴 반이 빠진 채 새 값만 간다)
      const ids = list.map((e) => e.id as number), on = body.classes_of === "year" ? ids : ids.filter((id) => id === Number(body.classes_of));
      const sum = on.length ? { classes: await examClassSum(tx, ws, on) } : {};
      const sids = [...new Set(exams.flatMap((x) => x.takers.map((t) => t.student_id).filter((v): v is string => !!v)))];
      const r60 = await ready0060(tx); // 과학 반이 다르면 '수학 W1 · 과학 W2'(0060)
      const students = sids.length ? await tx`
        select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, coalesce(c.name, '') as center, coalesce(c.kind, '') as center_kind,
               coalesce((select array_agg(distinct ${classTextCol(tx, r60)}) from class.enrollments e join class.courses c on c.id = e.course_id join class.classes k on k.id = e.class_id
                         where e.student_id = s.id and e.status = 'active' and c.active and c.workspace_id = ${ws}), '{}') as classes
        from people.students s left join org.centers c on c.id = s.center_id
        where s.workspace_id = ${ws} and s.id = any(${sids}::uuid[]) order by s.name, s.name_no` : [];
      const tags = await sameNamesOf(tx, sids); // 이 학년도 시험들의 응시자를 한 명단으로
      return { ok: true, school_year: year, people, ...sum, exams: exams.map((x) => ({ exam: x.exam, items: x.items, cutoffs: x.cutoffs, takers: x.takers })), students: students.map((s) => ({ ...s, tag: tags[s.id as string] ?? "" })) };
    },
  }),

  /** 학생 번호 목록 → 그 학생들이 본 모의고사(삭제 안 된 것, 최근 시험부터 30개까지)마다 수학 계·과학 계·총점·환산·석차/응시자 수. 이름은 보내지 않는다(화면이 이미 앎). */
  defineAction({
    name: "mockScoresOf", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const raw = Array.isArray(body.student_ids) ? body.student_ids : [];
      const ids = [...new Set(raw.map((x) => String(x ?? "")))];
      if (ids.some((x) => !UUID.test(x))) fail("학생 번호가 올바르지 않습니다.");
      if (ids.length > MAX_STUDENTS) fail(`학생은 한 번에 ${MAX_STUDENTS}명까지 볼 수 있습니다.`);
      return { ok: true, ...(await mockScoresFor(tx, ws, ids)) };
    },
  }),
];

/** mockScoresOf 의 계산 — 학생 한 명 화면 [성적] 탭(areas/students/records.ts)도 이것을 그대로 부른다(같은 학생·같은 시험은 어느 화면에서나 같은 값).
 *  ids 는 확인한 학생 번호(UUID). 권한 확인은 부르는 쪽이 한다(scores_mock 열람). */
export async function mockScoresFor(tx: Tx, ws: string, ids: string[]) {
  if (!ids.length) return { exams: [], rows: [] };
  const list = await tx`select a.id::int as id from assess.assessments a
                        where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
                          and exists (select 1 from assess.attempts t where t.assessment_id = a.id and t.student_id = any(${ids}::uuid[]))
                        order by a.school_year desc, a.round desc, a.id desc limit ${MAX_EXAMS}`;
  const want = new Set(ids);
  const exams: Record<string, unknown>[] = [], rows: Record<string, unknown>[] = [];
  // 시험들을 한꺼번에 읽는다(한 연결에 질의를 이어 보내 왕복을 줄임 — 검수 R8kP 중간-2). 계산·결과 순서는 시험 순서 그대로
  //   시험 한 장(문항 · 커트라인 · 응시 줄 · 점수)은 시험 수와 상관없이 질의 5번으로(loadSheets — 시험마다 5번이면 시험 수 × 5 왕복)
  const es = await Promise.all(list.map((x) => examOf(tx, ws, x.id)));
  const sheets = await loadSheets(tx, es.map((e) => e.id));
  const loaded = es.map((e) => ({ e, sh: sheets.get(e.id)! }));
  for (const { e, sh } of loaded) {
    const k = calc(toCalc(e, sh)); // toCalc 는 응시 줄마다 이름 칸을 채우므로 k.rows 순서 = sh.takers 순서
    const conv = k.cols.conv;
    exams.push({ id: e.id, school_year: e.school_year, round: e.round, title: e.title, date: e.date ?? "", in_mock_total: e.in_mock_total,
      n: conv.n, max: { mt: k.max.mt, st: k.max.st, tot: k.max.tot, conv: k.max.ct } });
    sh.takers.forEach((t, i) => {
      if (!t.student_id || !want.has(t.student_id)) return;
      const r = k.rows[i];
      rows.push({ exam_id: e.id, student_id: t.student_id, mt: r.mt, st: r.st, tot: r.tot, conv: r.conv, rank: conv.rk[i], pct: conv.pct[i] });
    });
  }
  return { exams, rows };
}
