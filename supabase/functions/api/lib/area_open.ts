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

/** 첫 화면(areas/core/home.ts)용: 여러 영역을 한 번에 — 영역마다 need 이상 권한이 있고 그 영역이 열려 있으면 그 권한, 아니면 없음.
 *  areaOpen 과 같은 두 검사를 영역마다 따로 한다. 다른 점 하나: 원장도 닫힌 영역은 없음 — 왼쪽 메뉴(web shell/layout.ts)가
 *  원장에게도 닫힌 영역 메뉴를 보이지 않으므로, 첫 화면 카드·할 일도 메뉴에 있는 영역만 가리킨다(누르면 갈 곳이 있어야 함). */
export async function menuAreas(tx: Tx, me: Me, ws: string, areas: string[], need: Need = "viewer"): Promise<Record<string, AreaAccess>> {
  const mine = (await accessMap(tx, me))[ws] ?? {};
  const have = areas.filter((x) => mine[x] && ROLE_RANK[mine[x].role] >= ROLE_RANK[need]);
  if (!have.length) return {};
  const open = new Set((await tx`select area from core.workspace_areas where workspace_id = ${ws} and area = any(${have}) and ready`).map((r) => r.area as string));
  return Object.fromEntries(have.filter((x) => open.has(x)).map((x) => [x, mine[x]]));
}
