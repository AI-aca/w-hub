// 실전특강 학생 담임(class.enrollments.homeroom_staff_id, 0044 · 항목 175): 강사 확인 · 돌려 맡기 차례 계산.
// 돌려 맡기 규칙(총괄 결정 msg_4ef852807ff6 — 지금 사이트의 '11월 1·2차 합계 순서로 선생님마다 한 명씩 순환'):
//   ① 맡을 선생님과 차례는 창에서 고른다(처음 = 시간표에 칸이 있는 선생님, 이름순).
//   ② 모의고사 두 시험의 환산 총점 합계가 높은 학생부터(앞 시험 = 1차, 뒤 시험 = 2차). 한 시험이라도 점수가 없는 학생은 맨 뒤에 이름순.
//   ③ 합계가 같으면 2차 점수가 높은 학생 먼저, 그래도 같으면 이름순.
//   ④ 차례대로 선생님 1 → 2 → … → 마지막 → 다시 1(한 명씩 돌려 맡김).
import type { Tx } from "./db.ts";
import { fail, uuidIn } from "./util.ts";

/** 0044 칸(org.staff.title · class.enrollments.prev_class · homeroom_staff_id)이 있는가. 배포 순서가 어긋나(0044 없는 DB + 새 서버) 지금 화면이 멈추지 않게
 *  그 칸은 있을 때만 읽고 쓴다(class/setup.ts capReady 와 같은 방법). 한 번 있으면 기억한다 */
let has0044 = false;
export async function ready0044(tx: Tx): Promise<boolean> {
  if (has0044) return true;
  const col = (t: string, c: string) => tx`exists (select 1 from pg_attribute where attrelid = to_regclass(${t}) and attname = ${c} and not attisdropped)`;
  const [r] = await tx`select ${col("org.staff", "title")} and ${col("class.enrollments", "homeroom_staff_id")} and ${col("class.enrollments", "prev_class")} as ok`;
  has0044 = r.ok === true;
  return has0044;
}
export const NOT_READY_0044 = "담임 · 지난 반 · 직함 칸이 DB 에 아직 없습니다(0044 적용 전). 잠시 뒤 다시 하세요.";
/** 강사 고르기 칸: 0044 가 있으면 직함, 없으면 빈 글. ok = ready0044 결과(조각은 await 하면 바로 실행되므로 동기로 만든다) */
export const staffTitleCol = (tx: Tx, ok: boolean) => (ok ? tx`title` : tx`''::text as title`);

/** 이 작업공간의 강사 번호(빈 값 = 담임 없음). 다른 작업공간·없는 강사는 400 */
export async function staffOf(tx: Tx, ws: string, v: unknown): Promise<string | null> {
  if (v == null || v === "") return null;
  const id = uuidIn(v, "담임");
  const [s] = await tx`select id from org.staff where id = ${id} and workspace_id = ${ws}`;
  if (!s) fail("이 작업공간의 선생님이 아닙니다.");
  return id;
}

export interface RotStudent { student_id: string; name: string; name_no: number }
export interface RotScore { a: number; b: number; sum: number; rk: number }
/** 차례(②③) 대로 학생을 늘어놓고 선생님을 한 명씩 붙인다(④). 같은 입력이면 늘 같은 결과 */
export function rotate(students: RotStudent[], score: Map<string, RotScore>, staffIds: string[]): { student_id: string; staff_id: string; order: number }[] {
  if (!staffIds.length) return [];
  const r6 = (v: number) => Math.round(v * 1e6);
  const byName = (x: RotStudent, y: RotStudent) => x.name.localeCompare(y.name, "ko") || x.name_no - y.name_no || x.student_id.localeCompare(y.student_id);
  const has = students.filter((s) => score.has(s.student_id)), none = students.filter((s) => !score.has(s.student_id));
  has.sort((x, y) => {
    const a = score.get(x.student_id)!, b = score.get(y.student_id)!;
    return r6(b.sum) - r6(a.sum) || r6(b.b) - r6(a.b) || byName(x, y); // 소수 계산 끝자리 차이는 같은 점수로
  });
  none.sort(byName);
  return [...has, ...none].map((s, i) => ({ student_id: s.student_id, staff_id: staffIds[i % staffIds.length], order: i + 1 }));
}
