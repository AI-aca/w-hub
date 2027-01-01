// 온라인 진단의 긴 글: 한도를 넘긴 글을 칸이 말없이 자르지 않는다(긴 글 칸 훑기 둘째 — 틀98 이름 칸들 · 틀99 응시 화면의 답).
//   선생님: 응시자 이름 · 점수 직접 넣기 이름 · 응시 기록 이름 · 시험지 이름 · 대상 학년 · 문항 창(세부영역 · 정답 · 모범답안) · 학급 이름 · 새 학년 이름 · 성적표 코멘트 — 넘치면 다 남고 알림, 저장은 서버가 거절, 줄이면 저장.
//   응시: 답은 10,000자까지(서버와 같음). 넘기면 글은 남고 [제출] · [그만두기]는 막힘(새로 고쳐도 글이 남음), 줄이면 제출.
//         시간이 끝난 자동 제출은 앞 10,000자까지 내고, 끝 화면이 문항마다 알리고 쓴 글 전체를 내려받게 한다. 선생님 채점 창에는 '한도까지 찬 답' 표시.
//   글은 사람이 붙여넣는 길(insertText)로. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 diag_long/.
import { readFileSync } from "node:fs";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, hop, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, MAX = 10_000;
const db = testDb(), shot = shooter("diag_long");
test.afterAll(() => db.end());
const long = (n: number) => `${"가상긴글".repeat(n / 4 + 1).slice(0, n - 2)}끝!`;
const url = (scr: string) => `/#/${WS}/diag/${scr}?p=${S.p.pid}`;
const openAs = (page: Page, path: string) => open(page, OWNER, path, 45_000);
/** 그 주소를 새로 연다. 쓰던 글이 있는 창이 열려 있으면 화면이 주소를 되돌리므로(dialog.ts history.go) 주소만 바꾸고 바로 새로 고치면 둘이 부딪혀 새로 고침이 끝나지 않는다(CI 흔들림 180초) */
const fresh = async (page: Page, u: string) => { await page.goto("about:blank"); await page.goto(u); };
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
async function put(p: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete"); await p.keyboard.insertText(v);
}
/** 넘치게 붙여넣기 → 다 남고 몇 자까지인지 */
async function over(p: Page, c: Locator, max: number, name: string): Promise<void> {
  await put(p, c, long(max + 5));
  await shot(p, name);
  expect.soft((await c.inputValue()).length, `${name}: 붙여넣은 글이 다 남음`).toBe(max + 5);
  await expect.soft(p.locator("#toasts, dialog[open] .dlg-err").filter({ hasText: `${max.toLocaleString()}자까지입니다(지금 ${(max + 5).toLocaleString()}자)` }).first(), `${name}: 알림`).toBeVisible({ timeout: 6_000 });
}
const count = async (q: Promise<J[]>) => Number((await q)[0].n);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  const rq = await rqNew.newContext();
  S.T = await diagAccounts(rq, "dl");
  S.p = await diagPaper(rq, S.T.owner, "가상 긴글 진단", 40);
  await apiCall(rq, "diagClassesSave", { grade: "중3", stamp: "0", rows: [{ name: "가상갑반", is_below: false }] }, S.T.owner, WS);
  S.att = await diagTake(rq, S.T.de, S.p.pid, "가상긴글응시", { [S.p.q[0]]: "2" });
  for (const k of ["hand", "time"]) S[k] = await diagIssue(rq, S.T.de, S.p.pid, `가상${k === "hand" ? "직접" : "시간"}제출`);
  await rq.dispose();
});

test("틀98 입장 코드 발급 · 점수 직접 넣기 · 응시 기록: 응시자 이름이 40자에서 잘리지 않음", async ({ page }) => {
  await openAs(page, url("sessions"));
  await page.getByTestId("diag-issue").click();
  const d = dlg(page, "입장 코드 발급"), name = d.getByTestId("diag-taker");
  await over(page, name, 40, "1_발급_이름");
  const made = () => count(db`select count(*) as n from assess.diag_sessions where taker_name like '가상긴글가상%'`);
  await d.getByRole("button", { name: "발급", exact: true }).click();
  await expect.soft(d.getByText(/40자까지/).first(), "서버도 거절").toBeVisible();
  expect.soft(await made(), "잘린 이름으로 코드가 나가지 않음").toBe(0);

  await fresh(page, url("manual"));
  await over(page, page.getByTestId("diag-man-name"), 40, "2_수동입력_이름");

  await fresh(page, url("attempts"));
  await page.locator("tr", { hasText: "가상긴글응시" }).getByRole("button", { name: /고치기/ }).click();
  await over(page, page.getByTestId("diag-att-name"), 40, "3_응시기록_이름");
});

test("틀98 시험지 · 문항 창 · 학급 · 성적표 코멘트: 넘친 글이 남고 알림, 줄이면 저장", async ({ page }) => {
  await openAs(page, url("papers"));
  await page.getByTestId("diag-paper-new").click();
  const np = dlg(page, "새 시험지"), nm = np.getByTestId("diag-paper-name"), papers = () => count(db`select count(*) as n from bank.papers where name like '가상긴글가상%'`);
  await over(page, nm, 80, "4_시험지_이름");
  await np.getByTestId("diag-paper-save").click();
  await expect.soft(np.getByText(/80자까지/).first(), "서버도 거절").toBeVisible();
  expect.soft(await papers(), "잘린 이름으로 시험지가 생기지 않음").toBe(0);
  if (await np.count()) {
    await put(page, nm, "가상 줄인 시험지");
    const gr = np.getByLabel("대상 학년");
    await over(page, gr, 20, "16_시험지_대상학년");
    if ((await gr.inputValue()).length > 20) { await np.getByTestId("diag-paper-save").click(); await expect(np.getByText(/20자까지/).first(), "서버도 거절").toBeVisible(); await expect(gr).toHaveValue(long(25)); }
    await put(page, gr, "중3");
    await np.getByTestId("diag-paper-save").click();
    await expect(np).toHaveCount(0);
    expect(await count(db`select count(*) as n from bank.papers where name = '가상 줄인 시험지'`)).toBe(1);
  }

  await fresh(page, url("questions"));
  await page.getByRole("button", { name: "4번 고치기", exact: true }).click();
  const q = dlg(page, "4번 문항 고치기");
  await over(page, q.getByTestId("diag-q-sub"), 60, "5_문항_세부영역");
  await over(page, q.getByTestId("diag-q-answer"), 2000, "6_문항_정답");
  await over(page, q.getByLabel("모범답안"), MAX, "7_문항_모범답안");

  await fresh(page, `/#/${WS}/diag/settings`);
  await over(page, page.getByLabel("1번째 학급 이름"), 40, "8_학급_이름");
  await page.reload();
  await over(page, page.getByLabel("새 학년 이름"), 20, "17_새학년_이름");

  await fresh(page, url("report"));
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상긴글응시" }).getByRole("button", { name: "보기" }).click();
  await over(page, dlg(page, "진단 성적표").getByTestId("diag-comment-overall"), MAX, "9_성적표_코멘트");
});

/** 응시 화면 들어가 4번(서술형) 칸까지 */
async function enter(page: Page, code: string, name: string): Promise<Locator> {
  await prepare(page);
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
  await page.getByRole("button", { name: "시험 시작" }).click();
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await page.getByRole("button", { name: "4번", exact: true }).click();
  return page.getByLabel("4번 답");
}
const answers = async (name: string): Promise<string[]> =>
  (await db`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id join assess.diag_sessions d on d.attempt_id = s.attempt_id where d.taker_name = ${name} and i.no in ('1', '3', '4') order by i.no`).map((r) => String(r.answer ?? ""));

test("틀99 응시: 10,000자까지 그대로 들어가고, 넘기면 글이 남은 채 제출 · 그만두기가 막힘 → 새로 고쳐도 그대로 → 줄이면 제출", async ({ page }) => {
  const box = await enter(page, S.hand.code, "가상직접제출"), n = page.getByTestId("dx-count"), bar = page.locator(".dx-bar");
  // 짧은 답 칸: 전에는 200자에서 말없이 잘렸다 — 한도는 서술형과 같은 10,000자(서버가 문항 종류를 가리지 않음)
  await hop(page, page.getByRole("button", { name: "3번", exact: true }));
  const short = page.getByLabel("3번 답");
  await put(page, short, long(230));
  await shot(page, "15_응시_짧은답_230자");
  expect.soft((await short.inputValue()).length, "짧은 답 230자가 다 들어감").toBe(230);
  await put(page, short, long(MAX + 5));
  await expect.soft(n, "짧은 답도 넘기면 바로 알림").toContainText("10,005자 — 10,000자까지입니다", { timeout: 5_000 });
  await put(page, short, long(230));
  await page.getByRole("button", { name: "4번", exact: true }).click();
  await put(page, box, long(MAX));
  await shot(page, "10_응시_만자");
  expect.soft((await box.inputValue()).length, "10,000자가 다 들어감").toBe(MAX);
  await expect.soft(box).toHaveAttribute("aria-invalid", "false", { timeout: 3_000 });
  await put(page, box, long(MAX + 50));
  await expect.soft(n, "넘긴 것을 바로 알림").toContainText("10,050자 — 10,000자까지입니다", { timeout: 5_000 });
  await expect.soft(page.locator(".dx-save"), "다른 답은 저장되고 넘긴 문항을 알림").toContainText("4번 답은 10,000자까지입니다(지금 10,050자)", { timeout: 8_000 });
  await shot(page, "11_응시_넘김");
  expect.soft((await box.inputValue()).length, "넘긴 글이 다 남음").toBe(MAX + 50);
  await expect.poll(async () => (await answers("가상직접제출")).map((a) => a.length), "1번 · 3번 답도 서버에").toEqual([1, 230, MAX]);
  await bar.getByRole("button", { name: "제출" }).click();
  await page.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("dialog", { name: "제출할까요?" }).getByRole("alert")).toContainText("제출 안 됨 · 4번 답은 10,000자까지입니다(지금 10,050자)");
  await shot(page, "12_응시_제출막힘");
  await page.getByRole("button", { name: "돌아가기" }).click();
  await page.getByTestId("dx-quit").click(); await page.getByTestId("dx-quit-go").click();
  await expect(page.getByRole("dialog", { name: "시험을 그만둘까요?" }).getByRole("alert")).toContainText("4번 답은 10,000자까지입니다");
  await page.getByRole("button", { name: "돌아가기" }).click();
  await page.reload();
  await page.getByRole("button", { name: /^4번/ }).first().click();
  await expect(box, "새로 고쳐도 넘긴 글이 그대로").toHaveValue(long(MAX + 50));
  await put(page, box, long(MAX));
  await expect(n).toHaveText("10,000자");
  await bar.getByRole("button", { name: "제출" }).click();
  await page.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await expect(page.getByTestId("dx-cut")).toHaveCount(0);
  expect(await answers("가상직접제출")).toEqual(["2", long(230), long(MAX)]);
});

test("틀99 시간이 끝난 자동 제출: 앞 10,000자까지 내고 문항마다 알림 · 전체 글 내려받기 · 채점 창에 표시", async ({ page }) => {
  await page.clock.install();
  const box = await enter(page, S.time.code, "가상시간제출"), all = long(MAX + 50);
  await put(page, box, all);
  await expect(page.locator(".dx-save"), "자동 저장이 끝난 뒤 시계를 돌린다(가는 중이면 60초 넘은 요청으로 끊긴다)").toContainText("앞 10,000자까지만 저장되어 있습니다");
  await page.clock.fastForward("40:05");
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await shot(page, "13_응시_시간끝");
  await expect(page.getByTestId("dx-cut")).toContainText("4번 답은 10,000자를 넘어 앞 10,000자까지만 제출되었습니다.");
  const got = page.waitForEvent("download");
  await page.getByTestId("dx-cut-download").click();
  const file = readFileSync(await (await got).path(), "utf8");
  expect(file, "쓴 글 전체").toContain(all);
  expect(file).toContain("앞부분만 제출된 답이 있어");
  expect(await answers("가상시간제출")).toEqual(["2", "", all.slice(0, MAX)]);
  // 선생님 채점 창
  await page.clock.resume();
  await openAs(page, url("grading"));
  await page.getByTestId("diag-grading").locator("tr", { hasText: "가상시간제출" }).getByRole("button", { name: "채점하기" }).click();
  const mark = page.getByTestId("diag-ans-full");
  await expect(mark).toHaveCount(1);
  await expect(mark).toContainText("한도(10,000자)까지 찬 답");
  await mark.scrollIntoViewIfNeeded();
  await shot(page, "14_채점_표시");
});
