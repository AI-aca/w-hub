// 틀111: 입학요강 · 기출 PDF 를 올리는 사이 다른 탭 · 다른 작업공간으로 옮겨도, 올리기를 누른 때의 종류 · 작업공간으로 모두 들어가고,
//   서버가 거절한 파일은 어느 파일이 왜 안 들어갔는지 알린다. 저장소 · 주소 · 등록은 가짜 응답(등록은 서버처럼 위치와 종류가 다르면 400). 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API, WEB } from "./urls";

const OWNER = "owner@test.kr", shot = shooter("mat_upload_move");
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(() => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'admission'"], { stdio: "inherit" });
});

const F = ["2027 가상 하나 요강.pdf", "2027 가상 둘 요강.pdf"];
/** 첫 주소 받기를 붙잡고 [2개 올리기]를 누른다. refuse = 등록을 거절할 파일 이름 */
async function start(page: Page, ws: string, refuse = ""): Promise<{ added: string[]; free: () => void }> {
  const added: string[] = []; let n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(`${WEB}/__fake_store/**`, (r) => r.fulfill({ status: 200, body: "{}" }));
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admMatUploadUrl") { const i = ++n; if (i === 1) await gate; return r.fulfill({ json: { ok: true, path: `${b.kind}/${i}.pdf`, url: `${WEB}/__fake_store/${i}` } }); }
    if (b.action === "admMatAdd") {
      if (b.file_name === refuse) return r.fulfill({ status: 400, json: { ok: false, error: "올린 파일이 PDF가 아닙니다.", code: "bad_request" } });
      if (!String(b.path).startsWith(`${b.kind}/`)) return r.fulfill({ status: 400, json: { ok: false, error: "파일 위치가 올바르지 않습니다. 다시 올려 주세요.", code: "bad_request" } });
      added.push(`${b.ws} ${b.kind} ${b.file_name}`);
      return r.fulfill({ json: { ok: true, id: 900 + n, again: false } });
    }
    return r.fallback();
  });
  await openAs(page, OWNER, `/#/${ws}/apply/materials`, 30_000);
  await page.getByLabel("입학요강 PDF 고르기").setInputFiles(F.map((name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") })));
  await page.getByRole("button", { name: "2개 올리기" }).click();
  await expect.poll(() => n, "첫 파일 주소를 붙잡음").toBe(1);
  return { added, free: () => free() };
}
const tab = (page: Page, name: string) => page.getByRole("tablist", { name: "자료 종류" }).getByRole("tab", { name }).click();
const toasts = (page: Page) => page.locator("#toasts .toast");

test("올리는 사이 [기출문제] 탭으로 옮겨도 두 파일 모두 입학요강으로 들어가고, 돌아오면 두 줄이 완료", async ({ page }) => {
  const g = await start(page, "weiz");
  await tab(page, "기출문제");
  await expect(page.getByLabel("기출문제 올리기").locator("tbody tr"), "기출문제 탭에는 요강 파일이 보이지 않음").toHaveCount(0);
  g.free(); await page.waitForTimeout(2_000);
  await shot(page, "1_탭바꾼뒤");
  expect(g.added).toEqual(F.map((x) => `weiz guide ${x}`));
  await expect(toasts(page).filter({ hasText: "안 들어갔습니다" })).toHaveCount(0);
});

test("올리는 사이 탭을 옮긴 채 한 파일이 거절되면 어느 파일이 왜 안 들어갔는지 알리고, 입학요강 탭에 [다시 보내기]가 남음", async ({ page }) => {
  const g = await start(page, "weiz", F[0]);
  await tab(page, "기출문제"); g.free();
  await expect(toasts(page)).toContainText(`입학요강 1개가 안 들어갔습니다. [${F[0]}] 올린 파일이 PDF가 아닙니다.`);
  await shot(page, "2_거절알림");
  expect(g.added, "나머지 파일은 들어감").toEqual([`weiz guide ${F[1]}`]);
  await tab(page, "입학요강");
  const card = page.getByLabel("입학요강 올리기");
  await expect(card.locator("tbody tr").filter({ hasText: F[0] })).toContainText("올린 파일이 PDF가 아닙니다.");
  await expect(card.getByRole("button", { name: "1번째 파일 다시 보내기" })).toBeEnabled();
  await shot(page, "3_돌아온뒤");
});

for (const [from, to] of [["yonsei", "weiz"], ["weiz", "yonsei"]]) {
  test(`올리는 사이 다른 작업공간으로 옮겨도 누른 작업공간에 모두 들어감(${from === "weiz" ? "A → B" : "B → A"})`, async ({ page }) => {
    const g = await start(page, from);
    await page.evaluate((w) => { location.hash = `/${w}/apply/materials`; }, to);
    await expect(page.getByLabel("입학요강 올리기").locator("tbody tr")).toHaveCount(0);
    g.free(); await page.waitForTimeout(2_000);
    await shot(page, `4_작업공간바꾼뒤_${from}`);
    expect(g.added).toEqual(F.map((x) => `${from} guide ${x}`));
  });
}

test("못 올린 입학요강이 남은 채 [기출문제]에서 [빼기]: 누른 기출 파일이 빠지고, 안 보이는 요강 줄은 그대로", async ({ page }) => {
  const file = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  const names = (kind: string) => page.getByLabel(`${kind} 올리기`, { exact: true }).locator("tbody tr td:first-child").allInnerTexts();
  await openAs(page, OWNER, "/#/weiz/apply/materials", 30_000);
  await page.getByLabel("입학요강 PDF 고르기").setInputFiles({ name: "2027 가상 요강.hwp", mimeType: "application/octet-stream", buffer: Buffer.from("가상") });
  await expect.poll(() => names("입학요강"), "PDF 가 아니라 실패 줄로 남음").toEqual(["2027 가상 요강.hwp"]);
  await tab(page, "기출문제");
  await page.getByLabel("기출문제 PDF 고르기").setInputFiles([file("가상 기출 하나.pdf"), file("가상 기출 둘.pdf")]);
  await expect.poll(() => names("기출문제")).toEqual(["가상 기출 하나.pdf", "가상 기출 둘.pdf"]);
  await page.getByRole("button", { name: "1번째 파일 빼기" }).click();
  await expect.poll(() => names("기출문제"), "누른 기출 파일이 빠짐").toEqual(["가상 기출 둘.pdf"]);
  await shot(page, "5_기출빼기");
  await tab(page, "입학요강");
  await expect.poll(() => names("입학요강"), "안 보이던 요강 줄은 그대로").toEqual(["2027 가상 요강.hwp"]);
});
