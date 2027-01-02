// 관리 › 센터·학교·선생님(총괄 결정 12-31): 학교 이름을 바꾸면 그 이름으로 적힌 학생의 학교도 한 번 묻고 함께 · 센터의 '사용 중'을 끌 때 무엇이 안 보이는지 한 줄. 두 작업공간에서 돈다. 자료는 모두 가상
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { call, OWNER, token, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admin_school_rename`;
const shot = async (page: Page, n: string) => { mkdirSync(OUT, { recursive: true }); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${S.ws}_${n}_${w}.png` }); } };
const S: J = {};

for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(resetDb);
  test("준비: 가상 센터 하나 · 학교 하나 · 그 학교로 적힌 학생 둘", async ({ request }) => {
    S.tk = await token(request, OWNER.email, OWNER.name); S.ws = WS;
    const c = (a: string, b: J = {}) => call(request, S.tk, a, b, S.ws);
    await c("centerSave", { name: "가상갑센터", sort: 90, active: true });
    S.c = (await c("orgList")).centers.find((x: J) => x.name === "가상갑센터").id;
    await c("schoolSave", { name: "가상옛길중", level: "중", center_id: S.c });
    S.a = (await c("studentSave", { name: "가상하나", center_id: S.c, school_name: "가상옛길중" })).id;
    await c("studentSave", { name: "가상둘째", center_id: S.c, school_name: "가상옛길중" });
  });

  test("학교 이름 고치기: 학생 수를 보이고 한 번 물음 → [취소]면 아무것도 안 바뀌고 쓴 이름이 남음 → [함께 바꾸기] → 학생 화면에 새 이름 · 센터 끄기는 한 줄 알림", async ({ page }) => {
    await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(`/#/${S.ws}/admin/org`);
    const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 고치기" }), q = page.getByRole("dialog", { name: "학생의 학교도 함께 바꿀까요?" });
    await card.getByRole("button", { name: "가상옛길중 고치기" }).click();
    await d.getByLabel("이름 (40자까지)").fill("가상새길중");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(q).toContainText("학교가 '가상옛길중'으로 적힌 학생이 2명 있습니다. 학교 이름을 바꾸면 이 학생들의 학교도 '가상새길중'으로 바뀝니다.");
    await shot(page, "01_묻기");
    await q.getByRole("button", { name: "취소" }).click();
    await expect(d.getByLabel("이름 (40자까지)")).toHaveValue("가상새길중");
    await expect(card).toContainText("가상옛길중");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await q.getByRole("button", { name: "함께 바꾸기" }).click();
    await expect(d).toHaveCount(0);
    await expect(card).toContainText("가상새길중");
    await page.goto(`/#/${S.ws}/students/${S.a}`);
    await expect(page.locator(".main")).toContainText("가상새길중");
    await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
    await expect(page.getByRole("dialog", { name: "바뀐 내역" }).locator("tbody tr", { hasText: "학교 이름 함께 바꾸기" })).toContainText("가상옛길중 → 가상새길중");
    await shot(page, "02_학생_바뀐내역");
    await page.goto(`/#/${S.ws}/admin/org`);
    await page.locator("[data-org=center]").getByRole("button", { name: "가상갑센터 고치기" }).click();
    const c = page.getByRole("dialog", { name: "센터 고치기" }), off = c.getByTestId("center-off");
    await expect(off).toHaveCount(0);
    await c.getByText("사용 중", { exact: true }).click();
    await expect(off).toContainText("자료는 그대로 남고, 다시 켜면 보입니다.");
    await shot(page, "03_센터끄기");
    await c.getByText("사용 중", { exact: true }).click();
    await expect(off).toHaveCount(0);
  });

  test("추가: 답만 끊긴 뒤 이름을 고쳐 다시 [저장]해도 학교는 하나 · 늘 떠 있는 [이름만 넣고 바로 추가]는 앞 선생님을 바꾸지 않고 다음 선생님을 새로", async ({ page }) => {
    await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(`/#/${S.ws}/admin/org`);
    let lost = 0; const lose = new Set<string>();
    await page.route(API, async (r) => { const a = (r.request().postDataJSON() as J | null)?.action as string; if (!lose.delete(a)) return r.fallback(); await r.fetch(); lost++; await r.abort("internetdisconnected"); }); // 서버까지 가서 저장된 뒤 답만 끊김
    const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 추가" }), save = d.getByRole("button", { name: "저장", exact: true });
    await card.getByRole("button", { name: "+ 추가" }).click();
    await d.getByLabel("이름 (40자까지)").fill("가상틀린이름고"); lose.add("schoolSave"); await save.click();
    await expect.poll(() => lost).toBe(1); await expect(save).toBeEnabled();
    await d.getByLabel("이름 (40자까지)").fill("가상바른이름고"); await save.click();
    await expect(d).toHaveCount(0); await expect(card).toContainText("가상바른이름고"); await expect(card).not.toContainText("가상틀린이름고");
    await shot(page, "04_학교_추가_하나");
    const st = page.locator("[data-org=staff]"), box = st.getByLabel("추가할 선생님 이름"), add = st.getByRole("button", { name: "이름만 넣고 바로 추가" });
    await box.fill("가상틀린쌤"); lose.add("staffSave"); await add.click();
    await expect.poll(() => lost).toBe(2); await expect(add).toBeEnabled();
    const rows = (n: string) => st.locator("tbody tr", { hasText: n });
    await expect(page.locator(".toast", { hasText: "가상틀린쌤 선생님은 추가되었습니다(답만 끊겼습니다)" })).toBeVisible(); await expect(box).toHaveValue(""); await expect(rows("가상틀린쌤")).toHaveCount(1); // 늘 떠 있는 칸: 들어간 것이 보이면 끝난 것
    await shot(page, "05_선생님_답만_끊김");
    await box.fill("가상다음쌤"); await add.click(); await expect(rows("가상다음쌤")).toHaveCount(1); await expect(rows("가상틀린쌤")).toHaveCount(1); // 다른 선생님을 넣어도 앞 선생님의 이름이 바뀌지 않음
    // 목록도 못 읽은 동안(연결이 끊김) 다른 이름으로 바꿔 넣어도 앞 선생님은 그대로
    await box.fill("가상끊김쌤"); lose.add("staffSave"); lose.add("orgList"); await add.click();
    await expect.poll(() => lost).toBe(4); await expect(add).toBeEnabled(); await expect(rows("가상끊김쌤")).toHaveCount(0);
    await box.fill("가상또다른쌤"); await add.click();
    await expect(rows("가상또다른쌤")).toHaveCount(1); await expect(rows("가상끊김쌤")).toHaveCount(1); await expect(rows("가상다음쌤")).toHaveCount(1);
  });
});
