// 입시 › 완전히 삭제 — 잘못 올린 생기부 원본 · 합격 사례 원본 · 입학요강(기출) 파일을 관리 권한이 저장소에서 정말 삭제한다(원장님 12-28, 옛 사이트처럼).
//   권한 = 지금 [숨기기]와 같다: 생기부 = 관리(맡은 센터 학생만), 합격 사례 · 입학요강 = 센터 제한 없는 관리. [숨기기 · 다시 보이기]는 그대로 있다.
//   삭제하는 것 = 저장소의 파일 + 그 파일에서 바꾼 글자. 남는 것(원본 record_index.html 629 · 1165줄의 확인 글):
//     - 생기부로 만든 진단이 있으면 진단은 그대로. 파일 줄도 남아 '숨긴 생기부·진단'에 '원본 삭제됨'으로 보인다. 진단이 없으면 줄까지 삭제한다.
//     - 합격 사례 파일에서 저장한 사례는 그대로. 사례가 있으면 파일 줄도 남아 '원본 삭제됨'으로 보인다. 없으면 줄까지 삭제한다.
//   한쪽만 삭제된 채 남지 않게 세 걸음: ① 숨김으로 바꿔 아무 데서도 쓰이지 않게(작업이 돌면 멈춤) → ② 저장소 파일 → ③ 글자 · 줄 + 변경 기록.
//     ②나 ③에서 멈추면 숨긴 줄이 남고 무엇이 남았는지 알린다. 다시 누르면 처음부터 다시 해도 같은 결과로 끝까지 간다(②는 이미 없는 파일이면 지나감).
//   '원본 삭제됨' 표시: 생기부 = storage_path 빔 + 글자 '', 합격 사례 = storage_path 'purged/<번호>'(칸이 비어 있을 수 없음). DB 구조는 그대로.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { admStudent, admWideOnly, admWs, AREA, onlyWeizAdm } from "../../lib/admission_scope.ts";
import { lockStudentJobs } from "../../lib/admission_job.ts";
import { finishPurge, type PurgePlan as Plan } from "../../lib/admission_purge.ts";
import { isPurged, purgedPath } from "../../lib/admission_exemplar.ts";
import { askCol } from "../../lib/admission_owner.ts";

const idOf = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) fail("파일을 고르세요.");
  return n;
};
export default [
  defineAction({
    name: "admRecordPurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Plan> => {
      const n = idOf(b.record_file_id);
      const [f0] = await tx`select student_id::text as student_id from admission.record_files where id = ${n}`;
      if (!f0) fail("없는 생기부 파일입니다.", 404, "not_found");
      await admStudent(tx, ws, access!, f0.student_id);
      await lockStudentJobs(tx, f0.student_id); // 진단 시작 · 숨기기와 같은 학생 잠금
      const [f] = await tx`select id::int as id, storage_bucket as bucket, storage_path as path from admission.record_files where id = ${n}`;
      if (!f) fail("없는 생기부 파일입니다.", 404, "not_found");
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running')
        and (target->>'record_file_id' = ${String(n)} or result->>'src_record_file_id' = ${String(n)}
          or target->>'exemplar_file_id' in (select x.id::text from admission.exemplar_files x where x.record_file_id = ${n})) limit 1`;
      if (j) fail("이 생기부 파일로 작업이 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await tx`update admission.record_files set status = 'archived' where id = ${n}`;
      return f as unknown as Plan;
    },
    after: (prep, { ws, me }) => {
      const p = prep as Plan;
      return finishPurge(p, async (tx) => {
        const [f] = await tx`select f.id, f.student_id::text as student_id, f.file_name, ${askCol(tx)} as ask from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${p.id} for update of f`;
        if (!f) return; // 다른 창이 먼저 끝냄
        // 자동 등록된 합격 사례는 이 PDF 를 같이 쓴다(항목 169): 저장한 사례가 있으면 '원본 삭제됨' 줄로, 없으면 줄까지
        await tx`delete from admission.exemplar_files x where x.record_file_id = ${p.id} and not exists (select 1 from admission.exemplars e where e.file_id = x.id)`;
        await tx`update admission.exemplar_files set storage_path = 'purged/' || id, parsed_text = null, sha256 = '', file_size = 0, record_file_id = null where record_file_id = ${p.id}`;
        const [d] = await tx`select count(*)::int as n from admission.diagnoses where record_file_id = ${p.id}`;
        // 이름 확인 판정은 글자로 견주므로 삭제 앞의 판정을 남긴다 — 글이 없어졌다고 멀쩡하던 진단에 '확인 필요'가 붙지 않게
        if (d.n) await tx`update admission.record_files set status = 'archived', storage_path = null, parsed_text = '', sha256 = '', file_size = 0,
          owner_check = case when ${f.ask} then 'ask' when owner_check = '' then 'ok' else owner_check end where id = ${p.id}`;
        else await tx`delete from admission.record_files where id = ${p.id}`;
        await log(tx, me.email, "생기부 원본 완전히 삭제", { student_id: f.student_id, record_file_id: p.id, file_name: f.file_name, diagnoses_kept: d.n }, ws, AREA);
      });
    },
  }),

  defineAction({
    name: "admExFilePurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Plan> => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격 사례");
      const n = idOf(b.file_id);
      const [f] = await tx`select id::int as id, storage_bucket as bucket, storage_path as path, source, record_file_id from admission.exemplar_files where id = ${n} and workspace_id = ${ws} for update`;
      if (!f) fail("없는 합격 사례 파일입니다.", 404, "not_found");
      if (f.record_file_id) fail("학생의 생기부 파일을 같이 쓰는 사례입니다. 그 학생 화면의 생기부에서 삭제해 주세요.", 409, "student_file");
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running') and target->>'exemplar_file_id' = ${String(n)} limit 1`;
      if (j) fail("이 파일로 작업이 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await tx`update admission.exemplar_files set status = 'archived' where id = ${n}`;
      return { id: n, bucket: f.bucket, path: isPurged(f.path) ? null : f.path };
    },
    after: (prep, { ws, me }) => {
      const p = prep as Plan;
      return finishPurge(p, async (tx) => {
        const [f] = await tx`select display_name, school_name from admission.exemplar_files where id = ${p.id} for update`;
        if (!f) return;
        const [c] = await tx`select count(*)::int as n from admission.exemplars where file_id = ${p.id}`;
        if (c.n) await tx`update admission.exemplar_files set status = 'archived', storage_path = ${purgedPath(p.id)}, parsed_text = null, sha256 = '', file_size = 0 where id = ${p.id}`;
        else await tx`delete from admission.exemplar_files where id = ${p.id}`;
        await log(tx, me.email, "합격 사례 원본 완전히 삭제", { file_id: p.id, file_name: [f.display_name, f.school_name].filter(Boolean).join(" "), cases_kept: c.n }, ws, AREA);
      });
    },
  }),

  defineAction({
    name: "admMatPurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Plan> => {
      admWs(ws);
      admWideOnly(access!, "입학요강·기출 자료");
      const [m] = await tx`update admission.materials set status = 'archived' where id = ${idOf(b.id)} and workspace_id = ${ws} returning id::int as id, storage_bucket as bucket, storage_path as path`;
      if (!m) fail("없는 파일입니다.", 404, "not_found");
      return m as unknown as Plan;
    },
    after: (prep, { ws, me }) => {
      const p = prep as Plan;
      return finishPurge(p, async (tx) => {
        const [m] = await tx`delete from admission.materials where id = ${p.id} returning file_name`;
        if (m) await log(tx, me.email, "입시 자료 완전히 삭제", { id: p.id, file_name: m.file_name }, ws, AREA);
      });
    },
  }),
];
