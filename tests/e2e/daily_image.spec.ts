// 일일보고 [이미지로 저장] = [보기·인쇄]의 그 종이(원장님 12-29 "다 따로 노네요" 와 같은 흠). 일별 · 주별 · 월별. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { near } from "./paper_near";
import { prPhoto } from "./pr_photo";
import { prShot } from "./pr_shot";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 }, deviceScaleFactor: 2, launchOptions: { args: ["--disable-lcd-text", "--font-render-hinting=none"] } });
test.beforeAll(resetDb);
const shot = shooter("daily_image");
const WS = "yonsei", DAY = "2026-03-11";

test("준비: 시작 기준값과 가상 줄", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}';
    update core.workspaces set name = case when id = 'weiz' then '작업공간 A' else '작업공간 B' end`], { stdio: "inherit" });
  const o = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J) => apiCall(request, a, b, o, WS);
  await call("dailyBaselineSave", { day: "2026-02-27", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
  for (const [day, values] of [["2026-03-02", { type: "new", course: "regular", student_name: "가상학생01", amount: 200000 }], ["2026-03-10", { type: "diag", student_name: "가상진단01", amount: 20000 }],
    [DAY, { type: "pause", course: "separate", student_name: "가상학생02", amount: 100000 }], [DAY, { type: "new", course: "special", student_name: "가상학생03", amount: 150000 }]] as [string, J][]) await call("dailyEntrySave", { day, values });
});

for (const [scr, title, base] of [["day", "일별 보고", `일별 보고_${DAY}`], ["week", "주별 보고", "주별 보고_2026-03-09"], ["month", "월별 보고", "월별 보고_2026-03"]] as const) {
  test(`${title}: 저장한 그림 = 보기 창의 종이(머리 · 로고 · 표 모양까지), 머리의 단추와 창 안 단추가 같은 그림`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/daily/${scr}?d=${DAY}`);
    const down = async (click: () => Promise<void>) => { const [d] = await Promise.all([page.waitForEvent("download"), click()]); return { name: d.suggestedFilename(), png: readFileSync(await d.path()) }; };
    const head = page.locator(".head");
    await expect(head.getByRole("button", { name: "이미지로 저장", exact: true })).toBeVisible();
    // 차례는 문항 리포트와 같음(총괄 12-31). 일별에서 넣는 분에게는 [+ 그날 줄]이 주 단추라 [보기·인쇄]는 보통 단추
    const acts = (await head.locator(".hrow button").allTextContents()).map((x) => x.trim()), at = acts.indexOf("보기·인쇄");
    expect(acts.slice(at, at + 2), "[보기·인쇄] 바로 뒤 [이미지로 저장]").toEqual(["보기·인쇄", "이미지로 저장"]);
    await expect(head.locator(".btn.pri"), "주 단추는 하나").toHaveText([scr === "day" ? "+ 그날 줄" : "보기·인쇄"]);
    await prPhoto(page, 942, `daily-${scr}`); await prPhoto(page, 942, `daily-${scr}-1280`, 1280); await prPhoto(page, 942, `daily-${scr}-390`, 390);
    if (scr === "day") { await prShot(page, 848, "daily-day"); await prShot(page, 848, "daily-day-1280", 1280); }
    const out = await down(() => head.getByRole("button", { name: "이미지로 저장", exact: true }).click());
    expect(out.name).toBe(`${base}_흰배경.png`);
    await expect(page.locator(".daily-img-hold"), "화면 밖 사본은 저장 뒤 지움").toHaveCount(0);
    await head.getByRole("button", { name: "보기·인쇄", exact: true }).click();
    const paper = page.locator("dialog.pv .paper");
    await expect(paper).toHaveCount(1);
    await expect(paper.locator(".paper-title")).toHaveText(title);
    if (scr === "day") await prShot(page, 848, "daily-print");
    const inn = await down(() => page.locator("dialog.pv").getByRole("button", { name: "이미지로 저장", exact: true }).click());
    expect(Buffer.compare(inn.png, out.png), "어느 단추로 저장해도 같은 그림").toBe(0);
    await page.setViewportSize({ width: 1707, height: 3200 }); // 이어지는 종이가 창 안에 다 들게
    await page.waitForTimeout(400);
    await page.locator("dialog.pv .pv-pages").evaluate((e: HTMLElement) => e.style.setProperty("zoom", "")); // 보기 창은 종이를 창 폭에 맞춰 키워 보인다 — 저장한 그림과는 종이(A4) 크기로 견줌
    const h = await paper.evaluate((e) => (e as HTMLElement).offsetHeight), cmp = await near(page, out.png, await paper.screenshot());
    await shot(page, scr);
    expect(cmp, `저장한 그림 = 보기 창의 종이 ${JSON.stringify(cmp)}`).toMatchObject({ w: 794 * 2, h: h * 2 });
    expect(cmp.off, "많이 다른 화소(%)").toBeLessThan(1);
  });
}
