// 모의면접 일정 센터 범위 화면 시험(항목 116 검수 뒤): 센터가 정해진 편집자에게
//   ·다른 센터 학생이 든 칸은 고를 수 없고, 까닭이 칸 아래 글로 보인다(title 은 손가락으로는 안 보여 글로 둔다 — 390 너비에서도 보임)
//   ·그런 칸이 있는 날짜 [삭제]는 묻지 않고 글로 막힌다(날짜·칸 그대로)
//   ·자기 센터 학생 칸은 바꿀 수 있다
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다.
// 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_mock_center/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_mock_center`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "yonsei", YR = 2028;
const WHY = "다른 센터 학생이 든 칸은 그 센터 담당 선생님만 바꿀 수 있습니다.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${WS}/interview/mock`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "모의면접 일정" })).toBeVisible();
}
const at = async (t: string, w: string) => (await db`select s.student_id::text as s from admission.mock_interview_slots s join admission.mock_interview_days d on d.id = s.day_id
  where d.id = ${S.day} and s.slot_time = ${t} and s.interviewer = ${w}`)[0]?.s ?? null;

test("준비: 입시 영역 켜기(시험 DB 만) · 가상 센터 둘 · 센터마다 가상 학생 · 첫 센터만 맡은 편집자 · 날짜 하나에 두 센터 학생 칸", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const c1 = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS).id;
  await call(request, "centerSave", { name: "가상센터둘" });
  const c2 = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS && c.name === "가상센터둘").id;
  for (const [k, n, c] of [["A1", "가상모가", c1], ["A2", "가상모나", c1], ["B1", "가상모다", c2]] as const) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: c, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: YR });
  }
  const e = "mc-ed@test.kr";
  await token(request, e, "센터편집");
  await call(request, "userSave", { email: e, status: "approved", memberships: [
    { workspace_id: WS, area: "admission", role: "editor", center_ids: [c1] },
    { workspace_id: WS, area: "students", role: "viewer", center_ids: [c1] }] });
  const d = await call(request, "admMockDaySave", { school_year: YR, day_date: "2028-10-20", category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] });
  S.day = d.id;
  await call(request, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "가", student_id: S.B1, slot_id: "", ver: 0 }); // 다른 센터 학생(편집자 기준)
  await call(request, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "나", student_id: S.A1, slot_id: "", ver: 0 }); // 자기 센터 학생
});

test("센터가 정해진 편집자: 다른 센터 칸은 잠기고 까닭 글이 보임 · [날짜 고치기] 창의 [날짜 삭제]는 미리 막힘(까닭 글) · 자기 센터 칸은 바꿈 · 390 너비에서도 까닭 글이 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 860 });
  await open(page, "mc-ed@test.kr");
  const other = page.getByLabel(/09:00 가 학생$/), mine = page.getByLabel(/09:00 나 학생$/);
  await expect(other).toBeDisabled();
  await expect(other).toHaveAttribute("aria-description", WHY);
  const why = page.locator(".content td").filter({ has: other }).getByText(WHY, { exact: true });
  await expect(why, "까닭은 올려야 보이는 title 이 아니라 칸 아래 글로 보임").toBeVisible();
  await expect(page.locator(".content td").filter({ has: mine }).getByText(WHY), "자기 센터 칸에는 까닭 글 없음").toHaveCount(0);
  await expect(mine).toBeEnabled();
  await shot(page, "01_다른센터칸_잠김", false);

  // 날짜 삭제는 [날짜 고치기] 창 안(날짜 머리에는 단추 하나 — 총괄 msg_d037b7478786 나): 다른 센터 학생 칸이 있으면 [날짜 삭제]부터 막고 까닭은 창 안 글, 날짜·칸 그대로
  const card = page.locator(".content .card").filter({ has: other });
  await expect(card.getByRole("button", { name: "삭제", exact: true }), "날짜 머리에 삭제 단추 없음").toHaveCount(0);
  await card.locator('[data-act="mock-day-edit"]').click();
  const dd = page.getByRole("dialog");
  await expect(dd.locator('[data-act="mock-day-delete"]')).toBeDisabled();
  await expect(dd).toContainText(`이 날짜에 다른 센터 학생이 든 칸이 1개 있어 날짜를 삭제할 수 없습니다. ${WHY}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog"), "묻지 않고 막음").toHaveCount(0);
  expect((await db`select count(*)::int as n from admission.mock_interview_days where id = ${S.day}`)[0].n).toBe(1);
  expect((await db`select count(*)::int as n from admission.mock_interview_slots where day_id = ${S.day}`)[0].n).toBe(2);

  // 자기 센터 칸은 바꿈(다른 센터 학생은 고를 목록에 없음)
  expect(await mine.locator("option").allInnerTexts(), "다른 센터 학생은 목록에 없음").not.toContain("가상모다");
  await mine.selectOption({ label: "가상모나" });
  await expect.poll(() => at("09:00", "나")).toBe(S.A2);
  expect(await at("09:00", "가"), "다른 센터 칸은 그대로").toBe(S.B1);
  await expect(other).toBeDisabled();

  // 손가락으로 보는 좁은 화면: 칸으로 밀어 와도 까닭 글이 보이고, 화면 기준 위반 0
  for (const [w, h] of [[390, 844], [360, 780]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await why.scrollIntoViewIfNeeded();
    await expect(why).toBeVisible();
    await expect(why).toBeInViewport();
    await shot(page, `02_다른센터칸_${w}`, false);
  }
});
