// 빈 화면 시험(empty_students · empty_diag · empty_analysis · empty_admission)이 같이 쓰는 준비: 작업공간 B 에 자료가 하나도 없는 때.
//   편집 선생님(문제은행 · 관리 권한 없음) · 보기만 하는 선생님 · 원장. 자료는 모두 가상. 사진에는 작업공간 · 센터 이름을 가린다(화면에서만 — DB 는 그대로).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, shooter, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";

export const WS = "yonsei", OWNER = "owner@test.kr", EDITOR = "empty-ed@test.kr", VIEWER = "empty-vw@test.kr";
const AREAS = ["students", "scores_naesin", "analysis", "admission", "bank", "scores_diag"];
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shoot = shooter("empty");
let hide: string[] = [];

/** 파일마다 맨 처음 한 번: 자료 비우기 · 메뉴 켜기 · 계정 둘 */
export function emptyWorkspace(): void {
  test.beforeEach(() => test.setTimeout(180_000)); // 두 계정으로 차례로 로그인 — 느린 PC 에서 기본 30초를 넘김
  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000);
    resetDb();
    sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in (${AREAS.map((a) => `'${a}'`).join(", ")})`);
    const o = await token(request, OWNER, "원장");
    hide = ((await apiCall(request, "me", {}, o, WS)).centers as J[]).filter((c) => c.workspace_id === WS).map((c) => String(c.name));
    for (const [email, name, role] of [[EDITOR, "가상편집쌤", "editor"], [VIEWER, "가상보기쌤", "viewer"]]) {
      await token(request, email, name);
      await apiCall(request, "userSave", { email, name, status: "approved", memberships: AREAS.filter((a) => a !== "bank").map((area) => ({ workspace_id: WS, area, role, center_ids: null })) }, o, WS);
    }
  });
}
/** 원장으로 서버 동작 하나 */
export const asOwner = async (rq: APIRequestContext, action: string, body: J): Promise<J> => apiCall(rq, action, body, await token(rq, OWNER, "원장"), WS);
export async function login(page: Page, email: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
}
/** 화면이 다 받을 때까지. 시험의 마지막에도 부른다 — 남은 요청이 다음 파일의 DB 비우기와 겹치면 교착(deadlock)으로 진다 */
export async function idle(page: Page): Promise<void> {
  await page.waitForTimeout(350); // 옮긴 화면이 '불러오는 중'을 그리기 전에 지나치지 않게
  await expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
}
/** 화면을 열어 다 받은 뒤 사진(작업공간 이름은 가림) */
export async function open(page: Page, path: string, shot: string): Promise<void> {
  await page.goto(`/#/${WS}/${path}`);
  await idle(page);
  await page.addStyleTag({ content: ".top .ws-switch, .top .chip.wsname { visibility: hidden }" });
  await page.evaluate((names) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const h of names) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join("센터 1"); }, hide);
  await shoot(page, shot);
}
