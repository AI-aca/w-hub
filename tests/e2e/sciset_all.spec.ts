// 입시 › 설정 › 학교별 자소서 문항 › [여러 과학고 한 번에 고치기](옛 과학고 사이트 설정의 한 번에 저장): 바뀐 학교만 한 번에 · 하나라도 틀리면 아무것도 저장하지 않고 어디인지 알림 ·
//   그사이 다른 분이 고친 학교는 덮지 않음 · 답만 잃고 다시 눌러도 막히지 않음. 자료는 모두 가상
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb(), OWNER = "owner@test.kr", S: J = {};
test.afterAll(() => db.end());
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/sciset_all`;
const shot = async (page: Page, n: string) => { mkdirSync(OUT, { recursive: true }); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w!, height: h! }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}_${w}.png` }); } };
const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => apiCall(rq, action, body, S.tk, ws);
const now = async (ws = "weiz") => (await db`select s.school_name || ' ' || coalesce(s.school_year::text, '기본') || ' ' || string_agg(q.label || '/' || q.content || '/' || coalesce(q.limit_chars::text, '-'), '+' order by q.sort) as v
  from admission.essay_schools s join admission.essay_questions q on q.school_id = s.id where s.workspace_id = ${ws} group by s.id order by s.id`).map((x) => x.v as string);
const box = (page: Page, kind = "과학고") => page.getByRole("dialog", { name: `여러 ${kind} 한 번에 고치기` }), saveBtn = (page: Page) => box(page).getByRole("button", { name: "바뀐 학교 모두 저장" });
const openBox = async (page: Page) => { await page.getByRole("button", { name: "여러 과학고 한 번에 고치기" }).click(); await expect(box(page)).toBeVisible(); };
const unfold = (page: Page, name: string) => box(page).locator(`[data-school="${name}"] > summary`).click();

test("준비: 입시 켜기 · 가상 과학고 셋", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'admission'`], { stdio: "inherit" });
  S.tk = await token(request, OWNER, "원장");
  for (const [n, y] of [["가상갑과고", 2028], ["가상을과고", 2028], ["가상병과고", null]]) await call(request, "admEssaySchoolSave", { school_name: n, school_year: y, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 물음", limit_chars: 500, details: [] }] });
  await call(request, "admEssaySchoolSave", { school_name: "가상외고", school_year: null, include_spaces: false, questions: [{ label: "가상 동기", content: "가상 물음", limit_chars: 500, details: [] }] }, "yonsei");
});

test("두 학교를 고치고 한 번 누르면 둘 다 저장 · 빈 문항이 있으면 어디인지 알리고 아무것도 저장하지 않음 · 고치지 않은 학교는 보내지 않음", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/essay/settings"); await openBox(page);
  await expect(saveBtn(page)).toBeDisabled(); await expect(box(page).locator("details")).toHaveCount(3);
  await unfold(page, "가상갑과고 2028학년도"); await box(page).getByLabel("가상갑과고 2028학년도 1번 글자 수").fill("700");
  await unfold(page, "가상병과고 기본"); await box(page).getByLabel("가상병과고 기본 1번 문항 내용").fill("");
  await expect(box(page).getByRole("status").filter({ hasText: "고친 학교" })).toHaveText("고친 학교 2곳"); await shot(page, "01_두_학교_고침");
  const was = await now();
  await saveBtn(page).click(); await expect(box(page).getByTestId("all-msg")).toHaveText("아무것도 저장하지 않았습니다.\n가상병과고 기본: 1번째 문항의 내용을 넣으세요.", { useInnerText: true }); await expect(box(page).getByTestId("all-msg")).toBeInViewport();
  await shot(page, "02_빈_문항_알림"); expect(await now()).toEqual(was);
  await box(page).getByLabel("가상병과고 기본 1번 문항 내용").fill("가상 고친 물음");
  const sent = page.waitForRequest((r) => (r.postData() ?? "").includes('"admEssaySchoolsSave"'));
  await saveBtn(page).click(); expect((((await sent).postDataJSON() as J).schools as J[]).map((s) => s.school_name)).toEqual(["가상갑과고", "가상병과고"]);
  await expect(box(page)).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("학교 2곳의 자소서 문항을 저장했습니다."); await shot(page, "03_저장됨");
  expect(await now()).toEqual(["가상갑과고 2028 가상 동기/가상 물음/700", "가상을과고 2028 가상 동기/가상 물음/500", "가상병과고 기본 가상 동기/가상 고친 물음/500"]);
});

test("그사이 다른 분이 고친 학교는 덮지 않고 알림 → 그 학교만 지금 내용으로 바꾸면 나머지 고친 것과 함께 저장", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/essay/settings"); await openBox(page);
  await unfold(page, "가상갑과고 2028학년도"); await box(page).getByLabel("가상갑과고 2028학년도 1번 글자 수").fill("800");
  await unfold(page, "가상을과고 2028학년도"); await box(page).getByLabel("가상을과고 2028학년도 1번 글자 수").fill("900");
  const x = ((await call(request, "admSciSettings")).schools as J[]).find((s) => s.school_name === "가상을과고")!;
  await call(request, "admEssaySchoolSave", { id: x.id, ver: x.ver, school_name: x.school_name, school_year: x.school_year, questions: [{ label: "가상 동기", content: "가상 다른 분의 물음", limit_chars: 600, details: [] }] });
  const was = await now();
  await saveBtn(page).click(); await expect(box(page).getByTestId("all-msg")).toContainText("가상을과고 2028학년도: 다른 분이 먼저 고쳤습니다."); expect(await now()).toEqual(was);
  const b = box(page).locator('[data-school="가상을과고 2028학년도"]'); await expect(box(page).getByTestId("all-clash")).toHaveCount(1); await expect(b.getByTestId("all-clash")).toBeVisible(); await shot(page, "04_그사이_바뀜");
  await b.getByRole("button", { name: /^지금 내용으로 바꾸기/ }).click();
  await expect(box(page).getByLabel("가상을과고 2028학년도 1번 문항 내용")).toHaveValue("가상 다른 분의 물음"); await expect(box(page).getByLabel("가상갑과고 2028학년도 1번 글자 수"), "다른 학교에 고친 것은 그대로").toHaveValue("800");
  await box(page).getByLabel("가상을과고 2028학년도 1번 글자 수").fill("650"); await saveBtn(page).click(); await expect(box(page)).toHaveCount(0);
  expect(await now()).toEqual(["가상갑과고 2028 가상 동기/가상 물음/800", "가상을과고 2028 가상 동기/가상 다른 분의 물음/650", "가상병과고 기본 가상 동기/가상 고친 물음/500"]);
});

test("저장은 됐는데 답만 잃음 → 한 곳을 더 고치고 다른 곳은 되돌려 다시 눌러도 막히지 않고 화면대로 저장 · 붉은 줄도 걷힘 · 고친 채 닫으면 물음", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/essay/settings"); await openBox(page);
  let lose = true; await page.route(API, async (r) => { if (!lose || (r.request().postDataJSON() as J | null)?.action !== "admEssaySchoolsSave") return r.fallback(); lose = false; await r.fetch(); await r.abort("internetdisconnected"); });
  await unfold(page, "가상갑과고 2028학년도"); const a = box(page).getByLabel("가상갑과고 2028학년도 1번 글자 수"); await a.fill("810");
  await unfold(page, "가상을과고 2028학년도"); const b = box(page).getByLabel("가상을과고 2028학년도 1번 글자 수"); await b.fill("910");
  await saveBtn(page).click(); await expect(page.locator("#net .net-band")).toContainText("저장됐는지 알 수 없습니다"); await expect(saveBtn(page)).toBeEnabled();
  expect((await now()).slice(0, 2), "서버에는 들어감").toEqual(["가상갑과고 2028 가상 동기/가상 물음/810", "가상을과고 2028 가상 동기/가상 다른 분의 물음/910"]);
  await a.fill("820"); await b.fill("650"); await saveBtn(page).click(); await expect(box(page)).toHaveCount(0); await expect(page.locator("#net .net-band")).toHaveCount(0);
  expect((await now()).slice(0, 2), "고친 값 · 되돌린 값 그대로").toEqual(["가상갑과고 2028 가상 동기/가상 물음/820", "가상을과고 2028 가상 동기/가상 다른 분의 물음/650"]);
  await openBox(page); await unfold(page, "가상병과고 기본"); await box(page).getByLabel("가상병과고 기본 1번 문항 이름").fill("가상 새 이름");
  await saveBtn(page).click(); const q = page.getByRole("dialog", { name: "문항 이름 확인" }); await expect(q).toContainText("가상병과고 기본: 가상 동기"); await q.getByRole("button", { name: "취소" }).click();
  await box(page).getByRole("button", { name: "닫기", exact: true }).last().click(); await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); await expect(box(page)).toHaveCount(0);
});

test("작업공간 B 는 '학교' 낱말로 · 저장됨", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/essay/settings"); await page.getByRole("button", { name: "여러 학교 한 번에 고치기" }).click();
  const d = box(page, "학교"); await d.getByLabel("가상외고 기본 1번 글자 수").fill("400"); await shot(page, "05_작업공간B"); await d.getByRole("button", { name: "바뀐 학교 모두 저장" }).click(); await expect(d).toHaveCount(0);
  expect(await now("yonsei")).toEqual(["가상외고 기본 가상 동기/가상 물음/400"]);
});
