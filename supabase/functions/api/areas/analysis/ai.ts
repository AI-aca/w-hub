// 분석 › 문항 입력 — 시험지 사진·PDF 올려 분석(항목 150): 준비 확인·중복 확인·시작(올릴 주소)·올림 확인·진행 보기·회전 보정·미스매칭 해결·다시 하기·취소·쪽 그림 보기.
//   검수 초안·원문 고치기·확정·지시문 관리는 ai_review.ts. 작업 엔진은 lib/exam_ai_job.ts, 저장소 규칙은 lib/exam_ai_store.ts.
//   권한(설계서 4-4): 보기(진행·쪽 그림) = 열람, 시작·올리기·회전·미스매칭·다시·취소 = 입력. 센터 범위는 학교의 센터로(paperKey·paperSchool, 타 센터 403).
//   바깥(저장소)을 기다리는 동안 DB 연결을 잡지 않는다: 권한·확인은 run, 주소 만들기·파일 확인은 after(그 뒤 짧은 트랜잭션 하나).
//   같은 열쇠에 진행 중인 분석은 하나(0033 유일 색인 + 열쇠 잠금 lockKey — 문항 저장과 같은 잠금). 같은 열쇠에 저장된 시험이 있으면 dup_ok 없이는 막는다(중복 경고).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { ensureBucket } from "../../lib/storage.ts";
import { lockKey, type PaperKey, paperKey, paperOf, questionsOf } from "../../lib/paper_scope.ts";
import type { Tx } from "../../lib/db.ts";
import { softBlock } from "../../lib/admission_ai.ts";
import { examBlock } from "../../lib/exam_ai.ts";
import { aiSubjects, subjectBlock } from "../../lib/exam_ai_cfg.ts";
import { META_KO, type MetaCheck, sheetKey } from "../../lib/exam_ai_meta.ts";
import {
  assertPdf, checkUploaded, directPage, EXAM_BUCKET, FILE_KINDS, type FileKind, fixedPath, imagePath, MAX_FILES, MAX_PAGES, PAGE_MAX, PDF_DIRECT_MAX, signUploads, srcPath, thumbPath, viewUrl,
} from "../../lib/exam_ai_store.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { AREA, checksOf, curKey, jobOpen, keyBody, layoutOf, needState, newJob, newReadJob, OPEN_RUN, pagesOf, pdfGapsOf, runById, runOf, type RunRow } from "../../lib/exam_ai_run.ts";
import { beginOrient, beginRead, type Claim, claimStep, judgeRun, startStep } from "../../lib/exam_ai_job.ts";
import { runStuck } from "../../lib/exam_ai_stuck.ts";
import { josa } from "../../lib/josa.ts";

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const int = (v: unknown, lo: number, hi: number, what: string): number => {
  const n = Number(v);
  if (typeof v === "boolean" || v === "" || v == null || !Number.isInteger(n) || n < lo || n > hi) fail(`${josa(what, "이")} 올바르지 않습니다.`);
  return n;
};
/** 30분 넘게 올리는 중으로 멈춘 분석을 정리할 때 남기는 글 — 같은 시험을 다른 분이 새로 시작하거나 다시 확인할 때 정리되므로 그 사실을 함께 알린다(검수 Rv286 좋은 7) */
const AUTO_CANCEL = "올리기가 30분 넘게 멈춰 자동으로 취소했습니다(그사이 같은 시험을 다른 분이 새로 시작했거나 다시 확인했습니다). 처음부터 다시 올려 주세요.";
/** 시험지 올리기가 멈춘 것으로 보는 때(서버 시각 — 총괄 결정 12): 올리는 중으로 10분 넘게 그대로. 화면은 이 값(anaAiGet up_stalled)으로 안내한다 */
const UP_STALL_MIN = 10;
type Mode = "full" | "hwpx";
const modeIn = (v: unknown): Mode => (v == null || v === "" || v === "full" ? "full" : v === "hwpx" ? "hwpx" : fail("분석 방식은 full(분석까지) 또는 hwpx(한글 변환만)입니다."));
/** 같은 열쇠에 진행 중인 다른 분석 */
async function openRun(tx: Tx, k: PaperKey, except = 0) {
  // 올리다 버려진 분석(올리는 중으로 30분 넘게 그대로)은 취소로 돌려 같은 시험을 다시 시작할 수 있게 한다(검수 Rv265 L-5). 서버 시각으로 판단
  await tx`update exam_analysis.ai_runs set status = 'cancelled', error = ${AUTO_CANCEL}, updated_at = now()
    where school_id = ${k.school_id} and school_year = ${k.year} and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}
      and status = 'uploading' and updated_at < now() - interval '30 minutes' and id <> ${except}`;
  const [r] = await tx`select id::int as id, status, created_by, created_at from exam_analysis.ai_runs
    where school_id = ${k.school_id} and school_year = ${k.year} and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}
      and status = any(${OPEN_RUN as unknown as string[]}) and id <> ${except}`;
  return r ?? null;
}
/** 확정했지만 ④ 총평을 쓰지 못한 채 남은 분석(없으면 null) — 화면이 [총평 다시] 카드를 다시 보인다(홈 '실패한 AI 작업'과 같은 조건 runStuck). cut = 작업이 끊긴 채 남음 */
async function sumRun(tx: Tx, k: PaperKey) {
  const [r] = await tx`select r.id::int as id, j.status <> 'failed' as cut from exam_analysis.ai_runs r join core.jobs j on j.id = r.job_id join exam_analysis.papers p on p.id = r.paper_id
    where p.school_id = ${k.school_id} and p.school_year = ${k.year} and p.subject = ${k.subject} and p.grade = ${k.grade} and p.semester = ${k.semester} and p.period = ${k.period}
      and r.status = 'confirmed' and ${runStuck(tx)} order by r.id desc limit 1`;
  return r ?? null;
}
/** 같은 열쇠에 저장된 시험 요약(없으면 null) */
async function paperSum(tx: Tx, ws: string, k: PaperKey) {
  const p = await paperOf(tx, ws, k);
  return p ? { id: p.id, ver: p.ver, n: (await questionsOf(tx, p.id)).length, at: p.updated_at, by: p.by_name } : null;
}
/** 이미 있음 — 어느 시험인지 적는다([시험지 정보로 바꾸기] 뒤에는 화면에서 고른 시험과 다른 시험이라). 화면은 이 글과 [그래도 새로 분석]을 함께 보인다 */
const dupMsg = (k: PaperKey, n: number) =>
  `${k.year}학년도 ${k.school} ${k.grade}학년 ${k.semester}학기 ${k.period} ${k.subject} 시험에는 이미 분석 자료가 있습니다(문항 ${n}개). 새로 분석해 확정하면 지금 내용은 이전 버전으로 보관됩니다.`;
async function guardKey(tx: Tx, ws: string, k: PaperKey, dupOk: boolean, except = 0) {
  await lockKey(tx, k);
  if (await openRun(tx, k, except)) fail("같은 시험을 이미 분석하고 있습니다. 그 분석을 열어 이어 가거나 취소한 뒤 다시 해 주세요.", 409, "run_open");
  const p = await paperSum(tx, ws, k);
  if (p && p.n > 0 && !dupOk) fail(dupMsg(k, p.n), 409, "duplicate");
  return p;
}

/** 올릴 위치(원본·쪽 그림) */
async function uploadsOf(tx: Tx, runId: number) {
  const files = await tx`select seq, storage_path as path from exam_analysis.ai_files where run_id = ${runId} order by seq`;
  const pages = await tx`select page_key, thumb_path, image_path from exam_analysis.ai_pages where run_id = ${runId} order by seq`;
  return { files: files.map((f) => ({ seq: f.seq as number, path: f.path as string })), pages: pages.map((p) => ({ page_key: p.page_key as string, thumb: p.thumb_path as string, image: p.image_path as string })) };
}
type Uploads = Awaited<ReturnType<typeof uploadsOf>>;
type StartPrep = { run_id: number; again: boolean; status: string; up: Uploads | null };

/** 작업을 잡은 뒤(트랜잭션이 끝나 작업 줄이 저장된 뒤) 돌린다 */
const go = (c: Claim | null, out: Record<string, unknown>) => { void startStep(c); return Promise.resolve({ ok: true, ...out }); };

export default [
  defineAction({
    // AI 를 쓸 수 있는지(키·지시문, 과목 형식마다) — 키 값은 돌려주지 않는다
    //   + AI 대상 과목(subjects — 빈 목록 = 모두, set = 원장님이 정한 값인지) · hwpx = 한글 변환 전용에 필요한 지시문(①②)
    name: "anaAiReady", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws }) => ({ ok: true, basic: await softBlock(examBlock(tx, ws, "basic")), english: await softBlock(examBlock(tx, ws, "english")),
      hwpx: await softBlock(examBlock(tx, ws, "basic", "hwpx")), ...(await aiSubjects(tx, ws)) }),
  }),

  defineAction({
    // 시작 전 확인(입력): 열쇠 검사 + 같은 열쇠의 저장된 시험·진행 중인 분석 + 준비 상태(중복 경고 창이 이 값으로 그린다)
    name: "anaAiCheck", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b), mode = modeIn(b.mode);
      // AI 대상 과목 제한은 분석(③④)에만 — 한글 변환 전용은 시험지 한글 복원 도구라 걸지 않는다(총괄 결정, 검수 Rv286 2차 7). 이어 하기(anaAiRedo analyze)에서 다시 본다
      const block = (mode === "full" ? subjectBlock((await aiSubjects(tx, ws)).subjects, k.subject) : null) ?? await softBlock(examBlock(tx, ws, k.layout, mode));
      return { ok: true, layout: k.layout, paper: await paperSum(tx, ws, k), open_run: await openRun(tx, k), sum_run: await sumRun(tx, k), block };
    },
  }),

  defineAction({
    // 시작(입력): 분석·파일·쪽 줄을 만들고 위치를 정한다 → after 에서 올릴 주소. client_key 로 다시 보내기 안전(같은 분석을 돌려줌).
    //   files = [{ kind: pdf|jpg|png, size }] · pages = [{ file: 몇 번째 파일(1부터), width, height }](브라우저가 만든 쪽 그림, 순서대로) · dup_ok = 중복 경고를 보고 그래도 새로
    //   pages[].no = 그 파일 안의 실제 쪽 번호(PDF 를 브라우저가 쪽 그림으로 만든 것 — 쪽 열쇠 f<파일>p<쪽 번호>, 빠진 쪽이 있어도 번호를 당기지 않음). 없으면 파일 안 차례
    //   mode = full(분석·총평까지) · hwpx(한글 변환 전용 — ①② 뒤 검수(원문)에서 한글 파일, 저장된 시험을 바꾸지 않으므로 중복 경고 없음)
    //   pages 를 비우고 파일이 모두 PDF 면 스캔 PDF 바로 분석(쪽 그림 없음, ① 건너뜀, PDF 한 개 18MB 까지 — lib/exam_ai_store.ts PDF_DIRECT_MAX). 화면은 이제 이 길을 쓰지 않는다(총괄 결정 2)
    name: "anaAiStart", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }): Promise<StartPrep> => {
      const k = await paperKey(tx, ws, access!, b, true);
      const ck = b.client_key == null || b.client_key === "" ? null : str(b.client_key, 60);
      if (ck !== null && !/^[A-Za-z0-9_-]{8,60}$/.test(ck)) fail("요청 표가 올바르지 않습니다.");
      await lockKey(tx, k);
      if (ck) {
        const [had] = await tx`select id::int as id from exam_analysis.ai_runs where workspace_id = ${ws} and client_key = ${ck}`;
        if (had) {
          const r = await runOf(tx, ws, access!, had.id);
          // 취소된 분석을 이어 올리지 않는다(검수 Rv267Fn2 — 화면이 취소된 분석을 따라가던 것). 화면은 새 요청 표로 다시 시작한다
          if (r.status === "cancelled") fail(`이 분석은 취소되었습니다${r.error ? `: ${r.error}` : "."} 창을 닫고 처음부터 다시 시작해 주세요.`, 409, "run_cancelled");
          return { run_id: r.id, again: true, status: r.status, up: r.status === "uploading" ? await uploadsOf(tx, r.id) : null };
        }
      }
      const mode = modeIn(b.mode);
      const blk = (mode === "full" ? subjectBlock((await aiSubjects(tx, ws)).subjects, k.subject) : null) ?? await examBlock(tx, ws, k.layout, mode);
      if (blk) fail(blk.msg, 409, blk.code);
      if (!Array.isArray(b.files) || !b.files.length || b.files.length > MAX_FILES) fail(`시험지 파일을 1~${MAX_FILES}개 고르세요.`);
      const files = (b.files as unknown[]).map((x, i) => {
        const o = obj(x), kind = String(o.kind) as FileKind;
        if (!FILE_KINDS.includes(kind)) fail(`${i + 1}번째 파일은 PDF·JPG·PNG 만 올릴 수 있습니다.`);
        const size = int(o.size, 1, Number.MAX_SAFE_INTEGER, `${i + 1}번째 파일 크기`);
        if (size > EXAM_BUCKET.maxBytes) fail(`${i + 1}번째 파일이 30MB를 넘습니다. 용량을 줄여 주세요.`);
        return { kind, size };
      });
      // 스캔 PDF 바로 분석: 쪽 그림 없이(pages 없음·빈 배열) 파일이 모두 PDF 면 AI 가 PDF 를 직접 읽는다(① 쪽 방향 건너뜀, AI 요청 한 번 크기 한도)
      const direct = (b.pages == null || (Array.isArray(b.pages) && !b.pages.length)) && files.every((f) => f.kind === "pdf");
      if (direct) {
        files.forEach((f, i) => { if (f.size > PDF_DIRECT_MAX) fail(`${i + 1}번째 PDF가 ${PDF_DIRECT_MAX / 1024 / 1024}MB를 넘어 바로 분석할 수 없습니다. 쪽을 나누거나 용량을 줄여 주세요.`); });
      } else if ((b.pages == null || (Array.isArray(b.pages) && !b.pages.length)) && files.some((f) => f.kind === "pdf")) {
        fail("PDF 와 그림 파일(JPG·PNG)을 함께 올릴 수 없습니다. PDF 만 또는 그림만 골라 주세요."); // 검수 Rv268 — 섞으면 까닭을 말함
      } else if (!Array.isArray(b.pages) || !b.pages.length || b.pages.length > MAX_PAGES) fail(`시험지 쪽은 1~${MAX_PAGES}장이어야 합니다.`);
      const per = new Map<number, number>();
      const pages = (direct ? [] : b.pages as unknown[]).map((x, i) => {
        const o = obj(x), file = int(o.file, 1, files.length, `${i + 1}번째 쪽의 파일 번호`), last = per.get(file) ?? 0;
        // 실제 쪽 번호(no): 파일 안에서 늘어나기만(겹치거나 거꾸로면 막음)
        const n = o.no == null ? last + 1 : int(o.no, last + 1, 999, `${i + 1}번째 쪽의 쪽 번호`);
        per.set(file, n);
        return { file, key: `f${file}p${n}`, width: int(o.width ?? 0, 0, 20000, "쪽 너비"), height: int(o.height ?? 0, 0, 20000, "쪽 높이") };
      });
      const p = await guardKey(tx, ws, k, b.dup_ok === true || mode === "hwpx");
      const picked = { school_id: k.school_id, school_year: k.year, subject: k.subject, grade: k.grade, semester: k.semester, period: k.period };
      const [r] = await tx`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, base_paper_ver, base_paper_id, client_key, created_by, mode)
        values (${ws}, ${k.school_id}, ${k.year}, ${k.subject}, ${k.grade}, ${k.semester}, ${k.period}, ${tx.json(picked as never)}, ${p?.ver ?? 0}, ${p?.id ?? 0}, ${ck}, ${me.email}, ${mode})
        returning id::int as id`;
      const ids: number[] = [];
      for (const [i, f] of files.entries()) {
        const [x] = await tx`insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path, file_size)
          values (${r.id}, ${i + 1}, ${f.kind}, ${EXAM_BUCKET.id}, ${srcPath(ws, r.id, i + 1, f.kind)}, ${f.size}) returning id::int as id`;
        ids.push(x.id as number);
      }
      for (const [i, pg] of pages.entries()) {
        await tx`insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, width, height)
          values (${r.id}, ${ids[pg.file - 1]}, ${i + 1}, ${pg.key}, ${thumbPath(ws, r.id, i + 1)}, ${imagePath(ws, r.id, i + 1)}, ${pg.width}, ${pg.height})`;
      }
      await log(tx, me.email, "문항 분석 AI 시작", { run_id: r.id, school_id: k.school_id, files: files.length, pages: pages.length, dup: !!p?.n, mode, ...(direct ? { pdf_direct: true } : {}) }, ws, AREA);
      return { run_id: r.id, again: false, status: "uploading", up: await uploadsOf(tx, r.id) };
    },
    after: async (prep) => {
      const p = prep as StartPrep;
      if (!p.up) return { ok: true, run_id: p.run_id, again: p.again, status: p.status, files: [], pages: [] };
      await ensureBucket(EXAM_BUCKET);
      const f = await signUploads(p.up.files.map((x) => x.path));
      const pg = await signUploads(p.up.pages.flatMap((x) => [x.thumb, x.image]));
      return {
        ok: true, run_id: p.run_id, again: p.again, status: p.status,
        files: p.up.files.map((x, i) => ({ seq: x.seq, url: f[i] })),
        pages: p.up.pages.map((x, i) => ({ page_key: x.page_key, thumb_url: pg[i * 2], image_url: pg[i * 2 + 1] })),
      };
    },
  }),

  defineAction({
    // 올림 확인(입력): 파일이 모두 저장소에 있는지(크기·PDF 머리) 확인한 뒤 ① 쪽 방향 작업을 시작. 다시 보내도 작업은 하나(분석 줄 잠금 후 상태 확인)
    name: "anaAiUploaded", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id);
      if (r.status !== "uploading") return { run_id: r.id, again: true, job_id: r.job_id };
      needState(r, ["uploading"], "올림 확인");
      const files = await tx`select storage_path as path, kind from exam_analysis.ai_files where run_id = ${r.id} order by seq`;
      const pages = await tx`select thumb_path, image_path from exam_analysis.ai_pages where run_id = ${r.id} order by seq`;
      return { run_id: r.id, again: false, src: files.map((f) => ({ path: f.path as string, pdf: f.kind === "pdf" })), pages: pages.flatMap((p) => [p.thumb_path as string, p.image_path as string]) };
    },
    after: async (prep, { ws, me }) => {
      const p = prep as { run_id: number; again: boolean; job_id?: string | null; src: { path: string; pdf: boolean }[]; pages: string[] };
      if (p.again) return { ok: true, again: true, run_id: p.run_id, job_id: p.job_id ?? null };
      const direct = !p.pages.length; // 스캔 PDF 바로 분석(쪽 그림 없음): 원본 한도 = AI 요청 한 번 크기
      const a = await checkUploaded(p.src.map((x) => x.path), direct ? PDF_DIRECT_MAX : EXAM_BUCKET.maxBytes), c = await checkUploaded(p.pages, PAGE_MAX);
      const missing = a.missing.length + c.missing.length;
      if (missing) fail(`올리지 못한 파일이 ${missing}개 있습니다. 다시 올려 주세요.`, 400, "upload_missing");
      if (a.tooBig.length || c.tooBig.length) fail(direct ? `PDF가 ${PDF_DIRECT_MAX / 1024 / 1024}MB를 넘어 바로 분석할 수 없습니다. 쪽을 나누거나 용량을 줄여 주세요.` : "너무 큰 파일이 있습니다. 용량을 줄여 다시 올려 주세요.");
      for (const x of p.src) if (x.pdf) await assertPdf(x.path);
      const out = await beginOrient(ws, me.email, p.run_id, a.sizes, p.pages.length / 2);
      return await go(out.claim, { again: out.again, run_id: p.run_id, job_id: out.job_id });
    },
  }),

  defineAction({
    // 진행 보기(열람, 화면이 몇 초마다) + 다음 단계 잡기(입력 권한만 — 열람만 하는 사람이 AI 단계를 돌리지 않게, 검수 Rv265 L-3. 한 번 실행에 한 단계 — 입시 admJobGet 과 같음).
    //   with_text = 쪽 원문까지(검수 화면). checks = 검수 확인 거리(원문 검사 · 배점 합계 · 분석 대조 · 원문이 바뀜 — lib/exam_ai_run.ts checksOf)
    name: "anaAiGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const r0 = await runOf(tx, ws, access!, b.run_id);
      const claim = ROLE_RANK[access!.role] >= ROLE_RANK.editor ? await claimStep(tx, r0.job_id) : null;
      const r = (await runById(tx, ws, r0.id))!;
      const [j] = r.job_id ? await tx`select id::text as id, kind, status, step, steps, message, error, created_at, started_at, finished_at, now() as now from core.jobs where id = ${r.job_id}` : [];
      const [a] = await tx`select analysis->'info' as info, analysis->>'subject_check' as subject_check, detected_meta, picked, stats from exam_analysis.ai_runs where id = ${r.id}`;
      const checks = ["review", "analyzing", "meta"].includes(r.status) ? await checksOf(tx, r.id) : null;
      // 올리기 멈춤은 서버 시각으로(총괄 결정 12 — 예전에는 화면이 PC 시계로 판단)
      const [st] = await tx`select status = 'uploading' and updated_at < now() - make_interval(mins => ${UP_STALL_MIN}) as stalled, now() as now from exam_analysis.ai_runs where id = ${r.id}`;
      return { run: view(r), ai: a, pages: await pagesOf(tx, r.id, b.with_text === true), pdf_gaps: await pdfGapsOf(tx, r.id), checks, job: j ?? null, up_stalled: st.stalled === true, now: st.now, claim };
    },
    after: (x) => { const { claim, ...rest } = x as { claim: Claim | null }; return go(claim, rest); },
  }),

  defineAction({
    // 회전 보정(입력, 상태 rotate): step sign = 돌릴 쪽의 보정 그림 올릴 주소(rotations 로 사람이 각도를 고칠 수 있음) · step done = 올린 것 확인 → ② 글자 읽기 시작
    name: "anaAiRotate", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      if (b.step === "done" && r.status === "reading") return { again: true, run_id: r.id, job_id: r.job_id, pages: [] };
      needState(r, ["rotate"], "쪽 돌리기");
      if (b.step !== "sign" && b.step !== "done") fail("단계를 고르세요(sign·done).");
      for (const [key, deg] of Object.entries(obj(b.rotations))) {
        if (![0, 90, 180, 270].includes(Number(deg))) fail("쪽 돌리기 각도는 0·90·180·270 입니다.");
        const u = await tx`update exam_analysis.ai_pages set rotate_cw = ${Number(deg)} where run_id = ${r.id} and page_key = ${key} returning id`;
        if (!u.length) fail("없는 쪽입니다.", 404, "not_found");
      }
      const pages = await tx`select seq, page_key, rotate_cw from exam_analysis.ai_pages where run_id = ${r.id} and rotate_cw in (90, 180, 270) order by seq`;
      return { again: false, run_id: r.id, step: b.step, pages: pages.map((p) => ({ page_key: p.page_key as string, rotate_cw: p.rotate_cw as number, path: fixedPath(ws, r.id, p.seq as number) })) };
    },
    after: async (prep, { ws, me }) => {
      const p = prep as { again: boolean; run_id: number; job_id?: string; step: string; pages: { page_key: string; rotate_cw: number; path: string }[] };
      if (p.again) return { ok: true, again: true, run_id: p.run_id, job_id: p.job_id };
      if (p.step === "sign") {
        if (p.pages.length) await ensureBucket(EXAM_BUCKET);
        const urls = await signUploads(p.pages.map((x) => x.path));
        return { ok: true, run_id: p.run_id, pages: p.pages.map((x, i) => ({ page_key: x.page_key, rotate_cw: x.rotate_cw, url: urls[i] })) };
      }
      const c = await checkUploaded(p.pages.map((x) => x.path), PAGE_MAX);
      if (c.missing.length) fail(`돌린 쪽 그림 ${c.missing.length}장을 올리지 못했습니다. 다시 올려 주세요.`, 400, "upload_missing");
      if (c.tooBig.length) fail("너무 큰 쪽 그림이 있습니다.");
      const out = await beginRead(ws, me.email, p.run_id, p.pages);
      return await go(out.claim, { again: out.again, run_id: p.run_id, job_id: out.job_id });
    },
  }),

  defineAction({
    // 미스매칭 해결(입력, 상태 meta): 시험지 정보가 우선 — [시험지 정보로 바꾸기]만 있다(choice sheet). 바뀐 열쇠로 범위·과목·중복을 다시 검사한 뒤 ③ 문항 분석 시작.
    //   시험지 학교가 명부에 없으면 바꿀 수 없다(원장님이 학교를 넣은 뒤 다시 — 409 not_in_roster)
    //   choice recheck = AI 가 시험 정보를 잘못 읽었을 때: 원문 고치기(anaAiPageEdit)로 detected_meta 를 고친 뒤 그 값으로 다시 판정(AI 다시 부르지 않음).
    //     같으면 ③ 문항 분석 시작, 여전히 다르면 'meta' 에 남고 새 판정을 돌려준다(명부에 넣은 학교도 이것으로 다시 판정).
    //   choice school_ok = 학교 이름만 다르게 적힌 같은 학교(지역 이름·꼬리말을 떼어도 다름 — 총괄 결정 10): 선생님이 확인하면 그 시험지 학교 글자를 같음으로 보고 다시 판정
    //   한글 변환 전용(mode hwpx)은 같아지면 ③ 없이 검수(원문)로 간다(judgeRun)
    name: "anaAiMeta", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      needState(r, ["meta"], "시험 정보 바꾸기");
      if (b.choice === "school_ok") {
        const c0 = r.meta_check as MetaCheck | null, sc = c0?.fields?.school;
        if (!sc || sc.state !== "mismatch" || sc.sheet === null) fail("확인할 학교 이름 차이가 없습니다.", 409, "bad_state");
        // 명부에 없는 이름일 때만(검수 Rv286 2차 꼭 2): 명부의 다른 학교와 이름이 같으면 그 학교 시험지다 — [시험지 정보로 바꾸기]만('고른 값 그대로' 길을 되살리지 않음)
        if (sc!.reason !== "not_in_roster") fail("시험지의 학교가 명부의 다른 학교와 이름이 같습니다. 같은 학교라고 확인할 수 없습니다 — [시험지 정보로 바꾸기]를 눌러 주세요.", 409, "bad_state");
        // 판정은 줄인 시험지 학교 글자(sheet 는 명부 이름일 수 있어 다시 읽은 값)로 잇는다. 쪽마다 엇갈렸으면 가장 많은 쪽의 값(top — judgeSplit 이 판정에 쓴 값)
        const merged = (await tx`select coalesce(detected_meta->'school'->>'value', detected_meta->'school'->>'top') as v from exam_analysis.ai_runs where id = ${r.id}`)[0]?.v as string | undefined;
        if (!merged) fail("시험지의 학교를 읽지 못해 확인할 수 없습니다.", 409, "bad_state");
        r.meta_check = { ...c0!, school_ok: merged };
        await log(tx, me.email, "문항 분석 AI 같은 학교 확인", { run_id: r.id, sheet: String(sc!.text ?? "").slice(0, 40) }, ws, AREA);
      }
      if (b.choice === "recheck" || b.choice === "school_ok") {
        const before = (r.meta_check as MetaCheck | null)?.fields;
        const c = await judgeRun(tx, ws, r);
        // 시험지에서 읽었던 칸(쪽마다 다름 포함)을 비워 '확인 못 함'으로 만들면 고른 값으로 넘어간다 — 시험지 정보 우선을 비켜 가지 않게 막는다(검수 Rv304 중간 2)
        const blank = before ? Object.entries(c.fields).filter(([k, x]) => x.state === "unknown" && before[k as keyof typeof before]?.state !== "unknown").map(([k]) => META_KO[k as keyof typeof META_KO]) : [];
        if (blank.length) fail(`시험지에서 읽은 ${josa(blank.join("·"), "을")} 비울 수 없습니다. 시험지에 인쇄된 값을 적어 주세요.`, 409, "meta_blank");
        await log(tx, me.email, "문항 분석 AI 시험 정보 다시 판정", { run_id: r.id, mismatch: c.mismatch }, ws, AREA);
        if (c.mismatch) return { run_id: r.id, mismatch: true, meta_check: c, claim: null };
        if (r.mode === "hwpx") return { run_id: r.id, mismatch: false, meta_check: c, claim: null };
        const id = await newJob(tx, ws, me.email, r.id, "exam_analyze", ["analyze"]);
        return { run_id: r.id, mismatch: false, meta_check: c, job_id: id, claim: await claimStep(tx, id) };
      }
      if (b.choice !== "sheet") fail("시험지 정보로 바꾸기(sheet)나 고친 원문으로 다시 판정(recheck)만 할 수 있습니다(시험지 정보가 우선입니다).");
      const check = r.meta_check as MetaCheck | null;
      if (!check?.mismatch) fail("바꿀 시험 정보가 없습니다.", 409, "bad_state");
      if (check!.blocked) {
        const split = Object.entries(check!.fields).filter(([, x]) => x.reason === "split").map(([k]) => META_KO[k as keyof typeof META_KO]);
        if (split.length) fail(`시험지의 ${josa(split.join("·"), "이")} 쪽마다 다르게 읽혀 어느 값인지 정하지 못했습니다. 원문의 시험 정보를 시험지에 인쇄된 값으로 고친 뒤 다시 판정해 주세요.`, 409, "meta_split");
        fail(`시험지의 학교(${check!.fields.school.text || "읽은 이름"})가 학교 명부에 없습니다. 잘못 읽었으면 원문의 시험 정보를 고친 뒤 다시 판정하고, 맞으면 원장님이 학교를 명부에 넣은 뒤 다시 판정해 주세요.`, 409, "not_in_roster");
      }
      const k = await paperKey(tx, ws, access!, sheetKey(curKey(r), check!), true);
      const p = await guardKey(tx, ws, k, b.dup_ok === true || r.mode === "hwpx", r.id);
      await tx`update exam_analysis.ai_runs set school_id = ${k.school_id}, school_year = ${k.year}, subject = ${k.subject}, grade = ${k.grade}, semester = ${k.semester},
                period = ${k.period}, meta_choice = 'sheet', base_paper_ver = ${p?.ver ?? 0}, base_paper_id = ${p?.id ?? 0}, status = ${r.mode === "hwpx" ? "review" : "analyzing"}, updated_at = now() where id = ${r.id}`;
      if (r.mode === "hwpx") {
        await log(tx, me.email, "문항 분석 AI 시험 정보 바꿈", { run_id: r.id, from: keyBody(r), school_id: k.school_id }, ws, AREA);
        return { run_id: r.id, claim: null };
      }
      const id = await newJob(tx, ws, me.email, r.id, "exam_analyze", ["analyze"]);
      await log(tx, me.email, "문항 분석 AI 시험 정보 바꿈", { run_id: r.id, from: keyBody(r), school_id: k.school_id }, ws, AREA);
      return { run_id: r.id, job_id: id, claim: await claimStep(tx, id) };
    },
    after: (x) => { const { claim, ...rest } = x as { claim: Claim | null }; return go(claim, rest); },
  }),

  defineAction({
    // 다시 하기(입력): what = orient(① 실패한 쪽) · read(② 아직 못 읽은 쪽만) · analyze(③ 다시, 검수 초안을 새로) · summary(④ 총평만 — 확정한 분석). 작업이 돌고 있으면 409
    name: "anaAiRedo", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      if (await jobOpen(tx, r)) fail("분석이 아직 진행 중입니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
      let id = "";
      if (b.what === "orient") { needState(r, ["orienting"], "쪽 방향 다시"); id = await newJob(tx, ws, me.email, r.id, "exam_orient", ["orient"]); }
      else if (b.what === "read") { needState(r, ["reading"], "글자 다시 읽기"); id = await newReadJob(tx, ws, me.email, r.id); }
      else if (b.what === "analyze") {
        needState(r, ["analyzing", "review"], "분석 다시");
        if (r.mode === "hwpx") {
          // 한글 변환 전용 → 같은 원문으로 ③④ 이어 하기(원장님 프롬프트 15줄). 이제부터 확정하면 저장된 시험을 바꾸므로 그 지시문·중복을 여기서 본다
          const k = await paperKey(tx, ws, access!, keyBody(r));
          const blk = subjectBlock((await aiSubjects(tx, ws)).subjects, k.subject) ?? await examBlock(tx, ws, await layoutOf(tx, r.center_id, r.subject));
          if (blk) fail(blk.msg, 409, blk.code);
          const p = await paperSum(tx, ws, k);
          if (p && p.n > 0 && b.dup_ok !== true) fail(dupMsg(k, p.n), 409, "duplicate");
          await tx`update exam_analysis.ai_runs set mode = 'full', base_paper_ver = ${p?.ver ?? 0}, base_paper_id = ${p?.id ?? 0} where id = ${r.id}`;
        }
        await tx`update exam_analysis.ai_runs set status = 'analyzing', updated_at = now() where id = ${r.id}`;
        id = await newJob(tx, ws, me.email, r.id, "exam_analyze", ["analyze"]);
      } else if (b.what === "summary") {
        // ④ 총평은 확정한 문항으로(원장님 순서 — lib/exam_ai_sum.ts). 확정 뒤 총평이 실패했거나 확정한 표를 고친 뒤 다시 쓸 때
        if (r.status !== "confirmed" || !r.paper_id) fail("총평은 확정한 문항으로 씁니다. 검수한 뒤 확정하면 총평을 씁니다.", 409, "bad_state");
        id = await newJob(tx, ws, me.email, r.id, "exam_analyze", ["summary"]);
      } else fail("다시 할 단계를 고르세요.");
      await log(tx, me.email, "문항 분석 AI 다시", { run_id: r.id, what: String(b.what) }, ws, AREA);
      return { run_id: r.id, job_id: id, claim: await claimStep(tx, id) };
    },
    after: (x) => { const { claim, ...rest } = x as { claim: Claim | null }; return go(claim, rest); },
  }),

  defineAction({
    // 취소(입력): 확정 전이면 분석을 끝내고 돌고 있는 작업을 멈춘다(늦게 끝난 단계 결과는 버려짐). 올린 파일은 남긴다(보관·지우기는 원장님 결정 뒤)
    name: "anaAiCancel", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      if (r.status === "cancelled") return { ok: true, again: true };
      if (r.status === "confirmed") fail("이미 확정한 분석은 취소할 수 없습니다.", 409, "bad_state");
      await tx`update exam_analysis.ai_runs set status = 'cancelled', updated_at = now() where id = ${r.id}`;
      if (r.job_id) await tx`update core.jobs set status = 'stopped', message = '취소했습니다.', finished_at = now() where id = ${r.job_id} and status in ('queued', 'running')`;
      await log(tx, me.email, "문항 분석 AI 취소", { run_id: r.id }, ws, AREA);
      return { ok: true, again: false };
    },
  }),

  defineAction({
    // 쪽 그림 보기(열람): which = thumb · image · fixed(보정 그림이 없으면 본 그림). 10분 주소. 스캔 PDF 바로 분석의 쪽은 쪽 그림이 없어 PDF 원본 주소(pdf: true)
    name: "anaAiImage", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id);
      const [p] = await tx`select thumb_path, image_path, fixed_path from exam_analysis.ai_pages where run_id = ${r.id} and page_key = ${str(b.page_key, 10)}`;
      if (!p) fail("없는 쪽입니다.", 404, "not_found");
      return { path: b.which === "thumb" ? p.thumb_path : b.which === "fixed" && p.fixed_path ? p.fixed_path : p.image_path };
    },
    after: async (x) => { const p = (x as { path: string }).path; return { ok: true, url: await viewUrl(p), seconds: 600, pdf: directPage(p) }; },
  }),
];

/** 화면에 보낼 분석 모양 */
export function view(r: RunRow) {
  return {
    id: r.id, status: r.status, mode: r.mode, ...keyBody(r), school: r.school, level: r.level, center_id: r.center_id, meta_check: r.meta_check, meta_choice: r.meta_choice,
    draft: r.draft, draft_ver: r.draft_ver, base_paper_ver: r.base_paper_ver, paper_id: r.paper_id, error: r.error, model: r.model,
    created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at, confirmed_by: r.confirmed_by, confirmed_at: r.confirmed_at,
  };
}
