// 온라인 진단 › 시험지 관리: 시험지를 복사하거나 새로 만드는 답을 기다리다 다른 시험지로 가서 점수를 치면, 답이 와도 고른 시험지와 친 것이 그대로인가 · 펼친 '삭제한 시험지' 목록이 맞는가(걷기 01-02).
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { type Held, holdAnswers } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("paper_copy_stay");
let call: (a: string, b?: J) => Promise<J>, one: number, two: number;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.owner = (await diagAccounts(rq, "pc")).owner;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }, info) => {
  call = (a, b = {}) => apiCall(request, a, b, S.owner, WS);
  const k = info.title.split(" ")[0];
  one = (await diagPaper(request, S.owner, `가상 ${k} 하나`, 40)).pid;
  two = (await diagPaper(request, S.owner, `가상 ${k} 둘`, 40)).pid;
  await page.setViewportSize({ width: 1707, height: 897 });
});
const url = (scr: string, p?: number) => `/#/${WS}/diag/${scr}${p ? `?p=${p}` : ""}`;
const pick = (p: Page) => p.getByTestId("diag-paper-pick"), name = (p: Page) => p.getByTestId("diag-man-name"), listen = (p: Page) => p.getByLabel("듣기 점수", { exact: true });
const papers = (p: Page) => p.getByTestId("diag-papers"), gone = (p: Page) => p.getByTestId("diag-papers-deleted");
const dlg = (p: Page, n: string) => p.getByRole("dialog", { name: n, exact: true });
const settings = (p: Page, n: string) => papers(p).locator("tr", { hasText: n }).getByRole("button", { name: /설정$/ }).click();
const enter = async (p: Page) => { await openAs(p, OWNER, url("papers"), 45_000); await expect(papers(p)).toBeVisible(LOAD); };
/** 두 너비(1707 · 1280)로 찍는다 */
const both = async (p: Page, n: string) => {
  await shot(p, `${n}_1707`);
  await p.setViewportSize({ width: 1280, height: 720 });
  await shot(p, `${n}_1280`);
  await p.setViewportSize({ width: 1707, height: 897 });
};
const make = async (p: Page, kind: "복사" | "새로", k: string) => {
  if (kind === "복사") {
    await settings(p, `가상 ${k} 하나`);
    await p.getByTestId("diag-paper-copy").click();
    await p.getByTestId("diag-copy-name").fill(`가상 ${k} 복사본`);
    await p.getByTestId("diag-copy-go").click();
  } else {
    await p.getByTestId("diag-paper-new").click();
    await p.getByTestId("diag-paper-name").fill(`가상 ${k} 새것`);
    await p.getByTestId("diag-paper-save").click();
  }
};
/** 답을 기다리는 창을 '닫아도 저장은 끝까지 됩니다'에서 [닫기]로 닫고, 다른 시험지의 점수 칸에 친다 */
const leaveAndType = async (p: Page, h: Held) => {
  await h.wait(1);
  await p.keyboard.press("Escape");
  await dlg(p, "닫을까요?").getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.evaluate((u) => { location.hash = u; }, url("manual", two).slice(1));
  await expect(pick(p)).toHaveValue(String(two), LOAD);
  await p.getByTestId("diag-man-sections").click();
  await name(p).fill("가상치던학생");
  await listen(p).fill("2");
};

for (const [k, kind, action, said] of [["복사걸음", "복사", "bankPaperCopy", "복사본을 만들었습니다."], ["새로걸음", "새로", "bankPaperSave", "시험지를 만들었습니다."]] as const) {
  test(`${k} 답을 기다리다 다른 시험지에서 점수를 치는 중에 답이 옴 → 고른 시험지 · 친 것 그대로, 만들었다는 알림만`, async ({ page }) => {
    await enter(page);
    const h = await holdAnswers(page, [action]);
    await make(page, kind, k);
    await leaveAndType(page, h);
    await h.free();
    await expect(page.locator("#toasts")).toContainText(said, LOAD);
    await page.waitForTimeout(500);
    await expect(pick(page)).toHaveValue(String(two));
    await expect(name(page)).toHaveValue("가상치던학생");
    await expect(listen(page)).toHaveValue("2");
    await both(page, `1_${kind}`);
    const made = ((await call("bankPapers")).rows as J[]).filter((x) => x.name === `가상 ${k} ${kind === "복사" ? "복사본" : "새것"}`);
    expect(made.length, "한 번만 만들어짐").toBe(1);
    await expect(pick(page).locator("option", { hasText: made[0].name }), "고를 수는 있음").toHaveCount(1);
  });
}

test("머묾 누른 화면에 그대로 있으면 만든 시험지가 바로 골라짐", async ({ page }) => {
  await enter(page);
  for (const [kind, n] of [["복사", "복사본"], ["새로", "새것"]] as const) {
    await make(page, kind, "머묾");
    await expect(pick(page).locator("option:checked")).toHaveText(new RegExp(`가상 머묾 ${n}`), LOAD);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("삭제 '삭제한 시험지 보기'를 펼친 채 삭제 · 만들기 · 되살리기 → 펼친 목록이 늘 맞음", async ({ page }) => {
  await enter(page);
  await page.getByRole("button", { name: "삭제한 시험지 보기" }).click();
  await expect(gone(page)).toBeVisible(LOAD);
  const drop = async (n: string) => {
    await settings(page, n);
    await dlg(page, "시험지 고치기").getByRole("button", { name: "삭제", exact: true }).click();
    await dlg(page, "시험지 삭제").getByRole("button", { name: "삭제", exact: true }).click();
    await expect(papers(page).locator("tr", { hasText: n })).toHaveCount(0, LOAD);
  };
  await drop("가상 삭제 하나");
  await expect(gone(page).locator("tbody tr", { hasText: "가상 삭제 하나" })).toHaveCount(1);
  await expect(gone(page).locator(".ch .chip")).toHaveText("1개");
  await both(page, "2_삭제");
  await make(page, "새로", "삭제"); // 다른 저장의 답이 펼친 목록을 비우지 않음
  await expect(papers(page).locator("tr", { hasText: "가상 삭제 새것" })).toHaveCount(1, LOAD);
  await expect(gone(page).locator("tbody tr", { hasText: "가상 삭제 하나" })).toHaveCount(1);
  await gone(page).locator("tr", { hasText: "가상 삭제 하나" }).getByRole("button", { name: "되살리기" }).click();
  await expect(papers(page).locator("tr", { hasText: "가상 삭제 하나" })).toHaveCount(1, LOAD);
  await expect(gone(page).locator(".ch .chip")).toHaveText("0개");
});
