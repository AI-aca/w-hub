// 작업공간 B 의 학생 한 명 화면 걷기 — 다른 시험이 작업공간 A 로만 보던 일. 자료는 모두 가상.
//   27 두 사람이 같은 학생을 고칠 때(내 내용 · 다시 불러오기) · 29 바뀐 내역 옆 창(칸마다 앞 → 뒤, 거르기) · 43 지원·합격 탭의 학생 링크 복사(그 주소가 정말 그 학생 화면을 엶) ·
//   44 왼쪽 명단에서 다른 학생으로 · 명단 검색 · [← 목록] · 45 다른 메뉴 표의 이름 → 요약 옆 창 → 학생 화면
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial", timeout: 120_000 });
const WS = "yonsei", OWNER = "owner@test.kr", shot = shooter("students_b_walk"), S: J = {};
const AY = calYear + 2;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const ready = (on: boolean) => sql(`update core.workspace_areas set ready = ${on} where workspace_id = '${WS}' and area in ('admission', 'daily')`);
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  ready(true);
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, WS);
});
test.afterAll(() => ready(false));
const get = async (id: string) => (await call("studentGet", { id })).student as J;
const at = (page: Page, menu: string, id: string) => expect(page).toHaveURL(new RegExp(`#/${WS}/${menu}/${id}(\\?.*)?$`));

test("준비: 가상 학생 셋 · 둘은 입시 등록", async () => {
  const cen = (await call("me")).centers.find((c: J) => c.workspace_id === WS).id;
  for (const n of ["가상비갑", "가상비을", "가상비병"]) S[n] = (await call("studentSave", { name: n, center_id: cen, school_name: "가상비중", memo: "처음 메모" })).id;
  for (const n of ["가상비갑", "가상비을"]) await call("studentTrackSave", { student_id: S[n], school_year: AY });
});

test("27 두 사람이 같은 학생을 고침: 덮지 않고 고르게 함 · 내가 고친 칸만 내 것 · 다른 분 내용으로", async ({ page }) => {
  const id = S.가상비갑, other = async (memo: string) => call("studentSave", { ...await get(id), memo });
  await openAs(page, OWNER, `/#/${WS}/students/${id}`);
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" }), box = d.getByTestId("stu-conflict"), school = d.locator('input[name="school_name"]');
  const edit = async (v: string) => {
    await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
    await expect(d).toBeVisible();
    await school.fill(v);
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(box).toContainText("다른 분이 먼저 고쳤습니다");
  };
  await other("다른 분 메모");
  await edit("내가쓴중");
  await expect(box).toContainText("다른 분이 바꾼 칸 — 메모");
  await expect(box).toContainText("내가 고친 칸 — 학교: 내가쓴중");
  let s = await get(id);
  expect([s.school_name, s.memo], "고르기 전에는 덮지 않음").toEqual(["가상비중", "다른 분 메모"]);
  await shot(page, "27_고르기");
  await box.getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();
  await expect(d).toHaveCount(0);
  s = await get(id);
  expect([s.school_name, s.memo]).toEqual(["내가쓴중", "다른 분 메모"]);
  await other("다른 분 메모 2");
  await edit("버릴중");
  await box.getByRole("button", { name: "다른 분 내용으로 (내 것 버림)" }).click();
  await expect(box).toHaveCount(0);
  await expect(school).toHaveValue("내가쓴중");
  await expect(d.locator('textarea[name="memo"]')).toHaveValue("다른 분 메모 2");
  await d.getByRole("button", { name: "취소" }).click();
  s = await get(id);
  expect([s.school_name, s.memo]).toEqual(["내가쓴중", "다른 분 메모 2"]);
});

test("29 바뀐 내역: 칸마다 앞 → 뒤 · 거르기 · 닫으면 그 자리", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students/${S.가상비갑}`);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" }), rows = d.locator("tbody tr");
  await expect(rows.filter({ hasText: "가상비중 → 내가쓴중" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "처음 메모 → 다른 분 메모" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "버릴중" })).toHaveCount(0);
  const seg = d.getByRole("group", { name: "바뀐 내역 거르기" });
  console.log("[거르기]", JSON.stringify(await seg.getByRole("button").allInnerTexts()), "[줄]", JSON.stringify(await rows.allInnerTexts()));
  await shot(page, "29_바뀐내역");
  const all = await rows.count();
  await seg.getByRole("button", { name: "학생 정보" }).click();
  await expect(seg.getByRole("button", { name: "학생 정보" })).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(all); // 작업공간 B 는 실전특강이 없어 모두 학생 정보
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await at(page, "students", S.가상비갑);
});

test("43 지원·합격 탭 [학생 링크 복사]: 복사한 주소를 다른 창에서 열면 그 학생 화면", async ({ page, browser }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await openAs(page, OWNER, `/#/${WS}/apply/${S.가상비갑}`);
  await page.locator("[data-act=stu-link-copy]").first().click();
  await expect(page.locator("#toasts")).toContainText("학생 링크를 복사했습니다.");
  await shot(page, "43_링크복사");
  const url = (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1)!;
  const cx = await browser.newContext(), p2 = await cx.newPage(); // 로그인하지 않은 다른 창
  await prepare(p2);
  await p2.goto(url);
  await expect(p2.locator("body")).toContainText("가상비갑", { timeout: 20_000 });
  await expect(p2.locator("body")).not.toContainText("가상비을");
  await shot(p2, "43_학생이_연_화면");
  await cx.close();
  // 입시 등록이 없는 학생: 복사 단추가 없음
  await page.goto(`/#/${WS}/apply/${S.가상비병}`);
  await expect(page.getByRole("heading", { name: "가상비병" })).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(page.locator("[data-act=stu-link-copy]")).toHaveCount(0);
});

test("44 왼쪽 명단: 처음 연 목록 그대로 · 켜진 탭 그대로 다른 학생 · 명단 검색 · [← 목록]", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students?y=all`);
  await page.locator(".main table tbody tr", { hasText: "가상비갑" }).click();
  await at(page, "students", S.가상비갑);
  const items = page.locator(".side nav.s2 a.item"), back = page.locator(".side .s1 a.btn"), find = page.locator(".side input[data-find]");
  await expect(items).toHaveCount(3);
  await expect(back).toHaveText("← 학생 목록");
  await page.locator(".head .tabs a[data-tab=apply]").click();
  await at(page, "apply", S.가상비갑);
  await find.fill("비을");
  await expect(items).toHaveCount(1);
  await items.first().click();
  await at(page, "apply", S.가상비을); // 켜진 탭 그대로
  await expect(page.getByRole("heading", { name: "가상비을" })).toBeVisible();
  await find.fill("없는이름");
  await expect(page.locator(".side nav.s2")).toContainText("찾는 학생이 없습니다.");
  await shot(page, "44_명단검색_없음");
  await find.fill("");
  await expect(items).toHaveCount(3);
  await back.click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/students\\?.*y=all`));
  // 지원·합격 목록에서 열면 왼쪽 = 그 목록(입시 등록이 있는 둘)
  await page.goto(`/#/${WS}/apply?y=all`);
  await page.locator(".main table tbody tr", { hasText: "가상비을" }).locator("td").first().click();
  await at(page, "apply", S.가상비을);
  await expect(back).toHaveText("← 지원·합격 목록");
  await expect(items).toHaveCount(2);
  await expect(page.locator(".side nav.s2")).not.toContainText("가상비병");
  await shot(page, "44_입시목록에서");
  await back.click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/apply(\\?.*)?$`));
});

test("45 일일보고 표의 이름 → 요약 옆 창(주소 그대로) → 학생 화면 열기", async ({ page }) => {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  await call("dailyEntrySave", { day, values: { type: "new", course: "regular", student_name: "가상비갑", student_id: S.가상비갑, amount: 300000 } });
  await openAs(page, OWNER, `/#/${WS}/daily/day?d=${day}`);
  const url = page.url();
  await page.locator(".main a[data-sheet]").first().click();
  const sh = page.getByTestId("stu-sheet");
  await expect(sh).toBeVisible();
  expect(page.url()).toBe(url);
  await expect(page.getByRole("dialog")).toContainText("가상비갑");
  await expect(page.getByRole("dialog")).toContainText(/가상비중|내가쓴중/); // 44 가 학교를 고쳤으면 고친 것
  await shot(page, "45_요약옆창");
  await page.getByRole("dialog").getByRole("link", { name: "학생 화면 열기" }).click();
  await at(page, "students", S.가상비갑);
});
