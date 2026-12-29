// 성적 › 내신 결과(5-C): 통계·학교별 추이·학생별 추이·우수자 명단이 쓰는 원자료(원본 resultQuery S-35 — 원본도 서버는 줄만 주고 화면에서 계산).
// 계산은 lib/naesin_calc.ts(화면과 같은 파일) — 서버는 한 센터·한 과목(·한 학년도)의 삭제 안 된 줄을 회차 순서로 준다.
// 권한: 열람(scores_naesin). 센터 범위는 lib/naesin_scope.ts. 담당자별 통계·우수자 실명 보기(관리)는 화면이 권한으로 가린다 —
//   이름·담당자 글자는 열람 권한자가 성적 입력 표(naesinExamGet)에서 이미 보는 값이라 서버가 따로 빼지 않는다(원본도 같은 자료를 누구에게나 줌).
// 이 파일은 areas/naesin/exams.ts 가 같이 내보낸다(handler.ts 를 고치지 않으려고).
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { naesinCenter, naesinCenters, subjectIn, yearIn } from "../../lib/naesin_scope.ts";
import { naesinReady } from "../../lib/naesin_rows.ts";
import { sameNamesOf } from "../../lib/same_name.ts";

/** 학생 한 명의 내신 줄(학생 한 명 화면 [성적] 탭, areas/students/records.ts). naesinQuery 와 같은 칸·같은 조건(삭제 안 된 줄, 쓰는 시험)에
 *  센터 범위만 naesinCenters(그 계정이 내신 화면에서 고를 수 있는 센터)로. 내신 화면으로 건너갈 값(exam_id·center_id·subject·school_year)을 같이 준다.
 *  계산(통계·추이)은 하지 않는다 — 화면이 lib/naesin_calc.ts 로(내신 화면과 같은 계산). 0014 전 서버면 빈 목록. */
export async function naesinRowsOfStudent(tx: Tx, ws: string, access: AreaAccess, studentId: string) {
  if (!(await naesinReady(tx))) return [];
  const cids = await naesinCenters(tx, ws, access);
  if (!cids.length) return [];
  return await tx`
    select x.id::int as exam_id, x.center_id::int as center_id, coalesce(c.name, '') as center, x.subject,
           x.school_year, x.semester, x.period, a.school_id::int as school_id, coalesce(sc.name, a.school_name_at) as school_name,
           coalesce(sc.level, left(a.grade_at, 1)) as level, right(a.grade_at, 1)::int as grade,
           a.score::float8 as score, a.status, a.teacher_name, a.achievement, a.rank_grade, a.memo, a.detail_subject
    from assess.assessments x join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
         left join org.schools sc on sc.id = a.school_id left join org.centers c on c.id = x.center_id
    where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and a.student_id = ${studentId}
      and x.center_id = any(${cids}::bigint[])
    order by x.school_year desc, x.semester desc, (x.period = '기말') desc, x.subject, a.id`;
}

export default [
  defineAction({
    // body: center_id · subject · school_year(빼면 전 학년도 — 추이용). 줄 순서 = 회차(학년도·학기·중간→기말) → 학교 순서 → 학년 → 이름 → 번호 → 줄 번호.
    //   학교별 추이의 '기록 많은 학교 8곳'이 같은 줄 수일 때 이 순서에서 먼저 나온 학교가 앞(원본은 서버 순서를 따름, 53번 17절).
    name: "naesinQuery", who: { area: "scores_naesin", need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const subj = await subjectIn(tx, cid, b.subject);
      const year = b.school_year == null || b.school_year === "" ? null : yearIn(b.school_year);
      const rows = await tx`
        select x.school_year, x.semester, x.period, a.school_id::int as school_id, coalesce(sc.name, a.school_name_at) as school_name,
               coalesce(sc.level, left(a.grade_at, 1)) as level, right(a.grade_at, 1)::int as grade,
               a.student_id::text as student_id, coalesce(s.name, a.taker_name, '') as name, coalesce(s.name_no, a.taker_no, 0)::int as name_no,
               a.score::float8 as score, a.status, a.teacher_name, a.achievement, a.rank_grade, a.memo, a.detail_subject
        from assess.assessments x join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
             left join org.schools sc on sc.id = a.school_id left join people.students s on s.id = a.student_id
        where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = ${cid} and x.subject = ${subj.name}
          and (${year === null} or x.school_year = ${year ?? 0})
        order by x.school_year, x.semester, (x.period = '기말'), sc.sort, school_name, a.grade_at, name, name_no, a.id`;
      // tag = 같은 이름 구별 글(이 줄들의 학생을 명단으로 놓고). 명부 밖 보존용 줄에는 싣지 않는다(화면이 옛 이름 글자 그대로 보인다)
      const tags = await sameNamesOf(tx, [...new Set(rows.flatMap((r) => (r.student_id ? [r.student_id as string] : [])))]);
      return { ok: true, rows: rows.map((r) => (r.student_id ? { ...r, tag: tags[r.student_id] ?? "" } : r)) };
    },
  }),
];
