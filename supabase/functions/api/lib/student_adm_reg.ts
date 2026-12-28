// 입시 등록을 할 수 있는가(목록 19, 총괄 결정 2026-12-26 — 옛 과학고 사이트처럼 입시를 맡은 선생님도 새 학생을 입시에 등록한다).
//   새 학생을 만들면서 하는 등록은 입시 입력 권한만으로도 된다(원장님 결정 2026-12-28, lib/new_student.ts). 이미 있는 학생의 등록은 아래와 같다.
//   학생 관리 = 학생 권한의 센터 안 모두(전과 같음). 학생 입력 = 입시 입력 권한도 있을 때, 두 권한 모두의 센터 안 학생만.
//   끝냄 · 다시 관리 · 보관은 전과 같이 학생 관리만(areas/students/actions.ts). 화면의 같은 판정: web shell/studentreg.ts admRegOk
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "./perm.ts";
import { areaOpen } from "./area_open.ts";
import { fail } from "./util.ts";

/** 새 학생을 만들면서 입시에 등록: 학생 관리, 또는 입시 입력(입시에서 맡은 센터 안) */
export async function newRegScope(tx: Tx, me: Me, ws: string, students: AreaAccess | null): Promise<AreaAccess> {
  if (students && ROLE_RANK[students.role] >= ROLE_RANK.admin) return students;
  return await areaOpen(tx, me, ws, "admission", "editor") ?? fail("입시 등록까지 하려면 입시 입력 권한이 필요합니다. 등록을 끄고 학생만 저장하거나 관리자에게 요청하세요.", 403, "forbidden");
}

/** 등록할 수 있으면 등록할 센터 범위(학생 센터 범위는 부르는 쪽이 loadOne 으로 따로 봄), 아니면 403 */
export async function admRegScope(tx: Tx, me: Me, ws: string, students: AreaAccess): Promise<AreaAccess> {
  if (ROLE_RANK[students.role] >= ROLE_RANK.admin) return students;
  const adm = ROLE_RANK[students.role] >= ROLE_RANK.editor ? await areaOpen(tx, me, ws, "admission", "editor") : null;
  return adm ?? fail("입시 등록은 학생 관리 권한, 또는 학생 입력과 입시 입력 권한이 함께 있어야 합니다. 등록을 끄고 학생만 저장하거나 관리자에게 요청하세요.", 403, "forbidden");
}
export function mustRegCenter(scope: AreaAccess, centerId: number | null): void {
  if (!inCenters(scope, centerId)) fail("입시에서 맡은 센터 학생만 입시에 등록할 수 있습니다.", 403, "forbidden");
}
