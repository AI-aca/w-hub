// 실전특강 시험(eval_rounds·eval_parts·eval_scores) 입력 검사 — areas/weekly/exam.ts 가 쓴다(짜임 문서 3절·부록 A7).
import { fail, numOpt, numVal, str } from "./util.ts";
import { ymdDate } from "./scope.ts";

export const STATES = ["응시", "미응시", "빼기"];
export const CATS = ["수학", "과학"];
export const BASIS = ["course", "all"];
/** 지난 회차가 없을 때 새 회차 칸 기본 구성(기록표: 수학 총점 한 칸 · 과학 네 과목) */
export const DEFAULT_PARTS = [
  { label: "수학", category: "수학", max_score: 100 }, { label: "물리", category: "과학", max_score: 30 }, { label: "화학", category: "과학", max_score: 30 },
  { label: "생명", category: "과학", max_score: 30 }, { label: "지구", category: "과학", max_score: 30 },
];

/** 점수 값: 빈 값 = null, 0 ~ 만점, 소수 첫째 자리 */
export function scoreIn(v: unknown, max: number): number | null {
  if (v == null || v === "") return null;
  const n = numVal(v, "점수는 숫자로 넣으세요.");
  if (!Number.isFinite(n) || n < 0) fail("점수는 0 이상입니다.");
  if (n > max) fail(`만점(${max})을 넘을 수 없습니다.`);
  return Math.round(n * 10) / 10;
}

export interface PartIn { id: number | null; label: string; category: string; max: number; on_date: string | null }
export function partsIn(raw: unknown): PartIn[] {
  if (!Array.isArray(raw) || !raw.length) fail("시험 칸을 하나 이상 넣으세요.");
  const arr = raw as unknown[];
  if (arr.length > 12) fail("시험 칸은 12개까지입니다.");
  const out = arr.map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const label = str(o.label, 40);
    if (!label || [...label].length > 20) fail("칸 이름은 1~20자입니다.");
    const category = str(o.category, 4);
    if (!CATS.includes(category)) fail("칸 갈래는 수학·과학 중 하나입니다.");
    const max = numVal(o.max_score, "만점을 넣으세요.");
    if (!Number.isFinite(max) || max <= 0 || max > 1000) fail("만점은 0보다 크고 1000 이하입니다.");
    return { id: numOpt(o.id, "칸 번호"), label, category, max: Math.round(max * 10) / 10, on_date: o.on_date == null || o.on_date === "" ? null : ymdDate(o.on_date) };
  });
  if (new Set(out.map((p) => p.label)).size !== out.length) fail("칸 이름이 겹칩니다.");
  return out;
}

