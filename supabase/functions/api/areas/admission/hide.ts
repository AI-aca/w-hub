// 입시 › 생기부 진단 — 진단 숨기기 · 원본 PDF 숨기기(+ 목록에서 빼기) · 숨긴 것 보기·되돌리기. 품질 고치기 1차(점수표 6절 높음).
// 원본(생기부분석 7f88baf): deleteAnalysis(진단 줄을 지움) · deleteOriginal(파일을 지우고, 진단이 없으면 줄까지 지움 — 화면 단추 '원본 PDF 삭제'·'목록에서 삭제').
// W-HUB 는 지우지 않고 숨긴다(합격 사례 X-6·입학요강 S-9 와 같은 방식, 52번 4-1). 관리 권한만, 되돌리기(다시 보이기) 가능, 기록에 번호만.
//   - 진단 숨기기: 목록의 점수·관문(학생마다 가장 최근 진단)·진단 이력·진단지·채점 근거·일괄 진단 대상에서 빠진다.
//     학생의 '지금 진단'은 남은 진단 중 가장 최근 것으로 돌아가고, 없으면 '진단 전'(원본에서 줄을 지운 것과 같음).
//     그 파일의 진단이 모두 숨겨지면 그 파일은 다시 '진단 안 된 파일'이 된다(원본도 진단 줄이 없어지면 일괄 진단 대상).
//   - 원본 PDF 숨기기: 올린 생기부 목록에서 빠지고 원본 보기·글자 보기·다시 진단·예상질문 생기부 글에 쓰이지 않는다. 그 파일로 만든 진단은 진단 이력에 남는다
//     (원본도 '진단 기록이 있으면 파싱 텍스트와 진단 결과는 남습니다'). 원본의 '목록에서 삭제'(PDF 를 지운 줄을 목록에서 빼기)는 이 하나로 합쳐짐.
//   - 학생 링크 화면은 진단·생기부 파일을 원래 보내지 않는다.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { admStudent, AREA } from "../../lib/admission_scope.ts";
import { lockStudentJobs } from "../../lib/admission_job.ts";
import { notPurging } from "../../lib/admission_purge.ts";
import { josa } from "../../lib/josa.ts";

const idOf = (v: unknown, what: string) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) fail(`${josa(what, "을")} 고르세요.`);
  return n;
};

export default [
  defineAction({
    // 진단 숨기기·다시 보이기(원본 deleteAnalysis — 지우지 않음)
    name: "admDiagHide", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const n = idOf(b.diagnosis_id, "진단");
      const [d0] = await tx`select student_id::text as student_id from admission.diagnoses where id = ${n}`;
      if (!d0) fail("없는 진단입니다.", 404, "not_found");
      await admStudent(tx, ws, access!, d0.student_id);
      // 작업 시작과 같은 학생 잠금을 먼저 잡고 다시 읽는다(품질 2차 — 조언 다시 만들기와 동시에 와도 늦은 쪽이 거부됨)
      await lockStudentJobs(tx, d0.student_id);
      const [d] = await tx`select id::int as id, student_id::text as student_id, status from admission.diagnoses where id = ${n}`;
      const to = b.hidden === true ? "archived" : "active";
      if (d.status === to) return { ok: true, unchanged: true };
      // 이 진단에 조언을 만드는 작업이 돌고 있으면 막는다(검수 낮음 — 숨긴 진단에 조언이 저장되지 않게)
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running')
        and (target->>'diagnosis_id' = ${String(d.id)} or result->>'diagnosis_id' = ${String(d.id)}) limit 1`;
      if (j && to === "archived") fail("이 진단으로 조언을 만드는 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await tx`update admission.diagnoses set status = ${to} where id = ${d.id}`;
      await log(tx, me.email, to === "archived" ? "생기부 진단 숨기기" : "생기부 진단 다시 보이기", { student_id: d.student_id, diagnosis_id: d.id }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // 원본 PDF 숨기기·다시 보이기(원본 deleteOriginal·'목록에서 삭제' — 지우지 않음). 그 파일로 작업이 돌고 있으면 막는다
    name: "admRecordHide", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const n = idOf(b.record_file_id, "생기부 파일");
      const [f0] = await tx`select student_id::text as student_id from admission.record_files where id = ${n}`;
      if (!f0) fail("없는 생기부 파일입니다.", 404, "not_found");
      await admStudent(tx, ws, access!, f0.student_id);
      // 품질 2차(검수 중간 1): 진단 시작(한 명·일괄·다시 진단)·예상질문 만들기와 같은 학생 잠금을 먼저 잡는다.
      //   잠금을 잡은 뒤 파일 상태·작업을 읽으므로 둘이 같이 와도 늦은 쪽이 거부된다(시작 쪽은 잠금 뒤 파일이 보이는지 다시 봄).
      await lockStudentJobs(tx, f0.student_id);
      const [f] = await tx`select id::int as id, student_id::text as student_id, status, storage_path is null and parsed_text = '' as purged from admission.record_files where id = ${n}`;
      if (!f) fail("없는 생기부 파일입니다.", 404, "not_found");
      if (f.purged) fail("원본을 완전히 삭제한 파일이라 다시 보이게 할 수 없습니다. 이 파일로 만든 진단만 남아 있습니다.", 409, "purged");
      const to = b.hidden === true ? "archived" : "active";
      if (f.status === to) return { ok: true, unchanged: true };
      if (to === "active") await notPurging(tx, "record", n);
      // 진단 작업은 target, 생기부 기반 예상질문 작업은 result 의 src_record_file_id 에 파일 번호가 있다
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running')
        and (target->>'record_file_id' = ${String(f.id)} or result->>'src_record_file_id' = ${String(f.id)}) limit 1`;
      if (j) fail("이 생기부 파일로 작업이 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await tx`update admission.record_files set status = ${to} where id = ${f.id}`;
      await log(tx, me.email, to === "archived" ? "생기부 원본 숨기기" : "생기부 원본 다시 보이기", { student_id: f.student_id, record_file_id: f.id }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // 숨긴 생기부·진단 보기(관리만) — 되돌리기 단추가 있는 목록
    name: "admHiddenList", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      const s = await admStudent(tx, ws, access!, b.student_id);
      const files = await tx`select f.id::int as id, f.stage, f.file_name, f.uploaded_at, f.storage_path is null and f.parsed_text = '' as purged,
          (select count(*)::int from admission.diagnoses d where d.record_file_id = f.id and d.status = 'active') as diagnosed
        from admission.record_files f where f.student_id = ${s.id} and f.status = 'archived' order by f.uploaded_at desc, f.id desc`;
      const diagnoses = await tx`select d.id::int as id, d.stage, d.total::float8 as total, d.engine, d.created_at
        from admission.diagnoses d where d.student_id = ${s.id} and d.status = 'archived' order by d.created_at desc, d.id desc`;
      return { ok: true, files, diagnoses };
    },
  }),
];
