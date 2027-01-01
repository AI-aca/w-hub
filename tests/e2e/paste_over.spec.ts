// 모의고사 설정 › 문항 · 커트라인 표에 붙여넣은 글이 표 오른쪽 밖으로 넘치면 말없이 빠지던 것(12-28): 몇 칸이 빠지는지 보이고 묻는다. 넘치지 않으면 전처럼 묻지 않음. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { apiCall, type J, openAs, shooter, solid, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("paste_over");
const paste = (page: Page, label: string, text: string) => page.getByLabel(label, { exact: true }).evaluate((x, t) => { (x as HTMLElement).focus(); const d = new DataTransfer(); d.setData("text/plain", t); d.setData("text", t); x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'scores_mock'"], { stdio: "inherit" });
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  S.call = (a: string, b: J) => apiCall(rq, a, b, S.T, "weiz");
  S.id = (await S.call("mockCreate", { school_year: 2026, round: 1, title: "가상 붙여넣기 모의" })).id;
  const g = await S.call("mockGet", { id: S.id }), area = S.area = g.exam.areas.math[0];
  await S.call("mockConfigSave", { id: S.id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true,
    cutoffs: [{ name: "가상하나고", math: 14, sci: 20 }, { name: "가상두리고", math: 12, sci: 18 }], items: { math: [1, 2].map((n) => ({ no: String(n), area, max: 10 })), sci: [] } });
});

test("문항 · 커트라인 붙여넣기: 표 오른쪽 밖으로 넘친 칸을 보이고 묻고, 취소면 그대로 · 넘치지 않으면 묻지 않음", async ({ page }) => {
  const now = async () => { const g = await S.call("mockGet", { id: S.id }); return { max: g.items.math.map((x: J) => x.max), no: g.items.math.map((x: J) => x.no), cut: g.cutoffs.map((c: J) => [c.name, c.math, c.sci]) }; };
  await openAs(page, OWNER, `/#/weiz/mock/${S.id}/settings`, 90_000);
  await expect(page.getByLabel("수학 1번 배점", { exact: true })).toHaveValue("10");
  const ask = page.getByRole("dialog", { name: "표 밖으로 넘친 칸이 있습니다" });
  // 넘침: 배점 칸에 두 칸짜리를 붙임
  await paste(page, "수학 1번 배점", "7\t가상메모\n8\t");
  await page.waitForTimeout(1500);
  await shot(page, "1_문항_넘침");
  await expect(ask).toContainText("1칸은 표 오른쪽 끝을 넘어");
  await expect(page.getByTestId("paste-over")).toHaveText("붙여넣은 글 1번째 줄 ‘가상메모’");
  await solid(page, ask);
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  await expect(ask).toHaveCount(0);
  expect((await now()).max, "취소면 하나도 안 들어감").toEqual([10, 10]);
  await paste(page, "수학 1번 배점", "7\t가상메모\n8\t");
  await ask.getByRole("button", { name: "빼고 붙여넣기" }).click();
  await expect.poll(async () => (await now()).max).toEqual([7, 8]);
  // 커트라인: 총점까지 복사한 네 칸
  await paste(page, "커트라인 1 이름", "가상하나고\t15\t21\t36\n가상두리고\t13\t19\t32");
  await expect(ask).toContainText("2칸은 표 오른쪽 끝을 넘어");
  await shot(page, "2_커트라인_넘침");
  await ask.getByRole("button", { name: "빼고 붙여넣기" }).click();
  await expect.poll(async () => (await now()).cut).toEqual([["가상하나고", 15, 21], ["가상두리고", 13, 19]]);
  // 원래 되던 길: 넘치지 않으면 묻지 않고, 아래로 넘친 줄은 새 줄로
  await paste(page, "수학 1번째 문항번호", `1\t${S.area}\t9\n2\t${S.area}\t9\n3\t${S.area}\t5`);
  await expect.poll(async () => { const n = await now(); return [n.no, n.max]; }).toEqual([["1", "2", "3"], [9, 9, 5]]);
  await expect(ask).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("수학 3번 배점", { exact: true })).toHaveValue("5");
});

// 조사 일꾼이 누른 차례 그대로(고칠 것 틀62). 앞뒤 사진은 같은 자리(그 표 · 알림 · 물음 창이 한 화면에)
test("틀62: 커트라인 이름 칸에 다섯 칸 · 수학 9번 배점 칸에 다섯 칸짜리 두 줄 → 넘친 칸을 보이고 묻고, 빼고 넣으면 들어갈 칸만", async ({ page }) => {
  const id = (await S.call("mockCreate", { school_year: 2026, round: 2, title: "가상 넘침 모의" })).id, g = await S.call("mockGet", { id });
  await S.call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 2, title: g.exam.title, date: "2026-11-14", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true,
    cutoffs: [{ name: "가상하나고", math: 30, sci: 20 }], items: { math: Array.from({ length: 10 }, (_, i) => ({ no: String(i + 1), area: S.area, max: 10 })), sci: [] } });
  const now = async () => { const x = await S.call("mockGet", { id }); return { math: x.items.math.map((q: J) => [q.no, q.max]).slice(8), cut: x.cutoffs.map((c: J) => [c.name, c.math, c.sci]) }; };
  await openAs(page, OWNER, `/#/weiz/mock/${id}/settings`, 90_000);
  const ask = page.getByRole("dialog", { name: "표 밖으로 넘친 칸이 있습니다" }), at = async (label: string) => { const c = page.getByLabel(label, { exact: true }); await expect(c).toBeVisible(); await c.evaluate((x) => x.scrollIntoView({ block: "center" })); };
  await at("커트라인 1 이름");
  await paste(page, "커트라인 1 이름", "넘침학교\t20\t10\t99\t98");
  await page.waitForTimeout(2500); await shot(page, "틀62_1_커트라인");
  await expect(ask).toContainText("2칸은 표 오른쪽 끝을 넘어");
  await expect(page.getByTestId("paste-over")).toContainText("1번째 줄 ‘99’"); await expect(page.getByTestId("paste-over")).toContainText("1번째 줄 ‘98’");
  await ask.getByRole("button", { name: "빼고 붙여넣기" }).click();
  await expect.poll(async () => (await now()).cut).toEqual([["넘침학교", 20, 10]]);
  await at("수학 9번 배점");
  await paste(page, "수학 9번 배점", "5\t가\t나\t다\t라\n6\t마\t바\t사\t아");
  await page.waitForTimeout(2500); await shot(page, "틀62_2_문항");
  await expect(ask).toContainText("8칸은 표 오른쪽 끝을 넘어");
  await ask.getByRole("button", { name: "빼고 붙여넣기" }).click();
  await expect.poll(async () => (await now()).math.map((x: J) => x[1])).toEqual([5, 6]);
});
