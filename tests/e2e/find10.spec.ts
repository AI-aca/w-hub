// 찾기 시험 열째에서 고친 것: 관리 대상 '최근 기록' 칸은 새것부터 — 조치를 셋 넘게 남기면 가장 오래된 두 개만 보여 방금 쓴 글이 안 보이던 것. 자료는 모두 가상.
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
  await expect(page.locator(".main h1")).toHaveText("평가");
}
const shots = async (page: Page, n: string) => {
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${n} ${w} 옆으로 넘침`).toBe(true);
    await page.evaluate(() => Promise.race([Promise.allSettled(document.getAnimations().map((a) => a.finished)), new Promise((r) => setTimeout(r, 1000))]).then(() => undefined));
    await page.screenshot({ path: `test-results/shots/find10_${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};
const row = (page: Page) => page.locator(`.main [data-kind="alert"][data-sid="${S.ids[0]}"]`);
const bodies = (page: Page) => row(page).locator(".lg-x");
const write = async (page: Page, text: string, date = "") => {
  await row(page).getByRole("button", { name: "기록 남기기" }).click();
  const d = page.getByRole("dialog", { name: /^조치 기록/ });
  if (date) { await d.getByLabel("날짜").fill(date); await d.getByLabel("날짜").blur(); }
  await d.getByLabel("내용").fill(text);
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
};

test("관리 대상 › 최근 기록: 셋 넘게 남겨도 방금 쓴 글이 맨 위 · 나머지는 [모두 보기 (n건 더)]로 펼치고 접음", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await expect(bodies(page)).toHaveText(["가상 조치 셋", "가상 조치 둘"]);
  const more = row(page).locator(".lg-more");
  await expect(more).toHaveText("모두 보기 (1건 더)");
  await write(page, "가상 조치 넷 방금 씀");
  await expect(bodies(page)).toHaveText(["가상 조치 넷 방금 씀", "가상 조치 셋"]);
  await expect(more).toHaveText("모두 보기 (2건 더)");
  await shots(page, "1_방금쓴글");
  await more.click();
  await expect(bodies(page)).toHaveText(["가상 조치 넷 방금 씀", "가상 조치 셋", "가상 조치 둘", "가상 조치 하나"]);
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await shots(page, "2_모두보기");
  await more.click();
  await expect(bodies(page)).toHaveCount(2);
  // 날짜를 앞당겨 적은 글은 차례로는 아래지만, 방금 쓴 것이면 펼쳐서 보인다(접어 둔 줄이어도)
  await write(page, "가상 조치 지난 날짜", day(1));
  await expect(bodies(page)).toHaveText(["가상 조치 넷 방금 씀", "가상 조치 셋", "가상 조치 둘", "가상 조치 하나", "가상 조치 지난 날짜"]);
  // 다시 들어오면 새것 둘만
  await page.reload();
  await expect(bodies(page)).toHaveText(["가상 조치 넷 방금 씀", "가상 조치 셋"]);
  await expect(more).toHaveText("모두 보기 (3건 더)");
});

test("관리 대상 › 최근 기록(390 카드): 새것부터 · [모두 보기]", async ({ page, request }) => {
  test.setTimeout(120_000);
  await S.save(request, day(0), "가상 조치 휴대폰 맨 끝");
  await open(page, 390);
  await expect(bodies(page).first()).toHaveText("가상 조치 휴대폰 맨 끝");
  await expect(bodies(page)).toHaveCount(2);
  const n = Number((await row(page).locator(".lg-more").innerText()).match(/\d+/)![0]);
  await row(page).locator(".lg-more").click();
  await expect(bodies(page)).toHaveCount(n + 2);
  await page.screenshot({ path: "test-results/shots/find10_3_휴대폰_390.png" });
});
