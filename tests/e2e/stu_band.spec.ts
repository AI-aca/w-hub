// 학생 링크 화면: 저장의 답이 끊겨 붉은 띠가 떠도 위의 이름 줄 · 학생 메뉴를 덮지 않는다(net.ts place). 폭 1707 · 390.
//   전에는 띠가 맨 위에 붙고 본문(main.stu-main)만 내려, 띠 글이 두 줄이 되면 메뉴가 띠 밑에 깔려 눌리지 않았다. 자료는 모두 가상.
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./click_audit_seed";
import { apiCall, type J, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const WS = "yonsei", YR = calYear + 2;
const S: J = {};
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ request }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
  const T = await token(request, "owner@test.kr", "원장"), call = (action: string, body: J = {}) => apiCall(request, action, body, T, WS);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const sid = (await call("studentSave", { name: "가상띠학생", center_id: cid, school_name: "가상중학교" })).id;
  await call("studentTrackSave", { student_id: sid, school_year: YR });
  const tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === sid)!.track_id;
  await call("admAsgSave", { school_year: YR, sig: "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }] });
  S.link = (await call("admLink", { track_id: tid })).token;
});
/** 답 저장 하나의 답을 잃음: 서버는 저장하고 화면은 답을 못 받음 */
async function loseAnswer(page: Page): Promise<void> {
  let left = 1;
  await page.route(API, async (r) => {
    if (!left || !(r.request().postData() ?? "").includes('"action":"stuAsgSave"')) return r.fallback();
    left--; await r.fetch(); await r.abort();
  });
}
/** 띠 아래 끝, 이름 줄 위 끝, 가운데를 눌렀을 때 다른 것이 받는 메뉴 단추들 */
const look = (page: Page) => page.evaluate(() => {
  const band = document.querySelector("#net .net-band")?.getBoundingClientRect();
  const hidden = [...document.querySelectorAll<HTMLElement>(".stu-nav button")].filter((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || !b.contains(e); });
  return { band: band ? Math.round(band.height) : 0, gap: Math.round(document.querySelector(".stu-top")!.getBoundingClientRect().top - (band?.bottom ?? 0)), hidden: hidden.map((b) => b.textContent!.trim()) };
});

for (const w of [1707, 390] as const) test(`폭 ${w}: 붉은 띠가 떠도 이름 줄 · 학생 메뉴가 띠 아래에 다 보이고 눌림 · [닫기] 뒤 제자리`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: w === 390 ? 844 : 897 });
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(String(S.link))}`);
  const menu = page.getByRole("navigation", { name: "학생 메뉴" }), go = (name: string) => menu.getByRole("button", { name, exact: true }).click();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
  await go("과제 및 예상질문 연습");
  await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  const before = await look(page);
  expect(before.hidden).toEqual([]);
  await page.getByLabel("공통과제 1 내 답").fill(`가상 과제 답 ${w}`);
  await loseAnswer(page);
  await page.getByRole("button", { name: "답 저장" }).click();
  const band = page.locator("#net .net-band");
  await expect(band).toContainText("쓴 글은 이 화면에 남아 있습니다.");
  await page.evaluate(() => scrollTo(0, 0));
  const now = await look(page);
  console.log(`BAND ${w} | 띠 높이 ${now.band} | 이름 줄 위 끝 − 띠 아래 끝 ${now.gap} | 가려진 메뉴 ${now.hidden.join(", ") || "없음"}`);
  await prPhoto(page, 0, `stu-band-${w}`, w);
  expect(now.band, "띠가 보임").toBeGreaterThan(20);
  expect(now.hidden, "띠에 가려 눌리지 않는 메뉴").toEqual([]);
  expect(now.gap, "이름 줄이 띠 아래").toBeGreaterThanOrEqual(0);
  await band.getByRole("button", { name: "닫기" }).click();
  await expect(band).toHaveCount(0);
  expect(await look(page), "띠를 닫으면 제자리").toEqual(before);
});
