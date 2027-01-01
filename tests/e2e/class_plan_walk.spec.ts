// 실전특강 걷기(진도 · 계획) — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 지우기를 화면으로 끝까지.
//   262 진도 주차 추가 · 이름 · 삭제 · 263 진도 글(수학 · 과학) · 264 수업 계획서 네 칸 · 266 안내장 글 셋 · 267 안내장 한 학생 · 반 전체 인쇄(이름이 같은 학생 둘)
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { answer, back, type Base, type Call, caller, day, fresh, goto, noDialog, OWNER, save, seedCourse, slow, top, WS } from "./class_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
const shot = shooter("class_plan_walk");
let call: Call, S: Base;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const term = () => call("classTerm", { term_id: S.term });
const saved = (page: Page) => expect(page.locator(".hsave")).toContainText("저장됨", { timeout: 15_000 });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 계획과정", classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"], ["기하", "수학"], ["물리", "과학"]], staff: ["가상갑쌤"],
    students: [["가상같은", "가상일반", "가상첫중"], ["가상같은", "가상일반", "가상둘중"], ["가상다른", "가상이반"]] });
  for (const [i, sub] of ["대수", "물리"].entries()) await call("sessionSave", { term_id: S.term, on_date: day(7 + i), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.cls.가상일반, subject_id: S.sub[sub], staff_id: S.staff.가상갑쌤 }] });
});

test("262 주차: 빈칸이면 자동 이름 · 같은 이름 · 회차가 든 주차 이름 바꾸기 → 시간표에도 · 새로 고침 · 삭제", async ({ page }) => {
  await openAs(page, OWNER, url("math"));
  const add = page.getByRole("button", { name: "+ 주차 추가" }), rows = page.locator("table.plan tbody tr"), labels = async () => (await rows.locator("td.fx").allInnerTexts()).map((t) => t.split("\n")[0].trim());
  const before = await labels();
  console.log("[262 처음]", JSON.stringify(before));
  await add.click();
  const q = await slow(page, "weekSave");
  await save(page).dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await expect(rows).toHaveCount(before.length + 1);
  console.log("[262 빈칸 이름]", JSON.stringify(await labels()));
  await add.click(); await top(page).getByLabel("주차 이름").fill("보강주"); await save(page).click(); await noDialog(page);
  await add.click(); await top(page).getByLabel("주차 이름").fill("보강주"); await save(page).click(); // 같은 이름
  await expect.poll(async () => await page.locator("dialog[open]").count() === 0 || /있|겹|같은/.test(await top(page).innerText() + await page.locator("#toasts").innerText())).toBe(true);
  console.log("[262 같은 이름]", await page.locator("dialog[open]").count(), JSON.stringify(await page.locator("#toasts").innerText()), JSON.stringify(await labels()));
  if (await page.locator("dialog[open]").count()) { await answer(page, "취소"); await noDialog(page); }
  // 회차가 든 1주차의 이름 → 시간표 두 회차에도
  await rows.filter({ hasText: "1주차" }).first().locator("td.fx button").click();
  await top(page).getByLabel("주차 이름").fill("첫째 주"); await save(page).click(); await noDialog(page);
  await expect(page.locator("#toasts")).toContainText("회차");
  await fresh(page);
  expect(await labels()).toContain("첫째 주");
  await shot(page, "262_진도");
  await goto(page, url("detail"));
  await expect(page.locator("table.g.tt tbody tr").filter({ hasText: "첫째 주" }).first()).toBeVisible();
  console.log("[262 시간표 주차]", JSON.stringify(((await term()).sessions as J[]).map((s) => [s.on_date, s.week_label])), JSON.stringify(((await term()).weeks as J[]).map((w) => [w.category, w.label])));
  await back(page);
  await expect(rows.first()).toBeVisible();
  // 삭제: 보강주 · 취소하면 그대로
  const n = await rows.count();
  await rows.filter({ hasText: "보강주" }).first().locator("td.fx button").click();
  await answer(page, "삭제"); await answer(page, "취소"); await answer(page, "취소"); await noDialog(page);
  await expect(rows).toHaveCount(n);
  await rows.filter({ hasText: "보강주" }).first().locator("td.fx button").click();
  await answer(page, "삭제"); await answer(page, "삭제"); await noDialog(page);
  await expect(rows).toHaveCount(n - 1);
  await fresh(page);
  await expect(rows).toHaveCount(n - 1);
});

test("263 진도 글: 저장이 끝나기 전에 옆 칸 · 아래 칸으로 이어 치기 · 여러 줄 · 빈칸으로 지우기 → 반별 보기 · 과학 · 바뀐 내역", async ({ page }) => {
  await openAs(page, OWNER, url("math"));
  const cell = (w: string, c: string) => page.getByRole("textbox", { name: `${w} ${c}`, exact: true });
  const w2 = (await page.locator("table.plan tbody tr td.fx").allInnerTexts()).map((t) => t.split("\n")[0].trim()).find((t) => t !== "첫째 주")!;
  const q = await slow(page, "currSave", 900);
  await cell(w2, "가상이반").fill("가상 뒤 칸 먼저"); // 순서 바꿔: 뒤 칸부터
  await cell("첫째 주", "가상일반").click();
  await page.keyboard.type("가상 다항식");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("둘째 줄");
  await cell("첫째 주", "가상이반").click(); // 앞 저장이 끝나기 전에 옆 칸
  await page.keyboard.type("0");
  await cell(w2, "가상일반").click();
  await page.keyboard.type("가상 넷째");
  await cell("첫째 주", "가상일반").click(); // 저장 중인 칸을 다시 고침
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" 덧붙임");
  await cell(w2, "가상일반").click();
  await expect.poll(() => q.sent.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(5);
  await saved(page);
  q.off();
  await fresh(page);
  await expect(cell("첫째 주", "가상일반")).toHaveValue("가상 다항식\n둘째 줄 덧붙임");
  await expect(cell("첫째 주", "가상이반")).toHaveValue("0");
  await expect(cell(w2, "가상일반")).toHaveValue("가상 넷째");
  await expect(cell(w2, "가상이반")).toHaveValue("가상 뒤 칸 먼저");
  await shot(page, "263_수학");
  // 다른 과목은 비어 있음 · 반별 보기로 같은 값
  await page.getByLabel("보기 과목").selectOption({ label: "기하" });
  await expect(cell("첫째 주", "가상일반")).toHaveValue("");
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
  await page.getByLabel("보기 반").selectOption({ label: "가상이반" });
  await expect(cell("첫째 주", "대수")).toHaveValue("0");
  await expect(cell(w2, "대수")).toHaveValue("가상 뒤 칸 먼저");
  // 과학: 주차가 따로
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "과목별 보기" });
  await page.getByLabel("보기 과목").selectOption({ label: "물리" });
  await expect(page).toHaveURL(/\/science/);
  const sci = page.locator("table.plan tbody textarea").first();
  if (!await sci.count()) { await page.getByRole("button", { name: "+ 주차 추가" }).click(); await save(page).click(); await noDialog(page); }
  await sci.fill("가상 역학");
  await sci.blur();
  await saved(page);
  await back(page); // 치고 나서 뒤로 가기
  await goto(page, url("science"));
  await expect(sci).toHaveValue("가상 역학");
  // 지우기
  await goto(page, url("math"));
  await page.getByLabel("보기 과목").selectOption({ label: "대수" });
  await cell("첫째 주", "가상이반").fill("");
  await cell("첫째 주", "가상이반").blur();
  await saved(page);
  await fresh(page);
  await expect(cell("첫째 주", "가상이반")).toHaveValue("");
  await expect(cell("첫째 주", "가상일반")).toHaveValue("가상 다항식\n둘째 줄 덧붙임");
  await page.getByRole("button", { name: /바뀐 내역/ }).click();
  await expect(top(page)).toContainText("가상 다항식");
  await shot(page, "263_바뀐내역");
});

test("264 · 266 수업 계획서 네 칸과 안내장 글 셋: 이어 치기 · 새로 고침 → 학부모 안내장에 같은 글 → 고치기 → 비우면 종이에서 빠짐", async ({ page }) => {
  await openAs(page, OWNER, url("syllabus"));
  const card = page.getByRole("region", { name: "대수 수업 계획서" }), F: [string, string][] = [["학부모 안내장에 나갈 한 줄", "가상 한 줄"], ["정규 수업과 다른 점", "가상 다른 점"], ["내용", "가상 내용"], ["목표", "가상 목표"]];
  const q = await slow(page, "syllabusSave", 900);
  for (const [k, v] of F) await card.getByLabel(k, { exact: true }).fill(v); // 뒤 칸부터, 앞 저장이 끝나기 전에
  await card.getByLabel("목표", { exact: true }).blur();
  await expect.poll(() => q.sent.length, { timeout: 20_000 }).toBe(4);
  await saved(page);
  q.off();
  await fresh(page);
  for (const [k, v] of F) await expect(card.getByLabel(k, { exact: true })).toHaveValue(v);
  await expect(card).toContainText("다 씀");
  await expect(page.locator(".cond")).toContainText("네 칸을 다 쓴 과목 1 / 3");
  await page.getByLabel("상태").selectOption({ label: "덜 쓴 과목만" });
  await expect(card).toHaveCount(0);
  await shot(page, "264_계획서");
  // 안내장 글 셋(설정)
  await goto(page, url("setup"));
  const T: [string, string][] = [["안내 사항", "가상 안내\n둘째 줄"], ["운영 개요", "가상 개요"], ["학생 관리 원칙", "가상 원칙"]];
  const q2 = await slow(page, "letterTextSave", 900);
  for (const [k, v] of T) await page.getByLabel(k, { exact: true }).fill(v);
  await page.getByLabel("학생 관리 원칙", { exact: true }).blur();
  await expect.poll(() => q2.sent.length, { timeout: 20_000 }).toBe(3);
  await saved(page);
  q2.off();
  await fresh(page);
  for (const [k, v] of T) await expect(page.getByLabel(k, { exact: true })).toHaveValue(v);
  await goto(page, url("letter/letter/0"));
  const art = page.locator('article[aria-label="학부모 안내장"]');
  for (const t of ["가상 한 줄", "가상 개요", "가상 원칙", "가상 안내", "둘째 줄"]) await expect(art).toContainText(t);
  for (const t of ["가상 목표", "가상 내용", "가상 다른 점"]) await expect(art).not.toContainText(t);
  // 비우기
  await back(page);
  await page.getByLabel("학생 관리 원칙", { exact: true }).fill(" ");
  await page.getByLabel("학생 관리 원칙", { exact: true }).blur();
  await saved(page);
  await page.getByLabel("운영 개요", { exact: true }).fill("가상 새 개요");
  await page.getByLabel("운영 개요", { exact: true }).blur();
  await expect.poll(async () => (await call("syllabusList", { term_id: S.term })).texts.overview.body).toBe("가상 새 개요");
  await fresh(page);
  expect((await page.getByLabel("학생 관리 원칙", { exact: true }).inputValue()).trim()).toBe("");
  await goto(page, url("letter/letter/0"));
  await expect(art).toContainText("가상 새 개요");
  await expect(art).not.toContainText("가상 원칙");
  await shot(page, "266_안내장");
});

test("267 인쇄: 이름이 같은 두 학생을 따로 고름 · 종이에 그 학생 · 빈 칸 물음 · 반 전체는 학생마다 한 장", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { print: () => void; __p: { text: string; pages: number }[] };
    w.__p = [];
    w.print = () => { const p = [...document.querySelectorAll<HTMLElement>(".paper")]; w.__p.push({ text: p.map((x) => x.textContent?.replace(/\s+/g, " ")).join("\n"), pages: p.length }); };
  });
  const printed = () => page.evaluate(() => (window as unknown as { __p: { text: string; pages: number }[] }).__p);
  await openAs(page, OWNER, url(`letter/letter/${S.cls.가상일반}`));
  const to = page.locator(".head .cond").getByLabel("받는 분", { exact: true });
  await expect(to.locator("option")).toHaveCount(3);
  const names = (await to.locator("option").allTextContents()).map((t) => t.trim());
  console.log("[267 받는 분]", JSON.stringify(names));
  expect(new Set(names).size, "이름이 같은 두 학생이 구별됨").toBe(3);
  await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(top(page)).toContainText("학생 관리 원칙");
  await answer(page, "취소"); await noDialog(page);
  expect(await printed()).toHaveLength(0);
  for (const i of [1, 2]) {
    await to.selectOption({ index: i });
    await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
    await answer(page, "그대로 인쇄");
    await expect.poll(async () => (await printed()).length).toBe(i);
    const p = (await printed())[i - 1];
    expect(p.pages).toBe(1); expect(p.text).toContain("가상같은 학생 학부모님께"); expect(p.text).toContain("가상 새 개요"); expect(p.text).not.toContain("학생 관리 원칙"); expect(p.text).not.toContain("설정에서 넣기");
  }
  await page.getByRole("button", { name: "반 전체 인쇄 (2명)" }).click();
  await answer(page, "그대로 인쇄");
  await expect.poll(async () => (await printed()).length).toBe(3);
  const all = (await printed())[2];
  expect(all.pages).toBe(2); expect(all.text.split("가상같은 학생 학부모님께").length - 1).toBeGreaterThanOrEqual(2); expect(all.text).not.toContain("가상다른");
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption({ label: "가상이반" });
  await expect(to.locator("option")).toHaveCount(2);
  await back(page);
  await expect(page).toHaveURL(new RegExp(`/letter/letter/${S.cls.가상일반}`));
  await expect(to.locator("option")).toHaveCount(3);
});
