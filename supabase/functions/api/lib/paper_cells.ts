// 문항 입력 자동 저장(칸·줄 단위) 공통 — areas/analysis/cells.ts 가 쓴다. 표: 0014(시험·문항) + 0019(바뀐 내역 exam_analysis.paper_log).
//   시험 = exam_analysis.papers(번호 id·저장 표시 ver), 문항 줄 = exam_analysis.paper_questions(번호 id·순서 seq).
//   줄 번호(id)는 칸 저장·줄 옮기기·되돌리기 동안 그대로 둔다(순서를 바꿀 때도 같은 번호로 다시 넣음, overriding system value).
//   옛 통째 저장(anaSave)·직전 저장본 되돌리기(anaRestore)·일괄 가져오기(anaImport)는 줄을 새로 만들어 번호가 바뀐다 —
//   그 뒤 옛 번호로 온 칸 저장은 '줄 없음'(deleted)으로 돌려주고 화면이 새로 받는다. 셋 다 바뀐 내역에 '통째 바뀜'(logWhole)을 남겨
//   그 앞 기록의 되돌리기를 막는다(시험 내용을 통째로 바꾸는 서버 안 길은 이 셋과 엑셀로 올리기뿐 — writePaper·writeOrder 를 쓰는 곳 전체를 훑음).
//   바뀐 내역 = exam_analysis.paper_log(0019, 칸·줄마다 한 줄 — 성적 입력의 assess.attempt_log 처럼 따로 된 표).
//   core.audit_log(원장님 관리 › 변경 기록)에는 사람·시험·날짜(한국 시각)마다 '문항 입력' 한 줄만 남긴다 — 칸마다 쓰면 최근 500줄이 밀려서.
// 잠금 순서(옛 저장과 같음, lib/paper_scope.ts): 시험 열쇠(advisory) → 시험 줄(for update) → 문항 줄.
import type { Tx } from "./db.ts";
import { type AreaAccess, inCenters } from "./perm.ts";
import { chars, fail, numIn } from "./util.ts";
import { subjectIn } from "./naesin_scope.ts";
import { foldNote, PAPER_LIMIT, QF, type QField, type Question, tagUnit } from "./paper_calc.ts";
import { noteLeft, readNote, settleNotes } from "./paper_notes.ts";
import { lockKey, type PaperKey, textIn } from "./paper_scope.ts";

/** core.audit_log 에 남기는 묶음 한 줄의 동작 이름(사람·시험·날짜마다 한 줄). 첫 화면 '이어서 하기'는 paper_log 에서 읽는다(lib/home_recent.ts) */
export const CELL_ACTION = "문항 입력";
/** 시험 칸(줄 밖): 작성자·총평·비고 */
export const PAPER_FIELDS = ["author", "comment", "memo"] as const;
export type PaperField = typeof PAPER_FIELDS[number];
export const PAPER_FIELD_KO: Record<PaperField, string> = { author: "작성자", comment: "총평", memo: "비고" };
export const Q_KO: Record<QField, string> = { no: "번호", form: "형태", source: "출처", qtype: "유형", unit: "단원", difficulty: "난이도", variant: "변형 유무", content: "세부 내용", note: "비고" };
const LIM: Record<QField, number> = { no: 20, form: 60, source: 60, qtype: 60, unit: 100, difficulty: 60, variant: 60, content: PAPER_LIMIT.content, note: PAPER_LIMIT.content };
const PLIM: Record<PaperField, number> = { author: PAPER_LIMIT.author, comment: PAPER_LIMIT.comment, memo: PAPER_LIMIT.memo };

export interface QRow extends Question { id: number; seq: number }
export interface SheetPaper { id: number; author: string; comment: string; memo: string; ver: number; updated_at: string; by_name: string }
export interface Opened { key: PaperKey; paper: SheetPaper }

export const isQField = (v: unknown): v is QField => (QF as readonly string[]).includes(String(v));
export const isPaperField = (v: unknown): v is PaperField => (PAPER_FIELDS as readonly string[]).includes(String(v));

/** 번호 하나(정수 ≥ 1). 참·거짓·배열·빈 글자·소수·숫자 아닌 글자는 아님(lib/util.ts numIn) */
export const idIn = (v: unknown, what: string): number => numIn(v, what);
/** 줄 번호(없으면 null = 시험 칸) */
export const qIdIn = (v: unknown): number | null => (v == null || v === "" || v === 0 ? null : idIn(v, "줄 번호"));

const paperSel = (tx: Tx) => tx`p.id::int as id, p.author, p.comment, p.memo, p.ver, p.updated_at, coalesce(nullif(u.name, ''), p.legacy_by, '') as by_name`;

/** 시험 번호로 열기: 작업공간 · 학교의 센터가 지금 운영·사용 중 · 계정 센터 범위 안(lib/paper_scope.ts paperSchool 과 같은 조건).
 *  lock = 쓰기: 시험 열쇠 잠금 → 시험 줄 잠금(옛 저장과 같은 순서). 없거나 지워졌으면 404 */
export async function paperById(tx: Tx, ws: string, access: AreaAccess, v: unknown, lock = false): Promise<Opened> {
  const id = idIn(v, "시험 번호");
  const [p] = await tx`select p.id::int as id, p.school_id::int as school_id, s.name as school, s.level, s.center_id::int as center_id, c.kind, c.active,
                              p.school_year, p.subject, p.grade, p.semester, p.period
                       from exam_analysis.papers p join org.schools s on s.id = p.school_id join org.centers c on c.id = s.center_id
                       where p.id = ${id} and p.workspace_id = ${ws}`;
  if (!p) fail("없는 시험입니다. 다른 분이 삭제했을 수 있습니다. 다시 불러오세요.", 404, "not_found");
  if (p.kind !== "current" || !p.active) fail("지금 운영 중인 센터의 학교가 아닙니다.");
  if (!inCenters(access, p.center_id)) fail("담당 센터가 아닙니다.", 403, "forbidden");
  const subj = await subjectIn(tx, p.center_id, p.subject);
  const key: PaperKey = { school_id: p.school_id, school: p.school, center_id: p.center_id, level: p.level, year: p.school_year, subject: subj.name, layout: subj.layout,
    grade: p.grade, semester: p.semester, period: p.period };
  if (lock) await lockKey(tx, key);
  const [row] = lock
    ? await tx`select ${paperSel(tx)} from exam_analysis.papers p left join core.users u on u.email = p.updated_by where p.id = ${id} for update of p`
    : await tx`select ${paperSel(tx)} from exam_analysis.papers p left join core.users u on u.email = p.updated_by where p.id = ${id}`;
  if (!row) fail("없는 시험입니다. 다른 분이 삭제했을 수 있습니다. 다시 불러오세요.", 404, "not_found");
  if (lock) await settleNotes(tx, id);
  return { key, paper: row as unknown as SheetPaper };
}

/** 시험의 문항 줄(순서대로, 번호 포함). 비고(note)는 세부 내용으로 합쳐(0054) 화면 · 기록에는 늘 빈 값으로 준다 — 표에 남은 옛 값은 건드리지 않는다. 아직 안 옮긴 비고는 메모로 함께 읽는다(lib/paper_notes.ts) */
export const qRows = async (tx: Tx, paperId: number): Promise<QRow[]> =>
  ((await tx`select id::int as id, seq, no, form, source, qtype, unit, difficulty, variant, content, ${noteLeft(tx)} as note
            from exam_analysis.paper_questions where paper_id = ${paperId} order by seq`) as unknown as QRow[]).map(readNote);

/** 시험 칸 다시 읽기(저장 뒤 화면에 돌려줄 값) */
export async function paperNow(tx: Tx, id: number): Promise<SheetPaper> {
  const [row] = await tx`select ${paperSel(tx)} from exam_analysis.papers p left join core.users u on u.email = p.updated_by where p.id = ${id}`;
  return row as unknown as SheetPaper;
}

/** 저장 표시 +1(다른 분 화면이 anaStamp 로 알아챔 — 옛 통째 저장도 같은 칸을 봄) */
export async function bumpPaper(tx: Tx, id: number, by: string): Promise<number> {
  const [r] = await tx`update exam_analysis.papers set ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${id} returning ver`;
  return r.ver as number;
}

/** 문항 칸 값 정리(옛 통째 저장 questionsIn 과 같은 규칙: 제어 문자 빼고 앞뒤 공백 정리, 한도 넘으면 거절, 단원은 개정 표시) */
export function qValue(f: QField, v: unknown, k: PaperKey, where: string): string {
  const s = textIn(v, LIM[f], `${where} ${Q_KO[f]}`);
  if (f !== "unit") return s;
  const u = tagUnit(s, k.year, k.grade);
  if (u.length > LIM.unit) fail(`${where} 단원은 ${LIM.unit}자까지입니다.`);
  return u;
}
export const paperValue = (f: PaperField, v: unknown): string => textIn(v, PLIM[f], PAPER_FIELD_KO[f]);

/** 번호 말고 모두 빈 줄인가(옛 통째 저장은 이런 줄을 뺐다 — 출제 통계·문항 수에 들어가지 않게 자동 저장도 지운다) */
export const blankRow = (q: Partial<Question>): boolean => QF.every((f) => f === "no" || !String(q[f] ?? ""));
/** 문항 칸만(옛 기록 · 저장본에 비고가 따로 있으면 세부 내용으로 합친 것 — lib/paper_calc.ts foldNote) */
export const pickQ = (q: Partial<Question>): Question => foldNote(Object.fromEntries(QF.map((f) => [f, String(q[f] ?? "")])) as Question);

/** 줄 이름(바뀐 내역·오류 글): '3번째 줄(번호 3)' */
export function rowLabel(rows: QRow[], id: number, q?: Partial<Question>): string {
  const i = rows.findIndex((r) => r.id === id);
  const no = String(q?.no ?? rows[i]?.no ?? "");
  return `${i >= 0 ? `${i + 1}번째 줄` : "줄"}${no ? `(번호 ${no})` : ""}`;
}

/** 줄 순서를 다시 쓴다: 지금 줄을 모두 지우고 주어진 순서로 같은 번호(id)를 지켜 다시 넣는다(seq 1부터).
 *  seq 는 1~200 · 시험 안에서 겹치지 않음이라 자리 바꾸기를 update 로 하면 중간에 겹친다 — 200줄까지라 지우고 다시 넣는다.
 *  id 가 없는 줄(새 줄)은 새 번호를 받는다. 남아 있던 옛 비고 값(note)은 같은 번호의 줄에 그대로 둔다(0054 를 되돌릴 때 쓰는 값). 돌려줌 = 새 줄 번호(넣은 순서대로) */
export async function writeOrder(tx: Tx, paperId: number, list: { id?: number; q: Question }[]): Promise<number[]> {
  if (list.length > PAPER_LIMIT.questions) fail(`문항은 ${PAPER_LIMIT.questions}개까지입니다(지금 ${list.length}개).`, 400, "too_many");
  const notes = new Map((await tx`select id::int as id, note from exam_analysis.paper_questions where paper_id = ${paperId} and note <> ''`).map((r) => [r.id as number, r.note as string]));
  await tx`delete from exam_analysis.paper_questions where paper_id = ${paperId}`;
  const keep = list.map((x, i) => ({ ...x, seq: i + 1 })).filter((x) => x.id);
  if (keep.length) {
    await tx`insert into exam_analysis.paper_questions (id, paper_id, seq, no, form, source, qtype, unit, difficulty, variant, content, note) overriding system value
             select * from unnest(${keep.map((x) => x.id!)}::bigint[], ${keep.map(() => paperId)}::bigint[], ${keep.map((x) => x.seq)}::int[],
               ${keep.map((x) => x.q.no)}::text[], ${keep.map((x) => x.q.form)}::text[], ${keep.map((x) => x.q.source)}::text[], ${keep.map((x) => x.q.qtype)}::text[],
               ${keep.map((x) => x.q.unit)}::text[], ${keep.map((x) => x.q.difficulty)}::text[], ${keep.map((x) => x.q.variant)}::text[],
               ${keep.map((x) => x.q.content)}::text[], ${keep.map((x) => notes.get(x.id!) ?? x.q.note)}::text[])`;
  }
  const out: number[] = [];
  for (const [i, x] of list.entries()) {
    if (x.id) { out.push(x.id); continue; }
    const [n] = await tx`insert into exam_analysis.paper_questions ${tx({ paper_id: paperId, seq: i + 1, ...x.q } as unknown as Record<string, string>)} returning id::int as id`;
    out.push(n.id as number);
  }
  return out;
}

/** 0019 표(exam_analysis.paper_log)가 있는지. 서버 함수가 0019 보다 먼저 나가도 첫 화면(이어서 하기)이 멈추지 않게 확인한다(lib/naesin_rows.ts naesinReady 와 같은 방식).
 *  있다는 답만 기억한다(0019 를 나중에 실행하면 다음 요청부터 바로 씀) */
let has0019 = false;
export async function paperLogReady(tx: Tx): Promise<boolean> {
  if (has0019) return true;
  const [r] = await tx`select to_regclass('exam_analysis.paper_log') is not null as ok`;
  has0019 = r.ok === true;
  return has0019;
}

/** 바뀐 내역 한 줄. field: 문항 칸 이름 · 시험 칸(author·comment·memo) · '' 줄 생김/없어짐 · '#order' 자리 · '*' 엑셀로 올리기(통째) */
export interface CellLog { paper_id: number; q_id: number | null; field: string; kind: string; before: unknown; after: unknown; label: string; client_key?: string }
export async function logCell(tx: Tx, ws: string, by: string, d: CellLog): Promise<void> {
  await tx`insert into exam_analysis.paper_log (workspace_id, paper_id, q_id, field, kind, before, after, label, client_key, email)
           values (${ws}, ${d.paper_id}, ${d.q_id}, ${d.field}, ${d.kind}, ${tx.json((d.before ?? null) as never)}, ${tx.json((d.after ?? null) as never)},
                   ${d.label.slice(0, 100)}, ${d.client_key ?? ""}, ${by})`;
  // 관리 › 변경 기록에는 묶음 한 줄: 이 사람이 이 시험을 오늘(한국 시각) 처음 고쳤을 때만. (email, at desc) 색인(0019)으로 찾는다
  const [had] = await tx`select 1 from core.audit_log where email = ${by} and at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
                           and workspace_id = ${ws} and area = 'analysis' and action = ${CELL_ACTION} and detail->>'paper_id' = ${String(d.paper_id)} limit 1`;
  if (had) return;
  const [k] = await tx`select p.school_year || '학년도 ' || s.name || ' ' || p.grade || '학년 ' || p.semester || '학기 ' || p.period || ' ' || p.subject as key
                       from exam_analysis.papers p join org.schools s on s.id = p.school_id where p.id = ${d.paper_id}`;
  await tx`insert into core.audit_log (email, workspace_id, area, action, detail)
           values (${by}, ${ws}, 'analysis', ${CELL_ACTION}, ${tx.json({ paper_id: d.paper_id, key: k?.key ?? "" } as never)})`;
}

/** 시험 내용을 통째로 바꾸는 길(줄 번호가 모두 바뀜): 옛 통째 저장(anaSave)·직전 저장본 되돌리기(anaRestore)·일괄 가져오기(anaImport).
 *  셋 다 areas/analysis/papers.ts writePaper 를 거치고, writePaper 가 이 '통째 바뀜' 기록(field '*')을 남긴다 — 검수 Z7mK 중간-1.
 *  바뀐 내역에 보이고(되돌리기 없음: 직전 저장본 되돌리기가 대신), 그 앞의 모든 기록은 '최근 기록부터'에 걸려 못 되돌린다.
 *  엑셀로 올리기(anaUpload, kind upload)도 field '*' 이지만 이것은 되돌릴 수 있다(올리기 전 내용 전체를 남김).
 *  시험지 AI 분석 확정(anaAiConfirm, kind ai — 0033 이 허용 값을 넓힘)도 writePaper 를 거치는 통째 바뀜이다(되돌리기 없음). */
export const WHOLE_KINDS = ["save", "restore", "import", "ai"] as const;
export type WholeKind = typeof WHOLE_KINDS[number];
const WHOLE_KO: Record<WholeKind, string> = { save: "통째 저장", restore: "직전 저장본 되돌리기", import: "일괄 가져오기", ai: "AI 분석 확정" };
export interface WholeSum { n: number; comment_chars: number; author: string }
export const wholeSum = (n: number, comment: string, author: string): WholeSum => ({ n, comment_chars: chars(comment), author });
/** 통째 바뀜 기록. 0019 전이면 남기지 않는다(옛 화면의 저장은 그대로 돌게 — 그때는 core.audit_log 의 옛 기록이 막이 노릇) */
export async function logWhole(tx: Tx, ws: string, by: string, paperId: number, kind: WholeKind, before: WholeSum | null, after: WholeSum): Promise<void> {
  if (!(await paperLogReady(tx))) return;
  await tx`insert into exam_analysis.paper_log (workspace_id, paper_id, q_id, field, kind, before, after, label, email)
           values (${ws}, ${paperId}, null, '*', ${kind}, ${tx.json((before ?? null) as never)}, ${tx.json(after as never)}, ${WHOLE_KO[kind]}, ${by})`;
}

/** 바뀐 내역 한 줄(paper_log)을 읽은 모양 */
export interface LogRow extends CellLog { id: number; at: string; email: string }
export const logSel = (tx: Tx) => tx`id::int as id, paper_id::int as paper_id, q_id::int as q_id, field, kind, before, after, label, client_key, email, at`;

/** 줄 하나의 모양(바뀐 내역에 남기는 것): 내용 + 바로 위 줄 번호(0 = 맨 위) + 그때 자리 */
export interface RowSnap { q: Question; after_id: number; seq: number }
export function snapOf(rows: QRow[], id: number): RowSnap | null {
  const i = rows.findIndex((r) => r.id === id);
  if (i < 0) return null;
  return { q: pickQ(rows[i]), after_id: i > 0 ? rows[i - 1].id : 0, seq: i + 1 };
}

/** 새 시험 만들기(열쇠, 빈 내용). 같은 열쇠가 이미 있으면 그 시험. 새로 만들 때는 사용 중 과목만(옛 저장과 같음) */
export async function ensurePaper(tx: Tx, ws: string, k: PaperKey, by: string): Promise<{ id: number; ver: number; created: boolean }> {
  await lockKey(tx, k);
  const [p] = await tx`select id::int as id, ver from exam_analysis.papers where workspace_id = ${ws} and school_id = ${k.school_id} and school_year = ${k.year}
                         and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}`;
  if (p) return { id: p.id as number, ver: p.ver as number, created: false };
  await subjectIn(tx, k.center_id, k.subject, true);
  const [n] = await tx`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period, created_by, updated_by)
                       values (${ws}, ${k.school_id}, ${k.year}, ${k.subject}, ${k.grade}, ${k.semester}, ${k.period}, ${by}, ${by}) returning id::int as id, ver`;
  return { id: n.id as number, ver: n.ver as number, created: true };
}
