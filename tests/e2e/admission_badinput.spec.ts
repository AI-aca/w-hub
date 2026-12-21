// 선생님이 틀린 값을 넣었을 때 화면 알림(총괄 msg_7708709a43c2). 서버 막이와 메시지는 tests/server/admission_badinput_test.ts 가 본다.
//   여기서는 아직 화면 시험이 없던 곳: 작업공간 B 모의면접 [+ 날짜 추가] 창 — 끝 시각이 시작보다 앞이면 서버 글이 창 안에 뜨고, 창·쓴 값이 그대로 남아
//   고쳐서 다시 저장할 수 있다. 합불 동시 저장 알림은 admission_sci.spec.ts(470 · 521)가 이미 본다.
// 자료는 모두 가상. 입시 영역은 이 시험 DB 에만 켜고 끝에 끈다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const WS = "yonsei";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string> = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
});
test.afterAll(async () => {
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
  await db.end();
});

test("준비: 가상 학생 하나(작업공간 B 2028학년도 입시)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const id = (await call(request, "studentSave", { name: "가상틀린값", center_id: cid, school_name: "가상중학교" })).id as string;
  await call(request, "studentTrackSave", { student_id: id, school_year: 2028 });
});

test("모의면접 날짜 추가: 끝 시각이 시작보다 앞 → 창 안에 서버 글 · 창과 쓴 값 그대로 → 고쳐서 저장하면 날짜 하나", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/interview/mock?y=2028`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }).click();
  const dd = page.getByRole("dialog", { name: "모의면접 날짜 추가" });
  await dd.getByLabel("날짜", { exact: true }).fill("2028-10-05");
  await dd.getByLabel("시작", { exact: true }).fill("10:00");
  await dd.getByLabel("끝", { exact: true }).fill("09:00");
  await dd.getByLabel("면접관").fill("가상면접관1");
  await dd.getByRole("button", { name: "저장" }).click();
  await expect(dd.getByRole("alert")).toHaveText("끝 시각은 시작 시각보다 뒤여야 합니다.");
  await expect(dd, "창은 닫히지 않음").toBeVisible();
  await expect(dd.getByLabel("면접관"), "쓴 값 그대로").toHaveValue("가상면접관1");
  expect((await db`select count(*)::int as n from admission.mock_interview_days where workspace_id = ${WS}`)[0].n, "저장 안 됨").toBe(0);
  // 고쳐서 다시 저장 → 창이 닫히고 날짜 하나
  await dd.getByLabel("끝", { exact: true }).fill("11:00");
  await dd.getByRole("button", { name: "저장" }).click();
  await expect(dd).toHaveCount(0);
  await expect.poll(async () => (await db`select count(*)::int as n from admission.mock_interview_days where workspace_id = ${WS}`)[0].n).toBe(1);
});
