// 입시(영역 admission) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(6-3: 생기부 진단 학생 목록·한 명 진단, 6-4: 진단지 3종, 6-5: 일괄 올리기·진단·설정, 6-6: 합격 사례, 6-8: 과학고 쪽 학생 목록 칸·입학요강·기출·설정, 6-9: 자소서 선생님 화면, 6-10: 예상질문·옛 과학고 채점 근거, 6-11: 학생 링크 화면 — 로그인 없는 학생용 동작은 studentpage.ts 에만, 품질 1차: 진단·원본 PDF 숨기기 hide.ts · 엑셀 백업 backup.ts).
import students from "./students.ts";
import records from "./records.ts";
import diagnose from "./diagnose.ts";
import report from "./report.ts";
import bulk from "./bulk.ts";
import settings from "./settings.ts";
import exemplars from "./exemplars.ts";
import sci from "./sci.ts";
import materials from "./materials.ts";
import sciset from "./sciset.ts";
import essay from "./essay.ts";
import interview from "./interview.ts";
import scibasis from "./scibasis.ts";
import studentpage from "./studentpage.ts";
import hide from "./hide.ts";
import backup from "./backup.ts";

export default [...students, ...records, ...diagnose, ...report, ...bulk, ...settings, ...exemplars, ...sci, ...materials, ...sciset, ...essay, ...interview, ...scibasis, ...studentpage, ...hide, ...backup];
