// 규칙을 말하는 글 가운데 셈과 함께 가야 하는 것(목록 26번 · 총괄 01-02): 글만 바뀌거나 셈만 바뀌면 tests/server/rule_words_test.ts 가 진다.
//   그림틀(lit)이 없는 파일이라 서버 시험이 그대로 읽는다. ev = 시험 이름(shared/core/class_words EV).

/** 관리 대상 [어떤 학생이 여기 나오나요?]의 경보 줄(서버 lib/weekly_alerts.ts computeAlerts) */
export const alertLines = (ev: string, c: { drop: number; gap: number; rep: number; days: number }): string[] => [
  `경보: ${ev} 점수가 반 평균과 견주어 지난번보다 ${c.drop}점 이상 내려간 학생`,
  `경보: ${ev} 점수가 반 평균보다 ${c.gap}점 이상 낮은 학생`,
  `경보: 테스트 점수가 ${c.rep}번 이어서 내려가고, 그사이 모두 ${c.drop}점 이상 떨어진 학생`,
  `경보: 과제 C · D 나 노트 미흡이 ${c.rep}주 이어진 학생(한 주에 같은 과목 수업이 둘이면 한 번으로 셉니다)`,
  `경보: 최근 수업 3번 가운데 ${c.rep}번 결석하거나 지각한 학생`,
  `조치 기록은 수업 날(시험 경보는 시험 날)부터 ${c.days}일 안에 씁니다.`];

/** 경보를 셈하는 때 — 저장할 때 만들어 두는 것이 아니라 부를 때마다 지금 기록으로(서버 weekly/focus.ts alertsCalc). 시험 = tests/server/weekly_test.ts */
export const ALERT_WHEN = "경보는 화면을 열 때마다 그때까지 저장된 기록으로 다시 셈합니다. 기록을 고치면 경보도 생기거나 없어집니다.";

/** 사용 안내 › 규칙 · 셈 설명의 경보 조건 가운데 횟수로 세는 세 줄: [이름, 조건, 처음 값] */
export const REP_RULES: [string, string, string][] = [
  ["테스트", "정한 횟수만큼 이어서 내려가고, 그사이 떨어진 점수가 모두 정한 점수(위치 하락과 같은 값) 이상", "2회(연속 횟수) · 15점"],
  ["과제", "C·D가 정한 횟수만큼 이어짐(한 주에 같은 과목 수업이 둘이면 한 번으로 셈)", "2회(연속 횟수)"],
  ["노트", "미흡이 정한 횟수만큼 이어짐(한 주에 같은 과목 수업이 둘이면 한 번으로 셈)", "2회(연속 횟수)"]];

/** 같은 표의 '기한 지남' 줄: [조건, 처음 값] */
export const DUE_RULE: [string, string] = ["수업 날(시험 경보는 시험 날)부터 정한 날 수 안에 조치 기록이 없으면 ‘조치 전 · 2일 지남’처럼 바뀝니다.", "7일(조치 기한)"];

/** 학생 상세 강점 · 보완할 점이 비었을 때(evaltext.ts strengths 의 기준) */
export const SW_NONE = { good: "강점으로 볼 만큼 높은 항목이 아직 없습니다", bad: "보완할 점으로 볼 만큼 낮은 항목이 없습니다" };
export const swRule = (ev: string): string =>
  `반 평균과의 차이가 과목 · ${ev} · 테스트는 3점, 과제는 9점, 발표는 3점(반 평균의 20%가 더 크면 그 값) 이상일 때 나옵니다. ${ev} 흐름은 처음과 마지막 회가 6점 이상 다를 때, 노트는 미흡 횟수로 봅니다.`;

/** 학생 상세 맨 아래: 과목 점수(서버 lib/weekly_eval.ts) */
export const SCORE_WAY = "과목 점수는 위의 항목별 점수를 정한 비율로 더한 뒤 노트 감점을 뺀 것입니다.";

/** 반별 성적 표 머리의 같은 말 */
export const SCORE_HEAD = "과목 점수는 100점 만점(항목별 점수를 정한 비율로 더하고 노트 감점을 뺌)";

/** 학생 리포트 종이 성적표 아래: 환산 총점(서버 lib/exam_calc.ts examStats). full = '200점 만점' 꼴 */
export const convWay = (full: string): string => `환산 총점 = 수학과 과학 점수를 정한 비율로 바꿔 더한 것 (${full}, 기본은 수학 120점 + 과학 80점)`;
/** 같은 줄: 합계 · 만점(원장님 결정 12-29 — 안 본 과목은 0점) */
export const SUM_WAY = "합계·만점은 그 회차 시험의 모든 과목이고, 안 본 과목은 0점으로 셉니다";
