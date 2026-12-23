// 화면에 보이는 수 글자: 셈에서 생긴 소수 꼬리(6 × 0.4 = 2.4000000000000004, 15 − 12.6 = 2.4000000000000004)를 떼고 보인다.
//   셈 값은 바꾸지 않는다(보이는 자리에서만 부른다). 소수 여섯째 자리에서 반올림 — 원래 있던 소수(0.25 · 12.5)는 그대로.
//   null · NaN 은 빈 글자(부르는 쪽이 '-' 등을 정함).
export function numText(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "";
  const r = Math.round(v * 1e6) / 1e6;
  return String(Object.is(r, -0) ? 0 : r);
}
