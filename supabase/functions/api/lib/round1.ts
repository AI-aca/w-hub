// 소수 한 자리 반올림 — 점수 · 평균을 보이는 곳은 모두 이 함수 하나(서버 · 화면이 같은 파일).
// 컴퓨터 소수는 80.85 를 80.8499…, 70.95 를 70.9499… 로 들고 있을 때가 있어 그대로 반올림하면 손셈(80.9 · 71.0)보다 0.1 낮게 보인다.
//   소수 끝자리 오차(10억 분의 1 아래)만 걷어 낸 뒤 반올림한다. 셈 값 자체는 바꾸지 않는다(보이는 자리에서만).
/** 셈 오차를 걷어 낸 값(아홉째 자리) — 손셈으로 같은 점수끼리 견줄 때(석차 · 차례) */
export const R9 = (x: number): number => Math.round(x * 1e9) / 1e9;
/** 소수 한 자리로 반올림한 수 */
export const round1 = (v: number): number => Math.round(v * 10 + 1e-9) / 10;
/** 소수 한 자리 글자('80.0'). 값이 없으면 '-' */
export const fix1 = (v: number | null | undefined): string => (v == null || Number.isNaN(v) ? "-" : round1(v).toFixed(1));
/** 비율(%): 정수 반올림 · 소수 한 자리. 11.5 / 20 = 57.5% 를 컴퓨터는 57.4999… 로 들고 있어 그대로 반올림하면 손셈(58%)보다 낮다. 전체가 0 이면 0 */
export const pct0 = (part: number, whole: number): number => (whole > 0 ? Math.round(part / whole * 100 + 1e-9) : 0);
export const pct1 = (part: number, whole: number): number => (whole > 0 ? round1(part / whole * 100) : 0);
/** 부호를 붙인 차이('+1.2' · '−0.5'). 0.0 으로 보이는 차이는 빼기로 적지 않는다 */
export const sign1 = (v: number | null | undefined): string =>
  (v == null || Number.isNaN(v) ? "" : (v >= 0 || round1(-v) === 0 ? "+" : "−") + fix1(Math.abs(v)));
/** 안전선과의 차이를 적을 소수 자릿수. 보통 한 자리. 한 자리로 적으면 판단의 경계(0 · −10 · −20, weekly_admit.ts PVL)로 보이지만 실제로는 그 아래인 값은
 *  경계가 아닌 것이 보일 때까지 늘린다 — 보이는 숫자와 판단이 어긋나지 않게: −10.03 을 '−10.0 · 소신'이 아니라 '−10.03 · 소신'(틀139) */
export const gapDigits = (m: number): number => {
  const x = Math.abs(R9(m)), edge = m < 0 ? [0, 10, 20] : [0], b = edge.find((e) => x > e && round1(x) === e);
  let d = 1;
  if (b != null) while (d < 9 && Number(x.toFixed(d)) === b) d++;
  return d;
};
/** 안전선과의 차이 글. 0.0 으로 반올림되지만 딱 같지는 않으면 부호 대신 말로 적는다 — "+0.0" 옆에 판단 "근접"이 놓여 어긋나 보이지 않게(틀139). 딱 같으면 '0.0' */
export const lineGap = (m: number | null | undefined): string => {
  if (m == null || Number.isNaN(m)) return "-";
  if (R9(m) === 0) return "0.0";
  if (round1(Math.abs(m)) === 0) return m > 0 ? "0.1 미만 넘음" : "0.1 미만 모자람";
  const d = gapDigits(m);
  return d === 1 ? sign1(m) : `−${Math.abs(m).toFixed(d)}`;
};
/** 같은 점수 같은 석차(1,1,3): 1 + 나보다 높은 점수 수. 셈 차례가 달라 끝자리만 다른 같은 점수는 같은 석차 */
export const rankAmong = (vals: number[], v: number): number => { const x = R9(v); return 1 + vals.filter((y) => R9(y) > x).length; };
