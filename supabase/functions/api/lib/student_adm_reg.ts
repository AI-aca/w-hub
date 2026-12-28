// 입시 등록을 할 수 있는가(목록 19, 총괄 결정 2026-12-26 — 옛 과학고 사이트처럼 입시를 맡은 선생님도 새 학생을 입시에 등록한다).
//   입시 [+ 학생 등록] 창에서 하는 등록은 새 학생도 이미 있는 학생도 입시 입력 권한만으로 된다(원장님 결정 2026-12-28, lib/new_student.ts) — 입시에서 맡은 센터 안에서만.
//   학생 화면의 입시 등록(studentTrackSave)은 아래와 같다.
//   학생 관리 = 학생 권한의 센터 안 모두(전과 같음). 학생 입력 = 입시 입력 권한도 있을 때, 두 권한 모두의 센터 안 학생만.
//   끝냄 · 다시 관리 · 보관은 전과 같이 학생 관리만(areas/students/actions.ts). 화면의 같은 판정: web shell/studentreg.ts admRegOk
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "./perm.ts";
import { areaOpen } from "./area_open.ts";
import { newStudentAccess } from "./new_student.ts";
import { fail } from "./util.ts";
import { withNumber } from "./same_tag.ts";

/** 입시 [+ 학생 등록] 창에서 입시에 등록할 수 있는 센터: 학생 관리의 센터와 입시 입력의 센터를 합친 것 */
export async function newRegScope(tx: Tx, me: Me, ws: string, students: AreaAccess | null): Promise<AreaAccess> {
  const all = [students && ROLE_RANK[students.role] >= ROLE_RANK.admin ? students : null, await areaOpen(tx, me, ws, "admission", "editor")].filter((x): x is AreaAccess => !!x);
  if (all.length) return { role: all[0].role, center_ids: all.some((x) => !x.center_ids) ? null : [...new Set(all.flatMap((x) => x.center_ids!))] };
  return fail("입시 등록까지 하려면 입시 입력 권한이 필요합니다. 등록을 끄고 학생만 저장하거나 관리자에게 요청하세요.", 403, "forbidden");
}

/** 등록할 수 있으면 등록할 센터 범위(학생 센터 범위는 부르는 쪽이 loadOne 으로 따로 봄), 아니면 403 */
export async function admRegScope(tx: Tx, me: Me, ws: string, students: AreaAccess): Promise<AreaAccess> {
  if (ROLE_RANK[students.role] >= ROLE_RANK.admin) return students;
  const adm = ROLE_RANK[students.role] >= ROLE_RANK.editor ? await areaOpen(tx, me, ws, "admission", "editor") : null;
  return adm ?? fail("입시 등록은 학생 관리 권한, 또는 학생 입력과 입시 입력 권한이 함께 있어야 합니다. 등록을 끄고 학생만 저장하거나 관리자에게 요청하세요.", 403, "forbidden");
}
/** 입시 [+ 학생 등록] 창의 '이미 있는 학생' 명단: 입시에 넣을 수 있는 센터의 보관하지 않은 학생만, 고르는 데 쓰는 칸만(연락처 · 메모 · 구분은 주지 않음) */
export async function regPickRows(tx: Tx, me: Me, ws: string) {
  const { st } = await newStudentAccess(tx, me, ws, "admission"), { center_ids: cids } = await newRegScope(tx, me, ws, st);
  const rows = await tx`select id, name, name_no, center_id::int as center_id, school_name, entry_year, status from people.students
    where workspace_id = ${ws} and status = 'active' and (${cids === null} or center_id = any(${cids ?? []})) order by name, name_no limit 5000`;
  return await withNumber(tx, rows);
}
export function mustRegCenter(scope: AreaAccess, centerId: number | null): void {
  if (!inCenters(scope, centerId)) fail("입시에서 맡은 센터 학생만 입시에 등록할 수 있습니다.", 403, "forbidden");
}
