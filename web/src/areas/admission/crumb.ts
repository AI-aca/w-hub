// 입시 화면 머리의 경로 = 지금 켜진 입시 메뉴 이름(위 띠 이름, 누르면 그 메뉴 목록 — 뼈대 확정 3절 '경로는 켜진 탭의 메뉴 › 학생 이름').
// 학생 한 명·자소서·면접·진단 결과표 화면이 같이 쓴다. 메뉴 이름은 shared/core/menu.ts 한곳에서.
import { html, type TemplateResult } from "lit-html";
import { admHref, href } from "../../shared/core/route";
import { admOuter, isAdmMenu } from "../../shared/core/admroute";
import { MENUS } from "../../shared/core/menu";
import type { App } from "../../shell/app";
import { SL } from "./kindslice";

const here = (app: App): string => (isAdmMenu(app.route.menu) ? app.route.menu : "record");
/** 지금 켜진 입시 메뉴의 목록 주소(그 메뉴에서 마지막으로 연 목록 — 영재학교 자소서·자소서 기반 질문이면 그 목록, 항목 170) */
export const admList = (app: App): string => (SL.page && admOuter([SL.page]).menu === here(app) ? admHref(app.ws, SL.page) : href(app.ws, here(app)));
/** 머리 경로: 지금 켜진 입시 메뉴 이름(목록으로 가는 길) */
export function admCrumb(app: App): TemplateResult {
  const k = here(app);
  return html`<a href=${admList(app)}>${MENUS.find((m) => m.key === k)?.name ?? ""}</a>`;
}
