// 모의고사 한 회의 환산 만점(과목 만점 합계 × 비율)과 그 글 — 서버 · 화면이 같은 파일(web/src/shared/core/mock_full.ts). 순수 함수.
// 대부분 200(수학 120 + 과학 80)이지만 배점이나 비율이 다른 시험은 200 을 넘거나 못 미친다. 그런 회를 '/200' 으로 적으면 '240.0/200' 처럼 틀리게 보인다.
// 환산 · 석차 · 안전선과의 차이는 바꾸지 않는다 — 만점을 적는 자리와 선생님 알림, 지원 판단의 폭과 그 풀이 글(spanAt · pvSpan · pvPaper)이 이것을 쓴다.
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

/** 지원 판단의 폭: 200점 만점에서 b 점인 폭을 그 만점에 맞춘 점수(만점 240 이면 10 → 12). 판단(weekly_admit.ts)과 풀이 글이 이것 하나를 쓴다 */
export const spanAt = (b: number, full: number): number => full === FULL ? b : b * full / FULL;
/** 근접 · 소신의 폭 글: 200점 만점이면 10점 · 20점, 만점이 다르면 그 만점에 맞춘 점수, 줄마다 만점이 다르면 만점의 5% · 10% */
export function pvSpan(xs: ({ m: number | null; full?: number } | null | undefined)[]): { near: string; far: string; pct: boolean } {
  const fs = new Set(xs.filter((x) => x?.m != null).map((x) => x!.full ?? FULL)), pct = fs.size > 1, full = fs.size === 1 ? [...fs][0] : FULL;
  const of = (b: number) => pct ? `만점의 ${b / FULL * 100}%` : `${round1(spanAt(b, full))}점`;
  return { near: of(10), far: of(20), pct };
}
/** 총점은 넘고 수학만 모자란 학생의 판단(종이 · 화면 같은 글) */
export const MATH_NEAR = "총점은 넘고 수학만 모자라면 근접입니다.";
/** 합격 안전선(학교별 커트라인)의 뜻 — 원장님 답 01-03, 모의고사 성적표와 같은 말. 리포트 종이 · 화면이 이 글 하나를 쓴다 */
export const LINE_WHY = "최근 5개년 2단계 지필 통과 실적 기준";
/** 종이(리포트)의 판단 풀이 */
export function pvPaper(xs: Parameters<typeof pvSpan>[0], /** 총점만 보던 때(01-03 앞)의 종이 */ old = false): string {
  const w = pvSpan(xs), sign = w.pct ? "" : "−";
  return `안전: 안전선 이상${old ? "" : "(환산 총점과 수학 환산 모두)"} · 근접: ${sign}${w.near} 이내 · 소신: ${sign}${w.far} 이내 · 도전: 그 아래${old ? "" : `. ${MATH_NEAR}`}`;
}
