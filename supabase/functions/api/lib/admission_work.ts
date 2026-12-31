// 입시(작업공간 A) 학생 구분 — 등록 줄(학생 × 입시 학년도)마다 '입시 관리' 표시 하나(0025, 항목 116). 이 파일 한 곳에서 이름·자료 세기를 정한다.
//   생기부(올리기·진단·진단지·채점 근거)는 입시 등록 학생 모두의 것(끄는 표시 없음, 원장님 바로잡음 12-15).
//   입시 관리 켬 = 생기부 + 자소서 + 면접 + 합불·학생 링크 / 끔 = 생기부 진단만([자소서]·[면접] 목록·합격·링크 보기에 안 나옴, 자소서·면접 탭 없음).
//   저장 = admission.profiles.work_manage(입시 칸 줄이 없으면 켬 — 읽을 때 coalesce(…, true)).
//   끄는 것은 자료를 지우지 않는다. 끈 등록 줄로는 학생 링크가 열리지 않는다(lib/admission_studentlink.ts — 링크 값은 그대로라 다시 켜면 같은 링크).
//   작업공간 B(외고·국제고)는 이 구분을 쓰지 않는다(칸은 있으나 늘 켬, 바꾸는 동작은 작업공간 A 만).
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";
import { FOREIGN_WS, trackOfWs } from "./admission_scope.ts";

/** 화면 이름(모든 화면 같은 말 — 입시·학생 메뉴). manage = 입시 관리까지, record = 생기부 진단만 */
export const WORK_KO = { manage: "입시 관리", record: "생기부 진단만" } as const;

/** 등록 줄 하나의 입시 관리 자료 개수(끌 때 '자료 n건은 그대로 남고 목록에서만 빠진다' 확인 글에 씀) */
export async function workCounts(tx: Tx, trackId: number, studentId: string) {
  const [r] = await tx`select
      (select count(distinct (school_name, question_label))::int from admission.essays where track_id = ${trackId}) as essays,
      (select count(*)::int from admission.interviews where track_id = ${trackId}) as interviews,
      (select count(*)::int from admission.interview_answers where track_id = ${trackId} and trim(answer) <> '') as answers,
      (select count(*)::int from admission.targets where track_id = ${trackId})
        + (select count(*)::int from admission.profiles where track_id = ${trackId} and gifted_school <> '') as targets,
      coalesce((select (result_1st <> '')::int + (result_2nd <> '')::int + (result_final <> '')::int + (gifted_1st <> '')::int + (gifted_2nd <> '')::int + (gifted_final <> '')::int
                from admission.profiles where track_id = ${trackId}), 0) as results,
      exists (select 1 from people.student_access where student_id = ${studentId} and purpose = 'essay' and expires_at > now()) as link`;
  return { essays: r.essays as number, interviews: r.interviews as number, answers: r.answers as number, targets: r.targets as number, results: r.results as number, link: r.link as boolean };
}
export type WorkCounts = Awaited<ReturnType<typeof workCounts>>;

/** 끈 등록 줄(생기부 진단만)의 자소서·예상질문 쓰기·AI 동작을 첫 줄에서 막는 말(PR #150 검수 중간 1). 읽기는 막지 않는다(끈 뒤에도 자료는 남고 다시 켜면 보여야 함) */
export const WORK_OFF_MSG = "생기부 진단만 하는 학생입니다. 학생 화면 위쪽의 [자소서 · 면접도 쓰기]를 누르면 쓸 수 있습니다.";
/** 참고용 학생이 쓰지 않는 동작을 막는 말 — 옛 두 사이트가 막던 것과 같게(두 작업공간: 자소서 · 예상질문, 작업공간 B 만: 합불 · 모의면접 넣기). 화면 글은 web shared/ui/ref_student.ts */
export const REF_OFF_MSG = "참고용 학생은 쓰지 않습니다. 쓰려면 지원·합격 표의 [고치기]에서 '참고용 학생' 표시를 먼저 푸세요.";
/** 그 등록 줄이 입시 관리 켬인지(입시 칸 줄이 없으면 켬). 끔이면 409 work_off(작업공간 B 는 늘 켬이라 걸리지 않는다).
 *  참고용 학생이면 409 ref_off. apply = 합불 · 모의면접 넣기: 작업공간 A 의 참고용은 막지 않는다(옛 과학고 사이트와 같음 — 합격 사례로 결과를 적음) */
export async function mustManage(tx: Tx, trackId: number, apply = false): Promise<void> {
  const [p] = await tx`select coalesce(p.work_manage, true) as on, p.is_reference as ref, t.track from admission.profiles p join people.student_tracks t on t.id = p.track_id where p.track_id = ${trackId}`;
  if (p && p.on === false) fail(WORK_OFF_MSG, 409, "work_off");
  if (p?.ref && (!apply || p.track === trackOfWs(FOREIGN_WS))) fail(REF_OFF_MSG, 409, "ref_off");
}
