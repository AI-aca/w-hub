// 원장(관리) 모의고사 설정 걷기(1707x897): 점수가 이미 있는 시험의 환산 비율을 바꾸면 종합성적 · 석차가 묻지 않고 바뀌는지,
//   틀린 비율은 막히는지, 새로 고쳐도 남는지, [바뀐 내역]에 남는지. 자료는 모두 가상(학생 가명 · 시험 DB 의 가명 센터).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_settings_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // eslint 없음 — 시험 안의 응답 모양
const S: Record<string, any> = {};
const STU = ["가상설정갑", "가상설정을"];
const C1 = "달빛(지역)";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
// 칸 저장이 끝날 때까지: 칸의 저장 표시와 머리의 "저장 중…"이 모두 사라짐
const saved = async (page: Page) => {
  await expect(page.locator("td.saving, .saving")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("저장 중…")).toHaveCount(0, { timeout: 15_000 });
};
// 작업공간 이름 · 시험 DB 센터 이름은 사진에서 가린다
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
  await page.evaluate((c) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue?.includes(c)) n.nodeValue = n.nodeValue.replaceAll(c, "센터 1"); }, C1);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 종합성적 표를 오른쪽 끝(총점 · 환산 칸)까지 밀어 사진에 환산이 보이게 */
const toRight = (page: Page) => page.evaluate(() => document.querySelectorAll("main *").forEach((el) => { if (el.scrollWidth > el.clientWidth + 4 && getComputedStyle(el).overflowX !== "visible") el.scrollLeft = el.scrollWidth; }));
/** 종합성적 표에서 학생 줄의 환산 점수 · 석차(줄 끝 백분위 앞 두 칸 가운데 환산 점수 · 석차) */
async function conv(page: Page, n: string): Promise<[string, string]> {
  const cells = (await page.getByRole("table", { name: "종합성적" }).locator("tbody tr").filter({ hasText: n }).locator("td").allInnerTexts()).map((x) => x.trim());
  return [cells[cells.length - 3], cells[cells.length - 2]];
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
});

test("준비: 점수가 이미 들어간 시험(수학 1문항 10점 · 과학 1문항 15점) · 가상 학생 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.name === C1)!.id;
  const ids = [];
  for (const n of STU) ids.push((await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id);
  S.e = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 설정 걷기 1차" })).id;
  const m = (await call(request, "mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] })).items[0].id;
  const s = (await call(request, "mockItemAdd", { id: S.e, subject: "sci", items: [{ no: "1", area: "물리", max: 15 }] })).items[0].id;
  const sh = await call(request, "mockTakerAdd", { id: S.e, student_ids: ids });
  const t = (n: string) => sh.takers.find((x: J) => x.name === n).id;
  // 갑: 수학 10 · 과학 0 / 을: 수학 0 · 과학 15
  for (const [a, item, v] of [[t(STU[0]), m, 10], [t(STU[0]), s, 0], [t(STU[1]), m, 0], [t(STU[1]), s, 15]]) {
    await call(request, "mockCell", { id: S.e, attempt_id: a, item_id: item, value: v, from: null });
  }
});

test("환산 비율 바꾸기 → 이미 넣은 점수의 환산 · 석차가 묻지 않고 바뀜 · 틀린 비율 막음 · 새로 고침 · 바뀐 내역", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await idle(page);

  // 1) 기본 비율(수학 1.2 · 과학 2/3): 갑 10×1.2 = 12.0(1등) · 을 15×2/3 = 10.0(2등)
  await page.goto(`/#/weiz/mock/${S.e}/total`);
  await idle(page);
  await expect(page.getByRole("table", { name: "종합성적" }).locator("tbody tr")).toHaveCount(2);
  expect(await conv(page, STU[0])).toEqual(["12.0", "1"]);
  expect(await conv(page, STU[1])).toEqual(["10.0", "2"]);
  await toRight(page); await shot(page, "01_종합성적_바꾸기전");

  // 2) 틀린 비율은 막고 칸을 되돌림
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  await idle(page);
  const cm = page.getByLabel("수학 환산 비율");
  await expect(cm).toHaveValue("1.2");
  for (const bad of ["-1", "0", "abc", "0/3"]) {
    await cm.fill(bad); await cm.press("Tab"); await saved(page);
    await expect(page.locator("#toasts")).toContainText("수학 환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요.");
    await expect(cm, `틀린 값 ${bad} 뒤 되돌림`).toHaveValue("1.2");
  }
  await shot(page, "02_틀린비율_막음");
  // 2-1) "1/0"(0 으로 나눔): 막히는지 본 그대로 적는다 — 서버 convIn 은 parseRatio("1/0") = Infinity > 0 이라 받는 것으로 읽힘
  await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  await cm.fill("1/0"); await cm.press("Tab"); await saved(page);
  S.div0Toast = (await page.locator("#toasts").innerText()).trim();
  S.div0 = await cm.inputValue();
  S.div0Note = (await page.locator(".note").filter({ hasText: "환산 만점" }).first().innerText()).trim();
  await shot(page, "02b_비율_1나누기0");
  if (S.div0 === "1/0") {
    await page.goto(`/#/weiz/mock/${S.e}/total`); await idle(page);
    S.div0Total = await conv(page, STU[0]);
    await toRight(page); await shot(page, "02c_비율_1나누기0_종합성적");
    await page.goto(`/#/weiz/mock/${S.e}/settings`); await idle(page);
    await cm.fill("1.2"); await cm.press("Tab"); await saved(page);
    await expect(cm).toHaveValue("1.2");
  }
  console.log("1/0 뒤:", JSON.stringify({ v: S.div0, toast: S.div0Toast, note: S.div0Note, total: S.div0Total }));

  // 3) 0.5 로 바꿈 — 확인 창 없이 바로 저장된다(본 그대로 적는다)
  await cm.fill("0.5"); await cm.press("Tab"); await saved(page);
  S.dialogs = await page.locator("dialog[open]").count();
  await expect(page.getByText("환산 만점: 수학 5 + 과학 10 = 15")).toBeVisible();
  await shot(page, "03_비율_0.5_저장");
  await page.reload(); await idle(page);
  await expect(page.getByLabel("수학 환산 비율")).toHaveValue("0.5");

  // 4) 종합성적: 갑 10×0.5 = 5.0(2등) · 을 10.0(1등) — 넣은 점수는 그대로인데 석차가 뒤집힘
  await page.goto(`/#/weiz/mock/${S.e}/total`);
  await idle(page);
  expect(await conv(page, STU[0])).toEqual(["5.0", "2"]);
  expect(await conv(page, STU[1])).toEqual(["10.0", "1"]);
  await toRight(page); await shot(page, "04_종합성적_바꾼뒤_석차뒤집힘");

  // 5) [바뀐 내역]에 남는가
  await page.goto(`/#/weiz/mock/${S.e}/log`);
  await idle(page);
  await expect(page.locator("main, dialog[open], aside").filter({ hasText: "수학 환산 비율" }).first()).toBeVisible();
  await shot(page, "05_바뀐내역");
  expect(S.dialogs, "환산 비율 저장 때 뜬 확인 창 수(본 값 기록)").toBe(0);
});
