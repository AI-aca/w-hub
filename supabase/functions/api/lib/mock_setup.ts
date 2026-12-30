// 성적 › 모의고사: 시험 설정·바뀐 내역이 같이 쓰는 도구(서버 바탕 4). 시험 설정 통째 저장(areas/mock/exams.ts)·칸 단위 저장(areas/mock/setup*.ts)·
// 가져오기(areas/mock/import.ts)가 같은 검사·같은 잠금을 쓴다. 바뀐 내역은 새 표 없이 assess.attempt_log 에 함께 남긴다(총괄 결정 4, DB 변경 없음).
import type { Tx } from "./db.ts";
import { fail, str, strIn } from "./util.ts";
import { ITEM_NO, R9, ratioOk } from "./mock_calc.ts";
import { areasOf, convOf, type Exam, type Item, type Subj, SUBJ, SUBJ_KO } from "./mock_data.ts";

export const MAX_ITEMS = 200, MAX_CUTS = 20, MAX_AREAS = 10;

/** 숫자·숫자 글자만 숫자로(참·거짓·배열·객체는 NaN → 거절. Number(true) = 1 · Number([3]) = 3 처럼 읽히지 않게 — 검수 K5wP 낮음-1, itemMaxIn 과 같은 기준) */
const numOf = (v: unknown) => (typeof v === "number" || typeof v === "string" ? Number(v) : NaN);
export const yearOf = (v: unknown) => { const n = numOf(v); if (!Number.isInteger(n) || n < 2000 || n > 2100) fail("학년도는 2000~2100 입니다."); return n; };
export const roundOf = (v: unknown) => { const n = numOf(v); if (!Number.isInteger(n) || n < 1 || n > 99) fail("차수는 1~99 입니다."); return n; };
export const numOrNull = (v: unknown, what: string) => {
  if (v == null || v === "") return null;
  const n = numOf(v);
  if (!Number.isFinite(n) || n < 0 || n > 10000) fail(`${what} 값이 올바르지 않습니다.`);
  return n;
};
/** 환산 비율(C-05): 숫자·'.'·'/' 만, 0 보다 큰 유한한 수("1/0" 은 막음 — ratioOk). 저장은 글자 그대로 */
export function convIn(v: unknown, what: string): string {
  const s = strIn(v, 20, "환산 비율은");
  if (!ratioOk(s)) fail(`${what} 환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요.`);
  return s;
}
export function areasIn(raw: unknown, s: Subj): string[] {
  const a = (Array.isArray(raw) ? raw : []).map((x) => strIn(x, 30, "영역 이름은")).filter(Boolean);
  if (!a.length) fail(`${SUBJ_KO[s]} 영역을 하나 이상 입력하세요.`);
  if (a.length > MAX_AREAS) fail(`${SUBJ_KO[s]} 영역은 ${MAX_AREAS}개까지입니다.`);
  if (new Set(a).size !== a.length) fail(`${SUBJ_KO[s]} 영역 이름이 겹칩니다.`);
  return a;
}
/** 문항 칸 하나씩(통째 저장 itemsIn 과 같은 규칙) */
export function itemNoIn(v: unknown, s: Subj): string {
  const no = strIn(v, 20, "문항번호는");
  if (!ITEM_NO.test(no)) fail(`${SUBJ_KO[s]} 문항번호 '${no}' 는 1 또는 1-1 형식으로 입력하세요.`);
  return no;
}
/** 여러 문항을 한 번에 넣을 때: 영역 목록에 없는 영역이 있으면 몇 개이고 어느 번호인지 한 번에 알린다 */
export function areaListed(list: unknown[], areas: string[], s: Subj): void {
  const off = (list as Record<string, unknown>[]).map((x) => ({ no: String(x?.no ?? "").trim(), area: String(x?.area ?? "").trim() })).filter((x) => x.area && !areas.includes(x.area));
  if (off.length > 1) fail(`${SUBJ_KO[s]} 문항 ${off.length}개의 영역이 영역 목록에 없습니다: ${off.slice(0, 10).map((x) => `${x.no}번 '${x.area}'`).join(", ")}${off.length > 10 ? ` … (모두 ${off.length}개)` : ""}.`);
  if (off.length) itemAreaIn(off[0].area, areas, s, off[0].no);
}
export function itemAreaIn(v: unknown, areas: string[], s: Subj, no: string): string {
  const area = str(v, 30);
  if (area && !areas.includes(area)) fail(`${SUBJ_KO[s]} 문항 ${no} 의 영역 '${area}' 이 영역 목록에 없습니다.`);
  return area;
}
export function itemMaxIn(v: unknown, s: Subj, no: string): number {
  const max = Number(v ?? 0);
  if (typeof v === "boolean" || Array.isArray(v) || !Number.isFinite(max) || max < 0 || max > 999) fail(`${SUBJ_KO[s]} 문항 ${no} 의 배점이 올바르지 않습니다.`);
  return Math.round(max * 10) / 10;
}
export const subjIn = (v: unknown): Subj => { if (v !== "math" && v !== "sci") fail("과목은 math 또는 sci 입니다."); return v as Subj; };
export const cutNameIn = (v: unknown, old?: string) => {
  const n = strIn(v, 60, "커트라인 이름은", old);
  if (!n) fail("커트라인 이름을 입력하세요. 줄을 없애려면 줄 삭제를 쓰세요.");
  return n;
};
export const sameNum = (a: number | null, b: number | null) => (a == null || b == null ? a === b : R9(a) === R9(b));

/** 같은 (작업공간·학년도·차수)를 만드는 쓰기(시험 만들기·설정에서 학년도·차수 바꾸기·엑셀 가져오기)를 차례로 처리한다.
 *  셋이 겹쳐도 뒤 요청은 앞 요청이 만든 시험을 보고 409 로 끝난다(유일 색인 오류 500 이 나지 않게, 4-C 검수 L-1·4-D). 트랜잭션이 끝나면 풀린다. */
export async function lockRound(tx: Tx, ws: string, year: number, round: number): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`mock-round|${ws}|${year}|${round}`}))`;
}
export async function dupRound(tx: Tx, ws: string, year: number, round: number, except = 0): Promise<void> {
  const [d] = await tx`select id from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active'
                       and school_year = ${year} and round = ${round} and id <> ${except}`;
  if (d) fail(`${year}학년도 ${round}차 시험이 이미 있습니다.`, 409, "conflict");
}
export async function ensureSections(tx: Tx, examId: number): Promise<void> {
  for (const [i, s] of SUBJ.entries()) {
    await tx`insert into assess.sections (assessment_id, key, name, sort) values (${examId}, ${s}, ${SUBJ_KO[s]}, ${i})
             on conflict (assessment_id, key) do nothing`;
  }
}

/** 바뀐 내역 한 줄(assess.attempt_log). 시험 설정 기록은 attempt_id 없이, 문항 칸은 item_id 와 함께. 문항·응시 줄을 지우기 전에 남긴다(지우면 번호 칸이 비워짐). */
export async function setLog(tx: Tx, examId: number, field: string, before: unknown, after: unknown, by: string, ref: { attempt_id?: number; item_id?: number } = {}): Promise<void> {
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
           values (${examId}, ${ref.attempt_id ?? null}, ${ref.item_id ?? null}, ${field}, ${tx.json((before ?? null) as never)}, ${tx.json((after ?? null) as never)}, ${by})`;
}

/** 시험 설정이 바뀔 때마다: 시험 변경 번호(ver)를 올려 다른 선생님 화면(5초 확인 mockRev)이 알아채게 한다. 문항이 바뀐 과목은 과목 변경 번호(rev)도 올린다
 *  (옛 통째 저장이 문항을 바꿀 때와 같음 — 옛 화면의 통째 저장은 그 과목 rev 로 충돌을 본다). 돌려줌: 새 ver */
export async function bumpExam(tx: Tx, examId: number, by: string, subj: Subj[] = []): Promise<number> {
  for (const s of new Set(subj)) await tx`update assess.sections set rev = rev + 1 where assessment_id = ${examId} and key = ${s}`;
  const [r] = await tx`update assess.assessments set ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${examId} returning ver`;
  return r.ver as number;
}

export interface ItemRow extends Item { sort: number }
/** 한 과목의 문항(화면 순서) */
export async function itemRows(tx: Tx, examId: number, s: Subj): Promise<ItemRow[]> {
  return await tx`select i.id::int as id, i.no, i.area, i.max::float as max, i.sort from assess.items i join assess.sections sec on sec.id = i.section_id
                  where i.assessment_id = ${examId} and sec.key = ${s} order by i.sort, i.id` as unknown as ItemRow[];
}
export async function sectionId(tx: Tx, examId: number, s: Subj): Promise<number> {
  await ensureSections(tx, examId);
  const [r] = await tx`select id::int as id from assess.sections where assessment_id = ${examId} and key = ${s}`;
  return r.id as number;
}
export interface CutRow { id: number; name: string; math: number | null; sci: number | null; total: number | null }
export async function cutRows(tx: Tx, examId: number): Promise<CutRow[]> {
  return await tx`select id::int as id, name, math::float as math, sci::float as sci, total::float as total
                  from assess.cutoffs where assessment_id = ${examId} order by sort, id` as unknown as CutRow[];
}
/** 순서 다시 쓰기(0·1·2…): table = 문항이나 커트라인 */
export async function writeSort(tx: Tx, table: "items" | "cutoffs", ids: number[]): Promise<void> {
  if (!ids.length) return;
  const ords = ids.map((_, i) => i);
  if (table === "items") await tx`update assess.items x set sort = u.o from unnest(${ids}::bigint[], ${ords}::int[]) as u(id, o) where x.id = u.id`;
  else await tx`update assess.cutoffs x set sort = u.o from unnest(${ids}::bigint[], ${ords}::int[]) as u(id, o) where x.id = u.id`;
}
export const cutTotal = (m: number | null, s: number | null) => (m == null && s == null ? null : (m ?? 0) + (s ?? 0));

/** 화면 시험 한 장의 exam 부분과 같은 모양(mockGet 의 exam) */
export async function examPart(tx: Tx, e: Exam) {
  const secs = await tx`select key, rev from assess.sections where assessment_id = ${e.id}`;
  const rev = (k: Subj) => Number(secs.find((x) => x.key === k)?.rev ?? 0);
  const [who] = await tx`select coalesce(name, '') as name from core.users where email = ${e.updated_by}`;
  return {
    id: e.id, school_year: e.school_year, round: e.round, title: e.title, date: e.date ?? "", conv: convOf(e), memo: String(e.config?.memo ?? ""),
    areas: { math: areasOf(e, "math"), sci: areasOf(e, "sci") }, in_mock_total: e.in_mock_total, ver: e.ver, revs: { math: rev("math"), sci: rev("sci") },
    updated_at: e.updated_at, updated_by: e.updated_by, updated_by_name: who?.name ?? "",
  };
}
