// 관리 대상 '최근 기록' 칸: 가장 최근 한 건과 [기록 n건 보기] 하나(원장님 12-28 — 한 칸에 누를 것 하나), 삭제는 창의 줄마다. 새것부터는 찾기 시험 열째에서 고친 것(방금 쓴 글이 안 보이던 것). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const day = (back: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(Date.now() - back * 864e5));

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.term = ((await call(request, owner, "classMeta", {}, S.wsA)).terms as J[]).find((t) => t.name === "가상 학기")!.id;
  S.al = ((await call(request, owner, "alertsTerm", { term_id: S.term }, S.wsA)).alerts as J[]).find((x) => x.student_id === S.ids[0]);
  S.save = (rq: APIRequestContext, on_date: string, body: string) => call(rq, owner, "followupSave", { term_id: S.term, student_id: S.ids[0], subject_id: S.al.subject_id, staff_id: null,
    on_date, kind: "보충수업", body, alert_key: S.al.id }, S.wsA);
  // 같은 날 셋: 넣은 차례로 하나 · 둘 · 셋
  for (const n of ["하나", "둘", "셋"]) await S.save(request, day(0), `가상 조치 ${n}`);
});
async function open(page: Page, w = 1707): Promise<void> {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/class/${S.term}/care/class/all?f=all`);
  await expect(page.locator(".main h1")).toHaveText("평가 기록 대시보드");
}
/** 창이 열리는 움직임이 끝날 때까지 */
const still = (page: Page) => page.evaluate(() => Promise.race([Promise.allSettled(document.getAnimations().map((a) => a.finished)), new Promise((r) => setTimeout(r, 1000))]).then(() => undefined));
const shots = async (page: Page, n: string) => {
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${n} ${w} 옆으로 넘침`).toBe(true);
    await still(page);
    await page.screenshot({ path: `test-results/shots/find10_${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};
const row = (page: Page) => page.locator(`.main [data-kind="alert"][data-sid="${S.ids[0]}"]`);
const bodies = (page: Page) => row(page).locator(".lg-x");
const write = async (page: Page, text: string, date = "") => {
  await row(page).getByRole("button", { name: "조치 기록 쓰기" }).click();
  const d = page.getByRole("dialog", { name: /^조치 기록/ });
  if (date) { await d.getByLabel("날짜").fill(date); await d.getByLabel("날짜").blur(); }
  await d.getByLabel("내용").fill(text);
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
};

const cell = (page: Page) => row(page).locator("td").nth(8); // 학생 · 학교 · 반 · 과목 · 종류 · 까닭 · 날짜 · 상태 · 최근 기록
const more = (page: Page) => row(page).locator(".lg-more");
const win = (page: Page) => page.getByRole("dialog", { name: /^조치 기록 보기/ });
const lines = (page: Page) => win(page).locator("tbody tr");
/** 창의 내용 칸(넓은 화면: 날짜 · 종류 · 과목 · 내용 · 쓴 사람 · 삭제) */
const texts = (page: Page) => win(page).locator("tbody tr td:nth-child(4)");
const ask2 = (page: Page) => page.getByRole("dialog", { name: "기록 삭제" }).locator(".lg-q");
const HEADS = ["날짜", "종류", "과목", "내용", "쓴 사람", "삭제"];

test("관리 대상 › 최근 기록: 칸에는 가장 최근 한 건과 누를 것 하나 · 창에 모두(새것부터) · 줄마다 삭제 하나 · 삭제하면 목록의 수와 최근 기록이 맞게 바뀜", async ({ page, request }) => {
  test.setTimeout(180_000);
  await open(page);
  await expect(bodies(page)).toHaveText(["가상 조치 셋"]);
  await expect(more(page)).toHaveText("기록 3건 보기");
  await write(page, "가상 조치 넷 방금 씀");
  await expect(bodies(page), "방금 쓴 글이 맨 위").toHaveText(["가상 조치 넷 방금 씀"]);
  await expect(more(page)).toHaveText("기록 4건 보기");
  await expect(cell(page).locator("button,a,input,select,summary"), "칸 안에 누를 것은 하나").toHaveCount(1);
  await expect(page.locator(".main table.fu tbody td").filter({ has: page.locator("button:nth-of-type(2)") }), "다른 칸도 단추가 둘이 아님").toHaveCount(0);
  await shots(page, "1_목록");

  await more(page).click();
  await expect(win(page).locator("thead th")).toHaveText(HEADS);
  await expect(texts(page)).toHaveText(["가상 조치 넷 방금 씀", "가상 조치 셋", "가상 조치 둘", "가상 조치 하나"]);
  for (let i = 0; i < 4; i++) {
    await expect(lines(page).nth(i).getByRole("button"), `${i + 1}째 줄 단추 하나`).toHaveCount(1);
    await expect(lines(page).nth(i).locator("td").last().getByRole("button")).toHaveText("삭제");
  }
  await shots(page, "2_창");

  // 삭제: 묻고, [취소]면 그대로. [삭제]면 창 · 목록에서 같이 빠짐(맨 위 것을 삭제 → 목록의 최근 기록이 그다음 것으로)
  const ask = page.getByRole("dialog", { name: "기록 삭제" });
  await lines(page).first().getByRole("button").click();
  await expect(ask).toBeVisible();
  await expect(ask, "어느 기록인지 내용도 보임").toContainText("“가상 조치 넷 방금 씀”");
  await shots(page, "3_삭제확인");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(lines(page)).toHaveCount(4);
  await lines(page).first().getByRole("button").click();
  await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(texts(page)).toHaveText(["가상 조치 셋", "가상 조치 둘", "가상 조치 하나"]);
  await win(page).getByRole("button", { name: "닫기" }).click();
  await expect(win(page)).toHaveCount(0);
  await expect(more(page)).toHaveText("기록 3건 보기");
  await expect(more(page), "커서는 연 단추로").toBeFocused();
  await expect(bodies(page)).toHaveText(["가상 조치 셋"]);
  await shots(page, "4_삭제뒤");
  await page.reload();
  await expect(more(page), "새로 고침 뒤 그대로").toHaveText("기록 3건 보기");
  await expect(bodies(page)).toHaveText(["가상 조치 셋"]);

  // 날짜를 앞당겨 적은 글은 창에서 날짜 차례 · 긴 글은 칸에서 두 줄까지만
  await S.save(request, day(1), "가상 조치 지난 날짜");
  await S.save(request, day(0), "가상 아주 긴 조치 글 ".repeat(20).trim());
  await page.reload();
  await expect(more(page)).toHaveText("기록 5건 보기");
  const h = await bodies(page).evaluate((e) => ({ h: e.clientHeight, all: e.scrollHeight, line: parseFloat(getComputedStyle(e).lineHeight) }));
  expect(h.h, "두 줄까지").toBeLessThanOrEqual(h.line * 2 + 1);
  expect(h.all, "잘린 글이 있음").toBeGreaterThan(h.h);
  expect(await cell(page).evaluate((e) => e.clientWidth), "긴 글이 다른 칸을 밀지 않음").toBeLessThanOrEqual(300);
  await shots(page, "5_긴글목록");
  await more(page).click();
  await expect(texts(page).last()).toHaveText("가상 조치 지난 날짜");
  await expect(texts(page).first(), "창에서는 다 보임").toHaveText("가상 아주 긴 조치 글 ".repeat(20).trim());
  await shots(page, "6_긴글창");
  await lines(page).first().getByRole("button").click();
  const q = await ask2(page).evaluate((e) => ({ cut: e.scrollWidth > e.clientWidth, h: e.clientHeight, line: e.previousElementSibling!.clientHeight })); // line = 바로 위 한 줄짜리 물음 글의 높이(창 안의 line-height 는 normal 이라 숫자가 아님)
  expect(q.cut, `긴 글은 줄임 ${JSON.stringify(q)}`).toBe(true);
  expect(q.h, "한 줄").toBeLessThan(q.line * 1.5);
  await shots(page, "7_긴글삭제확인");
});

test("관리 대상 › 최근 기록(390 카드): 가장 최근 한 건 · [기록 n건 보기]", async ({ page, request }) => {
  test.setTimeout(120_000);
  await S.save(request, day(0), "가상 조치 휴대폰 맨 끝");
  await open(page, 390);
  await expect(bodies(page)).toHaveText(["가상 조치 휴대폰 맨 끝"]);
  const n = Number((await more(page).innerText()).match(/\d+/)![0]);
  await page.screenshot({ path: "test-results/shots/find10_8_휴대폰목록_390.png" });
  await more(page).click();
  await expect(lines(page)).toHaveCount(n);
  await expect(lines(page).first()).toContainText("가상 조치 휴대폰 맨 끝");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "옆으로 넘침").toBe(true);
  await still(page);
  await page.screenshot({ path: "test-results/shots/find10_9_휴대폰창_390.png" });
});
