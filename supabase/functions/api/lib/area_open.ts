// 한 요청 안에서 '다른 영역도 볼 수 있는가'를 묻는다(학생 한 명 화면의 탭 묶음용).
// 그 영역 자기 화면의 액션이 받는 두 가지 검사를 **같은 영역에 대해 함께** 한다:
//   ① 그 작업공간·영역에 need 이상 권한  ② 원장이 아니면 그 영역이 켜져 있음(core.workspace_areas.ready)
// 영역을 여럿 주면 ①②를 모두 만족하는 영역이 하나라도 있어야 통과(검수 R8kP 높음-1: 권한은 A 에만 있고 열린 것은 B 뿐이면 통과하지 않음).
// 학생 화면은 영역마다 따로 묻는 것을 원칙으로 한다(묶음마다 그 영역 화면이 보여 주는 것만).
// 통과하면 그 영역 권한(센터 범위 포함)을, 아니면 null(= 그 묶음 '없음').
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, accessMap, type Need, ROLE_RANK } from "./perm.ts";

export async function areaOpen(tx: Tx, me: Me, ws: string, area: string | string[], need: Need = "viewer"): Promise<AreaAccess | null> {
  const mine = (await accessMap(tx, me))[ws] ?? {};
  const areas = (Array.isArray(area) ? area : [area]).filter((x) => mine[x] && ROLE_RANK[mine[x].role] >= ROLE_RANK[need]);
  if (!areas.length) return null;
  if (me.is_owner) return mine[areas[0]];
  const open = await tx`select area from core.workspace_areas where workspace_id = ${ws} and area = any(${areas}) and ready`;
  const hit = areas.find((x) => open.some((r) => r.area === x));
  return hit ? mine[hit] : null;
}
