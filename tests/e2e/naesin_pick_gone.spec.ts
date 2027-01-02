// 내신: 보던 과목을 다른 분이 끄거나 삭제한 뒤 목록을 새로 받으면, 말없이 첫 과목으로 넘어가지 않고 그 자리에 머물며 잠그고 알리는지(할 일 143번).
//   전에는 표가 첫 과목의 것으로 바뀌어, 이어서 친 점수 · 문항 · 설명이 다른 과목에 들어갔다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { naesinYear as year } from "./naesin_year";
import { call, cellOf, expect, hash, idle, OWNER, S, setup, sql, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const E = "1-중간", SCH = "가상길중", LV = "중", nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" }), shot = shooter("naesin_pick_gone");
const gone = (page: Page) => page.getByTestId("pick-gone"), subj = (page: Page) => page.locator(".cond").getByRole("combobox", { name: "과목", exact: true });
const says = (name: string) => `보던 과목(${name})이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.`;
/** 다른 분이 내신 설정에서 그 과목의 [사용]을 끄거나 켬 · 삭제함 */
async function turn(name: string, b: J): Promise<void> {
  const s = ((await call("naesinPick", { area: "analysis" })).subjects as J[]).find((x) => x.name === name)!;
  expect((await call("naesinSubjectSave", { center_id: S.cid, id: s.id, ...b })).ok).toBe(true);
}
/** 학생 메뉴에 갔다가 뒤로 가기로 돌아온다 */
async function away(page: Page, other: () => Promise<void>): Promise<void> {
  await hash(page, "#/weiz/students"); await expect(nav(page)).toHaveCount(0); await idle(page); await other(); await page.goBack(); await expect(nav(page)).toBeVisible();
}
/** 그 칸이 잠겨 있는가(누르거나 글쇠로 들어갈 수 없음) */
const locked = (page: Page, label: RegExp | string) => page.getByLabel(label).first().evaluate((el) => !!el.closest("[inert]") || (el as HTMLInputElement).disabled);
const paper = (w: Walk, tab: string) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: w.subject, l: LV, sc: String(S.sch[SCH]), g: "1", e: E })}`;
const put = (w: Walk, n: number) => call("anaSave", { school_id: S.sch[SCH], school_year: year, subject: w.subject, grade: 1, semester: 1, period: "중간", base: 0, comment: "", questions: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content: `${w.subject} 문항 ${i + 1}` })) });
let first: Walk;

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  first = await walk({ [E]: { 가하나: 11 } }); await put(first, 1); // 걸음1 = 목록의 첫 과목(전에는 여기로 넘어갔다)
  for (const s of (await call("naesinPick", { area: "analysis" })).subjects as J[]) if (s.name !== first.subject && s.active) await turn(s.name, { active: false });
});
test.afterAll(() => S.rq?.dispose());

test("성적 입력: 보던 과목을 다른 분이 끄면 첫 과목으로 넘어가지 않고 잠근 채 알리며, 다시 고르면 이어서 넣는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80, 가두리: 70 } }); await w.open(page, "input", E); await expect(cellOf(page, "가하나")).toHaveValue("80"); await idle(page);
  await away(page, () => turn(w.subject, { active: false }));
  await expect(gone(page)).toHaveText(says(w.subject)); await expect(subj(page), "첫 과목을 고른 것처럼 보이지 않음").toHaveValue("");
  await expect(cellOf(page, "가하나"), "보던 표 그대로").toHaveValue("80"); expect(await locked(page, /가하나 점수$/)).toBe(true);
  await expect(page.getByRole("button", { name: /줄 추가/ })).toHaveCount(0); await shot(page, "1_성적입력_꺼진과목_1707");
  await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_성적입력_꺼진과목_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  const near = await page.evaluate(() => document.querySelector(".nr-gone>.content")!.firstElementChild!.getBoundingClientRect().top - document.querySelector('[data-testid="pick-gone"]')!.getBoundingClientRect().bottom); expect(near, "알림과 표 사이가 벌어지지 않음").toBeLessThan(40);
  await page.setViewportSize({ width: 1707, height: 420 }); const last = cellOf(page, "가하나"); await expect(last).not.toBeInViewport(); await page.mouse.move(900, 380); await page.mouse.wheel(0, 900); await expect(last, "잠근 표도 바퀴로 밀어 봄").toBeInViewport(); await page.setViewportSize({ width: 1707, height: 897 });
  const box = (await cellOf(page, "가하나").boundingBox())!; await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.keyboard.type("55"); await page.keyboard.press("Enter"); await idle(page);
  expect(await w.scores(E)).toEqual({ 가하나: 80, 가두리: 70 }); expect(await first.scores(E), "첫 과목의 점수도 그대로").toEqual({ 가하나: 11 });
  await page.reload(); await expect(gone(page), "새로 고쳐도 넘어가지 않음").toHaveText(says(w.subject));
  await subj(page).selectOption(first.subject); await expect(gone(page)).toHaveCount(0); await expect(cellOf(page, "가하나")).toHaveValue("11"); expect(await locked(page, /가하나 점수$/)).toBe(false);
});

test("성적 입력: 다른 분이 다시 켠 뒤 다녀오면 알림이 걷히고 그 과목 그대로 넣을 수 있다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "input", E); await idle(page);
  await away(page, () => turn(w.subject, { active: false })); await expect(gone(page)).toBeVisible();
  await away(page, () => turn(w.subject, { active: true })); await expect(gone(page)).toHaveCount(0); await expect(subj(page)).toHaveValue(w.subject); expect(await locked(page, /가하나 점수$/)).toBe(false);
});

for (const [tab, name, n] of [["stats", "성적 통계", "80"], ["honor", "우수자 명단", "95"]] as const) {
  test(`${name}: 보던 과목이 꺼지면 다른 과목의 수로 바뀌지 않고 알린다`, async ({ page }) => {
    const w = await walk({ [E]: { 가하나: Number(n) } }); await w.open(page, tab, E); await expect(page.locator("main.main .content").first()).toContainText(n); await idle(page);
    await away(page, () => turn(w.subject, { active: false }));
    await expect(gone(page)).toHaveText(says(w.subject)); await expect(page.locator("main.main")).toContainText(n); await expect(page.getByRole("button", { name: /홈페이지/ })).toHaveCount(0);
  });
}

test("꺼진 과목이 적힌 주소로 열면 첫 과목의 표가 아니라 알림이 보인다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await turn(w.subject, { active: false });
  await w.open(page, "input", E); await expect(gone(page)).toHaveText(says(w.subject)); await expect(cellOf(page, "가하나")).toHaveValue("80");
  await page.goto(paper(w, "qinput")); await page.reload(); await expect(page.getByLabel("학교", { exact: true }).first()).toBeVisible(); await expect(gone(page)).toHaveText(says(w.subject));
});

test("전에 고른 과목만 기억하고 새로 들어온 길이면 지금 쓰는 첫 과목으로 연다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "input", E); await idle(page); await turn(w.subject, { active: false });
  await page.evaluate((s) => { sessionStorage.removeItem("whub.naesin.q.n.weiz"); localStorage.setItem("whub.naesin.pick.weiz", JSON.stringify(s)); }, { center: S.cid, subject: w.subject });
  await hash(page, "#/weiz/home"); await page.reload(); await expect(page.locator("main .home")).toBeVisible(); await hash(page, "#/weiz/naesin/input");
  await expect(subj(page)).toHaveValue(first.subject); await expect(gone(page)).toHaveCount(0);
});

test("문항 입력: 보던 과목이 꺼지면 첫 과목의 시험지가 열리지 않고 잠근 채 알린다", async ({ page }) => {
  const w = await walk({}); await put(w, 2); await openAs(page, OWNER, paper(w, "qinput"), 30_000);
  const cell = page.getByRole("table", { name: "문항 입력 표" }).getByLabel("1번째 줄 세부 내용"); await expect(cell).toHaveValue(`${w.subject} 문항 1`); await idle(page);
  await away(page, () => turn(w.subject, { active: false }));
  await expect(gone(page)).toHaveText(says(w.subject)); await expect(subj(page)).toHaveValue(""); await expect(cell, "보던 시험지 그대로").toHaveValue(`${w.subject} 문항 1`);
  expect(await cell.evaluate((el) => !!el.closest("[inert]"))).toBe(true); await expect(page.getByRole("button", { name: /엑셀로 넣기|올려 분석/ })).toHaveCount(0); await shot(page, "2_문항입력_꺼진과목_1707");
  await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "2_문항입력_꺼진과목_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  await subj(page).selectOption(first.subject); await expect(gone(page)).toHaveCount(0); await expect(cell).toHaveValue(`${first.subject} 문항 1`); expect(await cell.evaluate((el) => !!el.closest("[inert]"))).toBe(false);
});

test("내신 설정 › 선택 목록 · 단원 설명: 고른 과목이 삭제되면 다른 과목의 글로 바뀌지 않고 잠근 채 알린다", async ({ page }) => {
  const w = await walk({}), U = "[중1] 가상단원 (22개정)"; for (const s of [w.subject, first.subject]) await call("anaCodesSave", { kind: "unit", subject: s, level: LV, names: [U] });
  await openAs(page, OWNER, paper(first, "qsettings"), 30_000);
  const codes = page.locator(".card").filter({ has: page.getByRole("heading", { name: /^선택 목록/ }) }), notes = page.locator(".card").filter({ has: page.getByRole("heading", { name: /^단원 설명/ }) });
  await codes.getByRole("combobox", { name: "종류", exact: true }).selectOption("unit"); await codes.getByRole("combobox", { name: "과목", exact: true }).selectOption(w.subject); await notes.getByLabel("단원 설명 과목").selectOption(w.subject);
  const list = codes.getByRole("textbox", { name: "선택 목록" }), note = notes.getByLabel(`${U} 설명`); await expect(list).toHaveValue(U); await expect(note).toBeEnabled(); await idle(page);
  await away(page, () => turn(w.subject, { delete: true }));
  for (const card of [codes, notes]) await expect(card.getByTestId("pick-gone")).toHaveText(says(w.subject));
  await expect(list).toBeDisabled(); await expect(note).toBeDisabled(); await expect(notes.getByLabel("단원 설명 과목")).toHaveValue(""); await expect(codes.getByRole("combobox", { name: "과목", exact: true })).toHaveValue("");
  await codes.scrollIntoViewIfNeeded(); await shot(page, "3_내신설정_삭제된과목_1707");
  await codes.getByRole("combobox", { name: "과목", exact: true }).selectOption(first.subject); await expect(codes.getByTestId("pick-gone")).toHaveCount(0); await expect(list).toBeEnabled();
  await notes.getByLabel("단원 설명 과목").selectOption(first.subject); await expect(notes.getByTestId("pick-gone")).toHaveCount(0); await expect(note).toBeEnabled();
});

// ---- 보던 센터가 꺼지거나 담당에서 빠짐(틀436) ----
const ctr = (page: Page) => page.getByRole("combobox", { name: "센터", exact: true });
/** 보던 센터(첫 센터)를 끈 채 f 를 한다. 다음 센터에 같은 이름의 과목을 둔다 — 전에는 그 과목의 같은 시험이 말없이 열렸다 */
async function shut(w: Walk, f: (next: J) => Promise<void>): Promise<void> {
  const next = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.id !== S.cid)!;
  await call("naesinSubjectSave", { center_id: next.id, name: w.subject, layout: "basic", sort: 1 });
  sql(`update org.centers set active = false where id = ${S.cid}`);
  try { await f(next); } finally { sql(`update org.centers set active = true where id = ${S.cid}`); }
}
const cname = async () => ((await call("me")).centers as J[]).find((c) => c.id === S.cid)!.name as string;

test("센터: 보던 센터가 꺼진 뒤 새로 고치면 첫 센터의 같은 시험이 열리지 않고 알리며, 다시 고르면 그 센터로 이어 쓴다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }), name = await cname(); await w.open(page, "input", E); await expect(cellOf(page, "가하나")).toHaveValue("80"); await idle(page);
  await shut(w, async (next) => {
    await page.reload(); await expect(gone(page)).toHaveText(`보던 센터(${name})가 꺼졌거나 담당에서 빠졌습니다. 다시 골라 주세요.`); await expect(ctr(page), "첫 센터를 고른 것처럼 보이지 않음").toHaveValue("");
    await expect(page.getByRole("button", { name: /줄 추가/ })).toHaveCount(0); await expect(cellOf(page, "가하나")).toHaveCount(0);
    await shot(page, "4_성적입력_꺼진센터_1707"); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "4_성적입력_꺼진센터_1280"); await page.setViewportSize({ width: 1707, height: 897 });
    await nav(page).getByRole("link", { name: "문항 입력" }).click(); await expect(page.getByRole("heading", { name: "문항 입력" })).toBeVisible(); await expect(gone(page), "기출 분석으로 옮겨도 알림").toContainText("보던 센터");
    await ctr(page).selectOption(String(next.id)); await expect(gone(page)).toHaveCount(0); await expect(subj(page)).toHaveValue(w.subject);
    await nav(page).getByRole("link", { name: "성적 입력" }).click(); await expect(ctr(page)).toHaveValue(String(next.id)); await expect(page.getByRole("button", { name: /줄 추가/ })).toBeVisible(); await expect(gone(page)).toHaveCount(0);
  });
});

for (const [tab, name] of [["input", "성적 입력"], ["qinput", "문항 입력"], ["qsettings", "내신 설정"]] as const) test(`센터: 꺼진 센터가 적힌 링크로 ${name}을 열면 첫 센터가 아니라 알림이 보인다`, async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await put(w, 2);
  await shut(w, async (next) => {
    await openAs(page, OWNER, tab === "input" ? w.url(tab, E) : paper(w, tab), 30_000); await expect(gone(page)).toHaveText("보던 센터가 꺼졌거나 담당에서 빠졌습니다. 다시 골라 주세요.");
    await expect(ctr(page)).toHaveValue(""); await expect(page.getByRole("button", { name: /줄 추가|1문항|과목 추가/ })).toHaveCount(0); await ctr(page).selectOption(String(next.id)); await expect(gone(page)).toHaveCount(0);
  });
});
