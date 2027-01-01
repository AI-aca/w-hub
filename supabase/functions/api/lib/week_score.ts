// 주간 기록 항목 점수(원장님 기록표 산식, 짜임 문서 7절 · 총괄 결정 D1·D2·D6). 순수 함수 — 과목 종합(evaluate)도 같은 함수를 쓰면 화면끼리 숫자가 같다.
//   과제: 넣은 칸의 A5·B3·C1·D0 평균 × 20, 하나도 없으면 0 — 기록표 IFERROR((A×5+B×3+C×1)/COUNTA, 0) × 20
//   발표(act_mode grade): 넣은 칸의 0~5점 평균 × 20, 하나도 없으면 0 — 전에 든 A · B · C 는 5 · 3 · 1 로 읽는다
//   복습 테스트: 점수가 적힌 칸만 평균(원장님 답 12-31 — 비면 안 본 것), 전에 '빼기' · '미응시'로 둔 칸도 안 본 것. 셀 것이 없으면(모두 빼기여도) null — 0점이 아니라 안 본 것이라 그 몫을 뺀다(원장님 12-31. 기록표는 0 — 일부러 다름)
export const kstToday = (now = Date.now()): string => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

const PT: Record<string, number> = { A: 5, B: 3, C: 1, D: 0 };
const avg20 = (xs: number[]): number => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length * 20 : 0);
/** 과제 점수. scale = 평가 설정의 과제 등급 → 점수(hw_scale, 기본 A 100 · B 60 · C 20 · D 0). 기본값이면 기록표 식 그대로((A×5+B×3+C×1)/개수 × 20 — 소수 끝자리까지 같게),
 *  다른 값이면 등급 점수 ÷ 20 을 같은 차례로 더한다(같은 식에 넣는 값만 바뀜) */
export function hwScore(vals: string[], scale?: Record<string, number> | null): number {
  if (!scale) return avg20(vals.filter((v) => v in PT).map((v) => PT[v]));
  const pt = (g: string) => Number(scale[g] ?? (PT[g] ?? 0) * 20) / 20;
  return avg20(vals.filter((v) => v in PT).map(pt));
}
/** 발표를 0~5점으로 넣는 학기(act_mode grade)의 한 칸 값(원장님 답 12-31). 전에 든 A · B · C 는 고쳐 쓰지 않고 읽을 때만 5 · 3 · 1 로, 새로 넣은 숫자는 records.act 에 있다 */
export const ACT_MAX = 5;
export const actPoint = (g: unknown, n: unknown): number | null => (g === "A" || g === "B" || g === "C" ? PT[g] : n == null ? null : Math.min(ACT_MAX, Number(n)));
export const actScore = avg20;

/** 셈에 드는 복습 점수: 전에 '빼기' · '미응시'로 둔 칸은 셈하지 않는다(null). 저장된 점수와 표시는 그대로이고, 화면과 엑셀은 그 점수를 '평균에서 뺌'이라고 함께 보인다(leftOut) */
export const seenScore = (x: { score: number | null; state: string }): number | null => (x.state === "응시" ? x.score : null);
/** 점수는 있는데 평균에서 뺀 칸인가. 점수를 실제로 바꾸면 응시가 되어 평균에 든다(같은 점수를 다시 저장하는 것으로는 안 됨 — areas/weekly/review.ts · lib/week_test.ts) */
export const leftOut = (x: { score: number | null; state: string }): boolean => x.score != null && x.state !== "응시";
/** 본 점수의 평균. 하나도 없으면 null — 0점이 아니라 안 본 것(원장님 12-31) */
export function reviewScore(xs: ({ score: number | null; state: string } | null)[]): number | null {
  const vals = xs.map((x) => (x ? seenScore(x) : null)).filter((v): v is number => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
