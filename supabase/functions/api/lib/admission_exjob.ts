// 합격 사례(6-6) 작업 단계 — 생기부 진단 작업(admission_job.ts)과 같은 틀(core.jobs, 한 번 실행에 한 단계)로 돈다.
//   원본(생기부분석 서버 v33, 읽기만 함): exemplarUploadUrl → exemplarParse(PDF 읽기, 뒤에서) → exemplarSchool(AI 로 학교 이름) →
//   exemplarExtract(근거 뽑기 AI 3번 + 두 번째 거르기 AI 1번) → 화면이 addExemplars 로 **사람이 고르지 않고 바로 저장**.
//   W-HUB: ① ex_parse = PDF 읽기 + 학교 이름은 글자에서 찾음(AI 안 부름, 52번 4-7 X-3)
//          ② ex_extract = 근거 뽑기(진단과 같은 지시문 common·area1~3, 반영 학기 = 영재학교 2학년 2학기까지 · 과학고 3학년 1학기까지 — exStageOf) → 후보 정리(admission_exemplar.ts exItemsOf)
//          ③ ex_save = 두 번째 거르기(지시문 ex_keep 이 있을 때만) → 이미 저장된 사례와 겹치지 않는 것만 바로 저장(원본처럼 사람이 고르지 않음)
//   AI·저장소를 기다리는 동안 DB 연결을 잡지 않는다. 기록·오류 글에 사례 문장·합격자 이름을 넣지 않는다(개수·번호만).
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { fail } from "./util.ts";
import { log } from "./audit.ts";
import { download, sha256Bytes } from "./storage.ts";
import { aiKey, geminiJson, geminiPdf, missingPrompts, PARSE_AI, type PromptKey, promptsOf } from "./admission_ai.ts";
import { STAGES } from "./admission_score.ts";
import { AREA, RECORD_BUCKET, RECORD_MAX } from "./admission_scope.ts";
import { applyKeep, EX_DOC_MIN, EXEMPLAR_BUCKET, type ExItem, exItemsOf, exRowsToAdd, keepList, keepTargets } from "./admission_exemplar.ts";
import { exNorm, findSchool } from "./admission_exwords.ts";

/** 합격 사례 뽑기의 반영 학기(항목 169): 영재학교 합격(gifted_*) = 2학년 2학기까지 · 과학고 합격(sci_*) = 3학년 1학기까지.
 *  예전에는 글에 '3학년 1학기까지'라 적고 STAGES.C(2학년 2학기까지)를 썼다. 이미 뽑은 초기 사례 문장은 다시 뽑지 않는다 */
export function exStageOf(outcome: string): { label: string; terms: string[] } {
  return outcome.startsWith("gifted") ? STAGES.C : { label: "3학년 1학기까지 완료", terms: STAGES.ALL.terms };
}

/** 근거 뽑기 지시문(원본 exemplarExtract 와 같음: 공통 + 영역 1~3, 내신 관문은 쓰지 않음) */
export const EX_KEYS: PromptKey[] = ["common", "area1", "area2", "area3"];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** ① PDF → 글자. 학교 이름이 비어 있으면 글자 앞부분에서 찾아 넣는다(못 찾으면 비워 두고 화면에서 넣음). 실패하면 파일을 '바꾸기 실패'로 */
export async function exParse(ws: string, fileId: number, by: string, until: number): Promise<Record<string, unknown>> {
  try {
    const prep = await db(async (tx) => {
      const [r] = await tx`select storage_bucket, storage_path from admission.exemplar_files where id = ${fileId} and workspace_id = ${ws}`;
      if (!r?.storage_path) fail("원본 PDF가 없어 읽을 수 없습니다.");
      const key = await aiKey(tx, "ex_pdf"), p = await promptsOf(tx, ws, ["pdf"]);
      if (!key) fail("AI 키가 없습니다.");
      if (!p.pdf) fail("AI 지시문이 아직 없습니다(PDF 읽기).");
      return { bucket: String(r.storage_bucket), path: String(r.storage_path), key: key!, prompt: p.pdf! };
    });
    const buf = await download(prep.bucket, prep.path, prep.bucket === RECORD_BUCKET.id ? RECORD_MAX : EXEMPLAR_BUCKET.maxBytes); // 자동으로 등록한 사례는 생기부 저장소의 파일을 그대로 가리킨다
    if (new TextDecoder().decode(buf.subarray(0, 1024)).indexOf("%PDF-") < 0) fail("올린 파일이 PDF가 아닙니다. 합격생 생기부 PDF 파일을 다시 올려 주세요.");
    const hash = await sha256Bytes(buf);
    const { text } = await geminiPdf(prep.key, buf, prep.prompt, until);
    const school = findSchool(text);
    const found = await db(async (tx) => {
      const [f] = await tx`update admission.exemplar_files set parsed_text = ${text}, parse_status = 'done', file_size = ${buf.length}, sha256 = ${hash},
          school_name = case when school_name = '' then ${school} else school_name end
        where id = ${fileId} returning school_name`;
      await log(tx, by, "합격 사례 글자로 바꾸기", { file_id: fileId, chars: text.length, school_found: !!school }, ws, AREA);
      return String(f?.school_name ?? "");
    });
    return { chars: text.length, school: !!found };
  } catch (e) {
    await db((tx) => tx`update admission.exemplar_files set parse_status = 'failed' where id = ${fileId} and parse_status <> 'done'`).catch((x) => errLog("admExParse", x));
    throw e;
  }
}

/** ② 근거 뽑기(AI 3번 동시) → 후보 정리. 후보는 작업 결과(cand)에 두었다가 ③ 이 저장하고 지운다 */
export async function exExtract(ws: string, fileId: number, until: number): Promise<Record<string, unknown>> {
  const prep = await db(async (tx) => {
    // 자동 사례(항목 169)는 글자를 복사하지 않고 학생 생기부의 글자를 읽는다
    const [r] = await tx`select coalesce(f.parsed_text, rf.parsed_text) as parsed_text, f.outcome from admission.exemplar_files f
      left join admission.record_files rf on rf.id = f.record_file_id where f.id = ${fileId} and f.workspace_id = ${ws}`;
    const text = String(r?.parsed_text ?? "");
    if (text.trim().length < EX_DOC_MIN) fail("읽은 글이 너무 짧아(200자 미만) 문장을 모을 수 없습니다. 원본 PDF를 확인해 주세요.");
    const key = await aiKey(tx, "ex_score"), p = await promptsOf(tx, ws, EX_KEYS);
    if (!key) fail("AI 키가 없습니다.");
    const miss = missingPrompts(p, EX_KEYS);
    if (miss.length) fail(`AI 지시문이 아직 없습니다(${miss.join(", ")}).`);
    return { text, key: key!, p, outcome: String(r?.outcome ?? "") };
  });
  // 반영 학기는 합격 종류로(항목 169, 원장님 기준): 영재학교 = 2학년 2학기까지(STAGES.C) · 과학고 = 3학년 1학기까지. 시점 안내 문장은 진단(admission_job.ts extract)과 같은 W-HUB 글
  const st = exStageOf(prep.outcome);
  const note = `\n\n[진단 시점] 이 생기부는 "${st.label}" 시점까지 쓰였습니다(쓰인 학기: ${st.terms.join(", ")}). 아직 쓰이지 않은 학기는 비워 두십시오.`;
  const doc = `\n\n[생활기록부 글자]\n${prep.text}`;
  const results = await Promise.all((["area1", "area2", "area3"] as const).map((k) => geminiJson(prep.key, `${prep.p.common}\n\n${prep.p[k]}${note}${doc}`, until)));
  const extracted: Record<string, unknown> = {};
  for (const r of results) Object.assign(extracted, obj(r.data));
  const { items, dropped } = exItemsOf(extracted, prep.text);
  return { cand: items, found: items.length, dropped };
}

/** ③ 두 번째 거르기(지시문 ex_keep 이 있을 때만, 실패해도 거르지 않고 계속 — 원본과 같음) → 겹치지 않는 것만 바로 저장 */
export async function exSave(ws: string, fileId: number, by: string, until: number, r0: Record<string, unknown>): Promise<Record<string, unknown>> {
  const cand = (Array.isArray(r0.cand) ? r0.cand : []) as ExItem[];
  const prep = await db(async (tx) => ({ key: await aiKey(tx, "ex_keep"), tpl: (await promptsOf(tx, ws, ["ex_keep"])).ex_keep ?? "" }));
  let items = cand, plainDropped = 0, keep = "skipped";
  const t = keepTargets(cand);
  if (prep.tpl && prep.key && t.length) {
    try {
      const { data } = await geminiJson(prep.key, `${prep.tpl}\n\n${keepList(t)}`, until, PARSE_AI);
      const k = applyKeep(cand, data, t.length);
      items = k.items; plainDropped = k.plainDropped; keep = "done";
    } catch (e) { errLog("admExKeep", e); keep = "failed"; }
  }
  const saved = await db(async (tx: Tx) => {
    // 같은 사례 줄이 두 번 들어가지 않게 작업공간마다 잠그고 지금 있는 사례와 비교(원본 addExemplars: 분류|빈칸 정리한 글)
    await tx`select pg_advisory_xact_lock(hashtext(${`adm-exadd|${ws}`}))`;
    const [f] = await tx`select outcome, status from admission.exemplar_files where id = ${fileId}`;
    if (!f) fail("합격생 생기부 파일을 찾지 못했습니다.");
    const have = new Set((await tx`select category, content from admission.exemplars where workspace_id = ${ws}`).map((r) => `${r.category}|${exNorm(r.content)}`));
    const { rows, skipped } = exRowsToAdd(items, have);
    // 새로 저장한 줄 번호(saved_ids): 화면이 거름 조건과 상관없이 방금 추출한 줄에 '신규'를 붙인다(항목 116 — 다른 분류를 보며 추출해도)
    const savedIds: number[] = [];
    for (const r of rows) {
      const [x] = await tx`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by)
        values (${ws}, ${fileId}, ${r.category}, ${r.kind}, ${String(f.outcome)}, ${r.content}, ${by}) returning id::int as id`;
      savedIds.push(Number(x.id));
    }
    await log(tx, by, "합격 사례 추출 저장", { file_id: fileId, found: cand.length, added: rows.length, skipped, plain_dropped: plainDropped, dropped: Number(r0.dropped ?? 0), keep }, ws, AREA);
    return { added: rows.length, skipped, saved_ids: savedIds };
  });
  return { ...saved, plain_dropped: plainDropped, keep, cand: null };
}
