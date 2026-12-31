// 실전특강 걷기 12-22(총괄 결정): [담임] 탭의 [담임 돌려 맡기]는 모의고사 시험이 둘 없어도 늘 보이고, 그때는 잠긴 채 까닭 한 줄
//   ("모의고사 시험이 둘 있어야 … 모의고사 › 시험 목록에서 만듭니다 … 반편성 탭 줄의 담임 칸에서 한 명씩"). 손으로 한 명씩 정하는 길은 그대로 된다.
//   시험이 둘이 되면 단추가 풀리고 까닭 줄이 사라진다. 1707 사진.
// 자료는 서버 기능으로 넣는다(가상 이름 · 가명 강사). 파일마다 DB 를 비우고(resetDb) 스스로 만든다.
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
const WHY = "모의고사 시험이 둘 있어야 차례로 나눠 줄 수 있습니다 — 모의고사 › 시험 목록에서 만듭니다. 그 전에도 [지금 반] 표의 학생 담임 칸에서 한 명씩 정할 수 있습니다.";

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
const shot = async (page: Page, name: string) => { if (shots) { await expect(page.getByRole("progressbar")).toHaveCount(0, LOAD); await page.waitForTimeout(500); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png` }); } };

test("준비: 가상 과정 · 반 · 선생님 둘 · 수강생 둘 · 모의고사 시험 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  for (const name of ["가상까닭갑", "가상까닭을"]) await call(request, "staffSave", { name, subjects: ["수학"] });
  await call(request, "classSetup", { kind: "course", name: "가상 까닭과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상까닭반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  for (const name of ["가상까닭일", "가상까닭이"]) {
    const s = await call(request, "studentSave", { name, entry_year: 2025, school_name: "가상중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, field: "class_id", value: S.cls });
  }
  await call(request, "mockCreate", { school_year: 2096, round: 1, title: "가상 까닭 모의 1" });
});

test("모의고사 시험이 하나뿐: 단추는 보이되 잠김 + 까닭 한 줄 · 반편성 담임 칸은 그대로 · 시험이 둘이 되면 풀림", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/roster/homeroom`);
  const btn = page.getByRole("button", { name: "담임 차례로 나눠 주기" });
  await expect(btn).toBeVisible(LOAD);
  await expect(btn).toBeDisabled();
  await expect(btn).toHaveAttribute("title", WHY);
  await expect(page.getByTestId("hr-rotate-why")).toHaveText(WHY);
  await expect(btn).toHaveAttribute("aria-describedby", "hr-rotate-why"); // 읽기 프로그램도 까닭을 읽음
  await expect(page.locator(".content")).not.toContainText("모의고사 시험이 둘 이상 있어야 합계를 봅니다"); // 같은 말을 두 번 하지 않음
  await shot(page, "hr_why_01_잠김_까닭_1707");
  // 까닭 글대로: 반편성 탭 줄의 담임 칸에서 한 명씩
  await page.getByRole("tab", { name: "지금 반" }).click();
  const row = page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr", { hasText: "가상까닭일" });
  await row.getByLabel("가상까닭일 담임").selectOption({ label: "가상까닭을" });
  await expect.poll(async () => (await call(request, "rosterList", { course_id: S.course, term_id: S.term })).rows.find((r: J) => r.name === "가상까닭일")?.homeroom_staff_id, LOAD)
    .toBe((await call(request, "classMeta")).staff.find((x: J) => x.name === "가상까닭을").id);
  // 시험이 둘 → 단추 풀림 · 까닭 줄 없음
  await call(request, "mockCreate", { school_year: 2096, round: 2, title: "가상 까닭 모의 2" });
  await page.goto(`/#/weiz/class/${S.term}/roster/homeroom`);
  await page.reload();
  await expect(page.getByRole("button", { name: "담임 차례로 나눠 주기" })).toBeEnabled(LOAD);
  await expect(page.getByTestId("hr-rotate-why")).toHaveCount(0);
  await shot(page, "hr_why_02_시험둘_풀림_1707");
  // 만점이 같은 두 시험이면 알림 없음. 종합 반영을 끈 시험은 처음에 고르지 않음 → 직접 고르라는 까닭, 고르면 풀림
  await expect(page.getByTestId("hr-full-diff")).toHaveCount(0);
  const ex = (await call(request, "homeroomList", { course_id: S.course })).mock.exams as J[];
  const off = ex.find((x) => x.round === 2)!;
  await call(request, "mockExamCell", { id: off.id, field: "in_mock_total", value: false, from: true });
  await page.reload();
  await expect(page.getByRole("button", { name: "담임 차례로 나눠 주기" })).toBeDisabled(LOAD);
  await expect(page.getByTestId("hr-rotate-why")).toContainText("앞 시험 · 뒤 시험을 직접 고르면");
  await page.getByLabel("앞 시험").selectOption(String(ex.find((x) => x.round === 1)!.id));
  await page.getByLabel("뒤 시험").selectOption(String(off.id));
  await expect(page.getByRole("button", { name: "담임 차례로 나눠 주기" })).toBeEnabled(LOAD);
  await shot(page, "hr_why_03_직접고름_1707");
});
