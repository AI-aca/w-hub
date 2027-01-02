// 입시 › 생기부 진단 — 생기부 PDF 올리기(비공개 저장소)·원본 보기(10분 주소)·글자 보기. 6-3.
// 원본: 생기부분석 uploadUrl·parse(파일 등록)·recordFileUrl·getParsed. 원본은 업로드·진단 모두 관리자만이었으나
//   W-HUB 는 카드 6-C 권한대로 올리기(+ PDF 읽기) = 입력, 올리고 바로 진단 = 관리, 원본 보기 = 열람, 읽은 글 보기 = 관리(원본 화면과 같음).
// 흐름: ① admUploadUrl(파일 위치·올릴 주소, AI 키·지시문 미리 확인) → ② 브라우저가 저장소에 바로 올림(20MB, 서버 함수는 1MB 까지라 거치지 않음)
//       → ③ admRecordAdd(서버가 파일 크기 확인 → 목록에 넣고 작업 시작). 파일 위치는 서버가 '학생번호/시각_단계_난수.pdf' 로 만든다(이름이 위치에 들어가지 않게).
// 바깥(저장소)을 기다리는 동안 DB 연결을 잡지 않는다: 권한·확인은 run, 저장소는 after.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail, str } from "../../lib/util.ts";
import { ensureBucket, fileSize, safePath, signUpload, signView } from "../../lib/storage.ts";
import { type Stage, STAGES } from "../../lib/admission_score.ts";
import { admStudent, AREA, isForeign, RECORD_BUCKET, RECORD_MAX, recordOf, stageIn, VIEW_SECONDS } from "../../lib/admission_scope.ts";
import { jobReady, registerRecord, runningJob } from "../../lib/admission_job.ts";

/** 원본 파일 이름 규칙: '[생기부] 이름 학교(…중) N학년 N학기까지.pdf', 파일 이름에 못 쓰는 글자는 뺌 */
export const recordName = (name: string, school: string, stage: Stage): string =>
  ("[생기부] " + [name, school.trim().replace(/\s+/g, " ").replace(/중학교$/, "중"), STAGES[stage].label.replace(/\s*완료$/, "")].filter(Boolean).join(" ") + ".pdf")
    .replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ");

const pathFor = (sid: string, stage: Stage) => {
  const r = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => x.toString(16).padStart(2, "0")).join("");
  return `${sid}/${Date.now()}_${stage}_${r}.pdf`;
};
/** 한도를 넘은 파일의 안내(옛 외고 사이트처럼 지금 크기를 함께. 0.1MB 아래는 올림 — '20MB를 넘습니다(지금 20.0MB)'가 되지 않게) */
const tooBig = (size: number) => `파일이 20MB를 넘습니다(지금 ${(Math.ceil(size / 1024 / 1024 * 10) / 10).toFixed(1)}MB). 용량을 줄여 주세요.`;
type Prep = { path: string };
/** 반영 학기: 작업공간 B(외고·국제고)는 학기 단계가 없어 늘 '생기부 전체'(ALL, 7-D — 원본 외고는 학기를 고르지 않음, 3학년 1학기까지 쓰인 생기부를 올림) */
const stageFor = (ws: string, v: unknown): Stage => (isForeign(ws) ? "ALL" : stageIn(v));
type AddPrep = { sid: string; stage: Stage; path: string; name: string; diagnose: boolean; bulk: boolean; src: string; again?: { record_file_id: number; job_id: string | null; has_text: boolean } };

export default [
  defineAction({
    name: "admUploadUrl", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }): Promise<Prep> => {
      const s = await admStudent(tx, ws, access!, b.student_id);
      const stage = stageFor(ws, b.stage);
      const diagnose = b.diagnose === true;
      if (diagnose && isForeign(ws)) fail("외고·국제고 입시는 이 진단을 쓰지 않습니다(160점 채점은 학생 화면의 점수 근거에서 합니다).", 404, "not_found");
      if (diagnose && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("진단은 관리 권한이 있어야 합니다. 관리자에게 요청하세요.", 403, "forbidden");
      const size = Number(b.size);
      if (!Number.isFinite(size) || size <= 0) fail("PDF 파일을 고르세요.");
      if (size > RECORD_MAX) fail(tooBig(size));
      if (await runningJob(tx, ws, s.id)) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      await jobReady(tx, ws, diagnose, false);
      return { path: pathFor(s.id, stage) };
    },
    after: async (prep) => {
      const p = prep as Prep;
      await ensureBucket(RECORD_BUCKET);
      return { ok: true, path: p.path, url: await signUpload(RECORD_BUCKET.id, p.path) };
    },
  }),

  defineAction({
    // 올린 파일 등록 + 작업 시작(diagnose = true 면 PDF 읽기 → 진단 → 조언까지, 관리만). bulk = 일괄 올리기 화면에서 올림(6-5, 원본 via_bulk)
    name: "admRecordAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }): Promise<AddPrep> => {
      const s = await admStudent(tx, ws, access!, b.student_id);
      const stage = stageFor(ws, b.stage), path = str(b.path, 300), diagnose = b.diagnose === true;
      if (diagnose && isForeign(ws)) fail("외고·국제고 입시는 이 진단을 쓰지 않습니다(160점 채점은 학생 화면의 점수 근거에서 합니다).", 404, "not_found");
      if (diagnose && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("진단은 관리 권한이 있어야 합니다. 관리자에게 요청하세요.", 403, "forbidden");
      if (!safePath(path) || !path.startsWith(`${s.id}/`) || !path.endsWith(".pdf")) fail("파일 위치가 올바르지 않습니다. 다시 올려 주세요.");
      const base = { sid: s.id, stage, path, name: recordName(s.name, s.school_name, stage), diagnose, bulk: b.bulk === true, src: str(b.src_name, 200) };
      // 같은 위치를 다시 등록 = 앞 등록의 응답만 끊겨 화면이 다시 보낸 경우(PR #53 검수 낮음 3). 막지 않고 이미 등록된 파일·그 작업을 알려 이어 가게 한다(새 줄·새 작업은 만들지 않음)
      const [had] = await tx`select id::int as id, student_id::text as sid, parsed_text is not null as has_text from admission.record_files
        where storage_bucket = ${RECORD_BUCKET.id} and storage_path = ${path}`;
      if (had) {
        if (had.sid !== s.id) fail("이미 등록한 파일입니다.", 409, "conflict");
        const [j] = await tx`select id::text as id from core.jobs where workspace_id = ${ws} and area = ${AREA} and target->>'record_file_id' = ${String(had.id)}
          and status in ('queued', 'running') order by created_at desc limit 1`;
        return { ...base, again: { record_file_id: had.id, job_id: (j?.id as string) ?? null, has_text: had.has_text } };
      }
      return base;
    },
    after: async (prep, { ws, me }) => {
      const p = prep as AddPrep;
      if (p.again) return { ok: true, again: true, ...p.again };
      const size = await fileSize(RECORD_BUCKET.id, p.path);
      if (size == null) fail("올린 파일을 찾지 못했습니다. 다시 올려 주세요.", 404, "not_found");
      if (size! > RECORD_MAX) fail(tooBig(size!));
      const r = await registerRecord(ws, me.email, { student_id: p.sid, stage: p.stage, diagnose: p.diagnose }, p.path, size!, p.name, p.bulk, p.src);
      return { ok: true, ...r };
    },
  }),

  defineAction({
    // 원본 PDF 보기: 10분짜리 짧은 주소(과학고 원본과 같게) + 열람 기록(원본 view_original). download = 받는 파일 이름을 붙인 주소
    //   이름은 옛 외고 사이트(76b8f32 script.js 4841~4843)와 같은 '[생기부] 이름(학교).pdf' — 이름이 없으면 '이름없음', 학교가 없으면 '소속미상'
    name: "admRecordUrl", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const { rec, student } = await recordOf(tx, ws, access!, b.record_file_id);
      if (!rec.storage_path) fail("원본 PDF가 없습니다.", 404, "not_found");
      const down = b.download === true;
      await log(tx, me.email, down ? "생기부 원본 내려받기" : "생기부 원본 보기", { student_id: rec.student_id, record_file_id: rec.id }, ws, AREA);
      return { bucket: rec.storage_bucket, path: rec.storage_path, name: rec.file_name, down: down ? `[생기부] ${student.name || "이름없음"}(${student.school_name || "소속미상"}).pdf` : "" };
    },
    after: async (prep) => {
      const p = prep as { bucket: string; path: string; name: string; down: string };
      return { ok: true, url: await signView(p.bucket, p.path, VIEW_SECONDS, p.down), seconds: VIEW_SECONDS, file_name: p.name };
    },
  }),

  defineAction({
    // 읽은 글 보기(원본 getParsed — 원본 화면은 관리자만, 서버는 열려 있었음 → W-HUB 는 서버도 관리만, 52번 4-0)
    name: "admRecordText", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const { rec } = await recordOf(tx, ws, access!, b.record_file_id);
      const [t] = await tx`select parsed_text from admission.record_files where id = ${rec.id}`;
      await log(tx, me.email, "생기부 글자 보기", { student_id: rec.student_id, record_file_id: rec.id }, ws, AREA);
      return { ok: true, text: t?.parsed_text ?? "", file_name: rec.file_name };
    },
  }),
];
