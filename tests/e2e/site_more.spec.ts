// 사이트 전체 훑기(항목 117 2절 표) PR 3 — 가로로 넘치는 줄의 '더 있음' 표시를 탭 줄 밖에도(공용 shell/layout.ts watchMore · markMore):
//   25 조건 줄 단추 묶음(.cond .seg — 실전특강 반 고르기 등) · 26 조건 줄 밖 단추 묶음도 카드 밖으로 밀리지 않고 옆으로 밀림
//   27 좁은 위 띠의 메뉴 줄(.top .menu .mlist — 입시 보조 줄은 원장님 12-19 로 없앰) · 28 표 상자(.tbox·.gridwrap — 오른쪽 끝만 흐림, 왼쪽은 붙은 첫 칸이 있어 흐리지 않음)
// 390 · 768 · 1280 폭에서 넘칠 때만 표시(굴릴 수 없는 넓은 화면에서는 없음). 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { tableBoxLayer } from "./more_layer";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/site_more`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string, width: number) => { await page.setViewportSize({ width, height: 844 }); await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr"); await page.goto(path); };
const calm = (page: Page) => expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
/** 끝까지 굴림 */
const toEnd = (box: Locator) => box.evaluate((el) => { el.scrollLeft = el.scrollWidth; });

test("준비: 실전특강 반 여덟(이름 긴 것) · 학생 몇 명(가상)", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`);
  const c = ((await call(request, "me")).centers as J[]).filter((x) => x.workspace_id === WS)[0].id;
  for (const n of ["넘침가", "넘침나", "넘침다"]) await call(request, "studentSave", { name: n, center_id: c, school_name: "가상넘침중학교" });
  await call(request, "classSetup", { kind: "course", name: "가상 넘침 과정" });
  I.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: I.course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  I.term = ((await call(request, "classMeta")).terms as J[])[0].id;
  for (let i = 1; i <= 8; i++) await call(request, "classSetup", { kind: "class", course_id: I.course, name: `가상 넘침 ${i}반` });
  // 26: 자소서 설정의 적용 학년도 갈래(조건 줄 밖 .seg)가 넘치도록 학년도 여덟(가상 학교 하나)
  for (let y = Y - 5; y <= Y + 2; y++) await call(request, "admEssaySchoolSave", { school_name: "가상넘침과학고", school_year: y, include_spaces: true, questions: [{ label: "가상 문항", content: "", limit_chars: 500, details: [] }] });
});

test("25 조건 줄 단추 묶음(실전특강 반 여덟): 390 은 끝 흐림 → 끝까지 밀면 앞쪽 흐림 · 1280 은 넘치지 않아 없음", async ({ page }) => {
  await open(page, `/#/${WS}/class/${I.term}/dash`, 390);
  await calm(page);
  await page.locator(".cond-sum").click();
  const seg = page.locator(".cond").getByRole("tablist", { name: "반" });
  await expect(seg).toHaveAttribute("data-more", "r");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "390 에서 화면이 옆으로 넘치지 않음").toBe(true);
  await shot(page, "01_390_반고르기_더있음");
  await toEnd(seg);
  await expect(seg).toHaveAttribute("data-more", "l");
  await page.setViewportSize({ width: 768, height: 844 });
  await shot(page, "01b_768_반고르기");
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(page.getByRole("tablist", { name: "반" })).not.toHaveAttribute("data-more", /./);
  await shot(page, "01c_1280_반고르기");
});

test("28 표 상자: 768 학생 목록 표가 넘치면 오른쪽 끝 흐림 · 끝까지 밀면 표시가 없어짐(왼쪽은 붙은 첫 칸이라 흐리지 않음) · 1280 은 없음", async ({ page }) => {
  await open(page, `/#/${WS}/students?k=all`, 390);
  await calm(page);
  const box = page.locator(".main .tbox").first();
  await expect(box).toHaveAttribute("data-more", "r");
  expect(await tableBoxLayer(box), "표 상자는 쌓임 층 없이 흐림 띠로").toEqual({ on: [], strip: true });
  await shot(page, "02_390_학생목록표_더있음");
  // 조금 굴리면 흐림 띠도 그만큼 따라가 보이는 오른쪽 끝에 남음(굴린 거리 = --more-l)
  await box.evaluate((el) => { el.scrollLeft = 60; });
  await expect.poll(() => box.evaluate((el) => [el.style.getPropertyValue("--more-l"), `${el.scrollLeft}px`])).toEqual(["60px", "60px"]);
  await expect(box).toHaveAttribute("data-more", "lr");
  expect(await tableBoxLayer(box), "가운데쯤에서도 오른쪽 흐림 띠").toEqual({ on: [], strip: true });
  await shot(page, "02a_390_학생목록표_조금굴림");
  await toEnd(box);
  await expect(box).toHaveAttribute("data-more", "l");
  expect(await tableBoxLayer(box), "왼쪽만 남으면 흐리지 않음(붙은 첫 칸)").toEqual({ on: [], strip: false });
  await page.setViewportSize({ width: 768, height: 844 });
  await shot(page, "02b_768_학생목록표");
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(page.locator(".main .tbox").first()).not.toHaveAttribute("data-more", /./);
  await shot(page, "03_1280_학생목록표");
});

test("27 좁은 위 띠의 메뉴 줄(입시 보조 줄 대신 — 원장님 12-19 접지 않음): 넘치면 표시 · 끝까지 밀면 바뀜(390)", async ({ page }) => {
  await open(page, `/#/${WS}/record`, 390);
  await calm(page);
  const sub = page.locator(".top .menu"); // 767 아래는 메뉴 칸 전체가 한 줄로 밀린다(총괄 12-19 M1 — frame.css). 넘침 표시도 메뉴 칸에
  await expect(sub).toBeVisible();
  const over = await sub.evaluate((el) => el.scrollWidth - el.clientWidth > 1);
  if (over) await expect(sub).toHaveAttribute("data-more", /[lr]/); // 켜진 메뉴(생기부)가 보이게 밀려 있을 수 있음
  else await expect(sub).not.toHaveAttribute("data-more", /./);
  await shot(page, "04_390_입시보조메뉴");
  // 390 에서 메뉴가 다 들어가면 넘침이 없으므로, 같은 칸을 좁혀 넘치게 해 표시가 붙고 끝까지 밀면 바뀌는지 본다(폭이 바뀌면 다시 잼)
  await sub.evaluate((el) => { el.style.flex = "0 0 160px"; el.style.width = "160px"; el.style.maxWidth = "160px"; el.scrollLeft = 0; el.dispatchEvent(new Event("scroll")); });
  await expect(sub).toHaveAttribute("data-more", "r");
  await toEnd(sub);
  await expect(sub).toHaveAttribute("data-more", "l");
});

test("26 조건 줄 밖 단추 묶음(자소서 설정 · 적용 학년도 열 갈래): 390 · 768 은 카드 밖으로 밀리지 않고 옆으로 밀림 + 끝 흐림 → 끝까지 밀면 앞쪽 흐림 · 1280 도 카드 안", async ({ page }) => {
  await open(page, `/#/${WS}/essay/settings`, 390);
  const seg = page.getByRole("tablist", { name: "적용 학년도 거르기" }), card = page.locator(".card", { has: seg });
  const inCard = async (w: number) => {
    const [a, b] = [(await seg.boundingBox())!, (await card.boundingBox())!];
    expect(a.x + a.width, `${w}: 단추 묶음이 카드 밖으로 밀리지 않음`).toBeLessThanOrEqual(b.x + b.width + 1);
  };
  for (const w of [390, 768]) {
    await page.setViewportSize({ width: w, height: 844 });
    await expect(seg).toBeVisible();
    await inCard(w);
    await expect(seg).toHaveAttribute("data-more", "r");
    await shot(page, `05_${w}_자소서설정_학년도갈래`);
  }
  await toEnd(seg);
  await expect(seg).toHaveAttribute("data-more", "l");
  await page.setViewportSize({ width: 1280, height: 844 });
  await inCard(1280);
  await shot(page, "06_1280_자소서설정_학년도갈래");
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`);
});
