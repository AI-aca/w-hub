// 온라인 진단 › 문제은행(영역 bank)과 진단 학급 목록 서버 동작 묶음 — handler.ts 는 이 파일 하나만 들인다.
// 권한(55번 대조표 :281 · :353, 결정 등록부 56:332 Q-14 '권한 배분은 원문대로' — 원본 마스터 코드 영역 = 문제은행 관리, 항목 171 서버 권한 표):
//   보기 = 시험지 목록·학급 목록·파일 보기(문제은행 보기 또는 성적 온라인 진단 보기)·문항 목록(문제은행 보기) — 채점·성적·점수 직접 넣기 화면이 읽음(총괄 결정) ·
//   그 밖(문항·묶음·파일·시험지 만들기·고치기·복사·지우기·되살리기·비우기·휴지통·학급 목록 고치기·설정) = 관리. 영역이 꺼져 있으면(ready = false) 원장만(lib/registry.ts).
// 원본: 옛 온라인 진단 사이트(대조표 docs/인수인계/55_8단계_온라인진단_원본대조표.md). 계산 lib/diag_calc.ts · 공용 lib/bank_data.ts · 파일 lib/bank_media.ts.
import papers from "./papers.ts";
import questions from "./questions.ts";
import bundles from "./bundles.ts";
import media from "./media.ts";
import config from "./config.ts";
import classes from "./classes.ts";
import bulk from "./bulk.ts";
import ai from "./ai.ts";
import trash from "./trash.ts";

export default [...papers, ...questions, ...bundles, ...media, ...config, ...classes, ...bulk, ...ai, ...trash];
