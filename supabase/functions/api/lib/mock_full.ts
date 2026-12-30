// 모의고사 한 회의 환산 만점(과목 만점 합계 × 비율)과 그 글 — 서버 · 화면이 같은 파일(web/src/shared/core/mock_full.ts). 순수 함수.
// 대부분 200(수학 120 + 과학 80)이지만 배점이나 비율이 다른 시험은 200 을 넘거나 못 미친다. 그런 회를 '/200' 으로 적으면 '240.0/200' 처럼 틀리게 보인다.
// 셈(환산 · 석차 · 안전선과의 차이)은 바꾸지 않는다 — 만점을 적는 자리와 선생님 알림만 이것을 쓴다.
import { round1 } from "./round1.ts";

/** 보통 만점: 처음 값(수학 100 × 1.2 + 과학 120 × 2/3) */
export const FULL = 200;
/** 환산 만점(소수 한 자리). 수학 · 과학 가운데 하나만 있는 시험은 그 과목의 환산 만점(모의고사 종합성적과 같음 — 예: 수학만 있으면 120). 비율이 잘못된 시험(conv null)과 배점이 아직 없는 시험은 200 으로 둔다 */
export function fullOf(math: number | null | undefined, sci: number | null | undefined, conv: { km: number; ks: number } | null): number {
  return conv && (math || sci) ? round1((math ?? 0) * conv.km + (sci ?? 0) * conv.ks) : FULL;
}
type Of = (round: number) => number;
/** 만점이 같은 회끼리 묶음(작은 회부터) */
function groups(rounds: number[], of: Of): [number, number[]][] {
  const by = new Map<number, number[]>();
  for (const m of [...new Set(rounds)].sort((a, b) => a - b)) by.set(of(m), [...(by.get(of(m)) ?? []), m]);
  return by.size ? [...by] : [[FULL, []]];
}
/** 짧게: '200점' — 회마다 다르면 '만점 200 · 186.7' */
export function fullShort(rounds: number[], of: Of, unit = ""): string {
  const g = groups(rounds, of);
  return g.length === 1 ? `${g[0][0]}${unit}` : `만점 ${g.map(([v]) => v).join(" · ")}`;
}
/** 풀어서: '200점 만점' — 회마다 다르면 '만점 1·2회 200점, 3회 186.7점'. rn = 회차 이름(없으면 'n회') */
export function fullWord(rounds: number[], of: Of, rn?: (m: number) => string): string {
  const g = groups(rounds, of);
  return g.length === 1 ? `${g[0][0]}점 만점` : `만점 ${g.map(([v, ms]) => `${rn ? ms.map(rn).join("·") : `${ms.join("·")}회`} ${v}점`).join(", ")}`;
}
