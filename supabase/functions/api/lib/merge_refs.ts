// 같은 학생 확인(항목 67) — 학생 하나에 달린 자료 세기. 고를 때 만든 새 학생·옮기기 도구가 만든 옛 학생을 보관하기 전에 본다
//   (보관한 학생에 성적·반 배정 등이 남으면 명부·목록에서 안 보이는 학생에 자료가 붙는다 — 그 길을 막는다).
//   STUDENT_REFS = 학생 id 를 가리키는 표 전부. 서버 시험(merge_review_test.ts)이 DB 의 외래 키·student 이름 uuid 칸과 같은지 본다
//   — 새 표가 생기면 그 시험이 실패한다: 아래 목록과 attached() 질의에 함께 넣는다.
//   log = 기록만 남는 표(자료가 아님). 보관을 막지 않는다(그 학생을 되살리면 그대로 다시 보인다).
import type { Tx } from "./db.ts";
import { ready0057 } from "./class_term_home.ts";

export const STUDENT_REFS: readonly { t: string; c: string; ko: string; log?: true }[] = [
  { t: "assess.attempts", c: "student_id", ko: "성적" },
  { t: "people.student_aliases", c: "student_id", ko: "옮겨 온 이름 연결" },
  { t: "people.student_access", c: "student_id", ko: "열람 권한" },
  { t: "people.student_tracks", c: "student_id", ko: "입시 구분" },
  { t: "class.enrollments", c: "student_id", ko: "반 배정" },
  { t: "class.records", c: "student_id", ko: "실전특강 평가" },
  { t: "class.followups", c: "student_id", ko: "조치 기록" },
  { t: "class.reports", c: "student_id", ko: "리포트 총평" },
  { t: "admission.record_files", c: "student_id", ko: "입시 자료 파일" },
  { t: "admission.diagnoses", c: "student_id", ko: "입시 진단" },
  { t: "admission.mock_interview_slots", c: "student_id", ko: "모의 면접" },
  { t: "daily.entries", c: "student_id", ko: "일일 보고" },
  { t: "class.class_moves", c: "student_id", ko: "반 이동 기록" },
  { t: "class.mock_skips", c: "student_id", ko: "모의고사 빼기(전 것)" },
  { t: "class.course_mock_skips", c: "student_id", ko: "모의고사 빼기" },
  { t: "class.review_scores", c: "student_id", ko: "복습 테스트" },
  { t: "class.carried_counts", c: "student_id", ko: "날짜 모르는 지난 기록" },
  { t: "class.next_places", c: "student_id", ko: "다음 학기 반" },
  { t: "class.term_student_homerooms", c: "student_id", ko: "학기 담임" },
  { t: "class.report_plans", c: "student_id", ko: "실행 계획" },
  { t: "class.report_sets", c: "student_ids", ko: "학생별 리포트" },
  { t: "class.sends", c: "student_id", ko: "보낸 날 기록" },
  { t: "class.incidents", c: "student_id", ko: "특이사항" },
  { t: "class.change_log", c: "student_id", ko: "수업 변경 기록", log: true },
];

/** 학생에 달린 자료(기록 표 빼고) — '입시 구분 1' 처럼 이름·개수. 없으면 [] */
export async function attached(tx: Tx, sid: string): Promise<string[]> {
  const h57 = await ready0057(tx);
  const rows = await tx`select k, n::int as n from (values
      ('assess.attempts', (select count(*) from assess.attempts where student_id = ${sid}::uuid)),
      ('people.student_aliases', (select count(*) from people.student_aliases where student_id = ${sid}::uuid)),
      ('people.student_access', (select count(*) from people.student_access where student_id = ${sid}::uuid)),
      ('people.student_tracks', (select count(*) from people.student_tracks where student_id = ${sid}::uuid)),
      ('class.enrollments', (select count(*) from class.enrollments where student_id = ${sid}::uuid)),
      ('class.records', (select count(*) from class.records where student_id = ${sid}::uuid)),
      ('class.followups', (select count(*) from class.followups where student_id = ${sid}::uuid)),
      ('class.reports', (select count(*) from class.reports where student_id = ${sid}::uuid)),
      ('admission.record_files', (select count(*) from admission.record_files where student_id = ${sid}::uuid)),
      ('admission.diagnoses', (select count(*) from admission.diagnoses where student_id = ${sid}::uuid)),
      ('admission.mock_interview_slots', (select count(*) from admission.mock_interview_slots where student_id = ${sid}::uuid)),
      ('daily.entries', (select count(*) from daily.entries where student_id = ${sid}::uuid)),
      ('class.class_moves', (select count(*) from class.class_moves where student_id = ${sid}::uuid)),
      ('class.mock_skips', (select count(*) from class.mock_skips where student_id = ${sid}::uuid)),
      ('class.course_mock_skips', (select count(*) from class.course_mock_skips where student_id = ${sid}::uuid)),
      ('class.review_scores', (select count(*) from class.review_scores where student_id = ${sid}::uuid)),
      ('class.carried_counts', (select count(*) from class.carried_counts where student_id = ${sid}::uuid)),
      ('class.next_places', (select count(*) from class.next_places where student_id = ${sid}::uuid)),
      ('class.term_student_homerooms', (${h57 ? tx`select count(*) from class.term_student_homerooms where student_id = ${sid}::uuid` : tx`select 0`})),
      ('class.report_plans', (select count(*) from class.report_plans where student_id = ${sid}::uuid)),
      ('class.report_sets', (select count(*) from class.report_sets where ${sid}::uuid = any(student_ids))),
      ('class.sends', (select count(*) from class.sends where student_id = ${sid}::uuid)),
      ('class.incidents', (select count(*) from class.incidents where student_id = ${sid}::uuid))
    ) v(k, n)`;
  const seen = new Set(rows.map((r) => r.k as string));
  const miss = STUDENT_REFS.filter((r) => !r.log && !seen.has(r.t));
  if (miss.length) throw new Error(`attached(): 세지 않는 표 ${miss.map((r) => r.t).join(", ")}`); // 목록과 질의가 어긋나면 보관하지 않고 멈춤
  return rows.filter((r) => (r.n as number) > 0).map((r) => `${STUDENT_REFS.find((x) => x.t === r.k)!.ko} ${r.n}`);
}
