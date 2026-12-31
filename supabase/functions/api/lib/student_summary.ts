// 학생 한 명 화면의 탭 상태 한 줄(뼈대 확정 3절 — 탭 이름 아래 그 일의 지금 상태, 기록 없는 탭은 흐리게).
// studentGet(학생 기본 응답, areas/students/actions.ts)에 붙인다. 원장님 결정(차례 4 정할 것 셋째): 화면을 열 때마다 탭 조회 셋(studentScores·studentClass·studentAdmission)을 다 부르지 않고
//   서버 동작 이름을 새로 만들지 않으며(handler.ts 그대로), 묶음마다 자료 질의 한 번, 볼 수 없는 묶음은 요약도 null.
// 권한·고르는 줄은 탭 조회(records.ts)와 같다 — 같은 학생이면 요약의 '기록 있음'과 탭의 줄이 어긋나지 않게:
//   모의고사 = mockScoresFor 가 고르는 시험(응시 줄이 있는 쓰는 모의고사) · 내신 = naesinRowsOfStudent 의 줄(지운 줄 빼고, 지금 운영 센터 · 권한 센터)
//   실전특강 = studentClass 의 수강 줄(수업 열람이면 전부, 성적·주말반만이면 반에 수강 중인 줄) · 입시 = studentAdmission 의 등록 줄(입시 권한 센터 안)
// 권한 확인(areaOpen)과 내신 칸 확인(naesinReady — 한 번 있으면 기억)은 탭 조회와 같은 함수를 쓰고, 자료 질의 수에는 세지 않는다.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { inCenters } from "./perm.ts";
import { areaOpen } from "./area_open.ts";
import { diagRowsOf } from "./diag_student.ts";
import { naesinReady } from "./naesin_rows.ts";
import { ADM_WS_SET, AREA as ADM_AREA, trackOfWs } from "./admission_scope.ts";
import { classTextCol, ready0060 } from "./class_sci.ts";

export interface AdmSum {
  school_year: number; work_manage: boolean; is_reference: boolean; files: number; diag_at: string | null;
  essay_status: string; essay_at: string | null; iq_sets: number; iq: number; target: string;
  result_1st: string; result_2nd: string; result_final: string; gifted_school: string; gifted_1st: string; gifted_2nd: string; gifted_final: string;
}
export interface TabSummary {
  mock: { n: number; last: string } | null;
  naesin: { n: number; last: { school_year: number; semester: number; period: string } | null } | null;
  /** 이은 온라인 진단 응시 수와 가장 늦은 응시일 */
  diag: { n: number; last: string } | null;
  class: { n: number; now: string } | null;
  admission: { registered: boolean; tracks: AdmSum[] } | null;
}

export async function tabSummary(tx: Tx, me: Me, ws: string, sid: string, centerId: number | null): Promise<TabSummary> {
  const ma = await areaOpen(tx, me, ws, "scores_mock");
  const na = await areaOpen(tx, me, ws, "scores_naesin");
  const seeClass = !!(await areaOpen(tx, me, ws, "class")), seeEval = !!(await areaOpen(tx, me, ws, "scores_weekly"));
  const aa = ADM_WS_SET.has(ws) ? await areaOpen(tx, me, ws, ADM_AREA) : null;

  let mock: TabSummary["mock"] = null;
  if (ma) {
    const [r] = await tx`select count(*)::int as n, coalesce((array_agg(a.title order by a.school_year desc, a.round desc, a.id desc))[1], '') as last
      from assess.assessments a
      where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
        and exists (select 1 from assess.attempts t where t.assessment_id = a.id and t.student_id = ${sid})`;
    mock = { n: r.n as number, last: r.last as string };
  }

  let naesin: TabSummary["naesin"] = null;
  if (na) {
    naesin = { n: 0, last: null };
    if (await naesinReady(tx)) {
      const ids = na.center_ids;
      const [r] = await tx`select count(*)::int as n,
          (array_agg(json_build_object('school_year', x.school_year, 'semester', x.semester, 'period', x.period)
             order by x.school_year desc, x.semester desc, (x.period = '기말') desc))[1] as last
        from assess.assessments x join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
             join org.centers c on c.id = x.center_id and c.workspace_id = ${ws} and c.kind = 'current' and c.active
        where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and a.student_id = ${sid}
          and (${ids === null} or x.center_id = any(${ids ?? []}::bigint[]))`;
      naesin = { n: r.n as number, last: (r.last ?? null) as { school_year: number; semester: number; period: string } | null };
    }
  }

  let diag: TabSummary["diag"] = null;
  if (await areaOpen(tx, me, ws, "scores_diag")) {
    const rows = await diagRowsOf(tx, ws, sid);
    diag = { n: rows.length, last: rows[0]?.date ?? "" };
  }

  let cls: TabSummary["class"] = null;
  if (seeClass || seeEval) {
    // 보이는 줄: 수업 열람이면 전부, 아니면 반에 든 줄만(studentClass 와 같음). 지금 = 쓰는 과정에 든 첫 줄(수강 중 먼저 — 탭의 차례). 휴회도 든 것 — 수강 중인 과정이 하나도 없으면 뒤에 '· 휴회'(총괄 결정 01-01)
    const [r] = await tx`select count(*) filter (where ${seeClass} or (e.status <> 'left' and e.class_id is not null))::int as n,
        coalesce((array_agg(c.name || coalesce(' · ' || nullif(${classTextCol(tx, await ready0060(tx))}, ''), '') || case when e.status = 'paused' then ' · 휴회' else '' end order by (e.status = 'active') desc, c.sort, c.name)
          filter (where e.status <> 'left' and c.active and (${seeClass} or e.class_id is not null)))[1], '') as now
      from class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws} left join class.classes k on k.id = e.class_id
      where e.student_id = ${sid}`;
    cls = { n: r.n as number, now: r.now as string };
  }

  let admission: TabSummary["admission"] = null;
  // 입시 권한의 센터 범위 밖이면 등록 여부와 상관없이 null(studentAdmission 과 같이 등록했는지조차 알리지 않음)
  if (aa && inCenters(aa, centerId)) {
    const rows = await tx`select t.school_year, coalesce(p.work_manage, true) as work_manage, coalesce(p.is_reference, false) as is_reference,
        (select count(*)::int from admission.record_files f where f.student_id = t.student_id and f.status = 'active') as files,
        (select max(d.created_at) from admission.diagnoses d where d.student_id = t.student_id and d.status = 'active') as diag_at,
        coalesce(p.essay_status, '작성전') as essay_status, (select max(e.saved_at) from admission.essays e where e.track_id = t.id) as essay_at,
        (select count(*)::int from admission.interviews i where i.track_id = t.id) as iq_sets,
        (select coalesce(sum(jsonb_array_length(i.questions_json)), 0)::int from admission.interviews i where i.track_id = t.id) as iq,
        coalesce((select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1), '') as target,
        coalesce(p.result_1st, '') as result_1st, coalesce(p.result_2nd, '') as result_2nd, coalesce(p.result_final, '') as result_final,
        coalesce(p.gifted_school, '') as gifted_school, coalesce(p.gifted_1st, '') as gifted_1st, coalesce(p.gifted_2nd, '') as gifted_2nd, coalesce(p.gifted_final, '') as gifted_final
      from people.student_tracks t left join admission.profiles p on p.track_id = t.id
      where t.student_id = ${sid} and t.track = ${trackOfWs(ws)}
      order by t.school_year desc`;
    admission = { registered: rows.length > 0, tracks: rows as unknown as AdmSum[] };
  }
  return { mock, naesin, diag, class: cls, admission };
}
