// 분석 › 문항(영역 analysis) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(5-D).
import papers from "./papers.ts";
import settings from "./settings.ts";
import spell from "./spell.ts";
import cells from "./cells.ts"; // 문항 입력 자동 저장(새 [내신] 메뉴 화면용, 서버 바탕 3)
import cellsLog from "./cells_log.ts"; // 문항 입력 바뀐 내역·한 건 되돌리기
import homepage from "./homepage.ts"; // 문항 리포트 → 홈페이지로 보내기(항목 99)
import ai from "./ai.ts"; // 시험지 사진·PDF 올려 분석: 시작·올림·진행·회전·미스매칭·다시·취소·쪽 그림(항목 150)
import aiReview from "./ai_review.ts"; // 시험지 사진·PDF 올려 분석: 검수 초안·원문 고치기·확정·지시문(항목 150)
import aiCfg from "./ai_cfg.ts"; // 시험지 사진·PDF 올려 분석: 대상 과목·단원 설명·한글 변환 전용 내려받기(항목 150, 0037)

export default [...papers, ...settings, ...spell, ...cells, ...cellsLog, ...homepage, ...ai, ...aiReview, ...aiCfg];
