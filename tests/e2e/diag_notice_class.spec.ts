// 온라인 진단: 본인 확인 화면의 시험 안내 글(원본 14589 ~ 14594)과 학급이 빈 성적표의 인쇄 막음(원본 9587 ~ 9592). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, diagTake, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
const shot = shooter("diag_notice_class"), S: J = {};
const both = async (p: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${name}_${w}`); } };
const FALL = "화면이 이상하거나 창이 닫혀도 당황하지 말고 바로 선생님께 말하세요. 앞에 쓴 답은 저절로 저장되어 있습니다.";
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "dnc");
  S.p = await diagPaper(rq, S.T.owner, "가상 안내 시험지", 40);
  await diagAudio(rq, S.T.owner, S.p.pid, S.p.q[0]);
  S.free = await diagPaper(rq, S.T.owner, "가상 안내 제한 없음", 0);
  await apiCall(rq, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, WS);
  for (const n of ["가상학급빈", "가상학급고름"]) await diagTake(rq, S.T.de, S.p.pid, n, { [S.p.q[0]]: "2" });
  await rq.dispose();
});

async function enter(page: Page, code: string, name: string) {
  await page.getByLabel("입장 코드", { exact: true }).fill(code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
}
const who = (p: Page) => p.getByRole("region", { name: "응시자 확인" });
const rules = (p: Page) => who(p).getByRole("group", { name: "시험 안내" }).getByRole("listitem");

test("본인 확인: 시험 안내 여섯 가지 · 1280x800 에서도 [시험 시작]까지 한 화면 → 이어하기 코드면 이어 보는 말로 · 듣기도 시간 제한도 없는 시험지는 그 글이 빠짐", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상안내생");
  await prepare(page);
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상안내생");
  await expect(rules(page)).toHaveText([
    "[시험 시작]을 누르면 이 시험이 시작됩니다: 가상 안내 시험지 · 중2 · 가상안내생",
    "누르는 때부터 40분이 줄어들고, 시간이 끝나면 저절로 제출됩니다.",
    "듣기는 문제에 적힌 횟수만큼만 들을 수 있습니다. 멈추거나 빨리 감거나 되감을 수 없습니다.",
    "아래 [소리 확인]을 눌러 소리가 나는지 본 뒤 시작하세요.",
    "소리가 안 들리면 바로 선생님께 말하세요.",
    FALL,
  ]);
  await both(page, "1_시험안내");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(who(page).getByRole("button", { name: "시험 시작" }), "굴리지 않아도 보임").toBeInViewport({ ratio: 1 });
  const sound = async () => { await who(page).getByRole("button", { name: "소리 확인" }).click(); await who(page).getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 }); };
  await sound();
  await who(page).getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();

  // 창이 닫힘 → 선생님이 준 이어하기 코드
  await page.evaluate(() => sessionStorage.clear());
  const r = await apiCall(request, "diagSessionResume", { id: c.id }, S.T.de, WS);
  await page.goto("about:blank");
  await page.goto("/?diag=1");
  await enter(page, r.code, "가상안내생");
  await expect(rules(page)).toHaveCount(6);
  await expect(rules(page).nth(0)).toHaveText("[시험 이어 하기]를 누르면 이 시험이 이어집니다: 가상 안내 시험지 · 중2 · 가상안내생");
  await expect(rules(page).nth(1)).toHaveText("남은 시간은 처음 시작한 때부터 이어서 줄어들고, 시간이 끝나면 저절로 제출됩니다.");
  await both(page, "2_시험안내_이어하기");

  const f = await diagIssue(request, S.T.de, S.free.pid, "가상안내둘");
  await page.goto("about:blank");
  await page.goto("/?diag=1");
  await enter(page, f.code, "가상안내둘");
  await expect(rules(page)).toHaveText(["[시험 시작]을 누르면 이 시험이 시작됩니다: 가상 안내 제한 없음 · 중2 · 가상안내둘", "시간 제한이 없습니다. 다 풀면 [제출]을 누르세요.", FALL]);
});

test("성적표: 학급이 비었으면 [인쇄] · [PDF로 저장]이 막히고 학급 칸으로 → 고르기만 하면 저장하라고 → 저장하면 '배정 반'이 든 종이로 인쇄", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "dnc-de@test.kr", `/#/${WS}/diag/report?p=${S.p.pid}`);
  await page.evaluate(() => { const w = window as unknown as { __n: number }; w.__n = 0; window.print = () => { w.__n++; }; });
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상학급빈" }).getByRole("button", { name: "보기" }).click();
  const v = page.getByRole("dialog", { name: "진단 성적표" }), cls = v.getByTestId("diag-report-class"), paper = page.locator("#paper-print .paper");
  await expect(v.locator(".pv-pages")).toContainText("가상학급빈");
  await expect(v.getByTestId("diag-report-below")).toContainText("지금 등록: 없음");
  await cls.selectOption("");
  for (const name of ["인쇄", "PDF로 저장"]) {
    await v.getByRole("button", { name: "가로", exact: true }).focus();
    await v.getByRole("button", { name, exact: true }).click();
    await expect(page.getByText(/^학급이 (비어 있어|아직 저장되지 않아) 인쇄할 수 없습니다\./).first()).toBeVisible();
    await expect(cls, `${name}: 학급 칸으로`).toBeFocused();
    await expect(cls).toBeInViewport();
    await expect(paper).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "인쇄", exact: true }), "코멘트를 묻기 전에 막음").toHaveCount(0);
  }
  await both(page, "3_학급이_빈_성적표_인쇄");
  await page.setViewportSize({ width: 1707, height: 897 });
  await cls.selectOption("가상B반");
  const other = page.getByRole("dialog", { name: "학급 고르기" }); // 추천 학급과 다르면 묻는다
  await expect(v.locator(".pv-pages")).toContainText("가상학급빈");
  if (await other.count()) await other.getByRole("button", { name: "고르기" }).click();
  await expect(cls).toHaveValue("가상B반");
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.getByText("학급이 아직 저장되지 않아 인쇄할 수 없습니다. ‘가상B반’ 옆 [학급 저장]을 누른 뒤 인쇄하세요.").first()).toBeVisible();
  await expect(paper).toHaveCount(0);
  await v.getByTestId("diag-report-class-save").click();
  await expect(v.getByTestId("diag-report-class-name").first()).toContainText("가상B반");
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await page.getByRole("dialog", { name: "인쇄", exact: true }).getByRole("button", { name: "인쇄", exact: true }).click(); // 학습 TIP 없이
  await expect(paper.first()).toContainText("가상B반");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __n: number }).__n)).toBe(1);
});
