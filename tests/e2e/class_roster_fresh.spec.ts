// 실전특강 걷기에서 찾은 셋(01-01). 자료는 모두 지어낸 가상 자료.
//   1. 주간 기록 한 주를 본 뒤 반편성에서 그만둠 · 그만둔 날 고치기 · 반 옮기기 · 휴회를 하고 보던 주로 돌아오면 새로 고치지 않아도 바뀐 명단
//   2. 요일별 시간표: 시각을 비우고 [저장]하면 까닭을 알리고 넣지 않음   3. 달력 일정: 날짜나 제목을 비우고 [저장]하면 까닭을 알림
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 90_000 });
const OWNER = "owner@test.kr", WS = "weiz", snap = shooter("class_roster_fresh"), S: J = {};
/** 1707 · 1280 두 장 */
const shot = async (page: Page, n: string) => { for (const w of [1280, 1707]) { await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 }); await snap(page, `${n}_${w}`); } };
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
let call: (a: string, b?: J) => Promise<J>;

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, WS);
  const cen = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  await call("classSetup", { kind: "course", name: "가상 돌아오기" });
  const course = ((await call("classMeta")).courses as J[]).find((c) => c.name === "가상 돌아오기")!.id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상학기", starts_on: day(-60), ends_on: day(60) });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  for (const name of ["가상일반", "가상이반"]) await call("classSetup", { kind: "class", course_id: course, name });
  const m = await call("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.course_id === course && x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상학기"), sub: id("subjects", "대수"), a: id("classes", "가상일반"), b: id("classes", "가상이반"), kid: {} });
  for (const name of ["가상떠남", "가상바꿈", "가상쉼", "가상남음"]) {
    const sid = (await call("studentSave", { name, center_id: cen, school_name: "가상중" })).id;
    await call("rosterAdd", { course_id: course, student_ids: [sid] });
    await call("rosterSave", { course_id: course, student_id: sid, field: "class_id", value: S.a });
    S.kid[name] = sid;
  }
  await call("sessionSave", { term_id: S.term, on_date: day(-3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [S.a, S.b].map((k) => ({ class_id: k, subject_id: S.sub })) });
  S.ses = ((await call("classTerm", { term_id: S.term })).sessions as J[])[0].id;
});

const go = async (page: Page, to: string) => { await page.goto(url(to)); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); };
const kid = (page: Page, n: string) => page.locator("main tbody tr").filter({ hasText: n });
/** 보던 주: 새로 고치지 않고 주소로만 옮긴다(왼쪽 메뉴 · 링크를 누른 것과 같음) */
const week = async (page: Page) => { await go(page, `week/now/${S.a}/${S.sub}/s${S.ses}`); await expect(kid(page, "가상남음")).toHaveCount(1); };
const grid = async (page: Page) => { await go(page, `week/item/${S.a}/${S.sub}/att`); await expect(kid(page, "가상남음")).toHaveCount(1); };
const line = async (page: Page, n: string): Promise<Locator> => { await go(page, "roster"); return page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr").filter({ hasText: n }); };
const top = (page: Page) => page.locator("dialog[open]").last();
const shut = (page: Page) => expect(page.locator("dialog[open]")).toHaveCount(0);

test("그만둠 → 보던 주와 한 항목씩 쓰기에서 바로 빠짐 · 그만둔 날을 뒤로 고침 → 바로 다시 나옴", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await grid(page); await expect(kid(page, "가상떠남")).toHaveCount(1);
  await week(page); await expect(kid(page, "가상떠남")).toHaveCount(1);
  await (await line(page, "가상떠남")).getByRole("button", { name: /그만둠$/ }).click();
  await top(page).getByLabel("그만둔 날").fill(day(-5));
  await top(page).getByRole("button", { name: "그만둠", exact: true }).click(); await shut(page);
  await week(page); await expect(kid(page, "가상떠남"), "그만둔 뒤의 수업").toHaveCount(0);
  await shot(page, "1_그만둔뒤_보던주");
  await grid(page); await expect(kid(page, "가상떠남"), "한 항목씩 쓰기").toHaveCount(0);
  await go(page, "roster");
  await page.getByLabel("그만둔 학생도 보기").check();
  await page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr").filter({ hasText: "가상떠남" }).getByRole("button", { name: /그만둔 날 고치기$/ }).click();
  await top(page).getByLabel("그만둔 날").fill(day(-1)); await top(page).getByRole("button", { name: "저장", exact: true }).click(); await shut(page);
  await week(page); await expect(kid(page, "가상떠남"), "그만두기 전 수업").toHaveCount(1);
  await shot(page, "1_날짜고친뒤_보던주");
});

test("반 옮기기 → 보던 주에서 바로 빠짐 · 휴회 → 보던 주에 바로 휴회", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await week(page); await expect(kid(page, "가상바꿈")).toHaveCount(1); await expect(kid(page, "가상쉼")).not.toContainText("휴회");
  await (await line(page, "가상바꿈")).getByRole("button", { name: /^반 옮기기·쉬기/ }).click();
  await top(page).getByLabel("옮길 반").selectOption({ label: "가상이반" }); await top(page).getByLabel("옮긴 날").fill(day(-5));
  await top(page).getByRole("radiogroup", { name: "까닭" }).getByLabel("하락").check();
  await top(page).getByRole("button", { name: "옮기기", exact: true }).click(); await shut(page);
  await week(page); await expect(kid(page, "가상바꿈")).toHaveCount(0);
  await (await line(page, "가상쉼")).getByRole("button", { name: /^반 옮기기·쉬기/ }).click();
  await top(page).getByRole("tab", { name: "휴회 · 복귀" }).click();
  await top(page).getByLabel("휴회 시작 날").fill(day(-5)); await top(page).getByRole("button", { name: "휴회 넣기", exact: true }).click();
  await expect(top(page).getByTestId("move-now-status")).toContainText("휴회 중");
  await top(page).locator(".df").getByRole("button", { name: "닫기" }).click(); await shut(page);
  await week(page); await expect(kid(page, "가상쉼")).toContainText("휴회");
  await shot(page, "1_휴회뒤_보던주");
  // 학생 한 명 화면에서 거두고 돌아와도 같음
  await page.goto(`/#/${WS}/students/${S.kid.가상쉼}/class`);
  await page.getByRole("button", { name: /반 옮기기·쉬기/ }).first().click();
  await top(page).getByRole("tab", { name: "휴회 · 복귀" }).click();
  await top(page).getByRole("button", { name: `${day(-5)} 휴회 거두기` }).click(); await top(page).getByRole("button", { name: "거두기" }).click();
  await expect(top(page)).toContainText("휴회한 적이 없습니다");
  await top(page).locator(".df").getByRole("button", { name: "닫기" }).click(); await shut(page);
  await week(page); await expect(kid(page, "가상쉼")).toHaveCount(1); await expect(kid(page, "가상쉼")).not.toContainText("휴회");
});

test("보던 주에서 친 것은 다른 화면에 다녀와도 그대로", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await week(page);
  const t = kid(page, "가상남음").getByLabel(/테스트/).first();
  await t.fill("88"); await t.press("Tab");
  await go(page, "roster"); await week(page); // 저장이 끝나기를 기다리지 않고 옮김
  await expect(kid(page, "가상남음").getByLabel(/테스트/).first()).toHaveValue("88");
  await page.reload();
  await expect(kid(page, "가상남음").getByLabel(/테스트/).first()).toHaveValue("88");
});

test("요일별 시간표: 시각을 비우면 까닭이 나오고 넣지 않음 → 채우면 까닭이 걷히고 한 줄 들어감", async ({ page }) => {
  await openAs(page, OWNER, url("summary"));
  await page.getByRole("button", { name: "+ 시간대 추가" }).click();
  const why = top(page).getByRole("alert").filter({ hasText: "시작 시각과 끝 시각을 모두 넣으세요." }), ok = top(page).getByRole("button", { name: "저장", exact: true });
  await expect(why).toHaveCount(0);
  await ok.click(); await expect(why).toBeVisible();
  await shot(page, "2_시각빈칸");
  await top(page).getByLabel("시작").fill("10:00"); await ok.click(); await expect(why, "하나만 비어도").toBeVisible();
  expect((await call("classTerm", { term_id: S.term })).slots).toEqual([]);
  await top(page).getByLabel("끝").fill("12:00"); await expect(why).toHaveCount(0);
  await ok.click(); await shut(page);
  expect(((await call("classTerm", { term_id: S.term })).slots as J[]).map((x) => [x.start_t, x.end_t])).toEqual([["10:00", "12:00"]]);
});

test("달력 일정: 날짜 · 제목을 비우면 까닭이 나오고 넣지 않음 → 채우면 들어감", async ({ page }) => {
  await openAs(page, OWNER, url(`calendar/${day(10).slice(0, 7)}`));
  await page.getByRole("button", { name: "+ 일정 추가" }).click();
  const why = top(page).getByRole("alert"), ok = top(page).getByRole("button", { name: "저장", exact: true });
  await top(page).getByLabel("일정 날짜").fill(""); await ok.click(); await expect(why).toHaveText("날짜를 넣으세요.");
  await top(page).getByLabel("일정 날짜").fill(day(10)); await expect(why).toHaveText("제목을 넣으세요.");
  await top(page).getByLabel("일정 제목").fill("   "); await ok.click(); await expect(why).toHaveText("제목을 넣으세요.");
  await shot(page, "3_제목빈칸");
  expect((await call("classTerm", { term_id: S.term })).events).toEqual([]);
  await top(page).getByLabel("일정 제목").fill("가상 설명회"); await expect(why).toHaveCount(0);
  await ok.click(); await shut(page);
  await expect(page.locator(`.cal-day[data-date="${day(10)}"] [data-kind=event]`)).toHaveText("가상 설명회");
});
