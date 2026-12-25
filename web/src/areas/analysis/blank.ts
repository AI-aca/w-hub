// 기출 분석에 자료가 없을 때의 상자(원장님 12-24): 까닭 한 줄 + [문항 입력으로 가기](고른 조건 그대로) + 덧붙이는 줄. 문항 리포트 · 출제 통계 · 기출 시험 목록이 같이 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { href, withQ } from "../../shared/core/route";
import { can, type App } from "../../shell/app";
import { A } from "./state";

/** 지금 고른 조건을 실은 기출 분석 화면 주소. over = 바꿀 조건(다른 시험의 리포트) */
export const paperHref = (app: App, screen: "qinput" | "qreport" | "qlist", over: { g?: number; e?: string; sc?: number; l?: string } = {}): string =>
  withQ(href(app.ws, "naesin", screen), { c: A.center, y: A.year, s: A.subject, l: A.level, sc: A.school, g: A.grade, e: A.sem ? `${A.sem}-${A.period}` : "", ...over });

/** 까닭 + 갈 곳. 입력 권한이 없으면 단추 대신 누가 넣는지 */
export const blankLine = (app: App, why: string): TemplateResult => can(app, "analysis", "editor")
  ? html`<p>${why}</p><a class="btn" href=${paperHref(app, "qinput")}>문항 입력으로 가기</a>`
  : html`<p>${why} 문항은 입력 권한이 있는 선생님이 넣습니다.</p>`;
export const blankBox = (app: App, why: string, more: TemplateResult | typeof nothing = nothing): TemplateResult =>
  html`<div class="card" data-testid="ana-blank"><div class="empty blank">${blankLine(app, why)}${more}</div></div>`;
