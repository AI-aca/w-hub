// 성적 › 모의고사 › 성적 추이(영역 scores_mock, 열람 이상): 한 학년도의 모든 시험을 한 번에 보낸다. 원본 trendData(L1485~L1496)가 시험마다 examGet 하던 것과 같은 자료.
// 계산은 화면이 계산 파일(lib/mock_calc.ts — 서버와 같은 파일)로 한다(원본도 화면에서 calc). 서버는 계산하지 않고 자료와 학생 정보만 준다.
// 학생은 명부 학생 번호로 묶는다(D-01). 보존용 기록은 학생 목록에 넣지 않지만 그 시험의 석차·백분위 계산에는 들어가야 하므로 점수는 보낸다
// (이름은 mockGet 과 같게 입력·관리 권한에게만). 반 = 지금 쓰는 실전특강 과정에서 수강 중인 반(반 배정), 센터 = 학생의 지금 센터.
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { examOf, sheetOut } from "../../lib/mock_data.ts";
import { yearOf } from "./exams.ts";

const AREA = "scores_mock";

export default [
  defineAction({
    name: "mockTrend", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const year = yearOf(body.school_year);
      const seeKeep = ROLE_RANK[access!.role] >= ROLE_RANK.editor;
      const ids = await tx`select id::int as id from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active' and school_year = ${year} order by round, id`;
      const exams = [];
      for (const r of ids) exams.push(await sheetOut(tx, await examOf(tx, ws, r.id), seeKeep));
      const sids = [...new Set(exams.flatMap((x) => x.takers.map((t) => t.student_id).filter((v): v is string => !!v)))];
      const students = sids.length ? await tx`
        select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, coalesce(c.name, '') as center, coalesce(c.kind, '') as center_kind,
               coalesce((select array_agg(distinct cl.name) from class.enrollments e join class.courses co on co.id = e.course_id join class.classes cl on cl.id = e.class_id
                         where e.student_id = s.id and e.status = 'active' and co.active and co.workspace_id = ${ws}), '{}') as classes
        from people.students s left join org.centers c on c.id = s.center_id
        where s.workspace_id = ${ws} and s.id = any(${sids}::uuid[]) order by s.name, s.name_no` : [];
      return { ok: true, school_year: year, exams: exams.map((x) => ({ exam: x.exam, items: x.items, cutoffs: x.cutoffs, takers: x.takers })), students };
    },
  }),
];
