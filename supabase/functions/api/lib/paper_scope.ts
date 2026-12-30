// 문항 분석(분석 영역) 공통 검사 — 시험 열쇠·문항 칸·저장본 모양. 5-D.
//   시험 하나 = 학교 × 학년도 × 과목 × 학년 × 학기 × 중간/기말(원본 §3-1). 센터는 학교가 정한다(학교의 센터가 계정 범위 안이어야 함).
import type { Tx } from "./db.ts";
import { type AreaAccess, inCenters } from "./perm.ts";
import { eun, fail } from "./util.ts";
import { periodIn, semIn, subjectIn, yearIn } from "./naesin_scope.ts";
import { foldNote, PAPER_LIMIT, publicContent, QF, type Question, tagUnit } from "./paper_calc.ts";
import { josa } from "./josa.ts";
import { noteLeft, readNote, settleNotes } from "./paper_notes.ts";

export interface PaperKey {
  school_id: number; school: string; center_id: number; level: "중" | "고";
  year: number; subject: string; layout: string; grade: number; semester: number; period: "중간" | "기말";
}

const intIn = (v: unknown, what: string): number => {
  const n = Number(v);
  if (typeof v === "boolean" || Array.isArray(v) || v === "" || v == null || !Number.isSafeInteger(n) || n < 1) fail(`${josa(what, "을")} 고르세요.`);
  return n;
};

/** 학교 하나: 이 작업공간·지금 운영 센터·계정 범위 안, 중·고 학교 */
export async function paperSchool(tx: Tx, ws: string, access: AreaAccess, v: unknown) {
  const id = intIn(v, "학교");
  const [s] = await tx`select s.id::int as id, s.name, s.level, s.center_id::int as center_id, c.kind, c.active
                       from org.schools s join org.centers c on c.id = s.center_id where s.id = ${id} and s.workspace_id = ${ws}`;
  if (!s) fail("작업공간에 없는 학교입니다.", 404, "not_found");
  if (s.level !== "중" && s.level !== "고") fail("중학교·고등학교만 문항 분석을 합니다.");
  if (s.kind !== "current" || !s.active) fail("지금 운영 중인 센터의 학교가 아닙니다.");
  if (!inCenters(access, s.center_id)) fail("담당 센터가 아닙니다.", 403, "forbidden");
  return s as { id: number; name: string; level: "중" | "고"; center_id: number };
}

/** 시험 열쇠(학교·학년도·과목·학년·학기·시험). newOnly = 새로 만들 때는 사용 중 과목만 */
export async function paperKey(tx: Tx, ws: string, access: AreaAccess, b: Record<string, unknown>, activeOnly = false): Promise<PaperKey> {
  const s = await paperSchool(tx, ws, access, b.school_id);
  const grade = Number(b.grade);
  if (![1, 2, 3].includes(grade)) fail("학년은 1~3 입니다.");
  const subj = await subjectIn(tx, s.center_id, b.subject, activeOnly);
  return { school_id: s.id, school: s.name, center_id: s.center_id, level: s.level, year: yearIn(b.school_year), subject: subj.name, layout: subj.layout,
    grade, semester: semIn(b.semester), period: periodIn(b.period) };
}

/** 같은 시험 열쇠의 저장·되돌리기·삭제를 한 줄로 세운다(시험이 아직 없을 때도). 잠금 순서: 열쇠 → 시험 줄(for update) → 직전 저장본 */
export const lockKey = (tx: Tx, k: PaperKey) =>
  tx`select pg_advisory_xact_lock(hashtext(${`paper|${k.school_id}|${k.year}|${k.subject}|${k.grade}|${k.semester}|${k.period}`}))`;

export interface PaperRow { id: number; author: string; comment: string; memo: string; ver: number; updated_at: string; by_name: string; legacy_by: string }

/** 열쇠로 시험 하나(없으면 null). lock = 시험 줄 잠금(for update) */
export async function paperOf(tx: Tx, ws: string, k: PaperKey, lock = false): Promise<PaperRow | null> {
  const lockSql = lock ? tx`for update of p` : tx``;
  const [p] = await tx`select p.id::int as id, p.author, p.comment, p.memo, p.ver, p.updated_at, p.legacy_by,
                              coalesce(nullif(u.name, ''), p.legacy_by, '') as by_name
                       from exam_analysis.papers p left join core.users u on u.email = p.updated_by
                       where p.workspace_id = ${ws} and p.school_id = ${k.school_id} and p.school_year = ${k.year} and p.subject = ${k.subject}
                         and p.grade = ${k.grade} and p.semester = ${k.semester} and p.period = ${k.period} ${lockSql}`;
  if (p && lock) await settleNotes(tx, p.id as number);
  return (p as unknown as PaperRow) ?? null;
}

/** 화면이 보던 저장 표시(ver) · 시험 번호(id). 없으면 null = 견주지 않음(옛 화면), 0 = 화면이 볼 때 없던 시험 */
export const baseIn = (v: unknown): number | null => (v == null || v === "" ? null : Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : fail("저장 표시가 올바르지 않습니다."));
/** 화면이 연 것과 지금 시험이 다른가: 저장 표시(ver) 또는 시험 번호(base_id 를 보냈을 때) */
export const moved = (p: PaperRow | null, base: number | null, baseId: number | null) =>
  base !== null && ((p?.ver ?? 0) !== base || (baseId !== null && (p?.id ?? 0) !== baseId));

/** 문항(차례대로). 비고는 세부 내용으로 합쳐(0054, 아직 안 옮긴 것은 lib/paper_notes.ts) 늘 빈 값 */
export const questionsOf = async (tx: Tx, paperId: number): Promise<Question[]> =>
  ((await tx`select no, form, source, qtype, unit, difficulty, variant, content, ${noteLeft(tx)} as note from exam_analysis.paper_questions
            where paper_id = ${paperId} order by seq`) as unknown as Question[]).map(readNote);

export interface BackupData { author: string; comment: string; memo: string; questions: Question[]; saved_at: string; saved_by: string }

export async function backupOf(tx: Tx, ws: string, k: PaperKey) {
  const [b] = await tx`select id::int as id, data, backup_at from exam_analysis.paper_backups where workspace_id = ${ws} and school_id = ${k.school_id}
                       and school_year = ${k.year} and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}`;
  return b ? { id: b.id as number, data: b.data as BackupData, backup_at: b.backup_at as string } : null;
}

/** 화면에 보일 저장본 요약(글 내용은 빼고) */
export const backupInfo = (b: Awaited<ReturnType<typeof backupOf>>) =>
  b ? { saved_at: b.data.saved_at, saved_by: b.data.saved_by || "", n: (b.data.questions || []).length, backup_at: b.backup_at } : null;

/** 직전 저장본 덮어쓰기(시험 열쇠당 1개) */
export async function putBackup(tx: Tx, ws: string, k: PaperKey, data: BackupData, by: string) {
  await tx`insert into exam_analysis.paper_backups (workspace_id, school_id, school_year, subject, grade, semester, period, data, backup_at, backup_by)
           values (${ws}, ${k.school_id}, ${k.year}, ${k.subject}, ${k.grade}, ${k.semester}, ${k.period}, ${tx.json(data as never)}, now(), ${by})
           on conflict (school_id, school_year, subject, grade, semester, period)
           do update set data = excluded.data, backup_at = excluded.backup_at, backup_by = excluded.backup_by`;
}

const LIM: Record<string, number> = { no: 20, form: 60, source: 60, qtype: 60, unit: 100, difficulty: 60, variant: 60, content: PAPER_LIMIT.content, note: PAPER_LIMIT.content };
/** 글 하나 정리: 제어 문자 빼고 앞뒤 공백 정리, 한도를 넘으면 자르지 않고 거절(어디가 넘었는지 알려 줌) */
export function textIn(v: unknown, max: number, what: string): string {
  // deno-lint-ignore no-control-regex
  const s = v == null ? "" : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (s.length > max) fail(`${eun(what)} ${max.toLocaleString()}자까지입니다(지금 ${s.length.toLocaleString()}자).`);
  return s;
}

/** 문항 목록 검사: 200개까지, 칸 한도, 번호 말고 모두 빈 줄은 뺌(새 시험의 빈 5줄), 단원에 개정 표시(tagUnits) */
/** 줄마다 다듬은 문항(빈 줄 포함 — 제어 문자를 지우고 trim, 단원 꼬리표) */
function cleanRows(v: unknown, year: number, grade: number): Question[] {
  if (!Array.isArray(v)) fail("문항 목록이 올바르지 않습니다.");
  return (v as unknown[]).map((raw, i) => {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const q = foldNote(Object.fromEntries(QF.map((f) => [f, textIn(o[f], LIM[f], `${i + 1}번째 줄 ${f === "content" ? "세부 내용" : f === "note" ? "비고" : f}`)])) as Question); // 비고가 오면(엑셀 · 새로 고치지 않은 화면) 세부 내용 뒤에
    if (q.note) fail(`${i + 1}번째 줄은 비고를 세부 내용에 합치면 ${LIM.content.toLocaleString()}자를 넘습니다. 글을 줄여 주세요.`);
    q.unit = tagUnit(q.unit, year, grade);
    if (q.unit.length > LIM.unit) fail(`${i + 1}번째 줄 단원은 ${LIM.unit}자까지입니다.`);
    return q;
  });
}
/** 빈 줄이 아닌지(번호 밖 칸에 다듬은 값이 하나라도 있음) */
const filled = (q: Question): boolean => QF.some((f) => f !== "no" && q[f]);
/** 줄마다 남는지(questionsIn 이 빼는 빈 줄은 false) — 확정 때 범주처럼 줄에 딸린 값의 차례를 questionsIn 결과와 맞출 때 */
export const keptRows = (v: unknown, year: number, grade: number): boolean[] => cleanRows(v, year, grade).map(filled);
export function questionsIn(v: unknown, year: number, grade: number): Question[] {
  const list = cleanRows(v, year, grade).filter(filled);
  if (list.length > PAPER_LIMIT.questions) fail(`문항은 ${PAPER_LIMIT.questions}개까지입니다(지금 ${list.length}개).`);
  return list;
}

export const keyText = (k: PaperKey) => `${k.year}학년도 ${k.school} ${k.grade}학년 ${k.semester}학기 ${k.period} ${k.subject}`;
export const sameQs = (a: Question[], b: Question[]) => a.length === b.length && a.every((q, i) => QF.every((f) => (q[f] || "") === (b[i][f] || "")));

const lf = (s: string): string => s.replace(/\r\n?/g, "\n").trim();
export const memoOf = (content: string): string => lf(content.trim().slice(publicContent(content).length));
/** 문항을 통째로 바꿀 때(엑셀 · 가져오기 · AI 확정 · 통째 저장) 있던 메모('[메모]' 줄부터)를 말없이 지우지 않는다.
 *  있던 메모 한 줄마다 새 줄 하나를 짝짓는다(새 줄 하나는 한 번만, 메모는 글 전체가 같을 때만 남은 것):
 *  ① 세부 내용과 메모가 같은 줄(번호도 같은 것 먼저, 그다음 번호만 밀린 것) ② 세부 내용은 고쳤어도 번호와 메모가 같은 줄 ③ 번호와 세부 내용이 그대로인데 메모가 없는 줄 → 메모를 이어 붙임.
 *  짝이 없는 메모(다른 문항에 우연히 같은 글이 있는 것 포함)는 lost(문항 번호)로 돌려준다 */
export function keepMemo(old: Question[], next: Question[]): { questions: Question[]; lost: string[] } {
  const questions = [...next], used = new Set<number>(), pub = (q: Question) => lf(publicContent(q.content));
  const take = (ok: (x: Question) => boolean): number => { const i = next.findIndex((x, j) => !used.has(j) && ok(x)); if (i >= 0) used.add(i); return i; };
  const rows = old.map((q) => ({ q, memo: memoOf(q.content), text: pub(q), at: -1 })).filter((r) => r.memo);
  const pair = (f: (r: typeof rows[number]) => number) => { for (const r of rows) if (r.at < 0) r.at = f(r); };
  pair((r) => take((x) => x.no === r.q.no && memoOf(x.content) === r.memo && pub(x) === r.text));
  pair((r) => (r.text ? take((x) => memoOf(x.content) === r.memo && pub(x) === r.text) : -1));
  pair((r) => take((x) => x.no === r.q.no && memoOf(x.content) === r.memo));
  pair((r) => {
    if (r.q.content.length > PAPER_LIMIT.content) return -1; // 이어 붙이면 한도를 넘음(paper_notes.ts readNote) → 묻는다
    const i = take((x) => x.no === r.q.no && !memoOf(x.content) && pub(x) === r.text);
    if (i >= 0) questions[i] = { ...next[i], content: r.q.content };
    return i;
  });
  return { questions, lost: rows.filter((r) => r.at < 0).map((r) => (r.q.no ? `${r.q.no}번` : "번호 없는 줄")) };
}
/** 없어질 메모가 있으면 저장하지 않고 묻게 한다(memo_ok = 사람이 보고 그대로 하라고 함). 화면은 첫 줄로 묻고(web memo_ask.ts), 새로 고치지 않은 옛 화면에는 두 줄이 다 보인다 */
export function askMemo(lost: string[], okd: unknown): void {
  if (lost.length && okd !== true) fail(`적어 둔 메모 ${lost.length}줄(${lost.slice(0, 10).join(", ")}${lost.length > 10 ? " …" : ""})이 새 내용의 같은 문항에 없습니다.\n저장하지 않았습니다. 화면을 새로 고친 뒤 다시 해 주세요.`, 409, "memo_lost");
}
