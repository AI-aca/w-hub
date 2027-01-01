// 입시 › 생기부 일괄 올리기·일괄 진단(여러 학생). 6-5.
// 원본: 생기부분석(7f88baf) viewBulkHub·viewBulk·viewDiag + 서버 listPendingRecords·getParsed(이름·학교 확인).
// 흐름은 한 명 올리기·진단(6-3)과 같은 동작을 학생마다 부른다: admUploadUrl → 저장소 → admRecordAdd(bulk) · admDiagStart · admJobGet(한 번 실행에 한 단계).
//   그래서 학생마다 작업이 따로 돌고, 한 명이 실패해도 나머지는 계속된다(화면이 두 명씩 차례로 부름, 원본 bulkPool 2).
// 이 파일에 새로 둔 것:
//   admRecordCheck — 읽은 글 앞부분에 등록한 이름·학교가 있는지(원본은 화면이 getParsed 로 글자를 받아 비교했다).
//                    W-HUB 는 서버가 비교하고 '있음/없음'만 돌려준다(읽은 글은 관리만 보므로 입력 권한에게 글자를 보내지 않음).
//   admRecordOwnerOk — [맞음, 그대로 사용]: 확인 필요를 푼다(판정 · 막기는 lib/admission_owner.ts, 작업공간 B 도 같이 씀).
//   admPending     — 글자로 바꿨고 아직 진단하지 않은 생기부(원본 listPendingRecords). 끝나지 않은 작업이 있으면 함께 보낸다(창을 닫았다 열어도 이어 보기).
import { defineAction } from "../../lib/registry.ts";
import { log } from "../../lib/audit.ts";
import { fail } from "../../lib/util.ts";
import { AREA, centerIds, onlyWeizAdm, recordOf } from "../../lib/admission_scope.ts";
import { type Claim, startStep } from "../../lib/admission_job.ts";
import { exAutoForStudent } from "../../lib/admission_exauto.ts";
import { ownerCols, ownerNow, ownerOf, ownerOut, type OwnerRow } from "../../lib/admission_owner.ts";
import { withSame } from "../../lib/same_tag.ts";

/** 진단할 생기부 목록에 한 번에 보내는 수(옛 서버 listPendingRecords 와 같음) */
const PENDING_MAX = 1000;

export default [
  defineAction({
    // 올린 생기부의 읽은 글 전체(빈칸 뺌)에 등록한 이름·학교가 있는지(원본 bulkOne 은 앞 3,000자). 글자는 돌려주지 않는다
    name: "admRecordCheck", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws);
      const { rec, student } = await recordOf(tx, ws, access!, b.record_file_id);
      const [t] = await tx`select f.parsed_text as text, f.owner_check, coalesce(o.name, '') as check_by from admission.record_files f left join core.users o on o.email = f.owner_by and f.owner_by <> '' where f.id = ${rec.id}`;
      if (t?.text == null) return { ok: true, ready: false, name_ok: false, school_ok: false, has_school: !!student.school_name };
      const o = ownerOf(t.text, student);
      return { ok: true, ready: true, name_ok: o.name_ok, school_ok: o.school_ok, has_school: !!student.school_name, read_name: o.read, check: t.owner_check, ...(t.owner_check === "yes" ? { check_by: t.check_by } : {}) };
    },
  }),

  defineAction({
    // 진단할 생기부(관리): 글자로 바꿨고 이 파일로 만든 진단이 없는 것. 관리 중 등록 학생·맡은 센터만. 최근 올린 것부터 1,000개(옛 서버 listPendingRecords 와 같음). 옛 서버는 일괄로 올린 것만 보냈다 — 한 명 화면에서 올린 것도 넣는 것은 일부러 다름, 52번 4-6 B-15
    // 끝나지 않은 작업은 한 번에 훑어 붙인다(학생마다 작업 표를 다시 훑으면 작업이 쌓일수록 느려짐 — 52번 4-6 측정: 학생 1,000명·작업 6만 건에서 10초 → 14ms, 색인 없이)
    name: "admPending", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, access }) => {
      onlyWeizAdm(ws); // 일괄 진단 = 작업공간 A만(54번 E-12)
      const ids = centerIds(access!);
      const rows = await tx`
        select f.id::int as record_file_id, s.id::text as student_id, s.name, s.name_no, s.school_name, s.center_id::int as center_id,
               f.stage, f.file_name, f.uploaded_at, f.via_bulk, f.src_name, ${ownerCols(tx)}, coalesce(o.name, '') as check_by, f.owner_at as check_at,
               j.id as job_id, j.status as job_status, j.kind as job_kind
        from admission.record_files f join people.students s on s.id = f.student_id left join core.users o on o.email = f.owner_by and f.owner_by <> ''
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
        order by f.uploaded_at desc, f.id desc
        limit ${PENDING_MAX}`;
      return { ok: true, items: (await withSame(tx, rows)).map((r) => ownerOut(r as unknown as OwnerRow)) };
    },
  }),

  defineAction({
    // [맞음, 그대로 사용]: 확인 필요인 생기부가 이 학생의 것이 맞다고 선생님이 정함(올리기와 같은 권한). 누가 언제 눌렀는지 파일 줄과 변경 기록에 남는다
    name: "admRecordOwnerOk", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const { rec } = await recordOf(tx, ws, access!, b.record_file_id);
      if (!rec.has_text) fail("아직 읽지 않은 PDF입니다. 다 읽은 뒤 확인해 주세요.");
      const [f] = await tx`select ${ownerCols(tx)} from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${rec.id} for update of f`;
      const o = ownerNow(f as unknown as OwnerRow);
      if (o.check !== "ask") return { already: true, claims: [] };
      await tx`update admission.record_files set owner_check = 'yes', owner_why = ${o.why}, owner_read = ${o.read}, owner_by = ${me.email}, owner_at = now() where id = ${rec.id}`;
      await log(tx, me.email, "생기부 이름 확인(맞음, 그대로 사용)", { student_id: rec.student_id, record_file_id: rec.id }, ws, AREA);
      return { already: false, claims: await exAutoForStudent(tx, ws, rec.student_id, me.email) };
    },
    after: (r) => { const x = r as { already: boolean; claims: Claim[] }; for (const c of x.claims) void startStep(c); return Promise.resolve({ ok: true, already: x.already }); },
  }),
];
