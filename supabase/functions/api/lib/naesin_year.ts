// 내신 메뉴가 처음 여는 학년도(총괄 결정 01-01): 성적 줄이 있는 해만 센다. 줄이 하나도 없는 시험만 만들어 둔 해로 열리면 "2027학년도 · 0건"이 된다.
//   고르는 규칙은 lib/year_pick.ts pickYear(올해 줄이 있으면 올해 → 없으면 가장 최근 해 → 하나도 없으면 올해) 그대로이고, 넘기는 해만 여기서 정한다.
//   성적 화면(naesinPick · naesinBoot 의 filled) · 홈 카드(areas/core/home.ts) · 학생 목록의 '내신' 구분(lib/student_tracks.ts)이 같이 쓴다.
//   옛 내신 사이트는 자료를 보지 않고 늘 오늘의 학년도로 열었다 — 3월부터 새 성적이 들어가기 전까지 빈 화면으로 시작하지 않게 일부러 다르게 둔다.
import type { Tx } from "./db.ts";
import { thisSchoolYear } from "./naesin_calc.ts";
import { naesinReady } from "./naesin_rows.ts";
import { pickYear } from "./year_pick.ts";

/** 그 센터들(null = 작업공간 전체)에 삭제하지 않은 내신 성적 줄이 있는 학년도(큰 것부터). 화면에서 고를 수 있는 것만 = 사용 중인 과목(홈 카드의 셈과 같은 조건) */
export async function scoreYears(tx: Tx, ws: string, ids: number[] | null): Promise<number[]> {
  if (!(await naesinReady(tx))) return []; // 0014 이전 DB 에는 센터 · 과목 칸이 없다(서버가 먼저 나가도 학생 탭이 멈추지 않게)
  const rows = await tx`select x.school_year as y from assess.assessments x
    where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and (${ids === null} or x.center_id = any(${ids ?? []}::bigint[]))
      and exists (select 1 from exam_analysis.subjects s where s.workspace_id = ${ws} and s.active and s.center_id = x.center_id and s.name = x.subject)
      and exists (select 1 from assess.attempts a where a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null)
    group by x.school_year order by x.school_year desc`;
  return rows.map((r) => r.y as number);
}
/** 기출 화면이 처음 여는 해를 고를 때: 성적 줄이나 문항 분석이 있는 해 */
export async function paperYears(tx: Tx, ws: string, ids: number[]): Promise<number[]> {
  const rows = await tx`select distinct p.school_year as y from exam_analysis.papers p join org.schools s on s.id = p.school_id where p.workspace_id = ${ws} and s.center_id = any(${ids}::bigint[])`;
  return [...new Set([...await scoreYears(tx, ws, ids), ...rows.map((r) => r.y as number)])].sort((a, b) => b - a);
}
export const naesinYearOf = async (tx: Tx, ws: string, ids: number[] | null): Promise<number> => pickYear(thisSchoolYear(), await scoreYears(tx, ws, ids));
