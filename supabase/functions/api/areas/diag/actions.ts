// 온라인 진단 › 평가·채점(영역 scores_diag)과 고정 PC 응시 서버 동작 묶음 — handler.ts 는 이 파일과 exam.ts 를 들인다(문제은행은 areas/bank/actions.ts).
// 권한(55번 대조표 :281 · :353, 결정 등록부 56:332 Q-14 — 원본 관리자 코드 영역 = 온라인 진단 편집, 항목 171 서버 권한 표): 보기 = 응시 기록 ·
//   편집 = 성적표·통계·응시 관리(코드 발급·폐기·이어하기)·채점 관리·점수 직접 넣기·코멘트·학급 평균·응시 기록 고치기·지우기 · 관리 = AI 지시문(prompts.ts).
// 응시 동작 6개(exam.ts)는 로그인 없이 — 문지기 lib/diag_exam.ts(허용 목록·시간 칸 지우기·비밀 칸 지우기). handler.ts 가 diagExam 으로 따로 들인다.
import sessions from "./sessions.ts";
import grade from "./grade.ts";
import attempts from "./attempts.ts";
import manual from "./manual.ts";
import report from "./report.ts";
import comments from "./comments.ts";
import classavg from "./classavg.ts";
import stats from "./stats.ts";
import prompts from "./prompts.ts";

export default [...sessions, ...grade, ...attempts, ...manual, ...report, ...comments, ...classavg, ...stats, ...prompts];
