// 틀96: 입학요강 · 기출의 파일 이름, 합격 사례의 합격자 이름 · 학교를 말없이 자르지 않는다 — 넘친 글은 칸에 남고, 몇 자까지인지 알리고, 줄여야 저장된다. 두 작업공간(합격 사례는 작업공간 A 만).
//   긴 이름의 PDF 는 보내기 전에 까닭을 알리고 올리지 않는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 admission_name_limits/.
import { execFileSync } from "node:child_process";
import { expect as base, test, type Locator, type Page } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", db = testDb(), shot = shooter("admission_name_limits");
const long = (n: number) => `${"가상긴이름".repeat(n / 5 + 1).slice(0, n - 2)}끝!`;
test.beforeAll(async () => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'admission'"], { stdio: "inherit" });
  for (const ws of ["weiz", "yonsei"]) await db`insert into admission.materials (workspace_id, kind, file_name, storage_bucket, storage_path, file_size) values (${ws}, 'guide', '2027 가상 요강.pdf', 'materials', ${`guide/${ws}.pdf`}, 1000)`;
  await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, parsed_text, parse_status) values ('weiz', 'sci_final', '가상합격하나', '가상중', 'exemplars', 'limit.pdf', ${"가상 탐구 문장. ".repeat(60)}, 'done')`;
});
test.afterAll(() => db.end());

/** 넘치게 붙여넣고 [저장] → 글이 칸에 다 남고 · 한도와 까닭이 보이고 · 창이 열린 채 · DB 는 그대로 */
async function over(page: Page, d: Locator, c: Locator, max: number, what: string, now: () => Promise<unknown>, name: string): Promise<void> {
  const was = await now(), text = long(max + 30);
  await c.click(); await page.keyboard.press("Control+a"); await page.keyboard.insertText(text);
  await expect(c, `${what}: 붙여넣은 글이 다 남음`).toHaveValue(text);
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d.locator(".note[role=alert]"), `${what}: 까닭`).toContainText(`${what}은 ${max}자까지입니다(지금 ${max + 30}자)`);
  await expect(c).toHaveValue(text);
  await shot(page, name);
  expect(await now(), `${what}: 저장된 것은 그대로`).toEqual(was);
}
async function save(page: Page, d: Locator, c: Locator, text: string): Promise<void> {
  await c.fill(text); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0);
}
/** 긴 이름이 든 목록이 1280 · 1707 에서 상자 안(줄 단추까지 닿음) */
async function inside(page: Page, card: Locator, name: string): Promise<void> {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await expect.poll(() => card.locator("table").last().evaluate((t) => Math.round(t.getBoundingClientRect().right - t.closest(".tbox")!.getBoundingClientRect().right)), `${name} ${w}: 표가 상자 안`).toBeLessThanOrEqual(1);
    await card.locator("tbody tr").last().scrollIntoViewIfNeeded();
    await shot(page, `${name}_${w}`);
  }
}

for (const [ws, no] of [["weiz", "A"], ["yonsei", "B"]]) {
  test(`입학요강 파일 이름(작업공간 ${no}): 200자를 넘으면 자르지 않고 알리고, 줄이면 저장 · 새로 열어도 그대로`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000);
    const now = async () => (await db`select file_name from admission.materials where workspace_id = ${ws}`)[0].file_name;
    await page.getByRole("button", { name: /^2027 가상 요강.*고치기$/ }).click();
    const d = page.getByRole("dialog", { name: "파일 고치기" }), c = d.getByLabel("파일 이름", { exact: true });
    await over(page, d, c, 200, "파일 이름", now, `${no}_파일이름`);
    await save(page, d, c, `${long(196)}.pdf`);
    expect(await now()).toBe(`${long(196)}.pdf`);
    await page.reload();
    await expect(page.locator("tbody tr").filter({ hasText: long(196) })).toHaveCount(1);
    await inside(page, page.getByLabel("입학요강 목록"), `${no}_입학요강목록`);
  });

  test(`이름이 200자를 넘는 PDF 를 고르면(작업공간 ${no}) 보내지 않고 까닭을 그 줄에 적음`, async ({ page }) => {
    const sent: string[] = [];
    await page.route(API, (r) => { const a = (r.request().postDataJSON() as J).action as string; if (/^admMat(UploadUrl|Add)$/.test(a)) sent.push(a); return r.fallback(); });
    await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000);
    await page.getByLabel("입학요강 PDF 고르기").setInputFiles({ name: `${long(210)}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
    const row = page.getByLabel("입학요강 올리기").locator("tbody tr");
    await expect(row).toContainText("파일 이름은 200자까지입니다(지금 214자)");
    await row.getByRole("button", { name: "1번째 파일 다시 보내기" }).click();
    await expect(row).toContainText("파일 이름은 200자까지입니다(지금 214자)");
    await shot(page, `${no}_긴이름PDF`);
    expect(sent, "한 번도 보내지 않음").toEqual([]);
  });
}

test("합격 사례 이름 200자 · 학교 40자: 넘으면 자르지 않고 알리고, 줄이면 저장", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/record/exemplars", 60_000);
  const now = async () => (await db`select display_name, school_name from admission.exemplar_files`)[0];
  await page.getByRole("button", { name: "이름·학교 고치기" }).first().click();
  const d = page.getByRole("dialog", { name: "이름·학교 고치기" }), person = d.getByLabel("합격자 이름"), school = d.getByLabel("학교", { exact: true });
  await over(page, d, person, 200, "합격자 이름", now, "A_합격자이름");
  await person.fill(long(200));
  await over(page, d, school, 40, "학교 이름", now, "A_합격사례학교");
  await save(page, d, school, long(40));
  expect(await now()).toEqual({ display_name: long(200), school_name: long(40) });
  // 목록의 이름은 이름 · 학교 · 합격 구분이 다 보임(전에는 합쳐 200자에서 잘려 학교와 구분이 사라짐)
  await expect(page.getByLabel("보관된 원본 PDF")).toContainText(`${long(200)} ${long(40)} 과학고 최종 합격`);
  await inside(page, page.getByLabel("보관된 원본 PDF"), "A_합격사례목록");
});
