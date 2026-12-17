// 응시 화면 묶음 머리의 문항 번호 범위(paper.ts 가 씀 — 화면 없이 시험하려고 따로 둠: tests/server/diag_dates_test.ts).

/** 묶음에 든 문항 번호 범위(원본 renderBundleLeft 14952: '[1~3]', 하나면 '[1]') — 묶음 질문 앞에 붙는다.
 *  번호가 이어지지 않으면 '[1,2,5]'(최솟값~최댓값으로 쓰면 3·4번도 묶음처럼 보인다 — 검수 Rv285 5, 원본과 일부러 다름) */
export function bundleRange(qs: { no: string | number; bundle_id?: string | null }[], bundleId: string): string {
  const nos = [...new Set(qs.filter((x) => x.bundle_id === bundleId).map((x) => Number(x.no)).filter((n) => Number.isFinite(n)))].sort((a, b) => a - b);
  if (!nos.length) return "";
  const lo = nos[0], hi = nos[nos.length - 1];
  if (lo === hi) return `[${lo}]`;
  return hi - lo + 1 === nos.length ? `[${lo}~${hi}]` : `[${nos.join(",")}]`;
}
