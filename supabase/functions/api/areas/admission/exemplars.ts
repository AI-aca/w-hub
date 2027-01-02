// 입시 › 생기부 진단 › [합격 사례] 탭(관리만). 6-6.
// 원본: 생기부분석 서버 v33(읽기만) exemplarUploadUrl·exemplarParse·exemplarSchool·exemplarRename·exemplarExtract·addExemplars·listExemplars·
//   updateExemplar·deleteExemplar·listExemplarFiles·exemplarFileUrl·deleteExemplarFile + 화면(7f88baf index.html 925~) viewExemplars. 52번 4-3·4-7.
// 흐름: ① admExUploadUrl(파일 위치·올릴 주소) → 브라우저가 비공개 저장소(exemplars)에 바로 올림 → admExAdd(파일 줄 + PDF 읽기 작업)
//       → 학교 이름은 읽은 글에서 찾아 채움(못 찾으면 화면에서 넣음) ② admExExtractStart(뽑기 → 걸러서 바로 저장) ③ 저장된 사례 보기·고치기·삭제.
// 합격자 이름은 DB 칸(display_name)에만 둔다. 파일 위치는 '시각_난수.pdf'(이름 없음), 원본 보기 주소에도 이름을 붙이지 않는다([내려받기] 주소만 옛 사이트처럼 받는 파일 이름을 붙임). 기록에는 번호·개수만.
// 진단지의 합격자 근거 창(report.ts admExemplars)과 조언 만들기(admission_job.ts advise)가 이 표(admission.exemplars)를 쓴다.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import { sameVer } from "../../lib/scope.ts";
import { seenVals, seenVer } from "../../lib/seen.ts";
import { fail, str, strIn } from "../../lib/util.ts";
import { ensureBucket, fileSize, safePath, signUpload, signView } from "../../lib/storage.ts";
import { admWideOnly, AREA, centerIds, onlyWeizAdm, VIEW_SECONDS } from "../../lib/admission_scope.ts";
import { exAutoSync } from "../../lib/admission_exauto.ts";
import { askCol } from "../../lib/admission_owner.ts";
import { notPurging } from "../../lib/admission_purge.ts";
import { claimStep, type Claim, exBlock, exReady, newExJob, registerExemplar, startStep } from "../../lib/admission_job.ts";
import { doneJob } from "../../lib/admission_aiseen.ts";
import { softBlock } from "../../lib/admission_ai.ts";
import { EX_DOC_MIN, EXEMPLAR_BUCKET, isPurged } from "../../lib/admission_exemplar.ts";
import { CAT_KO, EX_MAX, EX_MIN, exDisplayName, exNorm, kindOf, OUTCOMES, schShort } from "../../lib/admission_exwords.ts";
import { josa } from "../../lib/josa.ts";
import { withSame } from "../../lib/same_tag.ts";

const PAGE = 150;
const idIn = (v: unknown, what: string): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) fail(`${josa(what, "을")} 고르세요.`);
  return n;
};
const outcomeIn = (v: unknown): string => {
  const o = String(v ?? "");
  if (!OUTCOMES.includes(o)) fail("합격 구분을 고르세요.");
  return o;
};
/** 합격자 이름(보관 이름): 파일 이름에 못 쓰는 글자 빼고 1~200자. 넘으면 자르지 않고 거절(틀96). old = 지금 저장된 이름(그대로면 받음) */
const personIn = (v: unknown, old?: string): string => {
  const p = exNorm(strIn(v, 200, "합격자 이름은", old)).replace(/[\\/:*?"<>|]/g, "");
  if (!p) fail("합격자 이름을 넣으세요.");
  return p;
};
const schoolIn = (v: unknown, old?: string): string => schShort(strIn(v, 40, "학교 이름은", old));
const pathFor = () => `${Date.now()}_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => x.toString(16).padStart(2, "0")).join("")}.pdf`;
const PATH_RE = /^\d{10,16}_[0-9a-f]{12}\.pdf$/;
type AddPrep = { path: string; outcome: string; person: string; school: string; again?: { file_id: number; job_id: string | null } };

/** 파일 한 줄(관리만, 같은 작업공간) */
async function fileOf(tx: Tx, ws: string, id: unknown, lock = false) {
  // 자동 사례(항목 169)는 글자를 복사하지 않으므로 가리키는 학생 생기부의 글자 수
  const [f] = await tx`select f.id::int as id, f.outcome, f.display_name, f.school_name, f.storage_bucket, f.storage_path, f.status, f.parse_status, f.source,
      coalesce(length(coalesce(f.parsed_text, r.parsed_text)), 0)::int as chars
    from admission.exemplar_files f left join admission.record_files r on r.id = f.record_file_id where f.id = ${idIn(id, "파일")} and f.workspace_id = ${ws} ${lock ? tx`for update of f` : tx``}`;
  if (!f) fail("없는 합격생 생기부 파일입니다.", 404, "not_found");
  return f;
}
/** 원본을 완전히 삭제한 파일이면 멈춘다(보기 · PDF 읽기 · 뽑기) */
const notPurged = (f: { storage_path?: unknown }): void => { if (isPurged(f.storage_path)) fail("원본을 완전히 삭제한 파일입니다. 저장한 문장만 남아 있습니다.", 404, "purged"); };

/** 이미 합격한 학생 채우기 대상(항목 169): 최종 합격인데 자동 사례가 없는 트랙 — ok = 쓸 생기부(PDF·글자)가 있음. 채우기(admExAutoFill)와 보기(admExView 의 fill 수)가 같은 줄을 센다 */
/** 사례로 쓸 생기부가 있는지(바깥 조회문의 t = 트랙 · s = 학생). ask = 이름 확인이 필요한 것만 세기(lib/admission_owner.ts — 쓰지 않는다) */
const usable = (tx: Tx, ask = false) => tx`exists (select 1 from admission.record_files f where f.student_id = t.student_id and f.status = 'active' and f.storage_path is not null
                 and length(coalesce(f.parsed_text, '')) >= ${EX_DOC_MIN} and ${askCol(tx)} = ${ask})`;
const fillTracks = (tx: Tx, ws: string) => tx`
  select t.id::int as id, ${usable(tx)} as ok
  from people.student_tracks t join people.students s on s.id = t.student_id join admission.profiles p on p.track_id = t.id
  where s.workspace_id = ${ws} and t.track = 'sci' and (p.gifted_final = '합' or p.result_final = '합')
    and not exists (select 1 from admission.exemplar_files x where x.track_id = t.id and x.source = 'auto' and not (x.storage_path like 'purged/%'))
  order by t.id limit 1000`;

export default [
  defineAction({
    // ① 올릴 주소(18MB·PDF). AI 키·PDF 지시문을 미리 확인(올린 뒤에 막히지 않게)
    name: "admExUploadUrl", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const size = Number(b.size);
      if (!Number.isFinite(size) || size <= 0) fail("PDF 파일을 고르세요.");
      if (size > EXEMPLAR_BUCKET.maxBytes) fail("파일이 18MB를 넘습니다. 용량을 줄여 주세요.");
      await exReady(tx, ws, "ex_parse");
      return { path: pathFor() };
    },
    after: async (prep) => {
      const p = prep as { path: string };
      await ensureBucket(EXEMPLAR_BUCKET);
      return { ok: true, path: p.path, url: await signUpload(EXEMPLAR_BUCKET.id, p.path) };
    },
  }),

  defineAction({
    // 올린 파일 등록 + PDF 읽기 작업. 같은 위치를 다시 등록하면(응답만 끊긴 경우) 새 줄 없이 앞 등록을 알려 줌(6-5 PR #53 검수와 같은 방식)
    name: "admExAdd", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<AddPrep> => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const path = str(b.path, 300), outcome = outcomeIn(b.outcome), person = personIn(b.person), school = schoolIn(b.school);
      if (!safePath(path) || !PATH_RE.test(path)) fail("파일 위치가 올바르지 않습니다. 다시 올려 주세요.");
      const [had] = await tx`select id::int as id from admission.exemplar_files where storage_bucket = ${EXEMPLAR_BUCKET.id} and storage_path = ${path}`;
      if (had) {
        const [j] = await tx`select id::text as id from core.jobs where workspace_id = ${ws} and area = ${AREA} and kind = 'ex_parse'
          and target->>'exemplar_file_id' = ${String(had.id)} and status in ('queued', 'running') limit 1`;
        return { path, outcome, person, school, again: { file_id: had.id, job_id: (j?.id as string) ?? null } };
      }
      return { path, outcome, person, school };
    },
    after: async (prep, { ws, me }) => {
      const p = prep as AddPrep;
      if (p.again) return { ok: true, again: true, ...p.again };
      const size = await fileSize(EXEMPLAR_BUCKET.id, p.path);
      if (size == null) fail("올린 파일을 찾지 못했습니다. 다시 올려 주세요.", 404, "not_found");
      if (size! > EXEMPLAR_BUCKET.maxBytes) fail("파일이 18MB를 넘습니다. 용량을 줄여 주세요.");
      return { ok: true, ...await registerExemplar(ws, me.email, { path: p.path, outcome: p.outcome, person: p.person, school: p.school, size: size! }) };
    },
  }),

  defineAction({
    // 합격 사례 작업 진행 보기 + 다음 단계 잡기(화면이 3초마다). 생기부 작업(admJobGet)과 같은 틀, 관리만
    name: "admExJobGet", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      const id = String(b.job_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail("작업을 찾지 못했습니다.", 404, "not_found");
      const [j0] = await tx`select 1 from core.jobs where id = ${id} and workspace_id = ${ws} and area = ${AREA} and kind in ('ex_parse', 'ex_extract')`;
      if (!j0) fail("작업을 찾지 못했습니다.", 404, "not_found");
      const claim = await claimStep(tx, id);
      const [j] = await tx`select id::text as id, kind, status, step, steps, message, error, result - 'run' - 'tries' - 'cand' as result, created_at, started_at, finished_at, now() as now
        from core.jobs where id = ${id}`;
      return { job: j, claim };
    },
    after: (r) => { const { job, claim } = r as { job: unknown; claim: Claim | null }; void startStep(claim); return Promise.resolve({ ok: true, job }); },
  }),

  defineAction({
    // 올린 파일 목록(원본 listExemplarFiles): 보이는 것(active) 또는 숨긴 것(archived). 사례 수·끝나지 않은 작업(한 번 훑기)
    //   이름은 admExView 와 같게 센터 제한 없는 관리만(센터 제한 관리는 빈 값 — 화면은 학교·합격 구분만 보인다)
    name: "admExFiles", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      const wide = centerIds(access!) === null;
      const status = b.archived === true ? "archived" : "active";
      const rows = await tx`
        select f.id::int as id, f.outcome, case when ${wide} then f.display_name else '' end as display_name, f.school_name, f.file_size::int as file_size, f.parse_status, f.status, f.created_at,
               f.storage_path like 'purged/%' as purged, f.record_file_id is not null as shared,
               coalesce(length(coalesce(f.parsed_text, r.parsed_text)), 0)::int as chars, coalesce(u.name, '') as by_name,
               (select count(*)::int from admission.exemplars e where e.file_id = f.id) as cases,
               exists (select 1 from core.jobs d where d.workspace_id = ${ws} and d.area = ${AREA} and d.kind = 'ex_extract' and d.status = 'done'
                       and d.target->>'exemplar_file_id' = f.id::text) as extracted,
               ${doneJob(tx, ws)} as done_job,
               j.id as job_id, j.kind as job_kind
        from admission.exemplar_files f left join core.users u on u.email = f.created_by left join admission.record_files r on r.id = f.record_file_id
        left join (select distinct on (x.target->>'exemplar_file_id') x.target->>'exemplar_file_id' as fid, x.id::text as id, x.kind from core.jobs x
                   where x.workspace_id = ${ws} and x.area = ${AREA} and x.kind in ('ex_parse', 'ex_extract') and x.status in ('queued', 'running')
                   order by x.target->>'exemplar_file_id', x.created_at desc) j on j.fid = f.id::text
        where f.workspace_id = ${ws} and f.status = ${status}
        order by f.created_at desc, f.id desc limit 500`;
      // PDF 읽기(올리기 포함)·추출을 지금 시작할 수 없는 까닭(시작할 때 exReady 가 멈추는 판정과 같음 — 화면이 잠그고 까닭 한 줄)
      const ready = { parse: await softBlock(exBlock(tx, ws, "ex_parse")), extract: await softBlock(exBlock(tx, ws, "ex_extract")) };
      return { ok: true, files: rows, ready };
    },
  }),

  defineAction({
    // 보관 이름(합격자 이름)·학교·합격 구분 고치기(원본 exemplarRename + 학교 직접 넣기). 합격 구분을 바꾸면 이 파일에서 뽑은 사례의 구분도 같이
    //   seen = 창을 연 때의 이름 · 학교 · 구분(보낸 때만 견줌). 다르면 409 — 안 고친 칸이 그사이 다른 분이 바꾼 값을 되돌리지 않게(목록 98번)
    name: "admExFileSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const f = await fileOf(tx, ws, b.file_id, true);
      const person = personIn(b.person, f.display_name), school = schoolIn(b.school, f.school_name), outcome = outcomeIn(b.outcome);
      if (person !== f.display_name || school !== f.school_name || outcome !== f.outcome) seenVals({ person: f.display_name, school: f.school_name, outcome: f.outcome }, b.seen, "그사이 다른 분이 이 파일의 이름 · 학교 · 합격 구분을 바꿨습니다. 저장하지 않았습니다.");
      await tx`update admission.exemplar_files set display_name = ${person}, school_name = ${school}, outcome = ${outcome} where id = ${f.id}`;
      if (outcome !== f.outcome) await tx`update admission.exemplars set outcome = ${outcome}, updated_at = now() where file_id = ${f.id}`;
      await log(tx, me.email, "합격 사례 파일 고치기", { file_id: f.id, outcome }, ws, AREA);
      return { ok: true, person, school, outcome };
    },
  }),

  defineAction({
    // PDF 다시 읽기(바꾸기가 실패한 파일)
    name: "admExParseStart", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const f = await fileOf(tx, ws, b.file_id);
      notPurged(f);
      if (f.status !== "active") fail("숨긴 파일입니다. 다시 보이게 한 뒤 해 주세요.");
      if (f.chars >= EX_DOC_MIN && f.parse_status === "done") fail("이 파일은 이미 읽어 두었습니다. 다시 시작하지 않아도 됩니다.", 409, "already_text");
      await tx`update admission.exemplar_files set parse_status = 'parsing' where id = ${f.id}`;
      return await newExJob(tx, ws, me.email, f.id, "ex_parse");
    },
    after: (j) => { const { id, claim, running } = j as { id: string; claim: Claim | null; running?: boolean }; void startStep(claim); return Promise.resolve({ ok: true, job_id: id, running: !!running }); },
  }),

  defineAction({
    // ② 뽑기 → 걸러서 바로 저장(원본처럼 사람이 고르지 않음). 이미 뽑은 파일을 다시 뽑기(AI 요금 한 번 더)는 redo(화면 확인 뒤)로만.
    //   같은 파일 작업이 돌고 있으면 새로 만들지 않고 그 작업을 돌려줌(동시에 두 번 눌러도 하나)
    //   seen_done = 화면이 본, 이 파일의 마지막으로 마친 작업(목록의 done_job, 없으면 빈 글). redo 여도 그사이 새로 마친 것이 있으면 시작하지 않는다 — 실패로 보이던 파일을 다른 분이 다시 해 다 모은 뒤 또 모으지 않게
    name: "admExExtractStart", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const f = await fileOf(tx, ws, b.file_id);
      notPurged(f);
      if (f.status !== "active") fail("숨긴 파일입니다. 다시 보이게 한 뒤 해 주세요.");
      if (f.parse_status !== "done") fail("아직 읽지 않은 PDF입니다. 다 읽은 뒤 다시 해 주세요.", 409, "not_ready");
      if (f.chars < EX_DOC_MIN) fail("읽은 글이 너무 짧아(200자 미만) 문장을 모을 수 없습니다. 원본 PDF를 확인해 주세요.");
      // 이미 뽑은 파일 = 이 파일에서 저장된 사례가 있거나, 추출을 끝까지 마친 적이 있음(저장 0건 — 모두 겹쳤거나 뽑힌 것이 없음 — 이어도 AI 요금은 들었음, PR #54 검수 낮음).
      //   잠금은 newExJob 안 — 돌고 있는 작업이면 그 작업을 돌려준다
      if (b.redo === true && typeof b.seen_done === "string") {
        const [x] = await tx`select ${doneJob(tx, ws)} as id from admission.exemplar_files f where f.id = ${f.id}`;
        if ((x.id ?? "") !== b.seen_done) fail("그사이 다른 분이 이미 문장을 모았습니다. 다시 시작하지 않았습니다.", 409, "already_extracted");
      }
      if (b.redo !== true && (await tx`select 1 from admission.exemplars where file_id = ${f.id}
            union all select 1 from core.jobs where workspace_id = ${ws} and area = ${AREA} and kind = 'ex_extract' and status = 'done' and target->>'exemplar_file_id' = ${String(f.id)}
            limit 1`).length) {
        const [open] = await tx`select 1 from core.jobs where kind = 'ex_extract' and target->>'exemplar_file_id' = ${String(f.id)} and status in ('queued', 'running') limit 1`;
        if (!open) fail("이 파일은 이미 문장을 모았습니다. 다시 모으면 AI 요금이 한 번 더 듭니다(이미 있는 문장과 겹치는 문장은 저장하지 않음). 꼭 다시 하려면 확인한 뒤 진행해 주세요.", 409, "already_extracted");
      }
      return await newExJob(tx, ws, me.email, f.id, "ex_extract");
    },
    after: (j) => { const { id, claim, running } = j as { id: string; claim: Claim | null; running?: boolean }; void startStep(claim); return Promise.resolve({ ok: true, job_id: id, running: !!running }); },
  }),

  defineAction({
    // 원본 PDF 보기: 10분 주소(이름 없음). download = 받는 파일 이름을 붙인 10분 주소 — 옛 생기부분석(7f88baf index.html 1162)과 같은 '[생기부] 이름 학교 합격 구분.pdf'
    //   자동 사례는 이름 칸이 비어 있어 학생 이름을 쓴다(목록 admExView 와 같음). 센터 제한 관리에게는 목록에서 이름을 가리므로 받는 이름에서도 뺀다
    name: "admExFileUrl", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      const f = await fileOf(tx, ws, b.file_id);
      // 자동 사례(항목 169)는 학생 생기부를 가리킨다 — 센터 제한 관리는 맡은 센터 학생 것만
      const ids = centerIds(access!);
      if (ids && f.source === "auto" && !(await tx`select 1 from admission.exemplar_files x join people.student_tracks t on t.id = x.track_id join people.students s on s.id = t.student_id
          where x.id = ${f.id} and s.center_id = any(${ids}::int[])`).length) fail("맡은 센터 학생의 생기부가 아닙니다.", 403, "forbidden");
      notPurged(f);
      const down = b.download === true;
      await log(tx, me.email, down ? "합격 사례 원본 내려받기" : "합격 사례 원본 보기", { file_id: f.id }, ws, AREA);
      if (!down) return { bucket: f.storage_bucket, path: f.storage_path, name: "" };
      const [who] = ids ? [] : await tx`select coalesce(nullif(x.display_name, ''), s.name, '') as name from admission.exemplar_files x
        left join people.student_tracks t on t.id = x.track_id left join people.students s on s.id = t.student_id where x.id = ${f.id}`;
      const bare = String(who?.name ?? "").replace(/^(\s*\[[^\]]*\])+\s*/, ""); // 이름 칸에 [생기부] 가 이미 있으면 두 번 붙이지 않음
      return { bucket: f.storage_bucket, path: f.storage_path, name: `[생기부] ${exDisplayName(bare, f.school_name as string, f.outcome as string)}.pdf` };
    },
    after: async (prep) => {
      const p = prep as { bucket: string; path: string; name: string };
      return { ok: true, url: await signView(p.bucket, p.path, VIEW_SECONDS, p.name), seconds: VIEW_SECONDS };
    },
  }),

  defineAction({
    // 파일 숨기기·다시 보이기(원본 [삭제]는 저장소 파일과 읽은 글을 아주 지웠다 — W-HUB 는 지우지 않고 숨김, 52번 4-7). 뽑은 사례는 그대로 남아 계속 쓰인다
    name: "admExFileArchive", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const f = await fileOf(tx, ws, b.file_id), archived = b.archived !== false;
      await tx`update admission.exemplar_files set status = ${archived ? "archived" : "active"} where id = ${f.id}`;
      if (!archived) await notPurging(tx, "ex", Number(f.id)); // 줄을 잡은 뒤에 봐야 같은 순간의 완전히 삭제가 보임
      await log(tx, me.email, archived ? "합격 사례 파일 숨기기" : "합격 사례 파일 다시 보이기", { file_id: f.id }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // ③ 저장된 사례 보기(원본 listExemplars — 원본은 5,000줄을 한 번에, W-HUB 는 서버가 거르고 150줄씩). 분류마다 개수도 같이
    //   파일 이름(합격자 이름)은 admExView 와 같게 센터 제한 없는 관리만
    name: "admExList", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      const wide = centerIds(access!) === null;
      const cat = String(b.category ?? ""), out = String(b.outcome ?? ""), q = exNorm(b.q).slice(0, 50), fileId = b.file_id ? idIn(b.file_id, "파일") : null;
      const offset = Math.max(0, Math.min(100_000, Math.floor(Number(b.offset) || 0)));
      if (cat && !CAT_KO[cat]) fail("분류를 고르세요.");
      // out 'none' = 기존 요약(합격 구분 없는 옛 자료, 원본 화면과 같음)
      if (out && out !== "none" && !OUTCOMES.includes(out)) fail("합격 구분을 고르세요.");
      const outV = out === "none" ? "" : out;
      const where = tx`e.workspace_id = ${ws} and (${!cat} or e.category = ${cat}) and (${!out} or e.outcome = ${outV})
        and (${!q} or strpos(e.content, ${q}) > 0) and (${fileId === null} or e.file_id = ${fileId ?? 0})`;
      const rows = await tx`select e.id::int as id, e.category, e.kind, e.outcome, e.content, e.file_id::int as file_id, case when ${wide} then coalesce(f.display_name, '') else '' end as file_name,
          coalesce(f.school_name, '') as school_name, e.ver::int as ver, e.created_at, e.updated_at
        from admission.exemplars e left join admission.exemplar_files f on f.id = e.file_id
        where ${where} order by e.created_at desc, e.id desc limit ${PAGE + 1} offset ${offset}`;
      const counts = await tx`select e.category, count(*)::int as n from admission.exemplars e where e.workspace_id = ${ws} group by e.category`;
      const [t] = await tx`select count(*)::int as n from admission.exemplars e where ${where}`;
      return { ok: true, rows: rows.slice(0, PAGE), more: rows.length > PAGE, total: t.n, page: PAGE, counts: Object.fromEntries(counts.map((c) => [c.category, c.n])) };
    },
  }),

  defineAction({
    // 사례 한 줄 고치기(원본 updateExemplar): 2~800자, 분류를 바꾸면 문장형·이름형도 따라 바뀜, 같은 분류에 같은 글이 있으면 막음
    name: "admExUpdate", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const id = idIn(b.id, "문장"), cat = String(b.category ?? ""), content = exNorm(b.content), kind = kindOf(cat);
      if (!kind) fail("분류를 고르세요.");
      if (content.length < EX_MIN || content.length > EX_MAX) fail("내용은 2~800자로 넣으세요.");
      const rawVer = b.ver;
      if (rawVer !== undefined) {
        const v = typeof rawVer === "number" ? rawVer : typeof rawVer === "string" && /^\s*\d+\s*$/.test(rawVer) ? Number(rawVer) : NaN;
        if (!Number.isSafeInteger(v) || v < 0) fail("확인 값 형식이 올바르지 않습니다. 화면을 새로 열고 다시 해 주세요.");
      }
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-exadd|${ws}`}))`;
      const [e] = await tx`select id, ver::int as ver from admission.exemplars where id = ${id} and workspace_id = ${ws} for update`;
      if (!e) fail("없는 문장입니다.", 404, "not_found");
      if (b.ver !== undefined) sameVer(e.ver, b.ver);
      const same = await tx`select content from admission.exemplars where workspace_id = ${ws} and category = ${cat} and id <> ${id}`;
      if (same.some((r) => exNorm(r.content) === content)) fail("같은 내용이 이미 있습니다.", 409, "conflict");
      const [r] = await tx`update admission.exemplars set category = ${cat}, kind = ${kind}, content = ${content}, ver = ver + 1, updated_at = now() where id = ${id} returning ver::int as ver`;
      await log(tx, me.email, "합격 사례 고치기", { id, category: cat }, ws, AREA);
      return { ok: true, ver: r.ver };
    },
  }),

  defineAction({
    // 사례 한 줄 삭제(원본 deleteExemplar 와 같이 아주 지움 — 화면에서 확인 뒤). 기록에는 번호·분류만
    //   ver = 화면이 본 판(보낸 때만 견줌). 다른 분이 방금 고친 문장이면 지우지 않고 409
    name: "admExDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 합격 사례 = 작업공간 A만(54번 E-12)
      admWideOnly(access!, "합격생 생기부 문장");
      const id = idIn(b.id, "문장");
      const [e] = await tx`select category, ver::int as ver from admission.exemplars where id = ${id} and workspace_id = ${ws} for update`;
      if (!e) fail("없는 문장입니다.", 404, "not_found");
      seenVer(e.ver, b.ver, "그사이 다른 분이 이 문장을 고쳤습니다. 삭제하지 않았습니다. 새 문장을 확인한 뒤 다시 삭제하세요.");
      await tx`delete from admission.exemplars where id = ${id}`;
      await log(tx, me.email, "합격 사례 삭제", { id, category: e.category }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // 합격 사례 보기(항목 169, 왼쪽 목록 '합격 사례' — 보기 전용, 올리기 없음): 사례 파일(초기·손으로 올림·자동) + 최종 합격인데 자동 사례가 아직 없는 학생.
    //   이름은 센터 제한 없는 관리만 본다(센터 제한 관리는 이름 칸이 빈 값 — 다른 센터 학생 이름이 보이지 않게). 상태는 화면이 칸으로 만든다
    name: "admExView", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, access }) => {
      onlyWeizAdm(ws);
      const wide = centerIds(access!) === null;
      const files = await tx`
        -- 어디서: 옛 사이트에서 옮긴 줄은 legacy_key 로도 가린다(0039 뒤에 옮기기 도구가 다시 넣은 줄은 source 가 기본값 manual 이라)
        select f.id::int as id, case when f.source = 'auto' then 'auto' when f.legacy_key is not null then 'legacy' else f.source end as source,
               f.outcome, f.status, f.school_name, f.created_at, f.parse_status, t.school_year, f.storage_path like 'purged/%' as purged, f.record_file_id is not null as shared,
               case when ${wide} then coalesce(nullif(f.display_name, ''), s.name, '') else '' end as name, case when ${wide} then s.name_no end as name_no,
               case when ${wide} and coalesce(nullif(f.display_name, ''), s.name) = s.name then s.id::text end as student_id, -- 손으로 적은 이름에는 구별 글을 붙이지 않는다
               coalesce(length(coalesce(f.parsed_text, r.parsed_text)), 0)::int as chars,
               (select count(*)::int from admission.exemplars e where e.file_id = f.id) as cases,
               exists (select 1 from core.jobs d where d.workspace_id = ${ws} and d.area = ${AREA} and d.kind = 'ex_extract' and d.status = 'done'
                       and d.target->>'exemplar_file_id' = f.id::text) as extracted,
               ${doneJob(tx, ws)} as done_job,
               -- 마지막 문장 모으기가 실패했으면 그 까닭(화면이 '문장 모으기 실패'와 [다시 하기]를 보임)
               (select case when d.status = 'failed' then coalesce(nullif(d.error, ''), '까닭을 알 수 없음') end from core.jobs d where d.workspace_id = ${ws} and d.area = ${AREA} and d.kind = 'ex_extract'
                       and d.target->>'exemplar_file_id' = f.id::text order by d.created_at desc limit 1) as failed,
               j.id as job_id, j.kind as job_kind
        from admission.exemplar_files f
        left join people.student_tracks t on t.id = f.track_id left join people.students s on s.id = t.student_id
        left join admission.record_files r on r.id = f.record_file_id
        left join (select distinct on (x.target->>'exemplar_file_id') x.target->>'exemplar_file_id' as fid, x.id::text as id, x.kind from core.jobs x
                   where x.workspace_id = ${ws} and x.area = ${AREA} and x.kind in ('ex_parse', 'ex_extract') and x.status in ('queued', 'running')
                   order by x.target->>'exemplar_file_id', x.created_at desc) j on j.fid = f.id::text
        where f.workspace_id = ${ws}
        order by f.created_at desc, f.id desc limit 1000`;
      // 최종 합격인데 자동 사례가 없는 트랙: 쓸 생기부(PDF·글자)가 있으면 [이미 합격한 학생 채우기] 대상, 없으면 '생기부 없음 — 올리면 자동 등록'
      //   has_file = 올린 생기부 파일은 있음(글이 짧아도) — 화면이 '생기부 글이 짧음(다시 올리기)'과 '생기부 없음'을 나눈다(원장님 12-22 13번)
      const waiting = await tx`
        select t.id::int as track_id, t.school_year, case when p.gifted_final = '합' then 'gifted_final' else 'sci_final' end as outcome,
               case when ${wide} then s.name else '' end as name, case when ${wide} then s.name_no end as name_no, case when ${wide} then s.id::text end as student_id,
               ${usable(tx)} as has_record, ${usable(tx, true)} as name_ask,
               exists (select 1 from admission.record_files r where r.student_id = t.student_id and r.status = 'active' and r.storage_path is not null) as has_file
        from people.student_tracks t join people.students s on s.id = t.student_id join admission.profiles p on p.track_id = t.id
        where s.workspace_id = ${ws} and t.track = 'sci' and (p.gifted_final = '합' or p.result_final = '합')
          and not exists (select 1 from admission.exemplar_files x where x.track_id = t.id and x.source = 'auto')
        order by t.school_year desc, s.name, s.name_no limit 500`;
      // fill = [이미 합격한 학생 채우기]로 지금 등록될 학생 수(센터 제한 없는 관리만 — 채우기 자체가 그렇다). 0 이면 화면이 단추를 그리지 않는다(총괄 msg_fc97057afaa7 1)
      const fill = wide ? (await fillTracks(tx, ws)).filter((r) => r.ok).length : 0;
      const both = await withSame(tx, [...files, ...waiting] as Record<string, unknown>[]);
      return { ok: true, files: both.slice(0, files.length), waiting: both.slice(files.length), wide, fill, ready: { extract: await softBlock(exBlock(tx, ws, "ex_extract")) } };
    },
  }),

  defineAction({
    // 이미 합격한 학생 채우기(항목 169, 관리·센터 제한 아님): 최종 합격인데 자동 사례가 없고 쓸 생기부가 있는 트랙을 등록한다.
    //   dry = 세기만(화면이 몇 명인지 먼저 보임). 뽑기(AI 요금)는 걸지 않는다 — 목록의 [뽑기 시작]으로 사람이 하나씩. 다시 돌려도 같은 결과(트랙마다 하나)
    name: "admExAutoFill", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws);
      admWideOnly(access!, "합격생 생기부 문장");
      const rows = await fillTracks(tx, ws);
      const go = rows.filter((r) => r.ok), missing = rows.length - go.length;
      if (b.dry === true) return { ok: true, can: go.length, missing };
      let added = 0, shared = 0;
      for (const r of go) {
        const x = await exAutoSync(tx, ws, Number(r.id), me.email, false);
        if (x.state === "added") added++; else if (x.state === "shared") shared++;
      }
      await log(tx, me.email, "합격 사례 채우기", { added, shared, missing }, ws, AREA);
      return { ok: true, added, shared, missing };
    },
  }),
];
