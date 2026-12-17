// 입시 › 생기부 일괄 올리기·일괄 진단(여러 학생). 6-5.
// 원본: 생기부분석(7f88baf) viewBulkHub·viewBulk·viewDiag + 서버 listPendingRecords·getParsed(이름·학교 확인).
// 흐름은 한 명 올리기·진단(6-3)과 같은 동작을 학생마다 부른다: admUploadUrl → 저장소 → admRecordAdd(bulk) · admDiagStart · admJobGet(한 번 실행에 한 단계).
//   그래서 학생마다 작업이 따로 돌고, 한 명이 실패해도 나머지는 계속된다(화면이 두 명씩 차례로 부름, 원본 bulkPool 2).
// 이 파일에 새로 둔 것은 두 가지뿐이다:
//   admRecordCheck — 바꾼 글자 앞부분에 등록한 이름·학교가 있는지(원본은 화면이 getParsed 로 글자를 받아 비교했다).
//                    W-HUB 는 서버가 비교하고 '있음/없음'만 돌려준다(바꾼 글자는 관리만 보므로 입력 권한에게 글자를 보내지 않음).
//   admPending     — 글자로 바꿨고 아직 진단하지 않은 생기부(원본 listPendingRecords). 끝나지 않은 작업이 있으면 함께 보낸다(창을 닫았다 열어도 이어 보기).
import { defineAction } from "../../lib/registry.ts";
import { AREA, centerIds, onlyWeizAdm, recordOf } from "../../lib/admission_scope.ts";

/** 이름·학교 비교용: 빈칸을 모두 뺀다(원본 nm) */
const nm = (s: unknown) => String(s ?? "").replace(/\s+/g, "");
/** 학교 표시: 끝의 '중학교' → '중'(원본 sch) */
const sch = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").replace(/중학교$/, "중");

export default [
  defineAction({
    // 올린 생기부의 바꾼 글자 앞부분(3,000자, 빈칸 뺌)에 등록한 이름·학교가 있는지(원본 bulkOne 의 확인). 글자는 돌려주지 않는다
    name: "admRecordCheck", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws);
      const { rec, student } = await recordOf(tx, ws, access!, b.record_file_id);
      const [t] = await tx`select left(parsed_text, 20000) as head from admission.record_files where id = ${rec.id}`;
      if (t?.head == null) return { ok: true, ready: false, name_ok: false, school_ok: false, has_school: !!student.school_name };
      const head = nm(t.head).slice(0, 3000);
      return { ok: true, ready: true, name_ok: head.includes(nm(student.name)), school_ok: !student.school_name || head.includes(nm(sch(student.school_name))), has_school: !!student.school_name };
    },
  }),

  defineAction({
    // 진단할 생기부(관리): 글자로 바꿨고 이 파일로 만든 진단이 없는 것. 관리 중 등록 학생·맡은 센터만. 오래된 것부터 위로. 원본(옛 서버 listPendingRecords)은 일괄로 올린 것만·최근부터였다 — 일부러 다름, 52번 4-6 B-15
    // 끝나지 않은 작업은 한 번에 훑어 붙인다(학생마다 작업 표를 다시 훑으면 작업이 쌓일수록 느려짐 — 52번 4-6 측정: 학생 1,000명·작업 6만 건에서 10초 → 14ms, 색인 없이)
    name: "admPending", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, access }) => {
      onlyWeizAdm(ws); // 일괄 진단 = 작업공간 A만(54번 E-12)
      const ids = centerIds(access!);
      const rows = await tx`
        select f.id::int as record_file_id, s.id::text as student_id, s.name, s.name_no, s.school_name, s.center_id::int as center_id,
               f.stage, f.file_name, f.uploaded_at, f.via_bulk,
               j.id as job_id, j.status as job_status, j.kind as job_kind
        from admission.record_files f join people.students s on s.id = f.student_id
        left join (select distinct on (x.target->>'student_id') x.target->>'student_id' as sid, x.id::text as id, x.status, x.kind from core.jobs x
                   where x.workspace_id = ${ws} and x.area = ${AREA} and x.status in ('queued', 'running')
                   order by x.target->>'student_id', x.created_at desc) j on j.sid = s.id::text
        where f.status = 'active' and f.parsed_text is not null
          -- 3학년 1학기까지(ALL)는 W-HUB 에서 올린 파일만(옛 과학고에서 옮긴 전 학기 글은 이미 옛 채점 결과가 있어 일괄 진단 대상이 아님, 항목 116 고칠 것 3)
          and (f.stage in ('A', 'B', 'C') or (f.stage = 'ALL' and f.legacy_key is null))
          and not exists (select 1 from admission.diagnoses d where d.record_file_id = f.id and d.status = 'active')
          and s.workspace_id = ${ws} and s.status = 'active'
          and exists (select 1 from people.student_tracks t left join admission.profiles p on p.track_id = t.id
                      where t.student_id = s.id and t.track = 'sci' and t.status = 'active' and p.diag_hidden_at is null) -- 생기부 목록에서 숨긴 줄은 빼고(0030 · 항목 116 71번)
          and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
        order by f.uploaded_at, f.id
        limit 500`;
      return { ok: true, items: rows };
    },
  }),
];
