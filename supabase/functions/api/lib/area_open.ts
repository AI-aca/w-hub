// 한 요청 안에서 '다른 영역도 볼 수 있는가'를 묻는다(학생 한 명 화면의 탭 묶음용).
// 그 영역 자기 화면의 액션과 같은 두 가지 검사를 그대로 한다 — lib/registry.ts runAction 과 같은 규칙:
//   ① requireArea: 그 작업공간·영역에 need 이상 권한(영역을 여럿 주면 그중 하나)
//   ② 원장이 아니면 그 영역이 켜져 있어야 함(core.workspace_areas.ready)
// 통과하면 그 영역 권한(센터 범위 포함)을, 아니면 null(= 그 묶음 '없음'). 센터 범위는 돌려받은 권한으로 각 묶음이 거른다.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, type Need, requireArea } from "./perm.ts";
import { Fail } from "./util.ts";

export async function areaOpen(tx: Tx, me: Me, ws: string, area: string | string[], need: Need = "viewer"): Promise<AreaAccess | null> {
  let a: AreaAccess;
  try {
    a = await requireArea(tx, me, ws, area, need);
  } catch (e) {
    if (e instanceof Fail) return null;
    throw e;
  }
  if (me.is_owner) return a;
  const areas = Array.isArray(area) ? area : [area];
  const [r] = await tx`select exists (select 1 from core.workspace_areas where workspace_id = ${ws} and area = any(${areas}) and ready) as ok`;
  return r.ok ? a : null;
}
