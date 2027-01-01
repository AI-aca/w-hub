// 온라인 진단의 긴 목록(채점 관리 · 응시 관리): 처음에는 최근 것부터 STEP 건, 화면의 [더 불러오기]가 want 를 늘려 다시 부른다(MAX 까지).
//   쪽을 이어 붙이지 않고 늘려서 다시 받는다 — 그사이 제출 · 삭제가 끼어도 빠지거나 겹치는 줄이 없고, 저장 뒤 다시 불러와도 펼친 만큼 그대로다.
//   거르기(연도 · 기간 · 시험지)는 자르기 전에 DB 에서 한다. 전체 수(total)를 함께 줘 잘린 것을 화면이 말한다.
import { testDateIn } from "./diag_data.ts";

export const STEP = 500, MAX = 5000;
/** 화면이 바라는 줄 수: 안 보내거나 이상한 값이면 STEP */
export const wantIn = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) ? Math.min(MAX, Math.max(STEP, v)) : STEP);
/** 줄마다 딸려 온 전체 수(n)를 떼어 목록 하나로 */
export function cut<T extends Record<string, unknown>>(rows: readonly T[]): { rows: Omit<T, "n">[]; total: number } {
  return { rows: rows.map(({ n: _n, ...r }) => r), total: Number(rows[0]?.n ?? 0) };
}
/** 이날 뒤 응시만(한국 날짜 글자). 없으면 기간을 안 거름 */
export const sinceIn = (v: unknown): string | null => testDateIn(v);
