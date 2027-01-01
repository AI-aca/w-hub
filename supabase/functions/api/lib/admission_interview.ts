// 영재학교·과학고 입시 — 예상질문(6-10). 원본(옛 과학고 저장소 eb11e38): generateAIQuestions·resetAIQuestions·getAIQuestions·saveStudentAnswers(backend_logic.js),
//   runSingleAIQuestions·openInterviewPractice(script.js). 대조표 52번 3-5, 일부러 다른 곳은 4-10.
//   - 예상질문은 그 해 입시 등록 줄(track_id) × 종류(ps = 자소서 기반, record = 생기부 기반)에 한 묶음(admission.interviews). 다시 만들면 바뀐다 — 바뀌기 전 묶음은 admission.interview_history 에 남는다(다시 만들기 · 초기화, 0043).
//     학생 답은 질문 제목마다 한 줄(admission.interview_answers). 다른 학년도 등록 줄 것은 읽지도 쓰지도 않는다(두 학년도가 섞이지 않음).
//   - 질문 제목(답의 열쇠) = 원본 화면이 만들던 글 그대로 '📝 Q번호. [대분류 - 중분류] 소제목' — 옛 답(답 JSON 의 열쇠)을 그대로 옮길 수 있게(6-12).
//   - AI 는 서버에서만. 지시문은 ai.prompts 의 iq_ps·iq_record 에서만 읽는다(코드에 지시문 글 없음 — 원본이 코드에 박아 둔 '중3 수준'·JSON 서식 규칙도 지시문에 넣는다, 6-12).
//     없으면 쉬운 말로 멈춘다. 학생 이름은 보내지 않는다(원본은 넣었음). 응답은 JSON 으로만 받는다.
//   - 요금이 두 번 들지 않게(자소서 AI 와 같은 방식): ① 같은 요청 번호면 앞 작업 ② 같은 종류 작업이 돌고 있으면 그 작업 ③ 이미 질문이 있으면 redo(화면의 '되돌릴 수 없음' 확인) 없이는 막음.
//     ①② 는 등록 줄마다 잠그고 확인하므로 두 요청이 같이 와도 작업은 하나.
//   - 오래 걸리면 기존 작업 진행 장치(core.jobs): 시작은 바로 돌려주고 AI 는 뒤에서. STEP_LIMIT_MIN 동안 소식이 없으면 끊긴 것으로 보고 실패(늦게 온 결과는 버림).
//   - 학생 답 저장 규칙은 saveAnswers 한 곳 — 학생 링크 화면(6-11)이 그대로 쓴다. 선생님 화면은 읽기만(원본과 같음).
//   - 끝낸·보관 학생은 읽기만(만들기·초기화·답 저장 모두 거부, 52번 E-12 와 같은 규칙). 기록(감사)·오류 기록에는 질문·답 글을 넣지 않는다.
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail } from "./util.ts";
import { log } from "./audit.ts";
import { seenMade } from "./seen.ts";
import { aiKey, type AiKey, geminiText, HELP_AI, PROMPT_KO, promptsOf, stepDeadline } from "./admission_ai.ts";
import { ADM_WS, AREA, baseAtOpt, sameAt } from "./admission_scope.ts";
import { lockStudentJobs, STEP_LIMIT_MIN } from "./admission_job.ts";
import { type IqQuestion, parseQuestions, questionTitle } from "./admission_iqparse.ts";
export { type IqQuestion, parseQuestions, questionTitle };
import { SPLIT_MARK } from "./admission_essay.ts";
import { type EssayCtx, essayRows, mustBeOpen, type Question as EssayQ } from "./admission_essaysave.ts";
import { askCol } from "./admission_owner.ts";

export type IqKind = "ps" | "record";
/** core.jobs 의 kind 이면서 ai.prompts 의 키 */
export const IQ_JOB = { ps: "iq_ps", record: "iq_record" } as const;
export const IQ_KO: Record<IqKind, string> = { ps: "자소서", record: "생기부" };
/** 원본 interview_practice.base_version_ps/record 에 넣던 글 그대로 */
const BASE: Record<IqKind, string> = { ps: "자소서 최신버전", record: "생기부 분석 기준" };
export interface IqStart { id: string; again?: boolean; running?: boolean; go?: { run: string; key: AiKey; prompt: string; input: string } }

export const kindOf = (v: unknown): IqKind => (v === "ps" || v === "record" ? v : fail("예상질문 종류(자소서·생기부)를 고르세요."));

// ── 생기부 기반 예상질문의 기준(항목 116 (나), 0025) ─────────────────────────────────────────────
//   원장님 기준 3: 영재학교용 = 2학년 2학기까지 생기부(C), 과학고용 = 3학년 1학기까지 생기부(ALL). 둘 다 지원하면 둘 다 만들 수 있고 서로 덮지 않는다.
//   필요한 생기부가 없으면 무엇이 없는지 말하고 멈춘다(다른 범위 생기부로 몰래 대신하지 않음).
//   basis '' = 과학고용(작업공간 A) · 하나뿐인 묶음(작업공간 B, 자소서 기반) / 'gifted' = 영재학교용(작업공간 A 생기부 기반만).
//   이미 있던 묶음·옛 과학고에서 옮긴 묶음은 ''(과학고용 — 옛 과학고 사이트는 3학년 1학기까지 생기부로 만들었음). 영재학교만 지원한 학생 것은 0025 가 'gifted' 로 채움.
//   자소서 기반은 과학고·영재학교 자소서를 둘 다 쓰는 학생(작업공간 A)만 같은 기준으로 나눈다(항목 116): 'gifted' = 영재학교 자소서, '' = 과학고 자소서.
//   선생님 화면의 기준 고르기는 하나(생기부 기반과 같이 씀 — 학교를 두 번 고르지 않음). 한 학교만 쓰는 학생·작업공간 B 는 전처럼 '' 하나(그 학교 자소서).
//   전에 만든 두 학교 학생의 자소서 기반 묶음('')은 첫 학교 = 과학고 자소서로 만들었으므로 그대로 과학고용이다.
export type IqBasis = "" | "gifted";
export const BASIS_KO: Record<IqBasis, string> = { "": "과학고용", gifted: "영재학교용" };
/** 기준마다 읽는 생기부 단계(record_files.stage) */
export const BASIS_STAGE: Record<IqBasis, "C" | "ALL"> = { "": "ALL", gifted: "C" };
const STAGE_TXT: Record<"C" | "ALL", string> = { C: "2학년 2학기까지", ALL: "3학년 1학기까지" };
/** 이 묶음이 기준을 나누는가: 작업공간 A 의 생기부 기반만 */
export const splitBasis = (ws: string, kind: IqKind): boolean => kind === "record" && ws === ADM_WS;
/** 묶음 이름(기록·작업 안내 글): '생기부(영재학교용)' · '생기부(과학고용)' · '자소서' · 두 학교 학생 '자소서(영재학교용)' · 작업공간 B '생기부'.
 *  split = 이 학생의 이 종류가 나뉘는가(학생을 아는 곳은 splitOf 로 넘김). 모르면 생기부 기반은 작업공간으로, 자소서 기반은 영재학교용 묶음일 때만 */
export const setKo = (ws: string, kind: IqKind, basis: IqBasis, split = splitBasis(ws, kind) || (kind === "ps" && basis === "gifted")): string =>
  (split ? `${IQ_KO[kind]}(${BASIS_KO[basis]})` : IQ_KO[kind]);
/** 과학고·영재학교 자소서를 둘 다 쓰는 학생인가(작업공간 A) — 자소서 기반을 학교마다 나눔 */
export const psSplit = (ctx: EssayCtx): boolean => ctx.workspace_id === ADM_WS && ctx.schools.some((s) => s.kind === "gifted") && ctx.schools.some((s) => s.kind !== "gifted");
/** 이 학생의 이 종류(기준 basis 묶음)가 기준을 나누는가. 영재학교용 자소서 묶음이 남아 있으면(그 뒤 영재학교 지원을 지움) 그것도 나뉜 것으로 본다 */
export const splitOf = (ctx: EssayCtx, kind: IqKind, basis: IqBasis = ""): boolean => (kind === "ps" ? psSplit(ctx) || basis === "gifted" : splitBasis(ctx.workspace_id, kind));
/** 자소서 기반 묶음이 보는 학교: 나뉘면 기준의 학교(영재학교용 = 영재학교, 과학고용 = 과학고), 아니면 고른 학교(전과 같음). 그 학교가 없으면 null */
export function psSchool(ctx: EssayCtx, basis: IqBasis): EssayCtx | null {
  if (!psSplit(ctx) && basis !== "gifted") return ctx;
  const s = ctx.schools.find((x) => (x.kind === "gifted") === (basis === "gifted"));
  return s ? { ...ctx, target: s.name, conf: s.conf, profile: { ...ctx.profile, essay_status: s.status } } : null;
}
/** 과학고 지원학교가 있는가(입시 칸 targets — ctx.target 은 고른 학교라 영재학교만 지원한 학생은 영재학교 이름) */
const sciApplied = (ctx: EssayCtx): boolean => ctx.schools.some((s) => s.kind !== "gifted");
/** 묶음 열쇠(목록·학생 링크의 칸 이름): 'ps' · 'record' · 'record_gifted' */
export const setKey = (kind: IqKind, basis: IqBasis): string => (basis ? `${kind}_${basis}` : kind);

/** 영재학교 지원학교가 있는가(입시 칸) */
async function giftedApplied(tx: Tx, trackId: number): Promise<boolean> {
  const [p] = await tx`select coalesce(gifted_school, '') <> '' as g from admission.profiles where track_id = ${trackId}`;
  return p?.g === true;
}
/** 기준을 보내지 않았을 때: 그 종류 묶음이 하나뿐이면 그것, 아니면 지원학교로(영재학교만 지원 = 영재학교용, 그 밖 = 과학고용).
 *  strict(바꾸는 동작) = 묶음이 둘인데 기준이 없으면 고르라고 멈춘다(엉뚱한 묶음을 지우거나 덮지 않게) */
async function defaultBasis(tx: Tx, ctx: EssayCtx, kind: IqKind = "record", strict = false): Promise<IqBasis> {
  const sets = await tx`select basis from admission.interviews where track_id = ${ctx.track_id} and kind = ${kind}`;
  if (sets.length === 1) return sets[0].basis as IqBasis;
  if (strict && sets.length > 1) fail("영재학교용·과학고용 중 어느 예상질문인지 고르세요. 다시 불러온 뒤 해 주세요.", 409, "basis_needed");
  return kind === "record" && !sciApplied(ctx) && await giftedApplied(tx, ctx.track_id) ? "gifted" : "";
}
/** 요청의 기준 칸 → 기준. 'gifted' = 영재학교용, '' 또는 'sci' = 과학고용, 없음 = defaultBasis. 나누지 않는 묶음은 늘 '' */
export async function basisOf(tx: Tx, ctx: EssayCtx, kind: IqKind, v: unknown, strict = false): Promise<IqBasis> {
  const split = kind === "ps" ? psSplit(ctx) || await psGiftedSet(tx, ctx) : splitBasis(ctx.workspace_id, kind);
  if (!split) {
    if (v === "gifted") fail(kind === "ps" ? "영재학교용·과학고용 자소서 기반 구분은 영재학교·과학고 자소서를 둘 다 쓰는 학생에게만 있습니다." : "영재학교용·과학고용 구분은 생기부 기반 예상질문에만 있습니다.");
    return "";
  }
  if (v === "gifted") return "gifted";
  if (v === "" || v === "sci") return "";
  if (v != null) fail("예상질문 기준(영재학교용·과학고용)을 고르세요.");
  return await defaultBasis(tx, ctx, kind, strict);
}
/** 영재학교용 자소서 기반 묶음이 있는가(영재학교 지원을 지운 뒤에도 보고·지울 수 있게) */
async function psGiftedSet(tx: Tx, ctx: EssayCtx): Promise<boolean> {
  if (ctx.workspace_id !== ADM_WS) return false;
  const [x] = await tx`select 1 from admission.interviews where track_id = ${ctx.track_id} and kind = 'ps' and basis = 'gifted'`;
  return !!x;
}
/** 학생 한 명 › 예상질문 탭의 기준 고르기(작업공간 A 만, 영재학교용 먼저): 지원했는지 · 지금 만들 수 없으면 까닭 · 몇 학기까지 생기부인지.
 *  ps_split = 자소서 기반도 이 기준으로 나뉘는가(두 학교 학생) — 그때 기준마다 그 학교 이름(school)·자소서 상태(ps_status)·자소서 기반을 못 만드는 까닭(ps_why) */
export async function iqBases(tx: Tx, ctx: EssayCtx) {
  if (!splitBasis(ctx.workspace_id, "record")) return null;
  const g = await giftedApplied(tx, ctx.track_id), ps = psSplit(ctx) || await psGiftedSet(tx, ctx);
  const out = [];
  for (const b of ["gifted", ""] as IqBasis[]) {
    const r = await iqReady(tx, ctx, b), pc = ps ? psSchool(ctx, b) : null;
    out.push({ basis: b, ko: BASIS_KO[b], stage: BASIS_STAGE[b], stage_ko: STAGE_TXT[BASIS_STAGE[b]], applied: b === "gifted" ? g : sciApplied(ctx), why: r.record,
      ...(ps ? { school: pc?.target ?? "", ps_status: pc?.profile.essay_status ?? "", ps_why: r.ps } : {}) });
  }
  return { list: out, default: await defaultBasis(tx, ctx), ps_split: ps };
}

/** 자소서 기반 자료(원본 '자소서' 갈래): 지원학교(또는 꼬리표 없는 옛 글) 문항마다 가장 최근 글 하나, 최근 저장 순서.
 *  세부 문항 글은 제목을 붙여 나누고, 끝에 지원학교 문항 정보(라벨·내용·제한). 원본은 문항 정보를 지시문 뒤에 붙였다 — W-HUB 는 자료 쪽에(지시문은 설정 글 그대로) */
export async function psInput(tx: Tx, ctx: EssayCtx): Promise<string> {
  // 꼬리표 없는 옛 글은 첫 학교(primary) 글 — 두 학교 학생의 영재학교용에 섞지 않는다(한 학교 학생은 primary = target 이라 전과 같음)
  const rows = (await essayRows(tx, ctx.track_id) as unknown as { school_name: string; question_label: string; content: string | null; saved_at: string; id: number }[])
    .slice().sort((a, b) => new Date(b.saved_at).getTime() - new Date(a.saved_at).getTime() || b.id - a.id);
  const qs: EssayQ[] = ctx.conf?.questions ?? [], seen = new Set<string>();
  let out = "";
  for (const r of rows) {
    if ((r.school_name || ctx.primary || ctx.target) !== ctx.target) continue;
    if (!r.content || r.content.trim() === "" || seen.has(r.question_label)) continue;
    seen.add(r.question_label);
    let body = r.content.split(SPLIT_MARK).join("\n\n");
    const q = qs.find((x) => x.label === r.question_label);
    if (r.content.includes(SPLIT_MARK) && q?.details.length) {
      body = r.content.split(SPLIT_MARK).map((p, i) => `[${q.details[i]?.title || `세부항목 ${i + 1}`}]:\n${p.trim()}`).join("\n\n");
    }
    out += `=== 문항 ${r.question_label} ===\n${body}\n\n`;
  }
  if (!out.trim()) fail("분석할 자소서 내용이 없습니다. 지원학교 문항에 저장된 글이 있어야 합니다.", 409, "no_input");
  if (qs.length) out += `\n[지원 학교 자소서 문항 정보]\n${qs.map((q, i) => `${i + 1}. ${q.label}: ${q.content} (제한: ${q.limit ?? ""}자)`).join("\n")}\n`;
  return `[지원 학교]: ${ctx.target || "미정"}\n[데이터]:\n${out}`;
}

/** 생기부 기반 자료(원본 '생기부' 갈래 = parsed_records): 이 학생이 올린 생기부 중 읽은 것 중 가장 최근 것.
 *  작업공간 A 는 기준의 단계(영재학교용 C · 과학고용 ALL) 생기부 중에서만 고른다 */
export async function recordInput(tx: Tx, ctx: EssayCtx, basis: IqBasis = ""): Promise<string> {
  return (await recordSrc(tx, ctx, basis)).input;
}

/** 그 기준이 읽을 생기부 중 가장 최근 것(없으면 null) */
async function recordFile(tx: Tx, ctx: EssayCtx, basis: IqBasis): Promise<{ id: number; parsed_text: string; ask: boolean } | null> {
  const split = splitBasis(ctx.workspace_id, "record"), stage = BASIS_STAGE[basis];
  const [f] = await tx`select f.id::int as id, f.parsed_text, ${askCol(tx)} as ask from admission.record_files f join people.students s on s.id = f.student_id
    where f.student_id = ${ctx.student_id} and f.status = 'active' and coalesce(f.parsed_text, '') <> '' and (${!split} or f.stage = ${stage}) order by f.uploaded_at desc, f.id desc limit 1`;
  return f ? { id: f.id as number, parsed_text: f.parsed_text as string, ask: f.ask === true } : null;
}
/** 그 기준의 생기부가 없을 때 말 — 한 줄(무엇이 없는지 + 어디서 하는지, 항목 170 · 총괄 msg_94d32029c18d). 다른 학기 생기부로 대신 만들지 않는다 */
/** 가장 최근 생기부가 다른 학생의 것일 수 있으면(이름 확인 필요) 만들지 않는다. 앞서 올린 것으로 몰래 대신하지도 않는다 */
const ASK_RECORD = "올린 생기부의 이름을 먼저 확인해야 합니다. [생기부 진단] 탭의 파일 줄에서 [맞음, 그대로 사용]을 누르거나 맞는 생기부를 올려 주세요.";
const NO_RECORD = "읽어 둔 생기부가 없습니다. [생기부 진단] 탭에서 올려 주세요.";
function noRecordMsg(ws: string, basis: IqBasis): string {
  if (!splitBasis(ws, "record")) return NO_RECORD;
  const t = STAGE_TXT[BASIS_STAGE[basis]];
  return `읽어 둔 '${t}' 생기부가 없습니다. [생기부 진단] 탭에서 '${t}'로 올려 주세요.`;
}

/** recordInput 과 같고 어느 파일을 읽었는지도 돌려준다(작업 result.src_record_file_id — 이 작업이 도는 동안 그 파일 숨기기를 막음, 품질 2차) */
async function recordSrc(tx: Tx, ctx: EssayCtx, basis: IqBasis): Promise<{ id: number; input: string }> {
  const f = await recordFile(tx, ctx, basis);
  if (!f) fail(noRecordMsg(ctx.workspace_id, basis), 409, "no_input");
  if (f!.ask) fail(ASK_RECORD, 409, "name_check");
  return { id: f!.id, input: `[데이터]:\n${f!.parsed_text}` };
}

/** 만들 수 있는지(원본 runSingleAIQuestions 의 앞 확인): 자소서 기반은 그 기준 학교 자소서가 '최종제출'(두 학교 학생은 학교마다 — 0026), 생기부 기반은 그 기준의 읽어 둔 생기부가 있어야 */
export async function iqReady(tx: Tx, ctx: EssayCtx, basis: IqBasis = ""): Promise<Record<IqKind, string>> {
  const f = await recordFile(tx, ctx, basis), pc = psSchool(ctx, basis), two = splitOf(ctx, "ps", basis);
  return { ps: !pc ? `${basis === "gifted" ? "영재학교" : "과학고"} 지원학교가 없습니다. 지원·합격 › 지원 결과 표의 [고치기]에서 정해 주세요.`
      : pc.profile.essay_status === "최종제출" ? ""
      : two ? `${pc.target} 자소서가 최종 제출 전입니다(지금 ${pc.profile.essay_status}). [자소서] 탭에서 최종 제출해 주세요.`
      : "자소서가 최종 제출 전입니다. [자소서] 탭에서 최종 제출해 주세요.",
    record: f ? (f.ask ? ASK_RECORD : "") : splitBasis(ctx.workspace_id, "record") ? noRecordMsg(ctx.workspace_id, basis) : NO_RECORD };
}

/** 시작(트랜잭션 안). 돌려줌: 이미 있는 작업(again·running) 또는 새 작업 + 뒤에서 돌릴 것(go) */
export async function startIq(tx: Tx, ctx: EssayCtx, by: string, p: { kind: IqKind; basis: IqBasis; req: string; redo: boolean; owner: boolean; seen?: unknown }): Promise<IqStart> {
  mustBeOpen(ctx, "선생님", "iq");
  const split = splitOf(ctx, p.kind, p.basis), kind = IQ_JOB[p.kind], ko = setKo(ctx.workspace_id, p.kind, p.basis, split);
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-iq|${ctx.track_id}`}))`;
  // 같은 묶음(종류 × 기준)의 작업만 — 영재학교용을 만드는 동안 과학고용도 따로 만들 수 있다
  const mine = tx`workspace_id = ${ctx.workspace_id} and area = ${AREA} and kind = ${kind} and target->>'track_id' = ${String(ctx.track_id)}
    and coalesce(target->>'basis', '') = ${p.basis}`;
  if (p.req) {
    const [same] = await tx`select id::text as id from core.jobs where ${mine} and target->>'req' = ${p.req} limit 1`;
    if (same) return { id: same.id as string, again: true };
  }
  const [open] = await tx`select id::text as id, coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale
    from core.jobs where ${mine} and status in ('queued', 'running') order by created_at desc limit 1`;
  if (open && !open.stale) return { id: open.id as string, running: true };
  if (open) await stopStale(tx, open.id as string);
  const why = (await iqReady(tx, ctx, p.basis))[p.kind];
  if (why) fail(why, 409, "not_ready");
  const [has] = await tx`select questions_json as q, created_at from admission.interviews where track_id = ${ctx.track_id} and kind = ${p.kind} and basis = ${p.basis}`;
  // 화면이 본 묶음(seen = 그 만든 때)이 아니면 멈춤: 다른 분이 방금 만든 질문을 모르고 덮지 않게(목록 98번)
  if (has) seenMade(has.created_at, p.seen, `그사이 다른 분이 ${ko} 예상질문을 새로 만들었습니다. 다시 만들지 않았습니다. 새 질문을 확인한 뒤 필요하면 다시 눌러 주세요.`);
  // 답이 있는 묶음은 원장만 다시 만든다(원장님 12-19 — 다시 만들면 질문 제목이 바뀌어 답이 화면에서 사라짐, 총괄 msg_fea2cdb2e323). 답 = 지금 질문 제목에 쓴 빈칸 아닌 답(목록 '답 n'과 같은 셈)
  const answered = has ? await iqAnswered(tx, ctx.track_id, p.kind, p.basis, has.q) : 0;
  if (answered && !p.owner) fail(`학생 답이 ${answered}개 있어 ${ko} 예상질문을 다시 만들 수 없습니다(다시 만들면 답이 화면에서 사라집니다). 원장만 다시 만들 수 있습니다.`, 403, "has_answers");
  if (has && !p.redo) fail(`이미 ${ko} 예상질문이 있습니다. 다시 만들면 기존 질문이 새 질문으로 바뀌고 되돌릴 수 없습니다(AI 요금도 한 번 더 듭니다).`, 409, "exists");
  const key = await aiKey(tx, "iq");
  if (!key) fail("AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요.", 409, "ai_off");
  const prompt = (await promptsOf(tx, ctx.workspace_id, [kind]))[kind];
  if (!prompt) fail(`AI 지시문이 아직 없습니다(${PROMPT_KO[kind]}). 원장님이 입시 › 설정 › AI 지시문에서 넣은 뒤 다시 해 주세요.`, 409, "prompt_missing");
  // 생기부 기반: 생기부 숨기기(admRecordHide)와 같은 학생 잠금을 잡은 뒤 읽는다 — 같이 와도 숨긴 파일 글로 만들지 않고, 도는 동안은 그 파일 숨기기가 막힌다(품질 2차)
  if (p.kind === "record") await lockStudentJobs(tx, ctx.student_id);
  // 자소서 기반: 그 기준 학교 자소서로(iqReady 가 학교가 있는지 이미 확인)
  const src = p.kind === "ps" ? { id: 0, input: await psInput(tx, psSchool(ctx, p.basis)!) } : await recordSrc(tx, ctx, p.basis);
  const input = src.input;
  const run = crypto.randomUUID();
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at)
    values (${ctx.workspace_id}, ${AREA}, ${kind}, ${tx.json({ track_id: String(ctx.track_id), req: p.req, ...(p.basis ? { basis: p.basis } : {}), ...(split && p.kind === "ps" ? { split: true } : {}) } as never)}, 'running', 1,
            ${`${ko} 예상질문 만드는 중…`}, ${tx.json((src.id ? { run, src_record_file_id: src.id } : { run }) as never)}, ${by}, now(), now()) returning id::text as id`;
  return { id: j.id as string, go: { run, key: key!, prompt: prompt!, input } };
}

async function stopStale(tx: Tx, id: string): Promise<void> {
  const msg = "AI 응답이 끊겼습니다. 다시 눌러 주세요.";
  await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = coalesce(result, '{}'::jsonb) || ${tx.json({ run: null } as never)},
    finished_at = now() where id = ${id} and status in ('queued', 'running')`;
}

/** 뒤에서 AI 부르기(트랜잭션 밖). 시작 때 받은 표(run)가 그대로일 때만 저장(끊긴 것으로 처리된 뒤 늦게 온 결과는 버림) */
export function runIq(s: IqStart): Promise<void> {
  if (!s.go) return Promise.resolve();
  const g = s.go;
  const p = (async () => {
    try {
      const r = await geminiText(g.key, [{ text: `[시스템 지시사항]\n${g.prompt}\n\n[사용자 요청 데이터]\n${g.input}` }], true, stepDeadline(), 0.2, HELP_AI);
      const qs = parseQuestions(r.text);
      await db(async (tx) => {
        const [j] = await tx`select workspace_id, kind, status, target, created_by, result->>'run' as run from core.jobs where id = ${s.id} for update`;
        if (j?.status !== "running" || j.run !== g.run) return;
        const tg = j.target as { track_id: string; basis?: string; split?: boolean };
        const kind: IqKind = j.kind === IQ_JOB.ps ? "ps" : "record", trackId = Number(tg.track_id), basis: IqBasis = tg.basis === "gifted" ? "gifted" : "";
        const split = splitBasis(j.workspace_id, kind) || (kind === "ps" && (tg.split === true || basis === "gifted"));
        const base = !split ? BASE[kind] : kind === "ps" ? `${BASE[kind]}(${BASIS_KO[basis]})` : `${BASE[kind]}(${BASIS_KO[basis]} · ${STAGE_TXT[BASIS_STAGE[basis]]})`;
        await keepSet(tx, trackId, kind, basis, "redo", j.created_by); // 덮기 전 묶음을 남김(0043, 총괄 msg_d224a6557dcf)
        await tx`insert into admission.interviews (track_id, kind, basis, questions_json, base_version, model, created_by)
          values (${trackId}, ${kind}, ${basis}, ${tx.json(qs as never)}, ${base}, ${r.model.slice(0, 80)}, ${j.created_by})
          on conflict (track_id, kind, basis) do update set questions_json = excluded.questions_json, base_version = excluded.base_version, model = excluded.model,
            created_by = excluded.created_by, created_at = now()`;
        await tx`update core.jobs set status = 'done', step = 1, message = '마쳤습니다', result = result || ${tx.json({ count: qs.length, run: null } as never)},
          finished_at = now(), heartbeat_at = now() where id = ${s.id}`;
        await log(tx, j.created_by, `예상질문 만들기(${setKo(j.workspace_id, kind, basis, split)})`, { track_id: trackId, count: qs.length, ...(basis ? { basis } : {}) }, j.workspace_id, AREA);
      });
    } catch (e) {
      errLog("admIqAi", e);
      const msg = e instanceof Fail ? e.message : "AI 결과를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
      await db(async (tx) => {
        await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = result || ${tx.json({ run: null } as never)}, finished_at = now()
          where id = ${s.id} and status = 'running' and result->>'run' = ${g.run}`;
      }).catch((e2) => errLog("admIqAi.fail", e2));
    }
  })();
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}

/** 진행 보기: 이 등록 줄의 예상질문 작업만. 끊긴 작업은 실패로 바꿔 알린다 */
export async function iqJob(tx: Tx, ws: string, trackId: number, id: string) {
  const [j0] = await tx`select id::text as id, coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale, status
    from core.jobs where id = ${id} and workspace_id = ${ws} and area = ${AREA} and kind in ('iq_ps', 'iq_record') and target->>'track_id' = ${String(trackId)}`;
  if (!j0) fail("작업을 찾지 못했습니다.", 404, "not_found");
  if (j0.stale && ["queued", "running"].includes(j0.status)) await stopStale(tx, id);
  const [j] = await tx`select id::text as id, status, message, error, case kind when 'iq_ps' then 'ps' else 'record' end as kind, coalesce(target->>'basis', '') as basis,
      (result->>'count')::int as count
    from core.jobs where id = ${id}`;
  return j;
}

/** 이 등록 줄의 예상질문 묶음(종류 × 기준, 영재학교용 먼저) + 학생 답(묶음 × 질문 제목마다) */
export async function iqRows(tx: Tx, trackId: number) {
  const sets = await tx`select i.kind, i.basis, i.questions_json as questions, i.model, i.created_at, coalesce(u.name, '') as by_name
    from admission.interviews i left join core.users u on u.email = i.created_by where i.track_id = ${trackId} order by i.kind, i.basis desc`;
  const answers = await tx`select kind, basis, question_title as title, answer, updated_at from admission.interview_answers where track_id = ${trackId} order by id`;
  return { sets, answers };
}

/** 초기화(원본 resetAIQuestions, 관리만): 그 묶음(종류 × 기준) 질문을 지우고, 그 질문들에 쓴 그 묶음 학생 답도 함께 지운다(원본과 같음 — 다른 답·다른 기준 묶음은 그대로). 돌려줌 = 지운 개수
 *  told = 확인 창이 말한 학생 답 수(보낸 때만 견줌). 묻는 사이 학생이 답을 더 썼으면 지우지 않고 409 answers_grew — 화면이 새 수로 다시 묻는다(전수조사 169)
 *  학생 답이 하나라도 있는 묶음은 원장만 지운다(다시 만들기 startIq 와 같은 규칙 · 같은 셈 — 원장님 12-19 '기존 답변이 있는 경우 … 원천적으로 막아주세요. 이건 저만', 총괄 msg_6193d5f6fc2e) */
export async function resetIq(tx: Tx, ctx: EssayCtx, by: string, kind: IqKind, basis: IqBasis = "", owner = false, told: number | null = null, seen?: unknown): Promise<{ questions: number; answers: number }> {
  mustBeOpen(ctx, "선생님", "iq");
  const ko = setKo(ctx.workspace_id, kind, basis, splitOf(ctx, kind, basis));
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-iq|${ctx.track_id}`}))`;
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-iq-ans|${ctx.track_id}|${kind}|${basis}`}))`; // 답 저장(saveAnswers)과 같은 잠금 — 세고 나서 지우기 전에 들어온 답이 말없이 지워지지 않게
  const [has] = await tx`select questions_json as q, created_at from admission.interviews where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis}`;
  if (has) seenMade(has.created_at, seen, `그사이 다른 분이 ${ko} 예상질문을 새로 만들었습니다. 삭제하지 않았습니다. 새 질문을 확인한 뒤 필요하면 다시 눌러 주세요.`);
  const answered = has ? await iqAnswered(tx, ctx.track_id, kind, basis, has.q) : 0;
  if (answered && !owner) fail(`학생 답이 ${answered}개 있어 ${ko} 예상질문을 삭제할 수 없습니다(삭제하면 학생 답도 함께 삭제됩니다). 원장만 삭제할 수 있습니다.`, 403, "has_answers");
  if (told != null && answered > told) fail(`학생이 그사이 답을 더 써 ${told}개에서 ${answered}개가 되었습니다. 삭제하지 않았습니다. 다시 불러온 뒤 확인하세요.`, 409, "answers_grew");
  await keepSet(tx, ctx.track_id, kind, basis, "reset", by); // 지우기 전 질문을 남김(답 지우기는 그대로, 총괄 msg_d224a6557dcf)
  const [set] = await tx`delete from admission.interviews where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis} returning questions_json as q`;
  if (!set) fail(`삭제할 ${ko} 예상질문이 없습니다. 다시 불러온 뒤 확인하세요.`, 404, "not_found");
  const titles = (Array.isArray(set.q) ? set.q as IqQuestion[] : []).map(questionTitle);
  await tx`delete from admission.interview_answers where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis} and question_title = any(${titles}::text[])`;
  const n = { questions: titles.length, answers: answered }; // 확인 창과 같은 셈(빈칸 답은 세지 않음)
  await log(tx, by, `예상질문 초기화(${ko})`, { track_id: ctx.track_id, ...n, ...(basis ? { basis } : {}) }, ctx.workspace_id, AREA);
  return n;
}

/** 바뀌기 전 묶음 한 벌을 admission.interview_history 에 남긴다(0043 — 다시 만들기로 덮이기 직전 · 초기화로 지워지기 직전, 같은 트랜잭션). 묶음이 없으면 아무것도 안 함.
 *  answered = 그때 지금 질문 제목에 쓴 빈칸 아닌 답 수(학생 답은 지우지 않으므로 옛 질문 제목으로 이어 볼 수 있다) */
async function keepSet(tx: Tx, trackId: number, kind: IqKind, basis: IqBasis, why: "redo" | "reset", by: string): Promise<void> {
  const [cur] = await tx`select questions_json as q from admission.interviews where track_id = ${trackId} and kind = ${kind} and basis = ${basis} for update`;
  if (!cur) return;
  const n = await iqAnswered(tx, trackId, kind, basis, cur.q);
  await tx`insert into admission.interview_history (track_id, kind, basis, questions_json, base_version, model, created_by, created_at, answered, why, replaced_by)
    select track_id, kind, basis, questions_json, base_version, model, created_by, created_at, ${n}, ${why}, ${by}
    from admission.interviews where track_id = ${trackId} and kind = ${kind} and basis = ${basis}`;
}
/** 이 등록 줄 × 묶음의 지금 질문(q = questions_json)에 쓴 빈칸 아닌 학생 답 수 */
async function iqAnswered(tx: Tx, trackId: number, kind: IqKind, basis: IqBasis, q: unknown): Promise<number> {
  const titles = (Array.isArray(q) ? q as IqQuestion[] : []).map(questionTitle);
  if (!titles.length) return 0;
  const [r] = await tx`select count(*)::int as n from admission.interview_answers
    where track_id = ${trackId} and kind = ${kind} and basis = ${basis} and question_title = any(${titles}::text[]) and trim(answer) <> ''`;
  return r.n as number;
}
/** 이 등록 줄 × 묶음의 현재 질문들에 저장된 학생 답 마지막 시각(UTC ISO 문자열, 없으면 null) */
export async function iqAnswersAt(tx: Tx, trackId: number, kind: IqKind, basis: IqBasis = ""): Promise<string | null> {
  const [set] = await tx`select questions_json as q from admission.interviews where track_id = ${trackId} and kind = ${kind} and basis = ${basis}`;
  const titles = (Array.isArray(set?.q) ? set.q as IqQuestion[] : []).map(questionTitle);
  if (!titles.length) return null;
  const [r] = await tx`select to_char(max(updated_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from admission.interview_answers where track_id = ${trackId} and kind = ${kind} and basis = ${basis} and question_title = any(${titles}::text[])`;
  return (r?.at as string) ?? null;
}

/** 학생 답 저장(원본 saveStudentAnswers, 학생 링크 화면 6-11 이 부른다 — 범위 확인(링크가 그 학생 것인지)은 부르는 쪽 몫, 칸 모양(글자인지)은 여기서도 본다).
 *  지금 질문 묶음에 있는 제목만 받는다. 바뀐 답만 저장하고(원본은 바뀐 것이 없으면 '저장할 내용이 없다'), 빈 답으로 바꾸는 것도 저장한다(원본과 같음). 돌려줌 = 저장한 개수 */
export async function saveAnswers(
  tx: Tx, ctx: EssayCtx, by: string, kind: IqKind, basis: IqBasis, items: { title: string; answer: string }[], baseAtRaw?: unknown, wasRaw?: unknown,
): Promise<{ saved: number }> {
  const baseAt = baseAtOpt(baseAtRaw);
  mustBeOpen(ctx, "학생", "iq");
  const ko = setKo(ctx.workspace_id, kind, basis, splitOf(ctx, kind, basis));
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-iq-ans|${ctx.track_id}|${kind}|${basis}`}))`;
  const [set] = await tx`select questions_json as q from admission.interviews where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis}`;
  if (!set) fail(`${ko} 예상질문이 아직 없습니다.`, 409, "no_questions");
  const ok = new Set((Array.isArray(set.q) ? set.q as IqQuestion[] : []).map(questionTitle));
  const curRows = await tx`select question_title, answer,
      to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at
    from admission.interview_answers where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis}`;
  const cur = new Map(curRows.map((r) => [r.question_title as string, r.answer as string]));
  const curMaxAt = curRows.filter((r) => ok.has(r.question_title as string)).map((r) => String(r.updated_at)).sort().at(-1) ?? null;
  if (!Array.isArray(items) || items.length > 200) fail("저장할 답의 모양이 맞지 않습니다.");
  const ch = items.filter((i) => {
    if (typeof i?.title !== "string" || typeof i?.answer !== "string") fail("저장할 답의 모양이 맞지 않습니다.");
    // 질문이 바뀐 것은 '다른 창·선생님이 먼저 저장'(sameAt 의 conflict)과 다른 까닭 — 학생 화면이 다른 안내를 보이게 따로 부른다(항목 117)
    if (!ok.has(i.title)) fail("질문이 바뀌었습니다. 다시 불러온 뒤 저장하세요.", 409, "questions_changed");
    if (i.answer.length > 20000) fail("답이 너무 깁니다(2만 자까지).");
    return (cur.get(i.title) ?? "").trim() !== i.answer.trim();
  });
  // 보낸 답이 모두 지금 값과 같으면(응답을 못 받은 내 앞 저장을 다시 보냄 등) 판(base_at)이 달라도 충돌이 아니다(항목 128 L8).
  //   바뀐 답이 있으면: 기준 시각 뒤에 바뀐 답 가운데 내가 지금 보내는 값과 다른 것이 있을 때만 충돌(내 앞 저장과 같은 값은 충돌로 치지 않음).
  //   was = 화면이 보냈지만 답을 못 받은 내 답들([{ title, answer }] 20개까지) — 그 뒤에 더 고쳐 보내도 내 앞 저장을 남의 것으로 치지 않는다
  if (!ch.length) return { saved: 0 };
  if (baseAt !== undefined && (curMaxAt ?? "") !== baseAt) {
    const mine = new Map(items.map((i) => [i.title, i.answer.trim()]));
    const was = (Array.isArray(wasRaw) ? wasRaw.slice(-20) as Record<string, unknown>[] : []).filter((x) => typeof x?.answer === "string");
    const sent = (r: Record<string, unknown>) => was.some((x) => x.title === r.question_title && String(x.answer).trim() === String(r.answer).trim());
    if (curRows.some((r) => ok.has(r.question_title as string) && String(r.updated_at) > baseAt && mine.get(r.question_title as string) !== String(r.answer).trim() && !sent(r))) sameAt(curMaxAt, baseAt);
  }
  await tx`with mx as (
      select greatest(now(), coalesce(max(updated_at) + interval '1 microsecond', now())) as at
      from admission.interview_answers
      where track_id = ${ctx.track_id} and kind = ${kind} and basis = ${basis} and question_title = any(${[...ok]}::text[])
    )
    insert into admission.interview_answers (track_id, kind, basis, question_title, answer, updated_at)
    select ${ctx.track_id}, ${kind}, ${basis}, v.title, v.answer, mx.at
    from unnest(${ch.map((i) => i.title)}::text[], ${ch.map((i) => i.answer)}::text[]) as v(title, answer), mx
    on conflict (track_id, kind, basis, question_title) do update set answer = excluded.answer, updated_at = excluded.updated_at`;
  await log(tx, by, `예상질문 답 저장(${ko})`, { track_id: ctx.track_id, count: ch.length, ...(basis ? { basis } : {}) }, ctx.workspace_id, AREA);
  return { saved: ch.length };
}
