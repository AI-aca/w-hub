// 원본(결과 화면 함수)을 '평균 반올림 한 가지'만 바꿔 불러 온다 — 일부러 다름 C-05 둘째(총괄 결정 12-24, 문서 53).
//   원본은 평균의 소수 둘째 자리가 정확히 5 일 때(73.3 · 68.6 → 70.95) 컴퓨터 소수 오차로 가끔 0.1 낮게(70.9) 보인다. W-HUB 는 손셈과 같게(71).
//   그래서 원본의 반올림 식(round(평균×10)÷10) 자리만 origRound 로 바꾼다: 둘째 자리가 정확히 5 인 평균만 올리고, 그 밖의 값은 원본 식 그대로 —
//   다른 까닭으로 0.1 이 어긋나면(묶음 · 거르기 · 자리 틀림) 대조 시험이 그대로 실패한다. 원본 파일은 손대지 않는다.
//   점수는 소수 한 자리 · 한 묶음 수천 명 아래라, 둘째 자리가 5 가 아닌 평균은 경계에서 1/20000 넘게 떨어져 있다(1e-9 로 잡히지 않는다).
import { readFileSync } from "node:fs";

/** 평균의 소수 둘째 자리가 정확히 5 인가(뒤는 모두 0) */
export const isTie = (v: number): boolean => Math.abs(Math.abs(v * 10 % 1) - 0.5) < 1e-9;
export const SEEN = { tie: 0, up: 0 };
/** 원본 식 그대로. 정확히 .x5 인 평균만 손셈처럼 올림 */
export function origRound(v: number): number {
  const o = Math.round(v * 10) / 10;
  if (!isTie(v)) return o;
  const up = (Math.floor(v * 10) + 1) / 10;
  SEEN.tie++;
  if (up !== o) SEEN.up++;
  return up;
}

/** result_original.js 를 읽어 반올림 자리 셋(f1 · 센터/학교 평균 선 · 한 학생 평균 선)만 바꾼 원본 함수들 */
// deno-lint-ignore no-explicit-any
export function resultOriginal(): any {
  let s = readFileSync(new URL("./result_original.js", import.meta.url), "utf8");
  const swap = (a: string, b: string, n: number) => {
    const c = s.split(a).length - 1;
    if (c !== n) throw new Error(`원본에 '${a}' 가 ${c}번(기대 ${n}번) — 원본 파일이 바뀌었는지 보세요`);
    s = s.split(a).join(b);
  };
  swap("Math.round(x * 10) / 10", "origRound(x)", 1);
  swap("Math.round(x.avg * 10) / 10", "origRound(x.avg)", 2);
  swap("Math.round(a * 10) / 10", "origRound(a)", 1);
  const names = [...s.matchAll(/^export const (\w+)/gm)].map((m) => m[1]);
  const tail = /^export \{([^}]*)\};\s*$/m.exec(s);
  if (!tail) throw new Error("원본의 내보내기 줄이 없습니다");
  s = s.replace(tail[0], "").replace(/^export const /gm, "const ");
  return new Function("origRound", `${s}\nreturn { ${[...names, tail[1].trim()].join(", ")} };`)(origRound);
}
