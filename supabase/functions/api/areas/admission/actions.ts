// 입시(영역 admission) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(6-3: 생기부 진단 학생 목록·한 명 진단, 6-4: 진단지 3종, 6-5: 일괄 올리기·진단·설정, 6-6: 합격 사례, 6-8: 과학고 쪽 학생 목록 칸·입학요강·기출·설정, 6-9: 자소서 선생님 화면, 6-10: 예상질문·옛 과학고 채점 근거, 6-11: 학생 링크 화면 — 로그인 없는 학생용 동작은 studentpage.ts 에만, 품질 1차: 진단·원본 PDF 숨기기 hide.ts · 엑셀 백업 backup.ts, 7단계 외고·국제고(작업공간 B): 160점 채점 foreign.ts · 공통과제 assignments.ts(학생 링크 동작 포함) · 공통면접질문 common_iq.ts · 모의면접 일정 mock_iv.ts, 항목 116: 생기부 목록에서만 숨기기 diaghide.ts · 지원·합격 [학생 정보] 표 연락처 contacts.ts, 항목 169: 올리기·진단 기록 reclog.ts).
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
import scisetAll from "./sciset_all.ts";
import essay from "./essay.ts";
import interview from "./interview.ts";
import scibasis from "./scibasis.ts";
import studentpage from "./studentpage.ts";
import hide from "./hide.ts";
import purge from "./purge.ts";
import backup from "./backup.ts";
import foreign from "./foreign.ts";
import assignments from "./assignments.ts";
import commonIq from "./common_iq.ts";
import mockIv from "./mock_iv.ts";
import diagHide from "./diaghide.ts";
import contacts from "./contacts.ts";
import recLog from "./reclog.ts";

export default [...students, ...records, ...diagnose, ...report, ...bulk, ...settings, ...exemplars, ...sci, ...materials, ...sciset, ...scisetAll, ...essay, ...interview, ...scibasis, ...studentpage, ...hide, ...purge, ...backup,
  ...foreign, ...assignments, ...commonIq, ...mockIv, ...diagHide, ...contacts, ...recLog];
