// 수업 계획서 · 학부모 안내장: 내가 열어 두거나 칸에 치는 사이 다른 창이 같은 칸을 고치거나 · 학생을 옮기거나 · 과목을 지운다.
//   값이 옆 과목 · 옆 학생에게 들어가지 않는지 · 말없이 덮지 않는지 · 알림이 뜨는지를 서버 값으로 본다. 자료는 모두 지어낸 것.
import { expect as base, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 10_000 }), OWNER = "owner@test.kr", WS = "weiz", S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.T, WS);

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); // 화면이 그 요청을 이미 버렸으면 그대로 둔다
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const plan = (t: number) => `/${WS}/class/${t}/syllabus`, letter = (t: number, view: string, cls = 0) => `/${WS}/class/${t}/letter/${view}/${cls}`;
const open = (page: Page, h: string) => openAs(page, OWNER, `/#${h}`, 30_000);
const goal = (page: Page, sub: string) => page.locator(`section[aria-label="${sub} 수업 계획서"]`).getByLabel("목표", { exact: true });
const goalOf = async (t: number, sub: string): Promise<string> => ((await call("syllabusList", { term_id: t })).subjects as J[]).find((s) => s.name === sub)!.goal;
const sent = async (t: number): Promise<J> => Object.fromEntries(((await call("syllabusList", { term_id: t })).sends as J[]).filter((s) => s.sent_on).map((s) => [S.name[s.student_id], String(s.sent_on).slice(0, 10)]));
const sentCell = (page: Page, who: string) => page.getByLabel(`${who} 보낸 날`, { exact: true });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000);
  resetDb();
  S.rq = await playwright.request.newContext(); S.T = await token(S.rq, OWNER, "원장");
  await call("classSetup", { kind: "course", name: "가상 두길과정" });
  const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: day(-60), ends_on: day(-6) });
  await call("classSetup", { kind: "term", course_id, name: "2차", starts_on: day(-3), ends_on: day(60) });
  for (const name of ["가상매화", "가상난초"]) await call("classSetup", { kind: "class", course_id, name });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call("classSetup", { kind: "subject", course_id, name, category });
  S.course = course_id; const m = await call("classMeta"), of = (l: J[], n: string) => l.find((x) => x.name === n)!.id;
  S.t1 = of(m.terms, "1차"); S.t2 = of(m.terms, "2차"); S.c1 = of(m.classes, "가상매화"); S.c2 = of(m.classes, "가상난초"); S.name = {};
  for (const [name, class_id] of [["가상하나", S.c1], ["가상두리", S.c1], ["가상세나", S.c2]] as const) {
    const student_id = (await call("studentSave", { name, school_name: "가상중" })).id;
    S.name[student_id] = name;
    await call("rosterAdd", { course_id, student_ids: [student_id] });
    const r = ((await call("rosterList", { course_id })).rows as J[]).find((x) => x.student_id === student_id)!;
    await call("rosterSave", { course_id, student_id, ver: r.ver, class_id });
  }
  for (const [t, n] of [[S.t1, "1차"], [S.t2, "2차"]]) for (const s of (await call("syllabusList", { term_id: t })).subjects as J[]) await call("syllabusSave", { term_id: t, subject_id: s.id, field: "goal", value: `${n} ${s.name} 목표`, from: "" });
});
test.afterAll(() => S.rq?.dispose());

const keep = (page: Page) => page.getByRole("button", { name: /그대로 두기$/ });
const subId = async (t: number, sub: string): Promise<number> => ((await call("syllabusList", { term_id: t })).subjects as J[]).find((s) => s.name === sub)!.id;
/** 다른 분이 목표를 고침 */
const theirs = async (t: number, sub: string, value: string): Promise<J> => call("syllabusSave", { term_id: t, subject_id: await subId(t, sub), field: "goal", value, from: await goalOf(t, sub) });
const kid = (n: string): string => Object.keys(S.name).find((k) => S.name[k] === n)!;
const sendOf = async (t: number, n: string): Promise<J> => ((await call("syllabusList", { term_id: t })).sends as J[]).find((x) => x.student_id === kid(n)) ?? {};
const caught = async (page: Page) => { await page.addInitScript(() => { const w = window as unknown as { print: () => void; __p: string[] }; w.__p = []; w.print = () => { w.__p.push(...[...document.querySelectorAll<HTMLElement>("#paper-print .paper")].map((x) => x.textContent ?? "")); }; }); return () => page.evaluate(() => (window as unknown as { __p: string[] }).__p.join("\n")); };

test("1. 수업 계획서: 열어 둔 사이 다른 분이 고친 목표를 모르고 고치면, 묻지 않고 덮지 않는다", async ({ page }) => {
  await open(page, plan(S.t2)); await idle(page); const was = await goalOf(S.t2, "물리");
  await theirs(S.t2, "대수", "다른 분 목표 하나"); await goal(page, "대수").fill("내 목표 하나"); await goal(page, "대수").blur();
  await expect(keep(page)).toBeVisible(); expect(await goalOf(S.t2, "대수")).toBe("다른 분 목표 하나");
  await keep(page).click(); await expect(goal(page, "대수")).toHaveValue("다른 분 목표 하나"); expect(await goalOf(S.t2, "물리"), "옆 과목은 그대로").toBe(was);
});

test("2. 수업 계획서: 2차의 저장 답이 늦은 채 1차에서 목표를 치는 사이 다른 분이 그 목표를 고치고 화면이 새로 받아도, 묻지 않고 덮지 않는다", async ({ page }) => {
  await open(page, plan(S.t2)); await idle(page);
  const h = await hold(page, "syllabusSave"); await goal(page, "물리").fill("2차에서 고친 물리"); await goal(page, "물리").blur(); await held(h);
  await hash(page, plan(S.t1)); await expect(goal(page, "대수")).toHaveValue(/^1차/); await goal(page, "대수").focus(); await page.keyboard.press("End"); await page.keyboard.type(" 내 글");
  await theirs(S.t1, "대수", "다른 분 목표 둘"); const got = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "syllabusList"); h.go(); await got; await page.waitForTimeout(500);
  await page.keyboard.type(" 이어"); await goal(page, "대수").blur(); await page.waitForTimeout(1500);
  expect(await goalOf(S.t1, "대수"), "다른 분의 글이 말없이 덮이지 않음").toBe("다른 분 목표 둘"); await expect(keep(page)).toBeVisible();
});

test("3. 수업 계획서: 열어 둔 사이 다른 분이 지운 과목의 글을 쓰면, 저장되지 않은 것을 알리고 쓴 글이 남으며 옆 과목은 그대로다", async ({ page }) => {
  await call("classSetup", { kind: "subject", course_id: S.course, name: "지울과목", category: "과학" }); await open(page, plan(S.t2)); await idle(page);
  const id = await subId(S.t2, "지울과목"), was = [await goalOf(S.t2, "대수"), await goalOf(S.t2, "물리")]; await call("classSetup", { kind: "subject", course_id: S.course, id, remove: true });
  await goal(page, "지울과목").fill("지워진 과목의 글"); await goal(page, "지울과목").blur(); await expect(page.locator("#toasts .toast").first()).toBeVisible();
  await expect(page.getByText("저장 안 됨").first()).toBeVisible(); await expect(goal(page, "지울과목")).toHaveValue("지워진 과목의 글"); expect([await goalOf(S.t2, "대수"), await goalOf(S.t2, "물리")]).toEqual(was);
});

test("4. 발송 기록: 열어 둔 사이 다른 분이 적은 보낸 날 · 메모를 모르고 적으면, 묻지 않고 덮지 않는다", async ({ page }) => {
  await open(page, letter(S.t2, "sends", S.c1)); await idle(page);
  const put = (field: string, value: string) => call("sendSave", { term_id: S.t2, student_id: kid("가상하나"), kind: "letter", k: 0, field, value, from: "" });
  await put("sent_on", "2026-03-20"); await put("note", "다른 분 메모");
  await sentCell(page, "가상하나").fill("2026-03-25"); await sentCell(page, "가상하나").blur(); await expect(keep(page)).toBeVisible(); await keep(page).click();
  const memo = page.getByLabel("가상하나 메모", { exact: true }); await memo.fill("내 메모"); await memo.blur(); await expect(keep(page)).toBeVisible(); await keep(page).click();
  expect(await sendOf(S.t2, "가상하나")).toMatchObject({ sent_on: "2026-03-20", note: "다른 분 메모" }); expect((await sendOf(S.t2, "가상두리")).sent_on ?? null).toBeNull();
});

test("5. 발송 기록: 2차의 저장 답이 늦은 채 1차에서 메모를 치는 사이 다른 분이 그 메모를 적고 화면이 새로 받아도, 묻지 않고 덮지 않는다", async ({ page }) => {
  await open(page, letter(S.t2, "sends", S.c1)); await idle(page); const memo = (n: string) => page.getByLabel(`${n} 메모`, { exact: true });
  const h = await hold(page, "sendSave"); await memo("가상두리").fill("2차 메모"); await memo("가상두리").blur(); await held(h);
  await hash(page, letter(S.t1, "sends", S.c1)); await expect(memo("가상하나")).toHaveValue(""); await memo("가상하나").focus(); await page.keyboard.type("내 글");
  await call("sendSave", { term_id: S.t1, student_id: kid("가상하나"), kind: "letter", k: 0, field: "note", value: "다른 분 글", from: "" });
  const got = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "syllabusList"); h.go(); await got; await page.waitForTimeout(500);
  await page.keyboard.type(" 이어"); await memo("가상하나").blur(); await page.waitForTimeout(1500);
  expect((await sendOf(S.t1, "가상하나")).note, "다른 분의 글이 말없이 덮이지 않음").toBe("다른 분 글"); await expect(keep(page)).toBeVisible();
});

test("6. 안내장: 열어 둔 사이 다른 분이 고친 '안내장에 나갈 한 줄'이 [인쇄]한 종이에 나오거나, 바뀐 것을 알린다", async ({ page }) => {
  const printed = await caught(page); await open(page, letter(S.t2, "letter")); await idle(page);
  await call("syllabusSave", { term_id: S.t2, subject_id: await subId(S.t2, "대수"), field: "summary", value: "새로 고친 한 줄", from: "" });
  await page.getByRole("button", { name: "인쇄", exact: true }).click(); await page.getByRole("button", { name: "그대로 인쇄" }).click({ timeout: 5000 }).catch(() => {});
  await expect.poll(printed).toContain("안내"); expect(await printed()).toContain("새로 고친 한 줄");
});

test("7. 안내장: 열어 둔 사이 다른 분이 반을 옮긴 학생의 안내장을 [인쇄]하면, 옮긴 반이 나오거나 바뀐 것을 알린다", async ({ page }) => {
  const printed = await caught(page); await open(page, letter(S.t2, "letter")); await idle(page);
  await page.getByLabel("받는 분", { exact: true }).selectOption({ label: "가상두리" });
  const r = ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === kid("가상두리"))!; await call("rosterSave", { course_id: S.course, student_id: kid("가상두리"), ver: r.ver, class_id: S.c2 });
  await page.getByRole("button", { name: "인쇄", exact: true }).click(); await page.getByRole("button", { name: "그대로 인쇄" }).click({ timeout: 5000 }).catch(() => {});
  await expect.poll(printed).toContain("가상두리"); expect(await printed()).toContain("가상난초에 배정");
});

const press = async (page: Page, name = "인쇄") => { await page.getByRole("button", { name, exact: true }).click(); };
const setLine = async (value: string) => { const s = ((await call("syllabusList", { term_id: S.t2 })).subjects as J[]).find((x) => x.name === "대수")!; await call("syllabusSave", { term_id: S.t2, subject_id: s.id, field: "summary", value, from: s.summary }); };

test("8. 안내장: 새 내용을 받지 못하면 앞 내용으로 인쇄하지 않고 알린다. 다시 누르면 나온다", async ({ page }) => {
  const printed = await caught(page); await open(page, letter(S.t2, "letter")); await idle(page); let bad = true;
  await page.route(API, (r) => (bad && (r.request().postDataJSON() as J | null)?.action === "rosterList" ? r.abort() : r.fallback()));
  await press(page); await expect(page.locator("#toasts")).toContainText("새 내용을 받지 못해 안내장을 인쇄하지 않았습니다."); await page.waitForTimeout(800);
  await expect(page.getByRole("button", { name: "그대로 인쇄" })).toHaveCount(0); expect(await printed()).toBe("");
  bad = false; await press(page); await page.getByRole("button", { name: "그대로 인쇄" }).click(); await expect.poll(printed).toContain("안내");
});

test("9. 안내장: [종이로 보기]를 연 사이 다른 분이 고치고 창 안에서 [인쇄]하면, 나가는 종이도 보이는 종이도 고친 글이다", async ({ page }) => {
  const printed = await caught(page); await setLine("보기 전 한 줄"); await open(page, letter(S.t2, "letter")); await idle(page); await press(page, "종이로 보기");
  const v = page.getByRole("dialog", { name: "학부모 안내장" }); await expect(v.locator(".paper").first()).toContainText("보기 전 한 줄");
  await setLine("보는 사이 한 줄"); await v.getByRole("button", { name: "인쇄", exact: true }).click(); await expect(page.locator("#toasts")).toContainText("그사이 바뀐 내용을 받아 인쇄합니다.");
  await page.getByRole("button", { name: "그대로 인쇄" }).click(); await expect.poll(printed).toContain("보는 사이 한 줄"); await expect(v.locator(".paper").first()).toContainText("보는 사이 한 줄");
});

test("10. 안내장: 한 줄을 고치고 저장 답이 오기 전에 옮겨 와 [인쇄]하면, 저장이 끝난 뒤의 글이 나온다", async ({ page }) => {
  const printed = await caught(page); await setLine("앞 한 줄"); await open(page, plan(S.t2)); await idle(page); const h = await hold(page, "syllabusSave");
  const line = page.locator('section[aria-label="대수 수업 계획서"]').getByLabel("학부모 안내장에 나갈 한 줄", { exact: true }); await line.fill("방금 고친 한 줄"); await line.blur(); await held(h);
  await hash(page, letter(S.t2, "letter")); await press(page); await expect(page.locator("#toasts")).toContainText("방금 고친 것을 저장한 뒤 인쇄합니다."); await page.waitForTimeout(400); expect(await printed()).toBe("");
  h.go(); await page.getByRole("button", { name: "그대로 인쇄" }).click(); await expect.poll(printed).toContain("방금 고친 한 줄");
});

test("11. 안내장: 저장하지 못한 한 줄이 남아 있으면 인쇄하기 전에 묻고, [취소]하면 나가지 않는다", async ({ page }) => {
  const printed = await caught(page); await setLine("남은 앞 줄"); await open(page, plan(S.t2)); await idle(page);
  await page.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "syllabusSave" ? r.abort() : r.fallback()));
  const line = page.locator('section[aria-label="대수 수업 계획서"]').getByLabel("학부모 안내장에 나갈 한 줄", { exact: true }); await line.fill("못 보낸 한 줄"); await line.blur(); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await hash(page, letter(S.t2, "letter")); await press(page); const box = page.getByRole("dialog", { name: "저장하지 못한 칸" }); await expect(box).toContainText("저장하지 못한 칸 1개가 있습니다");
  await box.getByRole("button", { name: "취소" }).click(); await page.waitForTimeout(500); expect(await printed()).toBe("");
});

test("12. 안내장: 저장하지 못한 반 고르기가 남아 있으면 [인쇄] · [PDF로 저장] · [종이로 보기] · 모든 학생 인쇄가 모두 먼저 묻고, [취소]하면 나가지 않는다", async ({ page }) => {
  const printed = await caught(page), id = (await call("studentSave", { name: "가상네찌", school_name: "가상중" })).id; await call("rosterAdd", { course_id: S.course, student_ids: [id] });
  await open(page, `/${WS}/class/${S.t2}/roster`); await idle(page); await page.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "rosterSave" ? r.abort() : r.fallback()));
  await page.getByLabel("가상네찌 반", { exact: true }).selectOption({ label: "가상매화" }); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await hash(page, letter(S.t2, "letter")); await page.getByLabel("받는 분", { exact: true }).selectOption({ label: "가상네찌" }); const box = page.getByRole("dialog", { name: "저장하지 못한 칸" });
  for (const b of ["인쇄", "PDF로 저장", "종이로 보기", /^모든 학생 인쇄/]) { await page.getByRole("button", { name: b, exact: true }).click(); await expect(box, String(b)).toContainText("저장하지 못한 칸 1개가 있습니다"); await box.getByRole("button", { name: "취소" }).click(); await page.waitForTimeout(400); }
  expect(await printed()).toBe(""); await expect(page.getByRole("dialog", { name: "학부모 안내장" })).toHaveCount(0);
});

test("13. 안내장: 시간표 칸을 고치고 저장 답이 오기 전에 옮겨 와 [인쇄]하면, 저장이 끝난 뒤의 시간표와 과목이 나온다", async ({ page }) => {
  const printed = await caught(page); await call("slotSave", { term_id: S.t2, weekday: 6, start_t: "09:30", end_t: "11:30", cells: [] });
  await open(page, `/${WS}/class/${S.t2}/summary`); await idle(page); await page.getByRole("button", { name: "토 09:30 가상매화 칸 고치기" }).click(); const h = await hold(page, "slotCellSave");
  const d = page.locator("dialog[open]").last(); await d.getByLabel("과목").selectOption({ label: "대수" }); await d.getByRole("button", { name: "저장" }).click(); await held(h);
  await hash(page, letter(S.t2, "letter", S.c1)); await page.getByRole("button", { name: "옮기기", exact: true }).click(); await press(page); await expect(page.locator("#toasts")).toContainText("방금 고친 것을 저장한 뒤 인쇄합니다."); await page.waitForTimeout(400); expect(await printed()).toBe("");
  h.go(); await page.getByRole("button", { name: "그대로 인쇄" }).click(); await expect.poll(printed).toContain("09:30"); expect(await printed()).toContain("대수");
});
