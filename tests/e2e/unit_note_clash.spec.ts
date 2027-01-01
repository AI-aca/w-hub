// 내신 설정 › 단원 설명: 두 분이 같이 고칠 때 먼저 저장한 글을 말없이 덮지 않는다(틀279). 자료는 모두 가상.
//   두 글을 보여 고르게 하고, 화면을 떠났으면 쓴 글을 칸에 남긴다. 답만 잃은 내 글은 다른 분 글로 보지 않는다.
import { expect as expect0, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { lostReply } from "./save_walk_kit";
import { API } from "./urls";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {}, UNIT = "[중2] 가상 겹침 단원";
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const to = async (p: Page, h: string) => { await p.evaluate((x) => { location.hash = x; }, h); await expect(p.locator(".loading")).toHaveCount(0); };
const api = (p: Page, a: string, b: J) => apiCall(p.request, a, b, S.T, "weiz");
const start = (p: Page) => openAs(p, "owner@test.kr", `/#/weiz/naesin/input?c=${S.c}`, 60_000);
/** 이 동작의 답을 붙잡는다: open() 을 부를 때까지 화면에 오지 않는다. n = 서버로 보낸 수 */
async function holdAnswer(p: Page, action: string): Promise<{ n: number; open: () => void }> {
  let open = () => {};
  const gate = new Promise<void>((ok) => { open = ok; }), h = { n: 0, open };
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    const x = await r.fetch(); h.n++;
    await gate; await r.fulfill({ response: x });
  });
  return h;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')");
  S.T = await token(request, "owner@test.kr", "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.T, "weiz");
  S.c = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic" });
  await call("anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: [UNIT] });
});

const SET = () => `#/weiz/naesin/qsettings?c=${S.c}`;
const noteOf = async (p: Page): Promise<string | undefined> => (await api(p, "anaUnitNotes", { subject: "수학", level: "중" })).notes[UNIT];
const other = (p: Page, note: string) => api(p, "anaUnitNoteSave", { subject: "수학", level: "중", name: UNIT, note });
const cell = (p: Page) => p.getByLabel(`${UNIT} 설명`, { exact: true });
const asked = (p: Page) => p.getByTestId("note-conflict");
const again = (p: Page) => p.locator("table[aria-label='단원 설명']").getByRole("button", { name: "다시 저장" });
const openNotes = async (p: Page) => { await to(p, SET()); await p.getByLabel("단원 설명 과목").selectOption("수학"); await p.getByLabel("단원 설명 학교급").selectOption("중"); await expect(cell(p)).toBeEnabled(); };

test("단원 설명: 그사이 다른 분이 고쳤으면 덮지 않고 두 글을 보여 고르게 함 · 그대로 두기 · 내 값으로 바꾸기", async ({ page }) => {
  await other(page, "처음 글");
  await start(page); await openNotes(page);
  await expect(cell(page)).toHaveValue("처음 글");
  await other(page, "다른 분이 길게 고친 설명입니다");
  await cell(page).fill("내가 길게 고친 설명입니다"); await cell(page).blur();
  await expect(asked(page)).toContainText("다른 분이 길게 고친 설명입니다");
  await expect(asked(page)).toContainText("내가 길게 고친 설명입니다");
  expect(await noteOf(page), "고르기 전에는 덮지 않음").toBe("다른 분이 길게 고친 설명입니다");
  await prPhoto(page, 0, "note-clash"); await prPhoto(page, 0, "note-clash-1280", 1280);
  await page.getByRole("button", { name: "다른 분 값 그대로 두기" }).click();
  await expect(cell(page), "그대로 두면 다른 분 글이 보임").toHaveValue("다른 분이 길게 고친 설명입니다");
  await expect(again(page)).toHaveCount(0);

  await other(page, "다른 분이 또 고친 긴 설명");
  await cell(page).fill("이번에는 내 글로 바꿉니다"); await cell(page).blur();
  await expect(asked(page)).toContainText("다른 분이 또 고친 긴 설명");
  await page.getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(() => noteOf(page)).toBe("이번에는 내 글로 바꿉니다");
  await expect(cell(page)).toHaveValue("이번에는 내 글로 바꿉니다");
  await expect(asked(page)).toHaveCount(0);
  await cell(page).fill("이어서 고친 글"); await cell(page).blur();
  await expect.poll(() => noteOf(page), "그 뒤는 묻지 않고 저장").toBe("이어서 고친 글");
  await expect(asked(page)).toHaveCount(0);
});

test("단원 설명: 답이 오기 전에 화면을 떠났으면 쓴 글을 남기고 알림 · 돌아와 [다시 저장]을 누르면 고르는 창", async ({ page }) => {
  await other(page, "떠나기 앞 글");
  await start(page); await openNotes(page);
  await other(page, "떠난 사이 다른 분 글");
  const h = await holdAnswer(page, "anaUnitNoteSave");
  await cell(page).fill("떠나며 쓴 내 글"); await cell(page).blur();
  await expect.poll(() => h.n).toBe(1);
  await to(page, `#/weiz/naesin/input?c=${S.c}`);
  await expect(page.locator("table[aria-label='단원 설명']")).toHaveCount(0);
  h.open();
  await expect(page.locator(".toast.bad")).toContainText("다른 분이 먼저 바꿔서 저장하지 않았습니다");
  await expect(asked(page), "떠난 화면의 창은 띄우지 않음").toHaveCount(0);
  await openNotes(page);
  await expect(cell(page), "쓴 글이 남음").toHaveValue("떠나며 쓴 내 글");
  await again(page).click();
  await expect(asked(page)).toContainText("떠난 사이 다른 분 글");
  await page.getByRole("button", { name: /내 값.*으로 바꾸기/ }).click();
  await expect.poll(() => noteOf(page)).toBe("떠나며 쓴 내 글");
  await expect(again(page)).toHaveCount(0);
});

test("단원 설명: 답만 잃은 내 글을 고쳐 다시 저장하면 다른 분 글로 보지 않고 그대로 저장", async ({ page }) => {
  await other(page, "답 잃기 앞 글");
  await start(page); await openNotes(page);
  const lost = await lostReply(page, "anaUnitNoteSave");
  await cell(page).fill("답을 잃은 글"); await cell(page).blur();
  await expect.poll(() => lost.n).toBe(1);
  await expect(again(page)).toBeVisible();
  await cell(page).fill("답을 잃은 글을 고침"); await cell(page).blur();
  await expect.poll(() => noteOf(page)).toBe("답을 잃은 글을 고침");
  await expect(asked(page)).toHaveCount(0);
  await expect(again(page)).toHaveCount(0);
});
