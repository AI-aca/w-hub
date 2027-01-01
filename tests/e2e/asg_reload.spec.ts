// 작업공간 B 면접 › 공통과제 · 면접 설정 › 공통면접질문: 두 분이 같은 학년도를 열고 한 분이 먼저 저장하면, 나중 분의 저장은 막히고 알림 줄의 [다시 불러오기]로 먼저 저장된 과제를 받는다.
//   전에는 알림이 [다시 불러오기]를 누르라고 하는데 그 단추가 화면에 없었다(177연, 2027-01-01). 자료는 모두 가상
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";

const PR = 1002, WS = "yonsei", Y = 2028, LOAD = { timeout: 20_000 }, db = testDb({ max: 1 }), HASH = `/#/${WS}/interview/assign?y=${Y}`;
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 90_000 });
test.afterAll(() => db.end());

test("공통과제: 다른 분이 먼저 저장 → 막힘 · [다시 불러오기](취소하면 고친 글 그대로 · 못 받아도 그대로 · 누르면 새 내용) → 다시 고쳐 저장", async ({ page: p, browser: b, request: rq }) => {
  resetDb();
  await db`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = ${WS}`;
  const owner = await token(rq, "owner@test.kr", "가상원장"), call = (a: string, x: J) => apiCall(rq, a, x, owner, WS);
  await token(rq, "asg@test.kr", "가상관리");
  await call("userSave", { email: "asg@test.kr", name: "가상관리", status: "approved", memberships: [{ workspace_id: WS, area: "admission", role: "admin", center_ids: null }] });
  await call("admAsgSave", { school_year: Y, sig: "", items: [{ label: "가상 과제 하나", content: "처음 내용 하나" }, { label: "가상 과제 둘", content: "처음 내용 둘" }] });
  const o = await (await b.newContext({ viewport: { width: 1707, height: 897 } })).newPage();
  await openAs(p, "asg@test.kr", HASH, 45_000);
  await openAs(o, "owner@test.kr", HASH, 45_000);
  const at = (x: typeof p) => x.getByRole("main").getByLabel("공통과제", { exact: true }), c = at(p), first = c.getByLabel("1번째 과제 내용"), save = (x: typeof p) => at(x).getByRole("button", { name: "저장", exact: true }).click();
  await expect(first).toHaveValue("처음 내용 하나", LOAD);
  // 원장님이 먼저 저장(과제 하나 더)
  await at(o).getByLabel("1번째 과제 내용").fill("원장님이 고친 내용", LOAD);
  await at(o).getByRole("button", { name: "+ 과제 추가" }).click();
  await at(o).getByLabel("3번째 과제 이름").fill("가상 과제 셋");
  await save(o);
  await expect(o.locator("#toasts")).toContainText("공통과제를 저장했습니다.", LOAD);
  // 나중 분의 저장은 막히고, 쓴 글은 그대로
  await first.fill("내가 고친 내용");
  await save(p);
  const warn = c.getByRole("alert"), again = warn.getByRole("button", { name: "다시 불러오기" }), ask = p.getByRole("dialog", { name: "다시 불러오기" });
  await expect(warn).toContainText("다른 분이 이 학년도 공통과제를 먼저 고쳤습니다.", LOAD);
  await expect(again, "알림과 단추가 화면 안에 보임").toBeInViewport({ ratio: 1 });
  await p.waitForTimeout(600);
  await expect(p.locator("#net .net-band"), "위 붉은 줄에 같은 말을 또 적지 않음").toHaveCount(0);
  await expect(first).toHaveValue("내가 고친 내용");
  await prPhoto(p, PR, "asg-reload");
  await p.setViewportSize({ width: 1280, height: 800 });
  await again.scrollIntoViewIfNeeded();
  await prPhoto(p, PR, "asg-reload-1280", 1280);
  await p.setViewportSize({ width: 1707, height: 897 });
  // 묻는 창에서 취소하면 아무것도 바뀌지 않음
  await again.click();
  await expect(ask).toContainText("고친 내용(저장 안 됨)은 사라집니다", LOAD);
  await prPhoto(p, PR, "asg-reload-ask");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(ask).toHaveCount(0);
  await expect(first).toHaveValue("내가 고친 내용");
  // 받지 못하면 고친 글과 단추가 그대로
  const cut = (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "admAsgSettings" ? r.abort() : r.fallback());
  await p.route("**/*", cut);
  await again.click();
  await ask.getByRole("button", { name: "불러오기", exact: true }).click(LOAD);
  await expect(warn).toContainText("고친 내용은 그대로 있습니다. [다시 불러오기]를 다시 눌러 주세요.", LOAD);
  await expect(first).toHaveValue("내가 고친 내용");
  await expect(again).toBeEnabled(LOAD);
  await p.unroute("**/*", cut);
  // 누르면 먼저 저장된 과제 셋이 보이고 알림이 내려감
  await again.click();
  await ask.getByRole("button", { name: "불러오기", exact: true }).click(LOAD);
  await expect(first).toHaveValue("원장님이 고친 내용", LOAD);
  await expect(c.getByLabel("3번째 과제 이름")).toHaveValue("가상 과제 셋");
  await expect(warn).toHaveCount(0);
  await p.waitForTimeout(600);
  await expect(p.locator("#net .net-band, #toasts .bad"), "받은 뒤에는 붉은 글이 남지 않음").toHaveCount(0);
  await expect(c.getByRole("button", { name: "저장", exact: true }), "고친 것이 없음").toBeDisabled();
  await prPhoto(p, PR, "asg-reload-done");
  // 다시 고치면 저장되고, 원장님이 더한 과제는 남음
  await first.fill("둘이 맞춘 내용");
  await save(p);
  await expect(p.locator("#toasts")).toContainText("공통과제를 저장했습니다.", LOAD);
  expect((await db`select label, content from admission.assignments where workspace_id = ${WS} and school_year = ${Y} order by sort`).map((r) => [r.label, r.content])).toEqual([["가상 과제 하나", "둘이 맞춘 내용"], ["가상 과제 둘", "처음 내용 둘"], ["가상 과제 셋", ""]]);
  await o.context().close();
});

test("공통면접질문: 다른 분이 먼저 저장 → 막힘 · [다시 불러오기](취소 · 못 받음은 고친 글 그대로 · 누르면 새 질문) → 다시 고쳐 저장", async ({ page: p, browser: b, request: rq }) => {
  resetDb();
  await db`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = ${WS}`;
  const owner = await token(rq, "owner@test.kr", "가상원장"), call = (a: string, x: J) => apiCall(rq, a, x, owner, WS);
  await token(rq, "asg@test.kr", "가상관리");
  await call("userSave", { email: "asg@test.kr", name: "가상관리", status: "approved", memberships: [{ workspace_id: WS, area: "admission", role: "admin", center_ids: null }] });
  const cid = ((await call("me", {})).centers as J[]).find((x) => x.workspace_id === WS)!.id, sid = (await call("studentSave", { name: "가상학생", center_id: cid, school_name: "가상중" })).id;
  await call("studentTrackSave", { student_id: sid, school_year: Y });
  await call("admCiqSave", { school_year: Y, school_name: "전체", sig: "|0", exclude_common: false, questions: ["처음 질문 하나", "처음 질문 둘"] });
  const o = await (await b.newContext({ viewport: { width: 1707, height: 897 } })).newPage(), set = `/#/${WS}/interview/settings`;
  await openAs(p, "asg@test.kr", set, 45_000);
  await openAs(o, "owner@test.kr", set, 45_000);
  const at = (x: typeof p) => x.locator('.card[aria-label="공통면접질문"]'), c = at(p), first = c.getByLabel("1번째 질문", { exact: true }), save = (x: typeof p) => at(x).getByRole("button", { name: "저장", exact: true }).click();
  await expect(first).toHaveValue("처음 질문 하나", LOAD);
  // 원장님이 먼저 저장(질문 하나 더)
  await at(o).getByRole("button", { name: "+ 1문항" }).click(LOAD);
  await at(o).getByLabel("3번째 질문", { exact: true }).fill("원장님이 더한 질문");
  await save(o);
  await expect(at(o).getByRole("status")).toHaveText("저장했습니다.", LOAD);
  // 나중 분의 저장은 막히고, 쓴 글은 그대로
  await c.getByRole("button", { name: "+ 1문항" }).click();
  await c.getByLabel("3번째 질문", { exact: true }).fill("내가 더한 질문");
  await save(p);
  const warn = c.getByRole("alert"), again = warn.getByRole("button", { name: "다시 불러오기" }), ask = p.getByRole("dialog", { name: "다시 불러오기" }), mine = c.getByLabel("3번째 질문", { exact: true });
  await expect(warn).toContainText("다른 분이 모든 학교 질문을 먼저 고쳤습니다.", LOAD);
  await expect(again, "알림과 단추가 화면 안에 보임").toBeInViewport({ ratio: 1 });
  await p.waitForTimeout(600);
  await expect(p.locator("#net .net-band"), "위 붉은 줄에 같은 말을 또 적지 않음").toHaveCount(0);
  await expect(mine).toHaveValue("내가 더한 질문");
  await prPhoto(p, PR, "ciq-reload");
  await p.setViewportSize({ width: 1280, height: 800 });
  await again.scrollIntoViewIfNeeded();
  await prPhoto(p, PR, "ciq-reload-1280", 1280);
  await p.setViewportSize({ width: 1707, height: 897 });
  await again.click();
  await expect(ask).toContainText("고친 내용(저장 안 됨)은 사라집니다", LOAD);
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(ask).toHaveCount(0);
  await expect(mine).toHaveValue("내가 더한 질문");
  const cut = (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "admCiqGet" ? r.abort() : r.fallback());
  await p.route("**/*", cut);
  await again.click();
  await ask.getByRole("button", { name: "불러오기", exact: true }).click(LOAD);
  await expect(warn).toContainText("고친 내용은 그대로 있습니다. [다시 불러오기]를 다시 눌러 주세요.", LOAD);
  await expect(mine).toHaveValue("내가 더한 질문");
  await p.unroute("**/*", cut);
  await expect(again).toBeEnabled(LOAD);
  await again.click();
  await ask.getByRole("button", { name: "불러오기", exact: true }).click(LOAD);
  await expect(mine).toHaveValue("원장님이 더한 질문", LOAD);
  await expect(warn).toHaveCount(0);
  await p.waitForTimeout(600);
  await expect(p.locator("#net .net-band, #toasts .bad"), "받은 뒤에는 붉은 글이 남지 않음").toHaveCount(0);
  await expect(c.getByRole("button", { name: "저장", exact: true }), "고친 것이 없음").toBeDisabled();
  await prPhoto(p, PR, "ciq-reload-done");
  await c.getByRole("button", { name: "+ 1문항" }).click();
  await c.getByLabel("4번째 질문", { exact: true }).fill("내가 더한 질문");
  await save(p);
  await expect(c.getByRole("status")).toHaveText("저장했습니다.", LOAD);
  expect((await db`select question from admission.common_interview_questions where workspace_id = ${WS} and school_year = ${Y} and school_name = '전체' order by sort_order`).map((r) => r.question)).toEqual(["처음 질문 하나", "처음 질문 둘", "원장님이 더한 질문", "내가 더한 질문"]);
  await o.context().close();
});
