// 문제은행(영역 bank, 작업공간 B 온라인 진단) 서버 공용: 영역 이름 · 입력 검사 · 시험지 찾기·잠금 · 문항 번호 다시 매기기 · 묶음 연결 번호.
// 원본: 옛 온라인 진단 시트 통합DB(Questions 14열 · Bundles 8열), 대조표 55번 7-2·7-3 · C-04~C-07.
import type { Tx } from "./db.ts";
import { chars, fail, numIn, str } from "./util.ts";
import { DIFFS, QTYPES, SECTIONS } from "./diag_calc.ts";
import { cleanRich } from "./rich_text.ts";
import { areaOpen } from "./area_open.ts";
import type { Me } from "./auth.ts";
import { lockPaper } from "./diag_locks.ts";
import { josa } from "./josa.ts";

export { lockPaper };

export const BANK = "bank";
export const DIAG = "scores_diag";
/** 보기 권한: 문제은행 또는 성적·온라인 진단 중 하나(시험지 고르기는 두 영역 모두 쓴다) */
export const VIEW_AREAS = [BANK, DIAG];
/** 응시 기록은 성적·온라인 진단 자료라 그 관리 권한도 함께 본다(검수 Rv279 낮음 1 — 학생 기록 비우기·되살리기·기록까지 복사) */
export const RECORDS_NEED = "학생 기록은 문제은행 관리와 성적·온라인 진단 관리 권한이 모두 있어야 다룰 수 있습니다.";
export const diagAdmin = async (tx: Tx, me: Me, ws: string): Promise<boolean> => !!(await areaOpen(tx, me, ws, DIAG, "admin"));

/** 글자 칸: 한도를 넘으면 자르지 않고 거절. oneLine 이면 가운데 줄바꿈·탭을 빈칸 하나로 */
export function textIn(v: unknown, max: number, what: string, oneLine = false): string {
  let s = str(v, Infinity).normalize("NFC");
  if (oneLine) s = s.replace(/[ \t\r\n]*[\t\r\n][ \t\r\n]*/g, " ");
  const n = chars(s);
  if (n > max) fail(`${josa(what, "은")} ${max.toLocaleString()}자까지입니다(지금 ${n.toLocaleString()}자).`);
  return s;
}
/** 서식 글 칸(질문·지문·보기·묶음): 허용한 태그만 남긴 뒤(lib/rich_text.ts) 한도를 잰다 */
export const richIn = (v: unknown, max: number, what: string): string => textIn(cleanRich(str(v, Infinity).normalize("NFC")), max, what);
export const oneOf = <T extends string>(v: unknown, list: readonly T[], what: string): T => {
  const s = String(v ?? "");
  if (!(list as readonly string[]).includes(s)) fail(`${josa(what, "을")} 목록에서 고르세요.`);
  return s as T;
};
/** 0.5 단위 수(배점) */
export function halfIn(v: unknown, what: string, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > max || Math.round(n * 2) !== n * 2) fail(`${josa(what, "은")} 0부터 ${max}까지 0.5 단위로 넣으세요.`);
  return n;
}
export const verIn = (v: unknown): number => numIn(v, "고친 차례", 1);

export interface PaperRow { id: number; name: string; assessment_id: number | null; deleted_at: string | null; ver: number }
/** 이 작업공간의 시험지(없으면 404). live 면 지운 시험지도 404 */
/** lock: 이 시험지 줄을 거래 끝까지 잠근다(ver 를 보고 고치는 동작 — 같은 순간 두 번 고치면 뒤의 것이 바뀐 ver 를 본다).
 *  FOR NO KEY UPDATE: 문항·묶음·상자 줄을 넣을 때 외래 키가 거는 FOR KEY SHARE 와 부딪히지 않는다(잠금 차례 5, lib/diag_locks.ts).
 *  시험지 잠금(lockPaper)도 잡는 동작은 paperLocked 를 쓴다(시험지 잠금 → 줄 차례) */
export async function paperOf(tx: Tx, ws: string, id: unknown, live = true, lock = false): Promise<PaperRow> {
  const pid = numIn(id, "시험지 번호");
  const [p] = await tx`select id::int as id, name, assessment_id::int as assessment_id, deleted_at, ver from bank.papers where id = ${pid} and workspace_id = ${ws} ${lock ? tx`for no key update` : tx``}`;
  if (!p || (live && p.deleted_at)) fail("없는 시험지입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return p as PaperRow;
}
/** 시험지 잠금(3) → 시험지 줄 잠금(5) 차례로 잡고 줄을 다시 읽는다(잠금을 기다리는 사이 바뀐 ver·이름을 본다 — 검수 Rv285 1) */
export async function paperLocked(tx: Tx, ws: string, id: unknown, live = true): Promise<PaperRow> {
  const p0 = await paperOf(tx, ws, id, live);
  await lockPaper(tx, p0.id);
  return await paperOf(tx, ws, p0.id, live, true);
}

/** 문항 번호를 1부터 빈틈 없이(order 를 주면 그 차례로, 아니면 지금 번호 차례) — 원본 updateQuestionNumbers. 같은 번호 막기는 거래 끝에 본다(deferrable) */
export async function renumber(tx: Tx, paperId: number, order?: number[]): Promise<void> {
  const ids = order ?? (await tx`select id::int as id from bank.questions where paper_id = ${paperId} order by no, id`).map((r) => r.id as number);
  if (!ids.length) return;
  await tx`update bank.questions q set no = x.n from (select * from unnest(${ids}::bigint[]) with ordinality as t(id, n)) x
           where q.id = x.id and q.paper_id = ${paperId} and q.no <> x.n`;
}
/** 묶음의 연결 문항 번호 글자를 실제 번호로 다시 쓴다(원본 saveRegGroup: "1, 2, 3") */
export async function relink(tx: Tx, paperId: number): Promise<void> {
  await tx`update bank.bundles b set linked_nos = coalesce((select string_agg(q.no::text, ', ' order by q.no) from bank.questions q where q.bundle_id = b.id), '')
           where b.paper_id = ${paperId} and b.linked_nos is distinct from coalesce((select string_agg(q.no::text, ', ' order by q.no) from bank.questions q where q.bundle_id = b.id), '')`;
}
/** 그림·소리 번호 검사: 이 작업공간의 파일이고 종류가 맞아야(비우면 null) */
export async function mediaIn(tx: Tx, ws: string, v: unknown, kind: "image" | "audio", what: string): Promise<number | null> {
  if (v == null || v === "") return null;
  const id = numIn(v, what);
  const [m] = await tx`select kind from bank.media where id = ${id} and workspace_id = ${ws}`;
  if (!m) fail(`${josa(what, "이")} 없는 파일입니다. 다시 올려 주세요.`, 404, "not_found");
  if (m.kind !== kind) fail(`${what}에는 ${kind === "image" ? "그림" : "소리"} 파일만 넣을 수 있습니다.`);
  return id;
}

/** 문항 칸 검사(원본 14열 — 번호는 서버가 매김). 보기는 글자 배열(원본 J열 JSON) */
export interface QValues {
  section: string; sub_type: string; qtype: string; difficulty: string; score: number; title_html: string; passage_html: string;
  choices: string[]; answer: string; model_answer: string; label_type: string;
}
export function qValuesIn(v: Record<string, unknown>): QValues {
  const choices = v.choices == null ? [] : Array.isArray(v.choices) ? v.choices : fail("보기 목록이 올바르지 않습니다.");
  if (choices.length > 10) fail("보기는 10개까지입니다.");
  return {
    section: oneOf(v.section, SECTIONS, "영역"),
    sub_type: textIn(v.sub_type ?? "", 60, "세부영역", true),
    qtype: oneOf(v.qtype ?? "객관형", QTYPES, "문항 유형"),
    difficulty: oneOf(v.difficulty ?? "중", DIFFS, "난이도"),
    score: halfIn(v.score ?? 1, "배점", 1000),
    title_html: richIn(v.title_html, 20000, "질문 내용"),
    passage_html: richIn(v.passage_html, 100000, "지문 내용"),
    choices: choices.map((c, i) => richIn(c, 2000, `보기 ${i + 1}`)),
    answer: textIn(v.answer ?? "", 2000, "정답", true),
    model_answer: textIn(v.model_answer ?? "", 10000, "모범답안"),
    label_type: oneOf(v.label_type ?? "number", ["number", "alpha"] as const, "보기 번호 모양"),
  };
}
/** 시험지 하나의 문항(번호 차례) · 묶음 · 그 시험지에 올린 파일과 문항·묶음이 가리키는 파일 */
export async function paperParts(tx: Tx, ws: string, paperId: number) {
  const questions = await tx`select id::int as id, no, section, sub_type, qtype, difficulty, score::float8 as score, title_html, passage_html,
      image_media_id::int as image_media_id, choices, answer, model_answer, bundle_id::int as bundle_id, label_type, ver, updated_at
    from bank.questions where paper_id = ${paperId} order by no, id`;
  const bundles = await tx`select id::int as id, title, body_html, image_media_id::int as image_media_id, audio_media_id::int as audio_media_id,
      audio_max_play, linked_nos, sort, ver, updated_at from bank.bundles where paper_id = ${paperId} order by sort, id`;
  const media = await tx`select m.id::int as id, m.kind, m.mime, m.bytes::float8 as bytes, m.file_name, m.created_at from bank.media m
    where m.workspace_id = ${ws} and (m.paper_id = ${paperId}
      or m.id in (select image_media_id from bank.questions where paper_id = ${paperId})
      or m.id in (select image_media_id from bank.bundles where paper_id = ${paperId})
      or m.id in (select audio_media_id from bank.bundles where paper_id = ${paperId})) order by m.id`;
  return { questions, bundles, media };
}
