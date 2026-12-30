// 표의 줄 차례 한 규칙(원장님 12-30): 값이 빈 줄은 작은 것부터 · 큰 것부터 어느 쪽이든 맨 아래. 칸 머리를 눌러 정렬하는 표는 모두 이 함수를 쓴다
/** 빈 값: 없음 · 빈 글 · 화면에 빈 칸 대신 적는 '-' · 셀 수 없는 수 */
export const isBlank = (v: unknown): boolean => v == null || (typeof v === "number" ? Number.isNaN(v) : typeof v === "string" && /^\s*[-~]?\s*$/.test(v));
/** 두 값의 차례(desc = 큰 것부터). 수는 수끼리, 나머지는 가나다순. 둘 다 비었거나 같으면 0 — 앞 차례 그대로 */
export function blankLast(x: string | number | null | undefined, y: string | number | null | undefined, desc: boolean): number {
  const a = isBlank(x), b = isBlank(y);
  if (a || b) return Number(a) - Number(b);
  const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
  return desc ? -r : r;
}
