// 학생 · 반편성 [학생 넣기](틀107): 200명을 넘겨 골라도 모두 들어가고, 화면은 서버가 넣은 수로 말한다. 자료는 모두 지어낸 가상 자료.
//   들어가지 않은 학생이 있으면 몇 명인지 알리고 고른 표시를 남긴다 → [넣기]를 한 번 더 누르면 들어간다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 60_000 }, MANY = 205;
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_roster_many");
const inCourse = async (rq: APIRequestContext) => ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).length;
const dlg = (p: Page) => p.getByRole("dialog", { name: "학생 넣기" });
async function pickAll(page: Page, names: string[]): Promise<void> {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/roster`);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click(long);
  await dlg(page).getByLabel("이름 붙여넣기").fill(names.join("\n"));
  await dlg(page).getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(dlg(page).getByTestId("paste-sum")).toContainText(`${names.length}명 중 ${names.length}명 골랐습니다`, { timeout: 180_000 });
}

test("준비: 가상 과정 · 학기 · 명부에 학생 208명", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 많은 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 많은 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상많은반" });
  S.term = (await call(request, "classMeta")).terms[0].id;
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `insert into people.students (workspace_id, name, school_name) select 'weiz', '가상많은' || lpad(g::text, 3, '0'), '가상중' from generate_series(1, ${MANY + 3}) g`], { stdio: "inherit" });
});

test("205명을 골라 넣기: 205명 모두 들어가고 그 수로 알림", async ({ page, request }) => {
  await pickAll(page, Array.from({ length: MANY }, (_, i) => `가상많은${String(i + 1).padStart(3, "0")}`));
  await dlg(page).getByRole("button", { name: "넣기", exact: true }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText(`${MANY}명을 넣었습니다.`, long);
  await expect(dlg(page)).toHaveCount(0);
  await shot(page, "1_모두_넣음");
  expect(await inCourse(request), "실제로 들어간 수").toBe(MANY);
});

test("일부만 들어감(서버가 한 번에 넣는 수를 넘음): 넣은 수 · 못 넣은 수를 알리고 고른 표시가 남음 → 다시 [넣기]", async ({ page, request }) => {
  await pickAll(page, [206, 207, 208].map((n) => `가상많은${n}`));
  // 서버의 한도를 흉내: 첫 요청에서 앞 두 명만 보낸다
  let first = true;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "rosterAdd" || !first) return r.fallback();
    first = false;
    return r.continue({ postData: JSON.stringify({ ...b, student_ids: b.student_ids.slice(0, 2) }) });
  });
  const add = dlg(page).getByRole("button", { name: "넣기", exact: true });
  await add.click();
  await expect(dlg(page).getByTestId("add-left")).toContainText("2명을 넣었습니다. 1명은 아직 들어가지 않았습니다", long);
  await expect(dlg(page)).toContainText("1명 고름");
  await expect(dlg(page).locator("input[type=checkbox]:checked")).toHaveCount(1);
  expect(await inCourse(request)).toBe(MANY + 2);
  await shot(page, "2_일부만");
  await add.click();
  await expect(dlg(page)).toHaveCount(0, long);
  expect(await inCourse(request)).toBe(MANY + 3);
});
