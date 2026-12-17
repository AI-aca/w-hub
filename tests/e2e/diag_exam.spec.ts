// 온라인 진단 › 고정 PC 응시 화면 시험(8-B, 주소 ?diag=1 — 로그인 없음). 자료는 모두 지어낸 가상 자료.
// 차례: 입장(이름 틀림 → 남은 횟수 안내) → 본인 확인 → 시험(객관형 · 정답 둘 · 주관형 · 서술형, 문항 옮기기) → 제출 확인 → 잠금 화면(점수 없음)
//       → [다음 응시자](입장 칸 비움 · 세션 비움) → 같은 코드 다시 넣기(막힘) · 시간 제한 없는 시험지(자동 제출 안 됨) · 두 너비 사진.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, shooter, widthsCheck } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_exam");
const S: J = {};
const enter = async (page: Page, code: string, name: string) => {
  await page.getByLabel("입장 코드", { exact: true }).fill(code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
};

test("준비: 계정 · 시험지 둘(40분 · 시간 제한 없음) · 입장 코드", async ({ request }) => {
  S.T = await diagAccounts(request, "dx");
  S.p = await diagPaper(request, S.T.owner, "가상 진단 응시 A", 40);
  S.free = await diagPaper(request, S.T.owner, "가상 진단 제한 없음", 0);
  S.c = await diagIssue(request, S.T.de, S.p.pid, "가상응시생");
});

test("입장: 이름이 틀리면 남은 횟수 · 맞으면 본인 확인 → 시험 → 제출 → 점수 없는 잠금 화면 → [다음 응시자]", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/?diag=1");
  await expect(page.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
  await widthsCheck(page, "응시 입장", "entry", shot);
  await enter(page, S.c.code, "가상다른이름");
  await expect(page.getByRole("alert")).toContainText("입장 코드나 이름이 맞지 않습니다. 4번 더 틀리면 입장이 막힙니다.");
  await enter(page, S.c.code.toLowerCase(), "가상 응시생");
  const who = page.getByRole("region", { name: "응시자 확인" });
  await expect(who).toContainText("가상응시생");
  await expect(who).toContainText("40분");
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  // 정답·배점·점수는 화면에 없음
  await expect(page.locator("body")).not.toContainText("가상 모범답안");
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await expect(page.getByText("맞는 것을 모두 고르세요.")).toBeVisible();
  await page.getByRole("checkbox", { name: /가상 다/ }).check();
  await page.getByRole("checkbox", { name: /가상 가/ }).check();
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await page.getByLabel("3번 답").fill("red car");
  await page.getByRole("button", { name: "4번", exact: true }).click();
  await page.getByLabel("4번 답").fill("가상 작문 답입니다.");
  await widthsCheck(page, "응시 화면", "paper", shot);
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  const box = page.getByRole("dialog", { name: "제출할까요?" });
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\d+\s*점/);
  await shot(page, "done_1360");
  // 서버에는 1단계 자동 채점(객관형 둘 · 주관형) 결과가 있고 서술형은 점수 빈 칸
  const g = (await apiCall(request, "diagGradeList", { paper_id: S.p.pid }, S.T.de, WS)).rows;
  expect(g.map((r: J) => [r.taker_name, r.pending])).toEqual([["가상응시생", 1]]);
  const one = await apiCall(request, "diagGradeGet", { attempt_id: g[0].id }, S.T.de, WS);
  expect(one.items.map((i: J) => [i.no, i.answer, i.score])).toEqual([["1", "2", 2], ["2", "1,3", 1], ["3", "red car", 3], ["4", "가상 작문 답입니다.", null]]); // 번호는 글자(문항 번호 칸)
  // [다음 응시자]: 입장 칸이 비고 세션이 사라짐
  await page.getByRole("button", { name: "다음 응시자" }).click();
  await expect(page.getByLabel("입장 코드", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => /diag/i.test(k)))).toEqual([]);
  // 제출한 코드로는 다시 들어오지 못함
  await enter(page, S.c.code, "가상응시생");
  await expect(page.getByRole("alert")).toContainText("이미");
});

test("시간 제한 없는 시험지: '시간 제한 없음' · 몇 초 지나도 자동 제출되지 않음", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.free.pid, "가상무제한");
  await prepare(page);
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상무제한");
  await expect(page.getByRole("region", { name: "응시자 확인" })).toContainText("제한 없음");
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator(".dx-bar")).toContainText("시간 제한 없음");
  await page.waitForTimeout(2500);
  await expect(page.getByRole("button", { name: "다음 응시자" })).toHaveCount(0);
  await expect(page.locator(".dx-bar")).toBeVisible();
  const st = (await apiCall(request, "diagSessions", { paper_id: S.free.pid }, S.T.de, WS)).rows;
  expect(st.map((r: J) => r.status)).toEqual(["active"]);
});
