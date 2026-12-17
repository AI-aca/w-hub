// 온라인 진단 › 시험지·문항 관리와 응시 화면의 글 모양(대조서 S-04·S-19 · B-24·B-28·B-29·B-36·B-37 · S-16~S-18 · B-05·B-06). 자료는 모두 지어낸 가상 자료.
// 차례: ① 서식(밑줄·굵게) — 문항 창 막대로 밑줄 → 목록·응시 화면에 그대로 · 붙여넣기 정리 · 기호 고르기 · DB 에 바로 넣은 위험한 글도 응시 화면에서 실행되지 않음
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { execFileSync } from "node:child_process";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_papers");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const url = (scr: string, p?: number) => `/#/${WS}/diag/${scr}${p ? `?p=${p}` : ""}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 위험한 글이 실행되면 남는 표시(창 띄우기 포함)를 지킨다 */
const watchXss = (page: Page) => { page.on("dialog", (d) => { S.alerted = d.message(); void d.dismiss(); }); };
const xssRan = (page: Page) => page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss ?? null);

test("준비: 계정 · 가상 시험지(문항 넷)", async ({ request }) => {
  S.T = await diagAccounts(request, "dp");
  S.p = await diagPaper(request, S.T.owner, "가상 서식 시험지", 30);
});

test("① 서식: 막대로 밑줄·굵게 → 목록에 그대로 · 붙여넣기는 굵게·밑줄만 남김 · 기호 넣기", async ({ page, request }) => {
  watchXss(page);
  await openAs(page, "owner@test.kr", url("questions", S.p.pid));
  await page.getByTestId("diag-questions").getByText("가상 듣기 질문").click();
  const q = dlg(page, "1번 문항 고치기");
  const title = q.getByTestId("diag-q-title");
  // 질문 끝 낱말 '질문'을 골라 밑줄, 그다음 '듣기'를 골라 굵게
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await q.getByRole("button", { name: "밑줄", exact: true }).first().click();
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await q.getByRole("button", { name: "굵게", exact: true }).first().click();
  await expect(title.locator("u")).toHaveText("질문");
  await expect(title.locator("b")).toContainText("듣기");
  // 기호: 질문 끝에 ※
  await title.click();
  await page.keyboard.press("End");
  await q.getByLabel("기호 넣기").first().click();
  await q.getByRole("button", { name: "기호 ※" }).first().click();
  await expect(title).toContainText("※");
  // 붙여넣기: 다른 곳에서 복사한 글(밑줄 글자 모양·그림·스크립트) → 밑줄만 남음
  const passage = q.getByTestId("diag-q-passage");
  await passage.click();
  await passage.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData("text/html", "<p style=\"color:red;font-size:30px\"><span style=\"text-decoration:underline\">가상 붙인 밑줄</span> 뒤 글<img src=x onerror=\"window.__xss=1\"><script>window.__xss=2</script></p><p><b>둘째 줄</b></p>");
    dt.setData("text/plain", "가상 붙인 밑줄 뒤 글\n둘째 줄");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(passage.locator("u")).toHaveText("가상 붙인 밑줄");
  await expect(passage.locator("b")).toHaveText("둘째 줄");
  await expect(passage.locator("img, script, [style]")).toHaveCount(0);
  await shot(page, "rich_edit_1440");
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  // 목록: 질문이 서식째 보임
  const row = page.getByTestId("diag-q-rich").first();
  await expect(row.locator("u")).toHaveText("질문");
  await expect(row.locator("b")).toContainText("듣기");
  // 서버에 저장된 글: 허용 태그만
  const one = (await apiCall(request, "bankQuestions", { paper_id: S.p.pid }, S.T.owner, WS)).questions.find((x: J) => x.id === S.p.q[0]);
  expect(one.title_html).toMatch(/<u>질문<\/u>/);
  expect(one.title_html).toContain("※");
  expect(one.passage_html).toBe("<u>가상 붙인 밑줄</u> 뒤 글<br><b>둘째 줄</b>");
  expect(await xssRan(page)).toBeNull();
  expect(S.alerted ?? null).toBeNull();
});

test("① 서식: 응시 화면에 밑줄·굵게가 그대로 · DB 에 바로 넣은 위험한 글은 실행되지 않고 허용 태그만 보임", async ({ page, request }) => {
  watchXss(page);
  // 둘째 문항은 옮겨 온 자료처럼 DB 에 바로(저장 거름을 지나지 않음)
  sql(`update bank.questions set title_html = '다음 중 <u onclick="window.__xss=3">밑줄 친</u> 낱말<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><svg onload="window.__xss=4"></svg>',
    choices = '["<b>가상 가</b>", "<a href=\\"javascript:window.__xss=5\\">가상 나</a>", "가상 다", "<i>가상 라</i>"]'::jsonb where id = ${S.p.q[1]}`);
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상서식생");
  await prepare(page);
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill("가상서식생");
  await page.getByRole("button", { name: "입장" }).click();
  await page.getByRole("button", { name: "시험 시작" }).click();
  const ask = page.locator(".dx-ask");
  await expect(ask.locator("u")).toHaveText("질문");
  await expect(ask.locator("b")).toContainText("듣기");
  await expect(page.locator(".dx-pass u")).toHaveText("가상 붙인 밑줄");
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await expect(ask).toContainText("다음 중 밑줄 친 낱말");
  await expect(ask.locator("u")).toHaveText("밑줄 친");
  await expect(page.locator(".dx-q img, .dx-q script, .dx-q svg, .dx-q a, .dx-q [onclick]")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /가상 가/ }).locator("xpath=..").locator("b")).toHaveText("가상 가");
  await page.getByRole("checkbox", { name: /가상 나/ }).check();
  await ask.locator("u").click();
  await shot(page, "rich_exam_1440");
  expect(await xssRan(page)).toBeNull();
  expect(S.alerted ?? null).toBeNull();
});
