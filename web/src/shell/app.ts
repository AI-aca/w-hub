// 화면 전체가 공유하는 상태. 각 영역 화면(View)은 이것만 받는다.
import type { TemplateResult } from "lit-html";
import type { AreaAccess, Center, MeResp, Role } from "../shared/core/types";
import { ROLE_RANK } from "../shared/core/types";
import type { Route } from "../shared/core/route";

export interface App {
  me: MeResp;
  ws: string;
  route: Route;
  redraw(): void;
  reloadMe(): Promise<void>;
}
/** 왼쪽(이 메뉴의 화면 목록, 또는 한 건을 열었을 때 옆 건 명단) + 오른쪽 작업 영역(머리 안에 조건 줄). docs/화면_기준.md 3-0 */
/** solo = 왼쪽 화면 목록이 본디 없는 첫 화면(홈 · 학생 목록): 본문을 왼쪽 목록이 있는 화면과 같은 폭으로 가운데에 둔다(frame.css .solo, 요구 1) */
export interface View { side?: TemplateResult; main: TemplateResult; solo?: boolean }

/** 지금 작업공간의 이름(서버가 준 값, core.workspaces.name). 화면 글자에 기관 이름을 박아 두지 않으려고 쓴다. 비어 있으면 '학원' */
export const wsName = (app: App, ws = app.ws): string => app.me.workspaces.find((w) => w.id === ws)?.name?.trim() || "학원";
export const centersOf = (app: App, ws = app.ws): Center[] => app.me.centers.filter((c) => c.workspace_id === ws);
export const accessOf = (app: App, area: string, ws = app.ws): AreaAccess | undefined => app.me.access[ws]?.[area];
export const can = (app: App, area: string, need: Exclude<Role, "owner">): boolean => {
  const a = accessOf(app, area);
  return !!a && ROLE_RANK[a.role] >= ROLE_RANK[need];
};
/** 내가 볼 수 있는 센터(권한에 센터 제한이 있으면 그 센터만) */
export const myCenters = (app: App, area: string): Center[] => {
  const ids = accessOf(app, area)?.center_ids;
  return centersOf(app).filter((c) => !ids || ids.includes(c.id));
};
/** 이 계정이 이 작업공간의 그 영역들(메뉴 하나의 영역들)에서 볼 수 있는 센터 수 — 영역마다 센터 제한이 다르면 합친 수.
 *  모의고사·실전특강처럼 센터를 나누지 않는 영역은 서버가 센터 제한을 비워(null) 주므로 모든 센터로 센다 */
export const seenCenters = (app: App, areas: string[], ws = app.ws): number => {
  const all = centersOf(app, ws), acc = areas.map((x) => accessOf(app, x, ws)).filter((a): a is AreaAccess => !!a);
  return acc.some((a) => !a.center_ids) ? all.length : all.filter((c) => acc.some((a) => a.center_ids?.includes(c.id))).length;
};
