// 분석 › 문항(영역 analysis) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(5-D).
import papers from "./papers.ts";
import settings from "./settings.ts";
import spell from "./spell.ts";
import cells from "./cells.ts"; // 문항 입력 자동 저장(새 [내신] 메뉴 화면용, 서버 바탕 3)
import cellsLog from "./cells_log.ts"; // 문항 입력 바뀐 내역·한 건 되돌리기

export default [...papers, ...settings, ...spell, ...cells, ...cellsLog];
