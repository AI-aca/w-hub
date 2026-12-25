// 온라인 진단 › 통계 › 학생 통계의 점수 셈(화면 없이 시험할 수 있게 stats_students.ts 에서 따로 둠)
import { round1 } from "../../shared/core/round1";

/** 점수 = 총점의 평균(문항 통계 · 성적표와 같은 셈). 받는 줄은 모두 채점이 끝나 총점이 있다 */
export const scoreOf = (list: { total: number }[]): number => (list.length ? round1(list.reduce((a, r) => a + r.total, 0) / list.length) : 0);
