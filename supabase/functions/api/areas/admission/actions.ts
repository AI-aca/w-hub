// 입시(영역 admission) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(6-3: 생기부 진단 학생 목록·한 명 진단, 6-4: 진단지 3종, 6-5: 일괄 올리기·진단·설정, 6-6: 합격 사례).
import students from "./students.ts";
import records from "./records.ts";
import diagnose from "./diagnose.ts";
import report from "./report.ts";
import bulk from "./bulk.ts";
import settings from "./settings.ts";
import exemplars from "./exemplars.ts";

export default [...students, ...records, ...diagnose, ...report, ...bulk, ...settings, ...exemplars];
