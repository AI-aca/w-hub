// 명부에 없는 새 학생 만들기: 어느 화면에서, 어느 센터까지(원장님 결정 2026-12-28 — 그 영역의 입력 권한만 있어도 그 영역에서 새 학생을 넣는다).
//   열리는 것은 '새 학생 만들기'와, 입시에서 이미 있는 학생을 골라 입시 명단에 넣기(lib/student_adm_reg.ts)뿐이다. 이미 있는 학생의 명부 정보(이름·학교·연락처)를 고치거나 보관하는 것은 전과 같이 학생 권한(areas/students/actions.ts).
//   넣을 수 있는 센터 = 그 영역에서 입력 권한을 가진 센터(학생 입력 권한도 있으면 그 센터까지). 화면의 같은 판정: web shell/studentreg.ts newCenters
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { areaOpen } from "./area_open.ts";
import { fail } from "./util.ts";

/** [학생 등록] 창을 여는 다른 영역 → 변경 기록에 남는 화면 이름 */
const FROM: Record<string, string> = { admission: "입시 학생 등록", scores_mock: "모의고사 학생 넣기", class: "실전특강 학생 넣기" };
export const NEW_AREAS = ["students", ...Object.keys(FROM)];

/** 학생 명부 영역이 닫혀 있으면(원장 아님) 다른 영역의 입력 권한으로도 새 학생을 만들지 않는다 */
export async function rosterReady(tx: Tx, me: Me, ws: string): Promise<void> {
  if (me.is_owner) return;
  const [a] = await tx`select ready from core.workspace_areas where workspace_id = ${ws} and area = 'students'`;
  if (a?.ready !== true) fail("학생 명부가 아직 열리지 않아 새 학생을 넣을 수 없습니다. 원장님이 영역을 켠 뒤에 쓸 수 있습니다.", 403, "forbidden");
}

/** st = 학생 입력 권한(없으면 null) · make = 새 학생을 만들 수 있는 범위 · from = 변경 기록에 남길 화면(학생 화면이면 빈 글자). 만들 권한이 없으면 403 */
export async function newStudentAccess(tx: Tx, me: Me, ws: string, via: unknown): Promise<{ st: AreaAccess | null; make: AreaAccess; from: string }> {
  const st = await areaOpen(tx, me, ws, "students", "editor"), v = typeof via === "string" && Object.hasOwn(FROM, via) ? via : "";
  const own = v ? await areaOpen(tx, me, ws, v, "editor") : null;
  if (v && !own) fail("이 화면에서 학생을 넣을 권한이 없습니다.", 403, "forbidden");
  if (!st && !own) fail("이 작업을 할 권한이 없습니다.", 403, "forbidden");
  await rosterReady(tx, me, ws);
  const all = [st, own].filter((x): x is AreaAccess => !!x);
  const role = all.reduce((r, x) => (ROLE_RANK[x.role] > ROLE_RANK[r] ? x.role : r), all[0].role);
  return { st, make: { role, center_ids: all.some((x) => !x.center_ids) ? null : [...new Set(all.flatMap((x) => x.center_ids!))] }, from: v ? FROM[v] : "" };
}

/** 여러 명 등록 한 줄의 결과(화면이 줄마다 쉬운 말로 보인다) */
export type BulkResult =
  | { key: string; result: "saved" | "existing"; id: string; sci: boolean; /** 답만 잃은 앞 등록이 이미 들어가 있어 그 학생을 고침 — 고치기 전 이름 */ fixed?: string }
  | { key: string; result: "no_name" }
  | { key: string; result: "same"; same: { id: string; name: string; name_no: number; same_tag: string; school_name: string; center_id: number | null }; next_no: number }
  | { key: string; result: "failed"; message: string };
