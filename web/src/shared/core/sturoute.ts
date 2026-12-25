// 학생 한 명 화면은 사이트에 하나(뼈대 확정 3절 · 항목 117 차례 4-2). 어느 메뉴에서 열어도 같은 화면이고, 켜진 탭이 곧 위 띠 메뉴다.
//   주소 = #/<작업공간>/<켜진 탭의 메뉴>/<학생>        예) #/weiz/class/<학생> = 실전특강 탭, #/weiz/students/<학생> = 학생 정보 탭
//   생기부 탭 안의 점수 근거 = #/<작업공간>/record/<학생>/basis[/<결과 번호>]
//   옛 탭 주소 #/<작업공간>/students/<학생>/<탭> 은 학생 화면이 새 주소로 바꿔 적는다.
// 학생 번호는 uuid 라 메뉴의 다른 세부 주소(모의고사 시험 번호·실전특강 학기 번호·화면 이름)와 겹치지 않는다.
// 자소서·면접 편집 화면(#/…/essay/<학생>/<등록 번호>)·진단 결과표(#/…/record/<학생>/report/…)는 학생 화면이 아니라 입시 화면이 그린다.
import { href, parseRoute, type Route } from "./route";

/** 탭 → 그 탭의 메뉴(위 띠 키). 차례 = 탭 차례 */
export const STU_TAB_MENU = { info: "students", mock: "mock", naesin: "naesin", diag: "diag", class: "class", record: "record", essay: "essay", interview: "interview", apply: "apply" } as const;
export type StuTab = keyof typeof STU_TAB_MENU;
const MENU_TAB: Record<string, StuTab> = Object.fromEntries(Object.entries(STU_TAB_MENU).map(([k, v]) => [v, k as StuTab]));

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isStuId = (s: string | undefined): s is string => !!s && ID.test(s);
/** 메뉴 → 그 메뉴의 학생 탭(없으면 null — 홈·일일보고·관리) */
export const tabOfMenu = (menu: string): StuTab | null => MENU_TAB[menu] ?? null;

/** 이 주소가 학생 한 명 화면이면 켜진 탭, 아니면 null */
export function stuTabOf(r: Route): StuTab | null {
  const t = tabOfMenu(r.menu);
  if (!t || !isStuId(r.parts[0])) return null;
  if (r.parts.length === 1 || t === "info") return t; // students/<학생>/<옛 탭·모르는 키>는 학생 화면이 바꿔 적거나 안내
  // 점수 근거는 번호 없이(가장 최근) 또는 양의 정수 번호만. 그 밖의 세부 주소는 입시 화면이 '그런 화면이 없습니다'로 안내(6-A)
  return t === "record" && r.parts[1] === "basis" && (r.parts.length === 2 || (r.parts.length === 3 && /^[1-9][0-9]*$/.test(r.parts[2]))) ? t : null;
}
/** 학생 화면의 탭 주소 */
export const stuTabHref = (ws: string, id: string, tab: StuTab, ...more: string[]) => href(ws, STU_TAB_MENU[tab], id, ...more);
/** 다른 메뉴 화면의 학생 이름 → 그 메뉴의 탭이 켜진 학생 화면. 학생 탭이 없는 메뉴(홈·일일보고 등)에서는 학생 정보 탭 */
export const stuHref = (ws: string, menu: string, id: string) => href(ws, tabOfMenu(menu) ? menu : "students", id);
/** 늦게 온 응답 거르기: 받은 학생이 지금 주소의 학생인지(주소에 학생 번호가 없으면 거르지 않음). 학생 한 명 화면·입시 학생 화면이 응답을 쓰기 전에 본다 —
 *  옆 건 명단을 빠르게 두 번 누르면 앞 학생 응답이 뒤에 와 지금 학생 화면을 덮던 것(누름 점검)을 막는다 */
export function stillHere(id: string): boolean {
  const p = parseRoute().parts[0];
  return !isStuId(p) || p === id;
}
