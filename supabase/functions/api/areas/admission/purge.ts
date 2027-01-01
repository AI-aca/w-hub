// 입시 › 완전히 삭제 — 잘못 올린 생기부 원본 · 합격 사례 원본 · 입학요강(기출) 파일을 관리 권한이 저장소에서 정말 삭제한다(원장님 12-28, 옛 사이트처럼).
//   권한 = 지금 [숨기기]와 같다: 생기부 = 관리(맡은 센터 학생만), 합격 사례 · 입학요강 = 센터 제한 없는 관리. [숨기기 · 다시 보이기]는 그대로 있다.
//   삭제하는 것 = 저장소의 파일 + 그 파일에서 읽은 글. 남는 것(원본 record_index.html 629 · 1165줄의 확인 글):
//     - 생기부로 만든 진단이 있으면 진단은 그대로. 파일 줄도 남아 '숨긴 생기부·진단'에 '원본 삭제됨'으로 보인다. 진단이 없으면 줄까지 삭제한다.
//     - 합격 사례 파일에서 저장한 사례는 그대로. 사례가 있으면 파일 줄도 남아 '원본 삭제됨'으로 보인다. 없으면 줄까지 삭제한다.
//     - 합격 사례로 자동 등록된 생기부면 저장한 문장은 남고, 그 학생의 다른 생기부가 있으면(또는 새로 올리면) 그 파일로 다시 이어진다(lib/admission_exauto.ts).
//       사례는 모든 센터가 같이 쓰므로 이때는 센터 제한 없는 관리만 삭제할 수 있다.
//   한쪽만 삭제된 채 남지 않게 세 걸음: ① 숨김으로 바꿔 아무 데서도 쓰이지 않게(작업이 돌면 멈춤) + 시작 기록 → ② 저장소 파일 → ③ 글자 · 줄 + 끝 기록.
//     ②나 ③에서 멈추면 숨긴 줄이 남고 무엇이 남았는지 알린다. 다시 누르면 처음부터 다시 해도 같은 결과로 끝까지 간다(②는 두 번째부터 이미 없는 파일이면 지나감). 이미 끝난 줄을 다시 부르면 기록 없이 같은 답.
//   '원본 삭제됨' 표시: 생기부 = storage_path 빔 + 글자 '', 합격 사례 = storage_path 'purged/<번호>'(칸이 비어 있을 수 없음). DB 구조는 그대로.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { admStudent, admWideOnly, admWs, AREA, onlyWeizAdm } from "../../lib/admission_scope.ts";
import { lockStudentJobs } from "../../lib/admission_job.ts";
import { exAutoForStudent, lockExAuto } from "../../lib/admission_exauto.ts";
import { finishPurge, PURGE, type PurgePlan, startLog } from "../../lib/admission_purge.ts";
import { isPurged, purgedPath } from "../../lib/admission_exemplar.ts";
import { askCol } from "../../lib/admission_owner.ts";

const idOf = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) fail("파일을 고르세요.");
  return n;
};
/** 이미 끝난 줄(done) · 미리 세기(dry)는 아무것도 바꾸지 않고 답만 */
//   미리 세기의 답에는 need_ack 를 붙인다: 삭제하지 않은 답이라 화면(api.ts notSaved)이 앞서 안 된 저장의 붉은 알림을 거두지 않게
type Plan = PurgePlan | { done: true; need_ack?: true; diagnoses?: number; ex_files?: number; ex_cases?: number };
const OK = (p: Plan): p is Extract<Plan, { done: true }> => "done" in p;
export default [
  defineAction({
    // dry = 세기만(확인 창이 무엇이 남는지 서버와 같은 수로 보임): 진단(숨긴 것까지) · 이 파일로 자동 등록된 합격 사례 줄과 저장한 문장
    name: "admRecordPurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }): Promise<Plan> => {
      const n = idOf(b.record_file_id);
      const [f0] = await tx`select student_id::text as student_id from admission.record_files where id = ${n}`;
      if (!f0) fail("없는 생기부 파일입니다.", 404, "not_found");
      await admStudent(tx, ws, access!, f0.student_id);
      await lockStudentJobs(tx, f0.student_id); // 진단 시작 · 숨기기와 같은 학생 잠금
      const [f] = await tx`select storage_bucket as bucket, storage_path as path, file_name, legacy_key, storage_path is null and parsed_text = '' as purged from admission.record_files where id = ${n}`;
      if (!f) fail("없는 생기부 파일입니다.", 404, "not_found");
      if (f.purged) return b.dry === true ? { done: true, need_ack: true } : { done: true };
      const [c] = await tx`select (select count(*) from admission.diagnoses where record_file_id = ${n})::int as diagnoses, count(*)::int as ex_files,
        coalesce(sum((select count(*) from admission.exemplars e where e.file_id = x.id)), 0)::int as ex_cases from admission.exemplar_files x where x.record_file_id = ${n}`;
      if (c.ex_files) admWideOnly(access!, "합격한 학생 목록에 등록된 생기부");
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running')
        and (target->>'record_file_id' = ${String(n)} or result->>'src_record_file_id' = ${String(n)}
          or target->>'exemplar_file_id' in (select x.id::text from admission.exemplar_files x where x.record_file_id = ${n})) limit 1`;
      if (j) fail("이 생기부 파일로 작업이 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      if (b.dry === true) return { done: true, need_ack: true, diagnoses: c.diagnoses, ex_files: c.ex_files, ex_cases: c.ex_cases };
      await tx`update admission.record_files set status = 'archived' where id = ${n}`;
      await startLog(tx, "record", n, me.email, ws, { student_id: f0.student_id, file_name: f.file_name, legacy_key: f.legacy_key });
      return { kind: "record", id: n, bucket: f.bucket, path: f.path };
    },
    after: (prep, { ws, me }) => {
      const p = prep as Plan;
      if (OK(p)) { const { done: _, ...n } = p; return Promise.resolve({ ok: true as const, ...n }); }
      return finishPurge(p, async (tx) => {
        const [f0] = await tx`select student_id::text as student_id from admission.record_files where id = ${p.id}`;
        if (!f0) return; // 다른 창이 먼저 끝냄
        await lockStudentJobs(tx, f0.student_id);
        await lockExAuto(tx, f0.student_id); // 합불 저장(사례 자동 등록)과 같은 순서로 잠금
        const [f] = await tx`select f.id, f.student_id::text as student_id, f.file_name, f.storage_path is null and f.parsed_text = '' as purged, ${askCol(tx)} as ask from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${p.id} for update of f`;
        if (!f || f.purged) return;
        // 자동 등록된 합격 사례는 이 PDF 를 같이 쓴다(항목 169): 저장한 사례가 있으면 '원본 삭제됨' 줄로, 없으면 줄까지
        const gone = await tx`delete from admission.exemplar_files x where x.record_file_id = ${p.id} and not exists (select 1 from admission.exemplars e where e.file_id = x.id) returning 1`;
        const cut = await tx`update admission.exemplar_files set storage_path = 'purged/' || id, parsed_text = null, sha256 = '', file_size = 0, record_file_id = null where record_file_id = ${p.id} returning 1`;
        const [d] = await tx`select count(*)::int as n from admission.diagnoses where record_file_id = ${p.id}`;
        // 이름 확인 판정은 글자로 견주므로 삭제 앞의 판정을 남긴다 — 글이 없어졌다고 멀쩡하던 진단에 '확인 필요'가 붙지 않게
        //   파일에서 읽은 이름 · 올릴 때의 파일 이름은 다른 학생 것일 수 있어(잘못 올린 파일) 비운다
        if (d.n) await tx`update admission.record_files set status = 'archived', storage_path = null, parsed_text = '', sha256 = '', file_size = 0, owner_read = '', src_name = '',
          owner_check = case when ${f.ask} then 'ask' when owner_check = '' then 'ok' else owner_check end where id = ${p.id}`;
        else await tx`delete from admission.record_files where id = ${p.id}`;
        await log(tx, me.email, PURGE.record[0], { student_id: f.student_id, record_file_id: p.id, file_name: f.file_name, diagnoses_kept: d.n }, ws, AREA);
        // 사례로 쓰던 파일이면 그 학생의 남은 생기부로 곧바로 다시 잇는다(잘못 올린 것을 삭제하기 앞에 바른 것을 이미 올린 경우). 없으면 다음에 올릴 때
        if (gone.length || cut.length) return await exAutoForStudent(tx, ws, f.student_id, me.email);
      });
    },
  }),

  defineAction({
    name: "admExFilePurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }): Promise<Plan> => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const n = idOf(b.file_id);
      const [f] = await tx`select storage_bucket as bucket, storage_path as path, record_file_id, legacy_key from admission.exemplar_files where id = ${n} and workspace_id = ${ws} for update`;
      if (!f) fail("없는 합격생 생기부 파일입니다.", 404, "not_found");
      if (isPurged(f.path)) return { done: true };
      if (f.record_file_id) fail("학생의 생기부 파일을 같이 쓰는 줄입니다. 그 학생 화면의 생기부에서 삭제해 주세요.", 409, "student_file");
      const [j] = await tx`select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and status in ('queued', 'running') and target->>'exemplar_file_id' = ${String(n)} limit 1`;
      if (j) fail("이 파일로 작업이 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await tx`update admission.exemplar_files set status = 'archived' where id = ${n}`;
      await startLog(tx, "ex", n, me.email, ws, { legacy_key: f.legacy_key });
      return { kind: "ex", id: n, bucket: f.bucket, path: f.path };
    },
    after: (prep, { ws, me }) => {
      const p = prep as Plan;
      if (OK(p)) return Promise.resolve({ ok: true as const });
      return finishPurge(p, async (tx) => {
        const [f] = await tx`select storage_path from admission.exemplar_files where id = ${p.id} for update`;
        if (!f || isPurged(f.storage_path)) return; // 다른 창이 먼저 끝냄
        const [c] = await tx`select count(*)::int as n from admission.exemplars where file_id = ${p.id}`;
        if (c.n) await tx`update admission.exemplar_files set status = 'archived', storage_path = ${purgedPath(p.id)}, parsed_text = null, sha256 = '', file_size = 0 where id = ${p.id}`;
        else await tx`delete from admission.exemplar_files where id = ${p.id}`;
        await log(tx, me.email, PURGE.ex[0], { file_id: p.id, cases_kept: c.n }, ws, AREA); // 이름은 남기지 않는다(번호만)
      });
    },
  }),

  defineAction({
    name: "admMatPurge", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }): Promise<Plan> => {
      admWs(ws);
      admWideOnly(access!, "입학요강·지난 입학시험");
      const [m] = await tx`update admission.materials set status = 'archived' where id = ${idOf(b.id)} and workspace_id = ${ws} returning id::int as id, storage_bucket as bucket, storage_path as path, file_name, legacy_key`;
      if (!m) fail("없는 파일입니다.", 404, "not_found");
      await startLog(tx, "mat", m.id, me.email, ws, { file_name: m.file_name, legacy_key: m.legacy_key });
      return { kind: "mat", id: m.id, bucket: m.bucket, path: m.path };
    },
    after: (prep, { ws, me }) => {
      const p = prep as PurgePlan;
      return finishPurge(p, async (tx) => {
        const [m] = await tx`delete from admission.materials where id = ${p.id} returning file_name`;
        if (m) await log(tx, me.email, PURGE.mat[0], { id: p.id, file_name: m.file_name }, ws, AREA);
      });
    },
  }),
];
