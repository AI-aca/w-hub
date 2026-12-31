// [학생 등록] 창에 엑셀 표 붙여넣기(틀43): 여러 명 탭의 첫 이름 칸에 표를 붙이면 줄마다 이름 · 학교 · 학년 · 센터로 나뉘고, 그대로 등록된다. 두 작업공간.
//   고치기 전에는 표가 통째로 첫 이름 칸 하나에 들어가 40자에서 잘렸다. 자료는 모두 가상. BEFORE=1 이면 고치기 전 화면에서 사진만.
import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
const BEFORE = !!process.env.BEFORE;
const OUT = `${process.env.SHOTS_DIR ?? "test-results/shots"}/bulk_paste${BEFORE ? "/고치기전" : ""}`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const db = testDb();
test.beforeAll(resetDb);
test.afterAll(() => db.end());

async function open(page: Page, ws: string): Promise<Locator> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto(`/#/${ws}/students`);
  await loginAs(page, "owner@test.kr", "원장");
  await page.getByRole("button", { name: "+ 학생 등록" }).first().click({ timeout: 30_000 });
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await reg.getByRole("tab", { name: "여러 명" }).click();
  return reg;
}
/** 엑셀에서 복사한 글을 그 칸에 붙여넣기. 화면이 막지 않으면 브라우저처럼 칸에 그대로 넣는다 */
const paste = (l: Locator, text: string) => l.evaluate((el, t) => {
  const d = new DataTransfer(); d.setData("text/plain", t); (el as HTMLElement).focus();
  if (el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })) && el instanceof HTMLInputElement) document.execCommand("insertText", false, t.replace(/[\r\n]+/g, " "));
}, text);
const row = (reg: Locator, n: number) => Promise.all(["이름", "학교", "학년", "센터"].map(async (k) => { const e = reg.getByLabel(`${n}번째 줄 ${k}`); return k === "센터" && !await e.count() ? "" : k === "학년" || k === "센터" ? e.evaluate((x) => (x as HTMLSelectElement).selectedOptions[0]?.text ?? "") : e.inputValue(); }));

for (const ws of ["weiz", "yonsei"]) {
  const k = ws === "weiz" ? "A" : "B", nm = (x: string) => `가상붙${k === "A" ? "갑" : "을"}${x}`;
  test(`작업공간 ${k}: 표를 첫 이름 칸에 붙이면 줄마다 나뉘고 그대로 등록됨 · 못 읽은 칸은 알림 · 쓴 칸은 먼저 물음`, async ({ page }) => {
    test.setTimeout(120_000);
    const reg = await open(page, ws);
    const cens = await db`select id::text as id, name from org.centers where workspace_id = ${ws} order by id`, cen = cens[0], one = cens.length === 1; // 센터가 하나뿐이면 센터 칸이 없음
    const T = [["이름", "학교", "학년", "센터", "연락처"], [nm("하나"), "가상중학교", "중2", cen.name, "010-0000-0001"], [nm("둘"), "가상중학교", "3", "", ""], [nm("셋"), "", "고1", "없는센터", ""], [nm("넷"), "가상초등학교", "초6", "", ""], [nm("다섯"), "가상중", "1학년", "", ""]];
    await paste(reg.getByLabel("1번째 줄 이름"), T.map((r) => r.join("\t")).join("\r\n") + "\r\n");
    if (BEFORE) { await shot(page, `${k}_붙여넣은_뒤`); expect((await reg.getByLabel("1번째 줄 이름").inputValue()).length).toBe(40); return; }
    await expect(reg.getByLabel(/번째 줄 이름$/)).toHaveCount(5);
    expect(await row(reg, 1)).toEqual([nm("하나"), "가상중학교", "중2", one ? "" : cen.name]);
    expect(await row(reg, 2)).toEqual([nm("둘"), "가상중학교", "중3", one ? "" : "위와 같음"]);
    expect((await row(reg, 3)).slice(0, 3)).toEqual([nm("셋"), "", "학년 모름"]);
    expect((await row(reg, 4))[2]).toBe("초6");
    expect((await row(reg, 5))[2]).toBe("중1");
    await expect(reg).toContainText(one ? "학년 '고1'은 읽지 못해" : "학년 '고1' · 센터 '없는센터'는 읽지 못해 넣지 않았습니다.");
    await expect(page.locator("#toasts")).toContainText(`넣을 칸이 없는 ${one ? 2 : 1}칸은 넣지 않았습니다`);
    await shot(page, `${k}_붙여넣은_뒤`);
    // 사람이 고르면 그 줄 알림은 사라짐
    await reg.getByLabel("3번째 줄 학년").selectOption({ label: "중1" });
    await expect(reg).not.toContainText("읽지 못해 넣지 않았습니다");
    // 한 칸짜리는 평소 붙여넣기 · 학교 칸부터 붙이면 학교 · 학년만 · 쓴 칸을 바꾸면 먼저 묻고, 취소하면 그대로
    await paste(reg.getByLabel("3번째 줄 학교"), "가상셋중");
    expect((await row(reg, 3))[1]).toBe("가상셋중");
    await paste(reg.getByLabel("4번째 줄 학교"), "가상바꿈중\t중1\n가상바꿈중\t중1");
    const ask = page.getByRole("dialog", { name: "이미 쓴 칸을 바꿉니다" });
    await expect(ask).toContainText("이미 쓴 3칸이");
    await ask.getByRole("button", { name: "취소" }).click();
    expect((await row(reg, 4)).slice(1, 3)).toEqual(["가상초등학교", "초6"]);
    await paste(reg.getByLabel("4번째 줄 학교"), "가상바꿈중\t중1\n가상바꿈중\t중1");
    await ask.getByRole("button", { name: "계속" }).click();
    await expect.poll(async () => (await row(reg, 4)).slice(0, 3)).toEqual([nm("넷"), "가상바꿈중", "중1"]);
    // 등록
    if (await reg.getByLabel("모두 이 센터로").count()) await reg.getByLabel("모두 이 센터로").selectOption(cen.id);
    await reg.getByRole("button", { name: "등록", exact: true }).click();
    await expect(reg).toHaveCount(0, { timeout: 20_000 });
    const got = await db`select name, school_name, entry_year from people.students where workspace_id = ${ws} and name like ${nm("%")} order by created_at, name`;
    expect(got.length).toBe(5);
    const y = got.find((r) => r.name === nm("셋"))!.entry_year as number; // 중1
    expect(Object.fromEntries(got.map((r) => [r.name.slice(4), y - r.entry_year]))).toEqual({ 하나: 1, 둘: 2, 셋: 0, 넷: 0, 다섯: 0 });
  });
}

test("[한 명] 탭: 한 줄은 칸마다 나뉘고, 여러 줄은 넣지 않고 [여러 명] 탭을 알려 줌", async ({ page }) => {
  test.skip(BEFORE);
  const reg = await open(page, "weiz");
  await reg.getByRole("tab", { name: "한 명" }).click();
  await paste(reg.getByLabel("1번째 줄 이름"), "가상한줄\t가상중\t중3");
  await expect(reg.getByLabel("1번째 줄 학교")).toHaveValue("가상중");
  await expect(reg.getByLabel("1번째 줄 학년")).toHaveValue("m3");
  await paste(reg.getByLabel("1번째 줄 이름"), "가상두줄\t가상중\n가상세줄\t가상중");
  await expect(page.locator("#toasts")).toContainText("[여러 명] 탭의 이름 칸에 붙여넣어 주세요");
  await expect(reg.getByLabel("1번째 줄 이름")).toHaveValue("가상한줄");
});
