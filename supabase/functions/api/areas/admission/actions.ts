// 입시(영역 admission) 액션 모음 — handler.ts 에는 이 파일 한 줄만 넣는다(6-3: 생기부 진단 학생 목록·한 명 진단).
import students from "./students.ts";
import records from "./records.ts";
import diagnose from "./diagnose.ts";

export default [...students, ...records, ...diagnose];
