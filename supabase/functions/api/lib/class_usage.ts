// 실전특강 설정 › 과정·반에서 학기 · 과목 · 반을 지우기 전에 "무엇이 몇 개 묶여 있나"(지우기 훑기 12-23).
//   DB 는 학기 · 과목을 지우면 묶인 줄을 함께 지운다(on delete cascade) — 복습 점수 · 리포트 총평 · 실행 계획 · 이은 모의고사 · 커트라인 · 다음 학기 자리 …
//   그래서 묶인 것이 하나라도 있으면 학기는 지우지 않고(거절), 과목 · 반은 지우지 않고 숨긴다. 화면은 classUsage 답의 terms · subjects 로 미리 수를 보여 준다.
import type { Tx } from "./db.ts";
import { ready0057 } from "./class_term_home.ts";
import { ready0060 } from "./class_sci.ts";
import { hiddenKs, purgedKs } from "./report_trash.ts";

/** 학기에 묶인 것(이름, 수) — 학기를 지우면 함께 사라지는 줄 */
const TERM_KO: [string, string][] = [["slots", "시간표 시간대"], ["sessions", "시간표 회차"], ["weeks", "진도 주차"], ["mocks", "평가에 넣은 모의고사"], ["review", "복습 점수"], ["carried", "날짜 모르는 지난 기록"], ["periods", "리포트에 넣는 모의고사"], ["sets", "만든 리포트"],
  ["reports", "리포트 총평"], ["plans", "실행 계획"], ["followups", "조치 기록"], ["cutlines", "커트라인"], ["next", "다음 학기 자리"], ["sends", "보낸 날 기록"], ["sends_gone", "삭제한 리포트의 보낸 날 기록"], ["syllabus", "수업 계획서"], ["rules", "이 학기 평가 기준"], ["guides", "이 학기 안내 문구 틀"], ["homes", "이 학기 담임"]];
/** 과목에 묶인 것 — 과목을 지우면 함께 사라지는 줄(복습 점수 · 수업 계획서 · 회차별 만점) + 칸 · 진도 · 조치 */
const SUBJ_KO: [string, string][] = [["curriculum", "진도"], ["cells", "시간표 칸"], ["followups", "조치 기록"], ["review", "복습 점수"], ["carried", "날짜 모르는 지난 기록"], ["syllabus", "수업 계획서"], ["mock_max", "회차별 만점"]];

export type Usage = { id: number; n: number; text: string };
const pack = (r: Record<string, unknown>, ko: [string, string][]): Usage => {
  const xs = ko.map(([k, l]) => [l, Number(r[k] ?? 0)] as const).filter(([, n]) => n > 0);
  return { id: Number(r.id), n: xs.reduce((a, [, n]) => a + n, 0), text: xs.map(([l, n]) => `${l} ${n}`).join(" · ") };
};

/** 과정의 학기마다 묶인 것. id 를 주면 그 학기만. 삭제한(감춘) 리포트와 그 글은 세지 않는다 — 학기를 지울 때 먼저 정말 삭제한다(report_trash.ts purgeTerm).
 *  삭제한 리포트의 보낸 기록은 남기는 기록이라 센다. 화면에 보이지 않으므로 따로 이름을 붙인다(학기를 지우면 함께 사라짐) */
export async function termUsage(tx: Tx, courseId: number, id: number | null = null): Promise<Usage[]> {
  const ids = (await tx`select id::int as id from class.terms where course_id = ${courseId} and (${id}::bigint is null or id = ${id})`).map((x) => x.id as number);
  const hid = await hiddenKs(tx, ids), off = [...hid, ...await purgedKs(tx, ids)];
  const inKs = (l: typeof hid) => tx`(x.term_id, x.k) in (select * from unnest(${l.map((h) => h.term_id)}::bigint[], ${l.map((h) => h.k)}::int[]))`;
  const not = tx`and not (${inKs(hid)})`, gone = tx`(x.kind = 'report' and ${inKs(off)})`;
  const h57 = await ready0057(tx);
  const rows = await tx`select t.id::int as id, (select count(*)::int from class.slots x where x.term_id = t.id) as slots,
      (select count(*)::int from class.sessions x where x.term_id = t.id) as sessions, (select count(*)::int from class.weeks x where x.term_id = t.id) as weeks,
      (select count(*)::int from class.term_mocks x where x.term_id = t.id) as mocks, (select count(*)::int from class.review_scores x where x.term_id = t.id) as review,
      (select count(*)::int from class.carried_counts x where x.term_id = t.id) as carried,
      (select count(*)::int from class.report_periods x where x.term_id = t.id) as periods, (select count(*)::int from class.report_sets x where (x.term_id = t.id or x.from_term_id = t.id) and x.deleted_at is null) as sets, (select count(*)::int from class.reports x where x.term_id = t.id ${not}) as reports,
      (select count(*)::int from class.report_plans x where x.term_id = t.id ${not}) as plans, (select count(*)::int from class.followups x where x.term_id = t.id) as followups,
      (select count(*)::int from class.cutlines x where x.term_id = t.id) as cutlines, (select count(*)::int from class.next_places x where x.term_id = t.id) as next,
      (select count(*)::int from class.sends x where x.term_id = t.id and not ${gone}) as sends, (select count(*)::int from class.sends x where x.term_id = t.id and ${gone}) as sends_gone, (select count(*)::int from class.syllabus x where x.term_id = t.id) as syllabus, (select count(*)::int from class.term_rules x where x.term_id = t.id) as rules,
      (select count(*)::int from class.guide_texts x where x.term_id = t.id) as guides,
      ${h57 ? tx`((select count(*) from class.term_class_homerooms x where x.term_id = t.id) + (select count(*) from class.term_student_homerooms x where x.term_id = t.id))::int` : tx`0`} as homes
    from class.terms t where t.course_id = ${courseId} and (${id}::bigint is null or t.id = ${id}) order by t.id`;
  return rows.map((r) => pack(r, TERM_KO));
}

/** 과정의 과목마다 묶인 것. id 를 주면 그 과목만 */
export async function subjectUsage(tx: Tx, courseId: number, id: number | null = null): Promise<Usage[]> {
  const rows = await tx`select s.id::int as id,
      (select count(*)::int from class.curriculum x where x.subject_id = s.id) as curriculum,
      ((select count(*) from class.session_cells x where x.subject_id = s.id) + (select count(*) from class.slot_cells x where x.subject_id = s.id))::int as cells,
      (select count(*)::int from class.followups x where x.subject_id = s.id) as followups, (select count(*)::int from class.review_scores x where x.subject_id = s.id) as review,
      (select count(*)::int from class.carried_counts x where x.subject_id = s.id) as carried,
      (select count(*)::int from class.syllabus x where x.subject_id = s.id) as syllabus, (select count(*)::int from class.mock_max x where x.subject_id = s.id) as mock_max
    from class.subjects s where s.course_id = ${courseId} and (${id}::bigint is null or s.id = ${id}) order by s.id`;
  return rows.map((r) => pack(r, SUBJ_KO));
}

/** 반을 지우면 반 칸이 비는(on delete set null) 기록 수: 반 이동 · 다음 학기 자리 · 복습 점수 · 특이사항 — 있으면 지우지 않고 숨긴다 */
export async function classOther(tx: Tx, classId: number): Promise<number> {
  const [r] = await tx`select ((select count(*) from class.class_moves where from_class = ${classId} or to_class = ${classId})
      + (select count(*) from class.next_places where class_id = ${classId}) + (select count(*) from class.review_scores where class_id = ${classId})
      + (select count(*) from class.incidents where class_id = ${classId}))::int as n`;
  // 과학 반(0060): 수강 줄 · 다음 학기 예정의 과학 반
  const [s] = await ready0060(tx) ? await tx`select ((select count(*) from class.enrollments where sci_class_id = ${classId}) + (select count(*) from class.next_places where sci_class_id = ${classId}))::int as n` : [];
  return Number(r?.n ?? 0) + Number(s?.n ?? 0);
}

/** 이 과정의 학기마다 이은 모의고사에 있는 영역 이름(분야별, 문항이 있는 것만). 설정의 과목 표가 '모의고사에 같은 이름의 영역이 없음'을 알릴 때 쓴다(읽기만). 차례는 DB 언어 설정과 상관없이 늘 가나다 */
export async function termAreas(tx: Tx, courseId: number): Promise<{ term_id: number; cat: string; area: string }[]> {
  return (await tx`select * from (select distinct m.term_id::int as term_id, case s.key when 'math' then '수학' else '과학' end as cat, i.area
    from class.terms t join class.term_mock_plan m on m.term_id = t.id join assess.assessments a on a.id = m.assessment_id
    join assess.items i on i.assessment_id = a.id join assess.sections s on s.id = i.section_id
    where t.course_id = ${courseId} and s.key in ('math', 'sci') and i.area <> '') x order by term_id, cat collate "C", area collate "C"`) as unknown as { term_id: number; cat: string; area: string }[];
}
