// 화면 시험(2027-01-01): 생기부 목록의 '빠진 학기' 칸(두 작업공간) · 작업공간 B 점수 기록의 [숨기기].
//   성적이 없는 학기는 채워서 셈하므로(만점) 점수만 보면 성적이 하나도 없는 학생이 맨 위에 선다 — 셈 · 차례는 그대로 두고 옆 칸에 표시만.
//   자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다.
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {}, YR = 2028, PR = 0;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
/** 그 학생 줄에서 이름이 h 로 시작하는 칸 */
async function cell(page: Page, name: string, h: string): Promise<Locator> {
  const th = page.locator(".content table.t").first().locator("thead th");
  await expect(th.filter({ hasText: h }).first()).toBeVisible(); // 표가 그려지기 전에 세면 칸 번호가 어긋남
  const hs = await th.allInnerTexts();
  return row(page, name).locator("td").nth(hs.findIndex((x) => x.trim().startsWith(h)));
}
/** 두 너비에서 화면 기준 위반 0(가로 넘침 · 꺾임 포함) + PR 사진 */
async function seen(page: Page, name: string, at?: Locator) {
  for (const w of [1707, 1280] as const) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await at?.evaluate((el) => el.scrollIntoView({ block: "center" })); // 사진에 그 자리가 보이게
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${name} ${w}`, timeout: 5_000 }).toEqual([]);
    await prPhoto(page, PR, w === 1707 ? name : `${name}-1280`, w);
  }
}

test("준비: 두 작업공간 입시 켜기(시험 DB 만) · 계정 · 가상 학생 셋씩(성적 다 있음 · 일부 학기만 없음 · 하나도 없음)", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  S.owner = await token(request, "owner@test.kr", "원장");
  const cs = (await call(request, "weiz", "me")).centers as J[];
  for (const [k, role] of [["vw", "viewer"], ["ed", "editor"], ["ad", "admin"]]) {
    const email = `ng-${k}@test.kr`;
    await token(request, email);
    await call(request, "weiz", "userSave", { email, status: "approved", memberships: ["weiz", "yonsei"].flatMap((w) => [{ workspace_id: w, area: "admission", role, center_ids: null }, { workspace_id: w, area: "students", role: "viewer", center_ids: null }]) });
  }
  const g = (ts: string[], sub: string) => ts.map((t) => `${t} ${sub} A (0점)`), all = ["2-1", "2-2", "3-1"];
  const A: [string, number, J, number][] = [["가상성적가", 380, { mathGrades: g(all, "수학"), sciGrades: g(all, "과학"), allGrades: [] }, 6],
    ["가상성적나", 390, { mathGrades: g(["2-1", "2-2"], "수학"), sciGrades: g(["2-1"], "과학"), allGrades: [] }, 3], ["가상성적다", 400, { mathGrades: [], sciGrades: [], allGrades: [] }, 0]];
  const t = (ts: string[], v = "A") => Object.fromEntries(ts.map((x) => [x, v]));
  const B: J[] = [{ englishGrades: t([...all, "3-2"], "B"), koreanGrades: t(all), socialGrades: t(all) }, { englishGrades: t(["2-2", "3-1"]), koreanGrades: t(["3-1"]), socialGrades: t(["2-2", "3-1"]) }, {}];
  for (const ws of ["weiz", "yonsei"]) {
    for (const [i, [name, total, ex, counted]] of A.entries()) {
      const id = (await call(request, ws, "studentSave", { name, center_id: cs.find((c) => c.workspace_id === ws)!.id, school_name: "가상중학교" })).id;
      await call(request, ws, "studentTrackSave", { student_id: id, school_year: YR });
      S[ws + i] = id;
      if (ws === "yonsei") await call(request, ws, "admForeignSave", { student_id: id, basis: B[i], client_key: crypto.randomUUID() });
      else await db`insert into admission.diagnoses (student_id, engine, stage, total, extracted_json, scores_json) values (${id}, 'record', 'ALL', ${total}, ${db.json(ex as never)}, ${db.json({ gate: { status: "pass", counted } })})`;
    }
  }
});

for (const [ws, some] of [["weiz", "2-2 과학 · 3-1 수학·과학"], ["yonsei", "2-1 · 2-2 국어"]]) {
  test(`생기부 목록 '빠진 학기' 칸(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}, 열람): 하나도 없음과 일부만 없음이 구별됨 · 마우스 글에 어느 학기 · 점수와 차례는 그대로`, async ({ page }) => {
    await open(page, "ng-vw@test.kr", `/#/${ws}/record`);
    await expect(row(page, "가상성적")).toHaveCount(3);
    await expect(await cell(page, "가상성적가", "빠진 학기")).toHaveText(/^-?$/);
    const n = await cell(page, "가상성적나", "빠진 학기"), d = await cell(page, "가상성적다", "빠진 학기");
    await expect(n).toHaveText("일부 성적 없음");
    await expect(n.locator(".chip")).toHaveAttribute("title", new RegExp(`^${some}[^.]* 성적이 `));
    await expect(d).toHaveText("성적 없음");
    await expect(d.locator(".chip")).toHaveAttribute("title", /^2-1.* · 2-2.* · 3-1.* 성적이 /);
    await expect(await cell(page, "가상성적다", "생기부 점수"), "점수 칸에는 점수만").toHaveText(/^(400|160)점?$/);
    if (ws === "weiz") { // 표시가 차례를 바꾸지 않음: 점수가 높은 차례 그대로
      await page.locator(".content table.t thead th").filter({ hasText: "생기부 점수" }).first().click();
      await expect(page.locator(".content table.t tbody tr")).toContainText(["가상성적다", "가상성적나", "가상성적가"]);
    }
    if (ws === "yonsei") for (const w of [1280, 1707]) { // 동점일 때 보는 성적: 넓은 화면은 한 줄, 좁으면 두 줄까지
      await page.setViewportSize({ width: w, height: 897 });
      const tie = (await cell(page, "가상성적다", "동점일 때")).locator("span").first();
      await expect(tie).toHaveText("미정-미정-미정-미정");
      await expect.poll(() => tie.evaluate((e) => new Set([...e.getClientRects(), ...[...e.children].flatMap((c) => [...c.getClientRects()])].map((r) => Math.round(r.top))).size), `${w} 줄 수`).toBeLessThanOrEqual(w === 1707 ? 1 : 2);
    }
    await seen(page, `no-term-${ws === "weiz" ? "a" : "b"}`);
    // 1280 에서도 표가 옆으로 넘치지 않음(이 칸이 늘어 작업공간 B 의 끝 칸들이 카드 밖으로 나갔었다)
    await expect.poll(() => page.locator(".content .tbox").first().evaluate((e) => e.scrollWidth - e.clientWidth), "1280 표 넘침").toBeLessThanOrEqual(1);
  });
}

test("작업공간 B 점수 기록 [숨기기](관리): 확인 창이 목록 점수가 어떻게 되는지 알림 → 기록 · 점수 · 목록이 앞 진단으로 · 고치던 칸은 그대로 → 다시 보이기", async ({ page, request }) => {
  const ad = await token(request, "ng-ad@test.kr");
  await call(request, "yonsei", "admForeignSave", { student_id: S.yonsei0, basis: {}, client_key: crypto.randomUUID() }, ad); // 성적 없는 두 번째 진단(160점)
  await open(page, "ng-ad@test.kr", `/#/yonsei/record/${S.yonsei0}`);
  const hist = page.getByLabel("점수 기록"), now = page.getByLabel("지금 점수"), hid = page.getByLabel("숨긴 생기부·진단");
  await expect(hist.locator("tbody tr")).toHaveCount(2);
  await expect(now).toContainText("160");
  await expect(hid).toHaveCount(0);
  await seen(page, "b-hide-history", hist);
  const e21 = page.getByLabel("점수 넣기").getByLabel("영어 2학년 1학기");
  await e21.selectOption("C");
  await hist.locator("tbody tr").first().getByRole("button", { name: /이 진단 숨기기$/ }).click();
  const ask = page.getByRole("dialog", { name: "이 진단 숨기기" });
  await expect(ask).toContainText("점수 기록에서 빠집니다.");
  await expect(ask).toContainText(/학생 목록의 점수는 바로 앞 진단\(.+, 144점\)으로 돌아갑니다/);
  await prPhoto(page, PR, "b-hide-ask", 1280);
  await ask.getByRole("button", { name: "이 진단 숨기기" }).click();
  await expect(page.locator(".toast").last()).toContainText("숨겼습니다.");
  await expect(hist.locator("tbody tr")).toHaveCount(1);
  await expect(now).toContainText("144");
  await expect(e21, "저장하지 않고 고치던 칸").toHaveValue("C");
  await hid.getByRole("button", { name: "숨긴 것 보기 (1)" }).click();
  await expect(hid.locator("tbody tr")).toHaveCount(1);
  await seen(page, "b-hide-card");
  await hid.getByRole("button", { name: /진단 다시 보이기$/ }).click();
  await expect(hist.locator("tbody tr")).toHaveCount(2);
  await expect(now).toContainText("160");
  await expect(e21).toHaveValue("C");
  // 고치는 사이 다른 분이 넣은 새 점수: 표는 새로 받아도 저장할 때 묻는다 · 그 점수를 숨기면(더 새것이 없음) 묻지 않고 저장
  await call(request, "yonsei", "admForeignSave", { student_id: S.yonsei0, basis: { englishGrades: { "2-1": "B" } }, client_key: crypto.randomUUID() }, ad);
  await page.goto(`/#/yonsei/students/${S.yonsei0}/essay`); // 같은 학생의 다른 탭에 갔다 옴(고치던 칸은 그대로)
  await expect(hist).toHaveCount(0);
  await page.goto(`/#/yonsei/students/${S.yonsei0}/record`);
  await expect(hist.locator("tbody tr")).toHaveCount(3, { timeout: 15_000 });
  await expect(e21).toHaveValue("C");
  const other = page.getByRole("dialog", { name: "다른 점수 기록이 있습니다" }), save = page.getByRole("button", { name: "점수 저장" });
  await save.click();
  await expect(other).toBeVisible();
  await other.getByRole("button", { name: "취소" }).click();
  await expect(e21).toHaveValue("C");
  await hist.locator("tbody tr").first().getByRole("button", { name: /이 진단 숨기기$/ }).click();
  await ask.getByRole("button", { name: "이 진단 숨기기" }).click();
  await expect(hist.locator("tbody tr")).toHaveCount(2);
  await save.click();
  await expect(page.locator(".toast").last()).toContainText("점수를 저장했습니다");
  await expect(other).toHaveCount(0);
  await expect(hist.locator("tbody tr")).toHaveCount(3);
  // 하나뿐인 진단을 숨기면 목록은 '진단 전', 다시 보이면 돌아옴
  await page.goto("about:blank"); // 고치던 칸(C)을 버리고 새로 엶(로그인은 그대로)
  await page.goto(`/#/yonsei/record/${S.yonsei2}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await hist.getByRole("button", { name: /이 진단 숨기기$/ }).click();
  await expect(ask).toContainText("'진단 전'");
  await ask.getByRole("button", { name: "이 진단 숨기기" }).click();
  await expect(hist).toHaveCount(0);
  await page.goto("/#/yonsei/record");
  await expect(await cell(page, "가상성적다", "생기부 점수")).toHaveText("진단 전");
  await expect(await cell(page, "가상성적다", "빠진 학기")).toHaveText(/^-?$/);
  await page.goto(`/#/yonsei/record/${S.yonsei2}`);
  await hid.getByRole("button", { name: "숨긴 것 보기 (1)" }).click();
  await hid.getByRole("button", { name: /진단 다시 보이기$/ }).click();
  await expect(hist.locator("tbody tr")).toHaveCount(1);
});

test("작업공간 B 점수 기록: 입력 · 열람에게는 [숨기기]가 없음", async ({ browser }) => {
  for (const who of ["ng-ed@test.kr", "ng-vw@test.kr"]) {
    const ctx = await browser.newContext(), page = await ctx.newPage();
    await open(page, who, `/#/yonsei/record/${S.yonsei0}`);
    await expect(page.getByLabel("점수 기록").locator("tbody tr")).toHaveCount(3);
    await expect(page.getByRole("button", { name: /이 진단 숨기기$/ }), who).toHaveCount(0);
    await expect(page.getByLabel("숨긴 생기부·진단"), who).toHaveCount(0);
    await ctx.close();
  }
});
