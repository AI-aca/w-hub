// 성적 › 모의고사 › 시험 설정의 문항·커트라인 칸 하나(서버 바탕 4 — S1). 칸 하나 저장(areas/mock/setup.ts·setup_cut.ts)과 표 붙여넣기(mockSetupPaste)가 같이 쓴다.
// 약속(내신 anaCell 과 같음): 화면이 '고치기 전 값(from)'을 같이 보낸다. 이미 그 값이면 그대로 성공, 그사이 다른 분이 바꿨으면 쓰지 않는다.
// 과목 전체 변경 번호(revs)로는 거절하지 않는다 — 그사이 다른 분이 점수를 넣었어도 설정 칸 저장은 된다(총괄 결정 3).
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";
import type { Subj } from "./mock_data.ts";
import { examTags, SUBJ_KO } from "./mock_data.ts";
import { tagged } from "./same_name.ts";
import { cutNameIn, type CutRow, cutTotal, itemAreaIn, itemMaxIn, itemNoIn, type ItemRow, numOrNull, sameNum, setLog } from "./mock_setup.ts";
import { josa } from "./josa.ts";

export type ItemField = "no" | "area" | "max";
export type CutField = "name" | "math" | "sci";
export const isItemField = (f: unknown): f is ItemField => f === "no" || f === "area" || f === "max";
export const isCutField = (f: unknown): f is CutField => f === "name" || f === "math" || f === "sci";
export const ITEM_FIELD_KO: Record<ItemField, string> = { no: "문항번호", area: "영역", max: "배점" };
export const CUT_FIELD_KO: Record<CutField, string> = { name: "이름", math: "수학", sci: "과학" };

type Val = string | number | null;
const numField = (f: string) => f === "max" || f === "math" || f === "sci";
/** 화면이 보낸 '고치기 전 값'을 칸 모양으로(숫자 칸: 빈칸 = null, 숫자 아님 = 맞지 않음) */
export function fromOf(f: string, from: unknown): Val {
  if (!numField(f)) return from == null ? "" : String(from);
  if (from == null || from === "") return null;
  const n = Number(from);
  return Number.isFinite(n) ? n : Number.NaN;
}
/** 붙여넣기 칸의 was(답을 잃은 앞 값들) 읽기: 20개까지, 모양이 다르면 없는 것으로 */
export const wasIn = (v: unknown): unknown[] => (Array.isArray(v) && v.length <= 20 ? v : []);
export const sameVal = (f: string, a: Val, b: Val) => (numField(f) ? sameNum(a as number | null, b as number | null) : String(a ?? "") === String(b ?? ""));

/** 문항 칸 값 검사(통째 저장 itemsIn 과 같은 규칙) */
export function itemWant(f: ItemField, v: unknown, s: Subj, areas: string[], it: ItemRow): Val {
  if (f === "no") return itemNoIn(v, s);
  if (f === "area") return itemAreaIn(v, areas, s, it.no);
  return itemMaxIn(v, s, it.no);
}
export function cutWant(f: CutField, v: unknown, c: CutRow): Val {
  if (f === "name") return cutNameIn(v, c.name);
  return numOrNull(v, `커트라인 '${c.name}' ${CUT_FIELD_KO[f]}`);
}

/** 배점을 줄이면: 이미 넣은 점수 중 새 배점을 넘는 것이 있으면 그 칸만 거절(깎지 않음, D-04) */
export async function overMax(tx: Tx, it: ItemRow, s: Subj, max: number): Promise<void> {
  if (max >= it.max) return;
  const [r] = await tx`select count(*)::int as n from assess.item_scores where item_id = ${it.id} and score > ${max}`;
  if (r.n > 0) fail(`${SUBJ_KO[s]} ${it.no}번 배점을 ${josa(String(max), "으로")} 줄이면 이미 넣은 점수 ${r.n}개가 배점을 넘습니다. 그 점수를 먼저 고쳐 주세요.`, 400, "over_max");
}

/** 새 배점을 넘는 점수 한 칸(누구 · 지금 점수) */
export interface OverCell { a: number; who: string; score: number }
/** 배점을 줄일 때 넘는 점수 목록(시험 설정 화면이 [만점으로 맞추고 저장]을 묻는 데 쓴다 — 옛 저장과 같음). 응시 줄을 잠그지 않아도 된다: 점수 저장도 시험 줄을 먼저 잠근다(examOf) */
export async function overCells(tx: Tx, examId: number, it: ItemRow, max: number): Promise<(OverCell & { center_id: number | null; keep: boolean })[]> {
  if (max >= it.max) return [];
  const rows = await tx`select x.id::int as a, x.center_id::int as center_id, x.student_id is null as keep, c.score::float as score,
                         s.name, x.student_id::text as sid
                  from assess.item_scores c join assess.attempts x on x.id = c.attempt_id left join people.students s on s.id = x.student_id
                  where c.item_id = ${it.id} and c.score > ${max} order by c.score desc, s.name, s.name_no, x.id`;
  const tags = rows.length ? await examTags(tx, examId) : {};
  return rows.map(({ name, sid, ...r }) => ({ ...r, who: name == null ? "보존용 기록" : tagged(tags, sid, name) })) as unknown as (OverCell & { center_id: number | null; keep: boolean })[];
}
/** 넘는 점수를 새 배점(만점)으로 맞춘다. 칸마다 바뀐 내역(점수)에 이전 → 이후로 남는다 */
export async function capCells(tx: Tx, examId: number, it: ItemRow, cells: OverCell[], max: number, by: string): Promise<void> {
  await tx`update assess.item_scores set score = ${max}, ver = ver + 1, updated_at = now(), updated_by = ${by} where item_id = ${it.id} and attempt_id = any(${cells.map((c) => c.a)}::bigint[])`;
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
           select ${examId}, u.a, ${it.id}, 'score', to_jsonb(u.b), to_jsonb(${max}::numeric), ${by} from unnest(${cells.map((c) => c.a)}::bigint[], ${cells.map((c) => c.score)}::numeric[]) as u(a, b)`;
}

/** 문항 칸 쓰기 + 바뀐 내역(paste = 표 붙여넣기로 바뀜) */
export async function putItem(tx: Tx, examId: number, it: ItemRow, s: Subj, f: ItemField, want: Val, by: string, paste = false): Promise<ItemRow> {
  if (f === "no") await tx`update assess.items set no = ${want as string} where id = ${it.id}`;
  else if (f === "area") await tx`update assess.items set area = ${want as string} where id = ${it.id}`;
  else await tx`update assess.items set max = ${want as number} where id = ${it.id}`;
  const next = { ...it, [f]: want } as ItemRow;
  await setLog(tx, examId, `item.${f}`, { s, no: it.no, v: it[f] }, { s, no: next.no, v: want, ...(paste ? { p: 1 } : {}) }, by, { item_id: it.id });
  return next;
}
export async function putCut(tx: Tx, examId: number, c: CutRow, f: CutField, want: Val, by: string, paste = false): Promise<CutRow> {
  const next = { ...c, [f]: want } as CutRow;
  next.total = cutTotal(next.math, next.sci);
  await tx`update assess.cutoffs set name = ${next.name}, math = ${next.math}, sci = ${next.sci}, total = ${next.total} where id = ${c.id}`;
  await setLog(tx, examId, `cutoff.${f}`, { id: c.id, name: c.name, v: c[f] }, { id: c.id, name: next.name, v: want, ...(paste ? { p: 1 } : {}) }, by);
  return next;
}
export const itemOut = (x: ItemRow) => ({ id: x.id, no: x.no, area: x.area, max: x.max });

/** 줄 옮기기(↑·↓) 공통 판단(내신 anaRowMove 와 같은 약속): over = 화면에서 바로 위(↑)·아래(↓)에 보이던 줄.
 *  돌려줌: 'done'(이미 옮겨진 상태 — 다시 보내기) · 새 순서. 그사이 순서가 바뀌었으면 409 order_changed. */
export function moveOrder(ids: number[], id: number, over: number, up: boolean): "done" | number[] {
  const i = ids.indexOf(id), j = ids.indexOf(over);
  if (i < 0 || j < 0) fail("그사이 줄이 삭제됐습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
  if (up ? i === j - 1 : i === j + 1) return "done";
  if (up ? j !== i - 1 : j !== i + 1) fail("그사이 줄 순서가 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
/** 줄 더하기 자리: after_id 없음 = 맨 끝, 0 = 맨 위, 없는 줄 = 맨 끝(moved) */
export function addAt(ids: number[], afterId: number | null): { at: number; moved: boolean } {
  if (afterId === null) return { at: ids.length, moved: false };
  if (afterId === 0) return { at: 0, moved: false };
  const i = ids.indexOf(afterId);
  return i < 0 ? { at: ids.length, moved: true } : { at: i + 1, moved: false };
}
