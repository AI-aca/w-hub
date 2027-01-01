// 입시 › 학생 목록(통계·필터 원자료)·학생 한 명. 6-3. 7단계: 작업공간 B(외고·국제고)는 같은 목록에 학급·담당 1칸·160점 칸을 더한다(등록 구분 = trackOfWs). 6-8: 과학고 사이트 대시보드의 칸(합불 3칸·지원학교·담당·참고용)을 같은 목록에 더함(목록은 하나).
// 원본: 생기부분석(7f88baf) viewList·viewStudent + 서버 listStudents·listRecordFiles·listAnalyses.
// 대상 = '영재학교·과학고' 등록 학생만(lib/admission_scope.ts). 등록 줄(입시 학년도)마다 한 줄 — 학년도 고르기는 등록 줄의 학년도(카드 '중복 정리' 2).
//   처음 화면은 관리 중(active) 등록만, 끝낸 등록(지난 학년도)·보관한 학생은 '끝낸 학생도 보기'를 켰을 때만(57번 5절).
//   점수·관문은 학생마다 가장 최근 진단 1건(원본 listStudents 와 같음). 숨긴 진단·숨긴 생기부(hide.ts)는 빼고 센다 — 숨기면 앞 진단으로 돌아감(없으면 진단 전). 학생 기본 정보·메모는 [학생] 것을 그대로 읽어 보인다(고치기는 [학생]에서만).
//   끝나지 않은 작업(진행 중·다음 단계 대기)이 있으면 그 상태를 함께 보낸다(목록의 '진단 중'·'진단 대기' 표시, 재검수 낮음 3).
//   그 작업은 끝나지 않은 작업만 한 번 훑어 학생마다 가장 최근 것을 붙인다(6-6: 학생 줄마다 작업 표를 다시 훑던 모양을 바꿈 — 결과는 같음, 서버 시험·52번 4-6 측정).
//   올린 사람·진단한 사람은 계정 이름만 보낸다(이메일은 화면에 보내지 않음, 5-D 분석과 같게 — 검수 낮음 1). 이름이 없으면 빈 값 → 화면 '이름 없음'.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { admStudent, admWs, AREA, centerIds, isForeign, onlyStudent, scoringOf, trackOfWs } from "../../lib/admission_scope.ts";
import { recordReady, runningJob } from "../../lib/admission_job.ts";
import { aiReady } from "../../lib/admission_ai.ts";
import { UNASSIGNED } from "../../lib/admission_essaysave.ts";
import { workCounts, type WorkCounts } from "../../lib/admission_work.ts";
import { missingTermsOf } from "../../lib/admission_score.ts";
import { FO_MIN_TEXT } from "../../lib/admission_foai.ts";
import { askCol, ownerCols, ownerOut, type OwnerRow } from "../../lib/admission_owner.ts";
import { withSame } from "../../lib/same_tag.ts";
import { noTermsFo } from "../../lib/admission_foreign.ts";

/** 학생 목록 원자료(등록 줄마다 한 줄, 가장 최근 진단·끝나지 않은 작업 포함). 학생 목록 화면(admList)과 첫 화면(areas/core/home.ts)이 같이 쓴다. */
export async function admRows(tx: Tx, ws: string, ids: number[] | null, withDone: boolean, only: string | null) {
  return await tx`
        select t.id::int as track_id, s.id::text as student_id, s.name, s.name_no, s.center_id::int as center_id, s.school_name,
               t.school_year, t.status as track_status, s.status as student_status, t.ver as track_ver,
               coalesce(p.ver, 0) as ver, coalesce(p.is_reference, false) as is_reference, coalesce(p.math_teacher, '') as math_teacher, coalesce(p.science_teacher, '') as science_teacher,
               coalesce(p.result_1st, '') as result_1st, coalesce(p.result_2nd, '') as result_2nd, coalesce(p.result_final, '') as result_final,
               coalesce(p.class_group, '') as class_group, coalesce(p.teacher_name, '') as teacher_name,
               coalesce(p.work_manage, true) as work_manage, p.diag_hidden_at,
               coalesce(p.gifted_school, '') as gifted_school, coalesce(p.gifted_1st, '') as gifted_1st, coalesce(p.gifted_2nd, '') as gifted_2nd, coalesce(p.gifted_final, '') as gifted_final,
               coalesce((select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1), '') as target,
               (select count(*)::int from admission.record_files f where f.student_id = s.id and f.status = 'active') as files,
               d.id as diag_id, d.stage as diag_stage, d.total::float8 as diag_total, d.gate_status as diag_gate, d.created_at as diag_at, d.engine as diag_engine, d.tb_string as diag_tb, d.alert as diag_alert,
               coalesce((select ${askCol(tx)} from admission.record_files f where f.id = d.record_file_id), false) as diag_ask, -- 그 진단이 읽은 생기부에 학생 이름이나 학교가 없음(표시만)
               j.status as job,
               -- 작업공간 B: [진단하기]가 고를 파일(진단 안 한 가장 최근 글자 파일)의 읽은 글이 진단 최소보다 짧은가 — 화면은 단추 대신 까닭(서버 막이는 그대로)
               case when ${isForeign(ws)} then coalesce((select length(btrim(f.parsed_text, E' \t\r\n')) < ${FO_MIN_TEXT} from admission.record_files f
                 where f.student_id = s.id and f.status = 'active' and f.parsed_text is not null
                   and not exists (select 1 from admission.diagnoses x where x.record_file_id = f.id and x.status = 'active')
                 order by f.uploaded_at desc, f.id desc limit 1), false) else false end as short_text
        from people.student_tracks t join people.students s on s.id = t.student_id
        left join admission.profiles p on p.track_id = t.id
        left join (select distinct on (x.target->>'student_id') x.target->>'student_id' as sid, x.status from core.jobs x
                   where x.workspace_id = ${ws} and x.area = ${AREA} and x.status in ('queued', 'running') and x.target ? 'student_id'
                   order by x.target->>'student_id', x.created_at desc) j on j.sid = s.id::text
        left join lateral (select x.id::int as id, x.stage, x.total, case when x.scores_json->'gate'->>'counted' = '0' then 'blank' else x.gate_status end as gate_status, x.created_at, x.engine, x.tb_string, x.alert, x.record_file_id from admission.diagnoses x
                           where x.student_id = s.id and x.status = 'active' order by x.created_at desc, x.id desc limit 1) d on true
        where s.workspace_id = ${ws} and t.track = ${trackOfWs(ws)} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
          and (${withDone} or (t.status = 'active' and s.status = 'active')) and (${only === null} or s.id = ${only}::uuid)
        order by t.school_year desc, s.name, s.name_no`;
}

/** 목록 점수 옆 '빠진 학기' 표시(총괄 2027-01-01 — 셈은 그대로, 표시만): 성적이 없는 학기를 채워 셈한 점수인가.
 *  no_terms = 어느 학기(학생 화면 진단 기록과 같은 판정) · no_grade = 성적이 하나도 없음 · miss = 옮겨 온 채점이라 학기는 모르고 빠진 것만 앎 */
type NoGrade = { no_terms?: string[]; no_grade?: true; miss?: true };
async function noGrades(tx: Tx, ids: number[]): Promise<Map<number, NoGrade>> {
  const rows = ids.length ? await tx`select id::int as id, engine, stage, missing_terms, coalesce(scores_json->'gate'->>'counted' = '0', false) as blank,
      jsonb_build_object('mathGrades', extracted_json->'mathGrades', 'sciGrades', extracted_json->'sciGrades', 'allGrades', extracted_json->'allGrades',
        'englishGrades', extracted_json->'englishGrades', 'koreanGrades', extracted_json->'koreanGrades', 'socialGrades', extracted_json->'socialGrades') as grades
    from admission.diagnoses where id = any(${ids}::int[]) and total is not null` : [];
  return new Map(rows.map((r) => {
    const fo = r.engine === "foreign" ? noTermsFo(r.grades) : null;
    const terms = fo ? fo.terms : r.engine === "record" ? missingTermsOf(r.grades, r.stage) : [];
    return [r.id as number, { ...(terms.length ? { no_terms: terms } : {}), ...((fo ? fo.none : r.blank) ? { no_grade: true as const } : {}), ...(!fo && !terms.length && r.missing_terms ? { miss: true as const } : {}) }];
  }));
}

// 내신 관문 'blank' = 반영할 성적이 한 과목도 없는 진단(저장 값은 원본 셈대로 'pass' — lib/admission_score.ts gateBlank)
export default [
  defineAction({
    name: "admList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      admWs(ws);
      const fo = isForeign(ws);
      const ids = centerIds(access!), withDone = b.include_done === true, only = onlyStudent(b);
      const rows = await withSame(tx, await admRows(tx, ws, ids, withDone, only));
      const no = await noGrades(tx, [...new Set(rows.flatMap((r) => (r.diag_id ? [r.diag_id as number] : [])))]);
      const years = await tx`select t.school_year, count(*) filter (where t.status = 'active' and s.status = 'active')::int as active, count(*)::int as all
        from people.student_tracks t join people.students s on s.id = t.student_id
        where s.workspace_id = ${ws} and t.track = ${trackOfWs(ws)} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
        group by t.school_year order by t.school_year desc`;
      // 지원학교 고르기 목록(원본 SETTINGS_SCHOOLS = 설정의 학교별 문항 학교 이름) + 이미 정한 지원학교 이름(보는 사람이 맡은 센터 학생 것만, PR #55 검수 알림)
      const schools = (await tx`select name from (select school_name as name, min(sort) as o from admission.essay_schools where workspace_id = ${ws} group by school_name
          union select x.school_name, 1000000 from admission.targets x join people.student_tracks t on t.id = x.track_id join people.students s on s.id = t.student_id
            where s.workspace_id = ${ws} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))) z
        group by name order by min(o), name`).map((r) => r.name as string).filter((n) => !(fo && n === UNASSIGNED));
      return {
        ok: true, target: (await scoringOf(tx)).target, ai: await aiReady(tx), ready: await recordReady(tx, ws), years, schools,
        rows: rows.map((r) => ({
          // 작업공간 B(외고·국제고): 학급·담당 1칸·160점 목록 칸(총점 = last.total, 동점자 글자·🚨) — 54번 E-2·E-9
          ...(fo ? { class_group: r.class_group, teacher_name: r.teacher_name,
            tb_string: r.diag_engine === "foreign" ? r.diag_tb : "", alert: r.diag_engine === "foreign" ? r.diag_alert : false, short_text: r.short_text === true }
            // 작업공간 A: 등록 줄의 입시 관리 표시(0025 — lib/admission_work.ts). 끈 줄 = 생기부 진단만: [자소서]·[면접] 목록·합격·링크 보기에서 빠진다
            : { work_manage: r.work_manage }),
          track_id: r.track_id, student_id: r.student_id, name: r.name, name_no: r.name_no, same_tag: r.same_tag, center_id: r.center_id, school_name: r.school_name,
          school_year: r.school_year, track_status: r.track_status, student_status: r.student_status, files: r.files, job: r.job ?? null,
          // 생기부 목록에서만 숨김(0030 · 항목 116 71번 — diaghide.ts): 생기부 목록·일괄 올리기에서만 빠지고 다른 목록은 그대로(화면이 거름)
          diag_hidden: !!r.diag_hidden_at,
          track_ver: r.track_ver, ver: r.ver, is_reference: r.is_reference, math_teacher: r.math_teacher, science_teacher: r.science_teacher, target_school: r.target,
          result_1st: r.result_1st, result_2nd: r.result_2nd, result_final: r.result_final,
          gifted_school: r.gifted_school, gifted_1st: r.gifted_1st, gifted_2nd: r.gifted_2nd, gifted_final: r.gifted_final,
          last: r.diag_id ? { id: r.diag_id, stage: r.diag_stage, total: r.diag_total, gate: r.diag_gate, created_at: r.diag_at, engine: r.diag_engine, ...(r.diag_ask ? { owner_ask: true } : {}), ...no.get(r.diag_id) } : null,
        })),
      };
    },
  }),

  defineAction({
    // 학생 한 명: [학생] 기본 정보(읽기만) · 입시 등록 · 올린 생기부 · 진단 이력 · 진행 중인 작업
    name: "admStudent", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const s = await admStudent(tx, ws, access!, b.student_id);
      const fo = isForeign(ws);
      const regs = await tx`select t.id::int as id, t.school_year, t.status, coalesce(p.work_manage, true) as work_manage,
          coalesce(p.ver, 0) as ver, p.diag_hidden_at is not null as diag_hidden, coalesce(p.is_reference, false) as is_reference
        from people.student_tracks t left join admission.profiles p on p.track_id = t.id
        where t.student_id = ${s.id} and t.track = ${trackOfWs(ws)} order by t.school_year desc`;
      // 작업공간 A: 등록 줄마다 입시 관리 표시·입시 칸 번호(ver)와, 끌 때 확인 글에 쓸 자료 개수(lib/admission_work.ts). 작업공간 B 는 전과 같은 세 칸 + 생기부 목록 숨기기에 쓰는 ver·diag_hidden(PR #195 검수 10)
      const work: Record<number, WorkCounts> = {};
      if (!fo) for (const r of regs) work[r.id as number] = await workCounts(tx, r.id as number, s.id);
      const files = await tx`select f.id::int as id, f.stage, f.file_name, f.file_size::float8 as file_size, f.uploaded_at, f.storage_path is not null as has_file,
          f.parsed_text is not null as has_text, f.parsed_at, coalesce(u.name, '') as by_name, f.src_name, ${ownerCols(tx)}, coalesce(o.name, '') as check_by, f.owner_at as check_at,
          (${fo} and f.parsed_text is not null and length(btrim(f.parsed_text, E' \t\r\n')) < ${FO_MIN_TEXT}) as short_text, -- 작업공간 B 진단 최소(FO_MIN_TEXT)
          (select count(*)::int from admission.diagnoses d where d.record_file_id = f.id and d.status = 'active') as diagnosed
        from admission.record_files f join people.students s on s.id = f.student_id left join core.users u on u.email = f.uploaded_by left join core.users o on o.email = f.owner_by and f.owner_by <> ''
        where f.student_id = ${s.id} and f.status = 'active' order by f.uploaded_at desc, f.id desc`;
      const diags = await tx`select d.id::int as id, d.stage, d.total::float8 as total, case when d.scores_json->'gate'->>'counted' = '0' then 'blank' else d.gate_status end as gate, d.created_at, d.engine, d.record_file_id::int as record_file_id,
          d.advice_json is not null as has_advice, coalesce(u.name, '') as by_name, d.missing_terms,
          coalesce((select ${askCol(tx)} from admission.record_files f join people.students s on s.id = f.student_id where f.id = d.record_file_id), false) as owner_ask,
          jsonb_build_object('mathGrades', d.extracted_json->'mathGrades', 'sciGrades', d.extracted_json->'sciGrades', 'allGrades', d.extracted_json->'allGrades') as grades
        from admission.diagnoses d left join core.users u on u.email = d.created_by
        where d.student_id = ${s.id} and d.status = 'active' order by d.created_at desc, d.id desc`;
      const [hid] = await tx`select (select count(*)::int from admission.record_files where student_id = ${s.id} and status = 'archived')
          + (select count(*)::int from admission.diagnoses where student_id = ${s.id} and status = 'archived') as n`;
      const jid = await runningJob(tx, ws, s.id);
      return { ok: true, student: (await withSame(tx, [{ ...s }], "id"))[0], regs: fo ? regs.map((r) => ({ id: r.id, school_year: r.school_year, status: r.status, ver: r.ver, diag_hidden: r.diag_hidden, is_reference: r.is_reference })) : regs, ...(fo ? {} : { work }), files: files.map((f) => ownerOut(f as unknown as OwnerRow)), diagnoses: diags.map(({ grades, ...d }) => ({ ...d, no_terms: d.engine === "record" ? missingTermsOf(grades, d.stage) : [] })), hidden: hid.n as number, job_id: jid ?? null, target: (await scoringOf(tx)).target, ai: await aiReady(tx), ready: await recordReady(tx, ws) };
    },
  }),
];
