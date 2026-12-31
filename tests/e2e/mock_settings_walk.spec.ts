// 원장(관리) 모의고사 설정 걷기(1707x897): 점수가 이미 있는 시험의 환산 비율 · 커트라인을 바꾸면 먼저 묻는지(총괄 결정 12-23),
//   틀린 비율("1/0" 포함)은 화면 · 서버 둘 다 막는지, 잘못 저장된 비율을 알리는지, 새로 고쳐도 남는지, [바뀐 내역]에 앞 값 → 새 값이 남는지. 자료는 모두 가상(학생 가명 · 시험 DB 의 가명 센터).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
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
  S.ids = ids;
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

test("환산 비율 · 커트라인 바꾸기 → 확인 창(걸리는 학생 수) · 취소면 그대로 · 바꾸면 환산 · 석차가 다시 계산 · 틀린 비율 막음 · 잘못 저장된 비율 알림 · 바뀐 내역", async ({ page, request }) => {
  test.setTimeout(480_000);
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

  // 2) 틀린 비율은 화면이 막고(서버로 보내지 않음) 칸을 되돌림 — "1/0"(0 으로 나눔) · "0/3" 포함
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  await idle(page);
  const cm = page.getByLabel("수학 환산 비율");
  await expect(cm).toHaveValue("1.2");
  for (const bad of ["-1", "0", "abc", "0/3", "1/0", "2/0.0"]) {
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    await cm.fill(bad); await cm.press("Tab"); await saved(page);
    await expect(page.locator("#toasts")).toContainText("환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요");
    await expect(cm, `틀린 값 ${bad} 뒤 되돌림`).toHaveValue("1.2");
  }
  await shot(page, "02_틀린비율_막음_1나누기0");
  // 서버도 막는다(화면을 거치지 않은 요청)
  const r0 = await (await request.post(API, { headers: { origin: WEB }, data: { action: "mockExamCell", token: S.owner, ws: "weiz", id: S.e, field: "conv.math", value: "1/0", from: "1.2" } })).json();
  expect([r0.ok, r0.error], "서버가 1/0 을 막음").toEqual([false, "수학 환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요."]);

  // 3) 0.5 로 바꿈 → 확인 창(점수가 들어간 학생 2명) → [취소]면 1.2 그대로 · 다시 → [바꾸기]
  const ask = page.getByRole("dialog", { name: "환산 비율 바꾸기" });
  await cm.fill("0.5"); await cm.press("Tab");
  await expect(ask).toContainText("수학 환산 비율을 1.2 → 0.5로 바꾸면 이 시험에 이미 점수가 들어간 학생 2명의 환산 점수와 석차 · 상위 %가 새 비율로 다시 계산됩니다");
  await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  await page.waitForTimeout(500); // 창이 다 열린 뒤 찍는다
  await shot(page, "03_환산비율_확인창");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(cm).toHaveValue("1.2");
  await page.reload(); await idle(page);
  await expect(cm, "취소하면 저장하지 않음").toHaveValue("1.2");
  await cm.fill("0.5"); await cm.press("Tab");
  await ask.getByRole("button", { name: "바꾸기", exact: true }).click();
  await saved(page);
  await expect(page.getByText("환산 만점: 수학 5 + 과학 10 = 15")).toBeVisible();
  await page.reload(); await idle(page);
  await expect(page.getByLabel("수학 환산 비율")).toHaveValue("0.5");

  // 4) 종합성적: 갑 10×0.5 = 5.0(2등) · 을 10.0(1등) — 넣은 점수는 그대로, 석차가 뒤집힘(물은 뒤에 바뀜)
  await page.goto(`/#/weiz/mock/${S.e}/total`);
  await idle(page);
  expect(await conv(page, STU[0])).toEqual(["5.0", "2"]);
  expect(await conv(page, STU[1])).toEqual(["10.0", "1"]);
  await toRight(page); await shot(page, "04_종합성적_바꾼뒤");

  // 5) 커트라인: 값이 있는 줄을 바꾸면 묻는다(처음 넣는 칸은 묻지 않음)
  await call(request, "mockCutoffAdd", { id: S.e, rows: [{ name: "가상학교", math: 4, sci: 6 }] });
  const nc = ((await call(request, "mockGet", { id: S.e })).cutoffs as J[]).findIndex((c) => c.name === "가상학교") + 1; // 기본 줄 뒤에 붙음
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  await idle(page);
  const cut = page.getByLabel(`커트라인 ${nc} 수학`);
  await expect(cut).toHaveValue("4", { timeout: 30_000 });
  await cut.fill("5"); await cut.press("Tab");
  const ca = page.getByRole("dialog", { name: "커트라인 바꾸기" });
  await expect(ca).toContainText("'가상학교' 커트라인의 수학 환산을 4 → 5로 바꾸면 이 시험에 점수가 들어간 학생 2명 기준의 이 커트라인의 상위 %");
  await page.waitForTimeout(500);
  await shot(page, "05_커트라인_확인창");
  await ca.getByRole("button", { name: "바꾸기", exact: true }).click();
  await saved(page);
  await page.reload(); await idle(page);
  await expect(page.getByLabel(`커트라인 ${nc} 수학`)).toHaveValue("5");

  // 6) [바뀐 내역]에 앞 값 → 새 값
  await page.goto(`/#/weiz/mock/${S.e}/log`);
  await idle(page);
  const log = page.locator("dialog[open]");
  await expect(log.locator("tr", { hasText: "수학 환산 비율" }).first()).toContainText("1.2 → 0.5");
  await expect(log.locator("tr", { hasText: "가상학교" }).first()).toContainText("4 → 5");
  await shot(page, "06_바뀐내역");

  // 7) 예전에 잘못 저장된 비율("1/0")이 남아 있으면: 위에 알림 · 환산 칸은 '미응시'가 아니라 '비율 오류'
  sql(`update assess.assessments set config = jsonb_set(config, '{conv,math}', '"1/0"') where id = ${S.e}`);
  const leave: string[] = [];
  page.on("dialog", (d) => { leave.push(`${d.type()}:${d.message()}`); void d.accept(); });
  await page.goto(`/#/weiz/mock/${S.e}/total`);
  await page.reload(); await idle(page);
  console.log("새로 고침 때 뜬 창:", JSON.stringify(leave));
  await expect(page.getByTestId("conv-bad")).toContainText('환산 비율이 잘못돼 있습니다(수학 "1/0")');
  const row = (await page.getByRole("table", { name: "종합성적" }).locator("tbody tr").first().locator("td").allInnerTexts()).map((x) => x.trim());
  expect(row.slice(-2), "환산 석차 · 백분위 = 비율 오류").toEqual(["비율 오류", "비율 오류"]);
  await toRight(page); await shot(page, "07_잘못저장된비율_알림");
  const excel = async (): Promise<string[]> => {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
    return (await readXlsx(new Uint8Array(readFileSync((await dl.path())!))))[0].rows[1].map(String);
  };
  expect((await excel()).slice(-3), "종합성적 엑셀 환산 점수 · 석차 · 상위 %").toEqual(["-", "비율 오류", "비율 오류"]);
  // [순위별 정리]도 같은 까닭으로(본 학생이 미응시로 보이지 않게)
  await page.goto(`/#/weiz/mock/${S.e}/rank`); await idle(page);
  await page.getByLabel("석차 매길 점수", { exact: true }).selectOption("tot");
  const rk = (await page.getByRole("table", { name: "순위별 정리" }).locator("tbody tr").first().locator("td").allInnerTexts()).map((x) => x.trim());
  expect(rk.slice(-2), "순위별 정리 환산 석차 · 상위 % = 비율 오류").toEqual(["비율 오류", "비율 오류"]);
  expect((await excel()).slice(-3), "순위별 정리 엑셀 환산 점수 · 석차 · 상위 %").toEqual(["-", "비율 오류", "비율 오류"]);
  // 성적 추이 · 학생 화면 [모의고사] 탭 · 두 시험 합산도 미응시 · 빈 칸이 아니라 까닭으로
  await page.goto(`/#/weiz/mock/${S.e}/trend?s=${S.ids[0]}`); await idle(page);
  const tr = (await page.getByRole("table", { name: "학생 성적 추이" }).locator("tbody tr").first().locator("td").allInnerTexts()).map((x) => x.trim());
  expect(tr.slice(1, 4), "성적 추이 환산 총점 · 석차 · 상위 %").toEqual(["-", "비율 오류", "비율 오류"]);
  await page.goto(`/#/weiz/students/${S.ids[0]}/mock`); await idle(page);
  const st = (await page.getByTestId("stu-mock").locator("tbody tr").first().locator("td").allInnerTexts()).map((x) => x.trim());
  expect(st.slice(-3), "학생 화면 환산 총점 · 석차 · 상위 %").toEqual(["-", "비율 오류", "비율 오류"]);
  await call(request, "mockCreate", { school_year: 2051, round: 2, title: "가상 설정 걷기 2차" });
  await page.goto(`/#/weiz/mock/${S.e}/total?w=sum`); await page.reload(); await idle(page);
  await expect(page.getByTestId("pair-bad"), "두 시험 합산").toContainText("환산 비율이 잘못돼 있습니다");
  await expect(page.getByRole("button", { name: "엑셀로 내보내기" })).toHaveCount(0);
  sql(`update assess.assessments set config = jsonb_set(config, '{conv,math}', '"1.2"') where id = ${S.e}`);
});
