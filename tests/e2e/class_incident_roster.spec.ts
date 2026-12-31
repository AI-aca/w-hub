// 실전특강 걷기 12-22: 특이사항·요청 › [+ 특이사항 쓰기] 창의 학생 칸은 반 학생 명부가 창을 연 뒤에 와도 채워진다
//   (전에는 창이 app.redraw 로 다시 그려지지 않아, 명부가 늦게 오면 반을 골라도 학생 칸이 '해당 학생 없음' 하나뿐이었다 — 반을 다시 골라야 나왔다).
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다. 1707 사진.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
const shot = async (page: Page, name: string) => { if (shots) { await page.waitForTimeout(300); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png` }); } };

test("준비: 가상 과정 · 학기 · 반 둘 · 반 학생 하나씩", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 특이사항과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  for (const name of ["가상보고A반", "가상보고B반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const cls = (n: string) => m.classes.find((x: J) => x.name === n).id;
  for (const [name, c] of [["가상보고갑", "가상보고A반"], ["가상보고을", "가상보고B반"]]) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls(c) });
  }
});

test("명부가 늦게 와도(2초) 반을 고르면 그 반 학생이 학생 칸에 나온다 · 특이사항 쓰기", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  // 반 학생 명부(rosterList)만 2초 늦게 — 창을 열고 반을 고른 뒤에 도착하게
  let late = 0;
  await page.route(API, async (route) => {
    const body = route.request().postDataJSON() as J | null;
    if (body?.action !== "rosterList") return route.continue();
    late++;
    await new Promise((r) => setTimeout(r, 2_000));
    return route.continue();
  });
  await page.goto(`/#/weiz/class/${S.term}/incidents`);
  await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
  const inc = page.getByRole("dialog", { name: "특이사항 쓰기" });
  const stu = inc.getByRole("combobox", { name: "학생", exact: true });
  await inc.getByRole("combobox", { name: "반", exact: true }).selectOption({ label: "가상보고A반" });
  expect(await stu.locator("option").allInnerTexts()).toEqual(["해당 학생 없음"]); // 아직 명부가 오기 전
  // 명부가 오면 창이 다시 그려져 A반 학생만(B반 학생은 없음)
  await expect.poll(() => stu.locator("option").allInnerTexts(), LOAD).toEqual(["해당 학생 없음", "가상보고갑"]);
  expect(late).toBeGreaterThan(0);
  await stu.selectOption({ label: "가상보고갑" });
  await inc.getByLabel("내용", { exact: true }).fill("가상: 숙제 노트를 두고 옴");
  await shot(page, "incident_roster_01_명부_늦게_와도_학생칸_1707");
  await inc.getByRole("button", { name: "특이사항 쓰기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  const row = page.locator(".content table tbody tr", { hasText: "숙제 노트를 두고 옴" });
  await expect(row).toContainText("가상보고갑", LOAD);
  await expect(row).toContainText("가상보고A반", LOAD);
  await shot(page, "incident_roster_02_보고_등록_1707");
});

test("쓴 뒤 학생이 반을 옮겨도: 고치기 창에 적힌 학생이 그대로 보이고 글을 고쳐 저장됨 · 반 거름은 과정을 바꾸면 풀림", async ({ page, request }) => {
  test.setTimeout(90_000);
  const m = await call(request, "classMeta"), B = m.classes.find((x: J) => x.name === "가상보고B반").id;
  const kid = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.name === "가상보고갑").student_id;
  await call(request, "rosterSave", { course_id: S.course, student_id: kid, field: "class_id", value: B });
  await call(request, "classSetup", { kind: "course", name: "가상 둘째과정" });
  const c2 = (await call(request, "classMeta")).courses.find((x: J) => x.name === "가상 둘째과정").id;
  await call(request, "classSetup", { kind: "term", course_id: c2, name: "가상 둘째학기" });
  await call(request, "classSetup", { kind: "class", course_id: c2, name: "가상둘째반" });
  const t2 = (await call(request, "classMeta")).terms.find((x: J) => x.name === "가상 둘째학기").id;
  await call(request, "incidentSave", { course_id: c2, on_date: "2026-03-02", kind: "기타", level: "normal", class_id: "", student_id: "", body: "가상 둘째과정 일" });
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/incidents`);
  const row = page.locator(".content table tbody tr", { hasText: "숙제 노트" });
  await row.getByRole("button", { name: /고치기/ }).click(LOAD);
  const d = page.getByRole("dialog", { name: "특이사항 고치기" }), stu = d.getByRole("combobox", { name: "학생", exact: true });
  await expect.poll(() => stu.locator("option").allInnerTexts(), LOAD).toEqual(["해당 학생 없음", "가상보고갑"]);
  await expect(stu).toHaveValue(kid);
  for (const w of [1280, 1707]) { await page.setViewportSize({ width: w, height: 897 }); await shot(page, `incident_roster_02_반옮긴뒤_고치기_${w}`); }
  await d.getByLabel("내용", { exact: true }).fill("가상: 숙제 노트를 다시 가져감");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await page.reload();
  await expect(row).toContainText("다시 가져감", LOAD);
  await expect(row).toContainText("가상보고갑");
  await expect(row).toContainText("가상보고A반"); // 그때 반 그대로
  // 반으로 거른 채 다른 과정으로 옮기면 거름이 풀려 그 과정의 글이 보인다
  await page.getByLabel("반", { exact: true }).selectOption({ label: "가상보고A반" });
  await page.goto(`/#/weiz/class/${t2}/incidents`);
  await expect(page.locator(".content table tbody tr")).toContainText(["가상 둘째과정 일"], LOAD);
  await expect(page.getByLabel("반", { exact: true })).toHaveValue("0");
});
