// 실전특강 관리 대상 '반 하위 5'(옛 집중관리) 고르기 — 서버(weekly/focus.ts focusTop)와 화면(class/dash.ts 평가 표 '집중관리' 칸)이 같이 쓴다.
//   반이 6명 이상이면 최종 종합점수가 가장 낮은 5명(지금대로).
//   반이 5명 이하이면 반 평균보다 낮은 학생만(많아도 5명). 반 평균과 같은 점수는 잡지 않는다(원장님 12-22 18번 — 작은 반은 모두가 하위 5 가 되던 것).
//   반 인원 = 평가가 있는 학생(최종 점수가 있는 줄) 수, 반 평균 = 그 학생들 최종 점수의 평균(평가 표 '반 평균'과 같음).
//   같은 점수는 받은 목록 차례(서버는 반 · 이름 · 같은 이름 번호 차례로 줌).

import { R9 } from "./round1.ts";

export const FOCUS_N = 5;
/** 반 평균과 같은지 볼 때의 오차(평균을 나눗셈으로 구해 생기는 아주 작은 차이) */
const EPS = 1e-9;

export function focusPick<T extends { final: number | null }>(list: T[]): T[] {
  const rows = list.filter((r) => r.final != null);
  const low = [...rows].sort((a, b) => R9(a.final!) - R9(b.final!));
  if (rows.length > FOCUS_N) return low.slice(0, FOCUS_N);
  if (!rows.length) return [];
  const avg = rows.reduce((s, r) => s + r.final!, 0) / rows.length;
  return low.filter((r) => r.final! < avg - EPS);
}

/** 과목 하위 3(맡은 반 · 과목): 그 과목 반 평균보다 낮은 학생 가운데 가장 낮은 셋. 반 인원과 상관없이 평균과 같거나 높은 학생은 잡지 않는다
 *  (총괄 결정 12-25 — 작은 반에서 평균보다 훨씬 높은 학생도 미조치로 잡히던 것). 같은 점수는 받은 목록 차례 */
export const LOW_N = 3;
export function lowPick<T>(list: T[], of: (r: T) => number | null | undefined): T[] {
  const rows = list.filter((r) => of(r) != null);
  if (!rows.length) return [];
  const avg = rows.reduce((s, r) => s + of(r)!, 0) / rows.length;
  return rows.filter((r) => of(r)! < avg - EPS).sort((a, b) => R9(of(a)!) - R9(of(b)!)).slice(0, LOW_N);
}

/** 화면 설명 글(관리 대상 '어떤 학생이 여기 나오나요?') */
export const FOCUS_RULE = ["반에서 아래 5명: 총점이 반에서 가장 낮은 5명입니다. 반이 5명 이하이면 반 평균보다 낮은 학생만 나옵니다.", "과목에서 아래 3명: 그 과목 점수가 반 평균보다 낮은 학생 가운데 가장 낮은 3명입니다."];
