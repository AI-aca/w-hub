// 주간 기록 항목 점수(원장님 기록표 산식, 짜임 문서 7절 · 총괄 결정 D1·D2·D6). 순수 함수 — 과목 종합(evaluate)도 같은 함수를 쓰면 화면끼리 숫자가 같다.
//   과제: 넣은 칸의 A5·B3·C1·D0 평균 × 20, 하나도 없으면 0 — 기록표 IFERROR((A×5+B×3+C×1)/COUNTA, 0) × 20
//   적극성: 넣은 칸의 A5·B3·C1 평균 × 20, 하나도 없으면 0
//   복습 테스트: '빼기' 차수는 빼고, 미응시 = 0, 점수 없는 칸은 안 셈(기록표 AVERAGE), 셀 것이 없으면(모두 빼기여도) 0 — 기록표는 '2차만 반영' 학생의 2차가 비면 0
export const kstToday = (now = Date.now()): string => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

const PT: Record<string, number> = { A: 5, B: 3, C: 1, D: 0 };
function gradeAvg(vals: string[], allowD: boolean): number {
  const ok = vals.filter((v) => v in PT && (allowD || v !== "D"));
  return ok.length ? ok.reduce((s, v) => s + PT[v], 0) / ok.length * 20 : 0;
}
/** 과제 점수. scale = 평가 설정의 과제 등급 → 점수(hw_scale, 기본 A 100 · B 60 · C 20 · D 0). 기본값이면 기록표 식 그대로((A×5+B×3+C×1)/개수 × 20 — 소수 끝자리까지 같게),
 *  다른 값이면 등급 점수 ÷ 20 을 같은 차례로 더한다(같은 식에 넣는 값만 바뀜) */
export function hwScore(vals: string[], scale?: Record<string, number> | null): number {
  if (!scale) return gradeAvg(vals, true);
  const pt = (g: string) => Number(scale[g] ?? (PT[g] ?? 0) * 20) / 20;
  const ok = vals.filter((v) => v in PT);
  return ok.length ? ok.reduce((s, v) => s + pt(v), 0) / ok.length * 20 : 0;
}
export const gradeScore = (vals: string[]): number => gradeAvg(vals, false);

export function reviewScore(xs: ({ score: number | null; state: string } | null)[]): number {
  const live = xs.filter((x): x is { score: number | null; state: string } => !!x && x.state !== "빼기");
  const vals = live.filter((x) => x.state === "미응시" || x.score != null).map((x) => (x.state === "미응시" ? 0 : x.score!));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
}
