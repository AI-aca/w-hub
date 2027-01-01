// 온라인 진단 › 성적표(성적·온라인 진단 보기): 한 응시의 점수·영역·난이도·백분위·성취 단계·학급 추천·학급 평균·편차·코멘트.
//   원본: 성적표 화면(generateOverallComment·generateSectionComments의 백분위 · recommendClassByScore · computeClassAvg · getLowestClassAvg ·
//   recalculateStudentReportShifts). 계산은 lib/diag_calc.ts, 자료 모으기는 lib/diag_data.ts reportOf(AI 코멘트와 같은 자료).
//   앞/뒤 학생 넘기기는 화면이 응시 기록 목록(diagAttempts)의 보이는 차례로 한다 — 여기서 따로 주지 않는다.
import { defineAction } from "../../lib/registry.ts";
import { str } from "../../lib/util.ts";
import { COMMENT_KEYS, diagBlock } from "../../lib/diag_ai.ts";
import { attemptOf, DIAG, reportOf } from "../../lib/diag_data.ts";

export default [
  /** 성적표: { attempt_id, cls?(고른 학급), lowest?(최저학급 평균) } → 성적표 자료 + comment_ai(AI 코멘트를 못 만드는 까닭, 없으면 null) */
  defineAction({
    name: "diagReport", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      const r = await reportOf(tx, ws, a, str(body.cls, 40), body.lowest === true);
      return { ok: true, ...r, comment_ai: await diagBlock(tx, ws, COMMENT_KEYS) };
    },
  }),
];
