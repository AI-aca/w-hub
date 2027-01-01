// 분석 › 문항 입력 — 시험지 사진·PDF 올려 분석(항목 150): 검수 초안 자동 저장·원문 고치기·확정·한글 파일 문항 그림·AI 지시문 관리.
//   확정(anaAiConfirm)은 수동 저장(anaSave)과 같은 길을 쓴다: 열쇠 잠금 → 시험 줄 잠금 → 충돌 확인(시작 때 본 저장 표시 ver) → 직전 저장본 보관 → 기존 writePaper 그대로.
//     그래서 저장되는 표(papers·paper_questions)·칸 검사(questionsIn·단원 개정 표시)·홈페이지 보내기(anaPushHomepage, 저장된 표만 읽음)가 수동 입력과 같다.
//     형태·단원·난이도(영어는 출처·유형·변형)는 선택 목록 안의 값만(빈칸 허용) — 목록 밖이면 400 bad_value 로 어느 줄·칸인지 알려 준다.
//   지시문(ai.prompts area exam_analysis): 보기·저장 = 관리. 저장·되돌리기는 모든 센터에 같이 쓰이므로 센터 제한 없는 관리만(선택 목록과 같은 규칙).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str, strIn } from "../../lib/util.ts";
import { askMemo, keepMemo, keptRows, lockKey, paperKey, paperOf, putBackup, questionsIn, questionsOf, sameQs, textIn } from "../../lib/paper_scope.ts";
import { FIELD_LABEL, PAPER_LIMIT, type QField } from "../../lib/paper_calc.ts";
import { subjectIn } from "../../lib/naesin_scope.ts";
import { writePaper } from "./papers.ts";
import { CATEGORIES, codeIssues, EXAM_KEY_KO, EXAM_KEYS, type ExamKey, isExamKey, listFields, PROMPT_AREA, TRANSCRIPT_MAX, EXAM_ADDON } from "../../lib/exam_ai.ts";
import { AREA, checksOf, codeLists, type Draft, jobOpen, keyBody, needState, newJob, runOf } from "../../lib/exam_ai_run.ts";
import { type Claim, claimStep, startStep } from "../../lib/exam_ai_job.ts";
import { buildQmap, figuresNow, type Qmap } from "../../lib/exam_ai_fig.ts";
import { directPage, viewUrl } from "../../lib/exam_ai_store.ts";

const MAX_PROMPT = 100_000;
const keyIn = (v: unknown): ExamKey => (isExamKey(v) ? v : fail("지시문 종류를 고르세요."));

export default [
  defineAction({
    // 검수 초안 자동 저장(입력, 상태 review): draft_ver(화면이 본 초안 번호)가 다르면 쓰지 않고 지금 초안을 돌려준다(conflict)
    name: "anaAiDraft", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      needState(r, ["review"], "검수 초안 저장");
      if (Number(b.draft_ver) !== r.draft_ver) return { ok: true, conflict: true, draft_ver: r.draft_ver, draft: r.draft };
      const d: Draft = {
        questions: questionsIn(b.questions, r.school_year, r.grade),
        comment: textIn(b.comment, PAPER_LIMIT.comment, "총평"), author: textIn(b.author, PAPER_LIMIT.author, "작성자"),
      };
      // 줄마다 딸린 값(AI 문항 id — 메모 찾기용 · 범주 — 정해진 값이 아니면 빈 값). 보낸 줄 수와 같으면 questionsIn 이 뺀 빈 줄 자리도 같이 빼고(keptRows),
      //   줄 수가 다르면 버린다(메모만 줄 차례로 돌아감 — 저장은 막지 않음). 빈 줄([+ 1문항] 직후)이 있어도 id·범주를 잃지 않게(검수 Rv286 2차 8)
      const keep = keptRows(b.questions, r.school_year, r.grade);
      const along = (v: unknown, f: (x: unknown) => string): string[] | undefined => {
        if (!Array.isArray(v) || v.length !== keep.length) return undefined;
        const out = v.map(f).filter((_, i) => keep[i]);
        return out.length === d.questions.length ? out : undefined;
      };
      const ids = along(b.ids, (x) => (typeof x === "string" ? x.slice(0, 40) : ""));
      if (ids) d.ids = ids;
      const cats = along(b.cats, (x) => (typeof x === "string" && CATEGORIES.includes(x) ? x : ""));
      if (cats) d.cats = cats;
      const [x] = await tx`update exam_analysis.ai_runs set draft = ${tx.json(d as never)}, draft_ver = draft_ver + 1, updated_at = now() where id = ${r.id} returning draft_ver`;
      return { ok: true, draft_ver: x.draft_ver as number, n: d.questions.length };
    },
  }),

  defineAction({
    // 원문(② 결과) 사람이 고친 것 저장(입력): AI 원본은 그대로 두고 transcript_edit 에 따로. transcript = null 이면 고친 것을 지움(AI 원본으로)
    //   base = 창을 열 때 받은 그 쪽의 고친 때(ea — 고친 적 없으면 ''). 지금과 다르면 쓰지 않고 지금 원문을 돌려준다(conflict — 검수 Rv286 꼭 3, 초안 draft_ver 와 같은 약속)
    name: "anaAiPageEdit", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      needState(r, ["reading", "meta", "analyzing", "review"], "원문 고치기");
      const t = b.transcript;
      if (t !== null && (!t || typeof t !== "object" || Array.isArray(t))) fail("원문 모양이 올바르지 않습니다.");
      if (t !== null && JSON.stringify(t).length > TRANSCRIPT_MAX) fail("원문이 너무 깁니다.");
      if (typeof b.base !== "string") fail("원문을 연 때의 정보가 없습니다. 창을 다시 열어 주세요.");
      const [pg] = await tx`select coalesce(edited_at::text, '') as ea, transcript, transcript_edit, edited_by from exam_analysis.ai_pages
        where run_id = ${r.id} and page_key = ${str(b.page_key, 10)} and status = 'read' for update`;
      if (!pg) fail("읽은 쪽이 아닙니다.", 404, "not_found");
      if (pg.ea !== b.base) return { ok: true, conflict: true, page_key: str(b.page_key, 10), ea: pg.ea, transcript: pg.transcript, transcript_edit: pg.transcript_edit, edited_by: pg.edited_by };
      const [u] = await tx`update exam_analysis.ai_pages set transcript_edit = ${t === null ? null : tx.json(t as never)}, edited_by = ${me.email}, edited_at = now()
        where run_id = ${r.id} and page_key = ${str(b.page_key, 10)} and status = 'read' returning edited_at::text as ea`;
      // 고친 이력(0037 ai_page_edits): 고칠 때마다 한 줄(null = AI 원본으로 되돌림)
      await tx`insert into exam_analysis.ai_page_edits (run_id, page_key, transcript, edited_by) values (${r.id}, ${str(b.page_key, 10)}, ${t === null ? null : tx.json(t as never)}, ${me.email})`;
      return { ok: true, ea: u.ea as string };
    },
  }),

  defineAction({
    // 원문 고친 이력 보기(열람, 0037 ai_page_edits — 검수 Rv286 좋은 6): 한 쪽의 최근 30판(고친 때·고친 분·AI 원본으로 되돌림인지·그 판 원문). 되돌리기는 화면이 그 판을 anaAiPageEdit 로 다시 저장
    name: "anaAiPageEdits", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id);
      const rows = await tx`select id::int as id, transcript, edited_by, edited_at from exam_analysis.ai_page_edits where run_id = ${r.id} and page_key = ${str(b.page_key, 10)}
        order by edited_at desc, id desc limit 30`;
      return { ok: true, edits: rows.map((x) => ({ id: x.id, at: x.edited_at, by: x.edited_by, reset: x.transcript === null, transcript: x.transcript })) };
    },
  }),

  defineAction({
    // 확정 저장(입력, 상태 review): 위 머리 주석의 순서. 시작(또는 시험 정보 바꿈) 뒤 그 시험이 다른 길로 저장됐으면 덮어쓰지 않고 conflict(force = 덮어쓰기).
    //   이미 확정한 분석을 다시 보내면 같은 결과(again). 확정 뒤 바뀐 내역에는 'AI 분석 확정'(paper_log kind ai) 한 줄.
    name: "anaAiConfirm", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id, true);
      if (r.status === "confirmed") return { ok: true, again: true, paper_id: r.paper_id };
      needState(r, ["review"], "확정");
      if (r.mode === "hwpx") fail("한글 변환 전용 분석은 확정하지 않습니다. 분석까지 하려면 [분석·총평 이어 하기]를 눌러 주세요.", 409, "bad_state");
      // [분석 다시]가 도는 중이면 확정하지 않는다(확정이 먼저 끝나면 새 결과가 말없이 버려짐 — 검수 Rv286 좋은 5)
      if (await jobOpen(tx, r)) fail("AI 가 아직 분석을 다시 하고 있습니다. 끝난 뒤 확정해 주세요.", 409, "job_running");
      if (Number(b.draft_ver) !== r.draft_ver) return { ok: true, conflict: true, draft: true, draft_ver: r.draft_ver };
      // 확인 거리(checksOf todo — AI 확인 필요 줄·읽지 않은 쪽·문항 수/분석 대조·과목·원문 고침·시험 정보·총평)를 선생님이 하나씩 확인했다고 보내야 확정(총괄 ㉰).
      //   보낸 확인(acks)에 없는 것이 남으면 저장하지 않고 남은 것을 돌려준다(화면이 확인 칸을 다시 보임)
      const acks = new Set(Array.isArray(b.acks) ? (b.acks as unknown[]).map((x) => String(x).slice(0, 80)) : []);
      const left = (await checksOf(tx, r.id)).todo.filter((t) => !acks.has(t.key));
      if (left.length) return { ok: true, need_ack: true, todo: left };
      const k = await paperKey(tx, ws, access!, keyBody(r));
      const d = r.draft ?? { questions: [], comment: "", author: "" };
      const qs = questionsIn(d.questions, k.year, k.grade);
      if (!qs.length) fail("확정할 문항이 없습니다.");
      const lists = await codeLists(tx, ws, k.subject, k.level, k.grade, k.year);
      const bad = codeIssues(qs, Object.fromEntries(listFields(k.layout).map((f) => [f, lists[f as keyof typeof lists]])) as Parameters<typeof codeIssues>[1]);
      if (bad.length) fail(`선택 목록에 없는 값이 있습니다: ${bad.slice(0, 5).map((x) => `${x.row}번째 줄 ${FIELD_LABEL[x.field as QField]} '${x.value}'`).join(", ")}${bad.length > 5 ? ` 외 ${bad.length - 5}개` : ""}. 목록에서 고른 뒤 확정해 주세요.`, 400, "bad_value");
      await lockKey(tx, k);
      const p = await paperOf(tx, ws, k, true);
      // 판(ver)과 시험 번호를 함께 본다: 시작 뒤 지워지고 다시 만들어져 판이 우연히 같아도 충돌(검수 Rv265 L-1). 0037 전 분석(base_paper_id null)은 판만
      if (b.force !== true && ((p?.ver ?? 0) !== r.base_paper_ver || (r.base_paper_id !== null && (p?.id ?? 0) !== r.base_paper_id))) {
        return { ok: true, conflict: true, exists: !!p, ver: p?.ver ?? 0, at: p?.updated_at ?? null, by: p?.by_name ?? "" };
      }
      if (!p) await subjectIn(tx, k.center_id, k.subject, true);
      // 총평은 비워 저장하고 확정한 문항으로 ④ 총평 작업을 건다(원장님 프롬프트 순서 — lib/exam_ai_sum.ts). 초안 총평이 확정본처럼 저장되지 않게
      // 총평 작성자 = 확정한 사람(총괄 결정 12-22 — 확정 전 화면에는 'AI 초안')
      const c = { author: textIn(me.name || me.email, PAPER_LIMIT.author, "작성자"), comment: "", memo: p?.memo ?? "", questions: qs };
      if (p) {
        const old = await questionsOf(tx, p.id), m = keepMemo(old, qs);
        askMemo(m.lost, b.memo_ok); c.questions = m.questions;
        if (old.length || p.comment || p.author) {
          if (!(sameQs(old, c.questions) && p.comment === c.comment && p.author === c.author)) {
            await putBackup(tx, ws, k, { author: p.author, comment: p.comment, memo: p.memo, questions: old, saved_at: p.updated_at, saved_by: p.by_name }, me.email);
          }
        }
      }
      const ver = await writePaper(tx, ws, k, p, c, me.email, "ai");
      const id = p?.id ?? (await paperOf(tx, ws, k))!.id;
      // 범주(0037 paper_questions.category): 초안 줄마다. 빈 줄은 questionsIn 과 같은 기준(keptRows — 제어 문자를 지운 뒤 trim)으로 빼고 차례를 맞춤(검수 Rv286 2차 8)
      const keep = d.cats && d.cats.length === d.questions.length ? keptRows(d.questions, k.year, k.grade) : [];
      const cats = keep.length ? d.cats!.filter((_, i) => keep[i]) : [];
      for (const [i, c] of cats.entries()) if (c && i < qs.length) await tx`update exam_analysis.paper_questions set category = ${c} where paper_id = ${id} and seq = ${i + 1}`;
      const qmap = await buildQmap(tx, r.id, id); // 문항 그림 잇기(lib/exam_ai_fig.ts): 원문 그림 ↔ 저장 문항 + 내용 지문
      await tx`update exam_analysis.ai_runs set status = 'confirmed', paper_id = ${id}, q_map = ${tx.json(qmap as never)}, confirmed_by = ${me.email}, confirmed_at = now(),
                updated_at = now() where id = ${r.id}`;
      await log(tx, me.email, "문항 분석 AI 확정", { run_id: r.id, paper_id: id, n: qs.length, force: b.force === true }, ws, AREA);
      const job = await newJob(tx, ws, me.email, r.id, "exam_analyze", ["summary"]);
      return { ok: true, paper_id: id, ver, n: qs.length, job_id: job, claim: await claimStep(tx, job) };
    },
    after: (x) => { const { claim, ...rest } = x as { claim?: Claim | null }; if (claim) void startStep(claim); return Promise.resolve(rest); },
  }),

  defineAction({
    // 한글 파일 문항 그림(열람): 이 시험을 확정한 가장 최근 분석의 q_map(확정 때 이은 그림 + 내용 지문)으로 지금 문항 줄(id)마다 그림 위치 + 쪽 그림 10분 주소(스캔 PDF 쪽은 PDF 원본 주소 + pdf_no 쪽 번호 — 화면이 pdf.js 로 그림).
    //   내려받기에 필요한 값만 준다(진행 중 분석·만든 사람·준비 상태를 주는 anaAiCheck 는 입력 권한 그대로). 넣지 못하는 그림은 까닭별 개수(lost). 센터 범위 = paperKey.
    name: "anaAiFigures", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const p = await paperOf(tx, ws, k);
      const [r] = p ? await tx`select id::int as id, q_map from exam_analysis.ai_runs where workspace_id = ${ws} and paper_id = ${p.id} and status = 'confirmed'
        order by confirmed_at desc nulls last, id desc limit 1` : [];
      if (!r) return { run: false };
      const qm = r.q_map as Qmap | null;
      if (qm?.v !== 2 && qm?.v !== 3) {
        // 그림을 잇기 전에 확정한 분석: 원문에 그림이 있을 때만 '그림은 빼고 만듦'을 알린다(검수 Rv267Dm2 낮음 2)
        const [{ n }] = await tx`select count(*)::int as n from exam_analysis.ai_pages where run_id = ${r.id} and coalesce(transcript_edit, transcript)::text like '%"figure"%'`;
        return n ? { run: true, old: true } : { run: true, total: 0 };
      }
      return { run: true, ...await figuresNow(tx, r.id as number, qm, p!.id, directPage) };
    },
    after: async (x) => {
      const o = x as { pages?: Record<string, string> };
      if (!o.pages) return { ok: true, ...o };
      const pages = o.pages, signed = new Map(await Promise.all([...new Set(Object.values(pages))].map(async (p) => [p, await viewUrl(p)] as const)));
      const urls = Object.fromEntries(Object.entries(pages).map(([k, p]) => [k, signed.get(p)])); // 같은 PDF 의 여러 쪽은 같은 주소(화면이 한 번만 받음)
      const { pages: _p, ...rest } = o;
      return { ok: true, ...rest, urls };
    },
  }),

  defineAction({
    // 지시문 보기(관리): 키마다 지금 버전·글·고친 날·고친 사람 + 버전 이력(최근 20개)
    name: "anaAiPrompts", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => {
      const rows = await tx`select key, version, content, note, created_by, created_at from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} order by key, version desc`;
      return {
        ok: true,
        prompts: EXAM_KEYS.map((key) => {
          const all = rows.filter((x) => x.key === key), now = all[0];
          return {
            key, label: EXAM_KEY_KO[key], addon: key === "read" ? `${EXAM_ADDON.read}\n\n(스캔 PDF 를 한 번에 읽을 때 더):\n${EXAM_ADDON.readpdf}` : key === "summary" ? `${EXAM_ADDON.tone_summary}\n\n(영어 과목만):\n${EXAM_ADDON.summary_english}` : key === "analyze_basic" || key === "analyze_english" ? EXAM_ADDON.tone_analyze : "", version: now?.version ?? 0, content: now?.content ?? "", at: now?.created_at ?? null, by: now?.created_by ?? "",
            versions: all.slice(0, 20).map((x) => ({ version: x.version, at: x.created_at, by: x.created_by, note: x.note, chars: String(x.content).length })),
          };
        }),
      };
    },
  }),

  defineAction({
    // 지시문 저장·되돌리기(센터 제한 없는 관리): content = 새 버전 · restore = 그 옛 버전의 글로 새 버전. base(화면이 본 버전)가 지금과 다르면 409(입시 지시문과 같은 약속)
    name: "anaAiPromptSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      if (access!.center_ids) fail("지시문은 전체 센터가 같이 쓰므로 원장님이나 전체 센터를 맡은 관리 권한만 바꿀 수 있습니다.", 403, "forbidden");
      const key = keyIn(b.key), base = Number(b.base ?? 0), note = strIn(b.note, 200, "고친 까닭은");
      await tx`select pg_advisory_xact_lock(hashtext(${`exam-prompt|${ws}|${key}`}))`;
      const [m] = await tx`select coalesce(max(version), 0)::int as v from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key}`;
      if (m.v !== base) fail("그사이 다른 분이 이 지시문을 고쳤습니다. 다시 열어 최신 글을 확인한 뒤 저장해 주세요.", 409, "conflict");
      let content = "";
      if (b.restore != null) {
        const [o] = await tx`select content from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key} and version = ${Number(b.restore)}`;
        if (!o || Number(b.restore) === m.v) fail("되돌릴 버전을 고르세요.");
        content = String(o.content);
      } else {
        content = String(b.content ?? "");
        if (!content.trim()) fail("지시문 내용을 넣으세요.");
        if (content.length > MAX_PROMPT) fail("지시문은 100,000자까지입니다.");
      }
      const version = m.v + 1;
      await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${ws}, ${PROMPT_AREA}, ${key}, ${version}, ${content}, ${note}, ${me.email})`;
      await log(tx, me.email, "시험지 분석 AI 지시문 저장", { key, version, chars: content.length, restore: b.restore != null ? Number(b.restore) : null }, ws, AREA);
      return { ok: true, key, version };
    },
  }),
];
