// 작업공간 B 걷기 (가-2) 온라인 진단 — 앞 걷기(wsb_diag_walk)가 걷지 않은 곳만, 선생님 일 차례로(PC 1707).
//   응시 PC 에서 [그만두기] → 선생님 [이어하기 코드] → 새 코드로 들어와 앞 답 그대로 이어 풀고 제출 → 시간 넘김(1분 시험지) 자동 제출
//   → 채점 관리(AI 결과 · 손 고침 · 확정) → 통계 › 학생 통계(전체 · 학급별 · 학급별 평균 점수) 손 계산 대조 → 진단 열람 계정(무엇이 보이고 무엇이 막히는가).
//   준비(다른 메뉴의 일: 계정 · 등록 학급 · 시험지 · 문항 · AI 지시문)는 서버 기능으로만 한다. 자료는 모두 가상, AI 는 이 PC 안의 가짜 AI(tests/local/fake_ai.ts).
//
// 손 계산(시험지 문항 넷 · 만점 10 — diag_kit.diagPaper: 1 듣기 객관형 2 · 2 문법 객관형 1(정답 둘) · 3 독해 주관형 3(apple) · 4 작문 서술형 4(AI: 만점-1)):
//   갑(가상A반): 1 둘 · 2 가,다 · 3 apple · 4 작문 → 2+1+3+AI 3 = 9   (앞 둘은 그만두기 전에, 뒤 둘은 이어하기 코드로 들어와서)
//   을(가상A반): 1 하나 · 2 (빈 답) · 3 apple · 4 (빈 답) → 0+0+3+0 = 3
//   병(가상B반): 1 둘 · 2 나,라 · 3 apple · 4 작문(AI 3 → 선생님이 2 로 고침) → 2+0+3+2 = 7
//   학생 통계(영역은 원본 calcAvg — 평균을 소수 한 자리로 반올림, 점수는 총점의 평균):
//     전체 3명: 듣기 4/3=1.3 · 문법 1/3=0.3 · 독해 3 · 작문 5/3=1.7 · 어휘 문항 없음 → 점수 (9+3+7)/3 = 6.3
//     가상A반 2명: 듣기 1 · 문법 0.5 · 독해 3 · 작문 1.5 → 6 / 가상B반 1명: 듣기 2 · 문법 0 · 독해 3 · 작문 2 → 7
//     중2 학급별 평균 점수 막대: 가상B반 7 → 가상A반 6(큰 것부터) · 학생 수 비율: 가상A반 2명 · 가상B반 1명
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, examCall, WS } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_diag_walk2`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const ED = "w2-de@test.kr", VW = "w2-dv@test.kr";
const STU = { gap: "가상이어갑", eul: "가상이어을", byeong: "가상이어병", jeong: "가상시간정" };

// ---- 걸음 기록(누른 수 · 글자 칸) ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const tick = async (l: Locator) => { clicks++; await l.check(); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name, exact: true });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const toast = (page: Page) => page.locator("#toasts .toast").last();
const flat = async (l: Locator) => (await l.innerText()).replace(/\s+/g, " ").trim();
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0}.top .chip.wsname::after{font-size:12px;content:'작업공간 B'}.paper-org:not(:empty),.paper-f span:last-child:not(:empty){font-size:0!important}.paper-org:not(:empty)::after,.paper-f span:last-child:not(:empty)::after{font-size:11px;content:'작업공간 B'}" }); // 화면의 기관 이름은 사진에서 가림
async function shot(page: Page, name: string, full = false) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }
async function teacher(page: Page, email: string, name: string) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible({ timeout: 60_000 }); // 화면 묶기가 처음이면 느림
  await loginAs(page, email, name);
  await idle(page);
}
async function enter(ex: Page, code: string, name: string) {
  await ex.goto("/?diag=1");
  await type(ex.getByLabel("입장 코드", { exact: true }), code);
  await type(ex.getByLabel("이름", { exact: true }), name);
  await press(ex.getByRole("button", { name: "입장" }));
}
/** 시험지 고르기(왼쪽 위) — 이름으로 */
async function paperPick(page: Page, name: string) {
  const sel = page.getByTestId("diag-paper-pick");
  await expect(sel.locator("option", { hasText: name })).toHaveCount(1);
  const v = await sel.locator("option", { hasText: name }).getAttribute("value");
  if ((await sel.inputValue()) !== v) { clicks++; await sel.selectOption(v!); await idle(page); }
}

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  // 가짜 AI 를 부르게 시험 DB 에만 가짜 키 · 모델 이름(진짜 키 아님)
  sql("delete from core.settings where key in ('gemini_key', 'gemini_model'); insert into core.settings (key, value) values ('gemini_key', '\"test-key\"'::jsonb), ('gemini_model', '\"test-model\"'::jsonb)");
});

test("준비(다른 메뉴의 일): 계정(진단 편집 · 진단 열람) · 등록 학급 · 시험지 둘(20분 · 1분) · AI 지시문", async ({ request }) => {
  S.T = await diagAccounts(request, "w2");
  for (const [key, content] of [["grade", "<<GRADE>> 답 모양 score"], ["overall", "<<OVERALL>> 답 모양 comment"], ["section", "<<SECTION>> 답 모양 comments"]])
    await apiCall(request, "diagPromptSave", { key, content, base: 0 }, S.T.owner, WS);
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, WS);
  S.p = await diagPaper(request, S.T.owner, "가상 이어하기 진단", 20);
  S.p1 = await diagPaper(request, S.T.owner, "가상 1분 진단", 1);
});

test("(가-2) 그만두기 → 이어하기 코드 → 이어 풀고 제출 · 시간 넘김 자동 제출 · 채점 · 학생 통계 손 계산(진단 편집 계정, 1707)", async ({ page, browser, request }) => {
  test.setTimeout(900_000);
  page.on("response", async (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), (r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 200), (await r.text().catch(() => "")).slice(0, 200)); });
  await teacher(page, ED, "가상de");

  // 1. 응시 관리: 갑 · 을 입장 코드(화면) — 학년 → 학급
  await press(top(page, "온라인 진단"));
  await idle(page);
  await press(side(page, "응시 관리"));
  await idle(page);
  await paperPick(page, "가상 이어하기 진단");
  S.codes = {};
  for (const [nm, cls] of [[STU.gap, "가상A반"], [STU.eul, "가상A반"]]) {
    await press(page.getByTestId("diag-issue"));
    const d = dlg(page, "입장 코드 발급");
    await type(d.getByTestId("diag-taker"), nm);
    await expect(d.locator("select[data-testid=diag-issue-class]")).toBeVisible();
    clicks++; await d.getByTestId("diag-issue-class").selectOption(cls);
    await press(d.getByTestId("diag-issue-go"));
    const c = dlg(page, "입장 코드");
    (S.codes as J)[nm] = (await c.getByTestId("diag-code").innerText()).trim();
    await press(c.getByRole("button", { name: "확인" }));
  }
  await expect(page.getByTestId("diag-sessions")).toContainText(STU.eul);
  done("1. 응시 관리: 입장 코드 둘(이름 · 학급)", "-");

  // 2. 응시 PC: 갑이 1 · 2번을 풀고 [그만두기] → 입장 화면으로(답은 서버에 저장)
  const ctx = await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 } });
  const ex = await ctx.newPage();
  await prepare(ex);
  ex.on("response", async (r) => { if (r.status() >= 400) console.log("EXHTTP", r.status(), (r.request().postData() ?? "").replace(/"(token|session|code)":"[^"]+"/g, "").slice(0, 200), (await r.text().catch(() => "")).slice(0, 200)); });
  await enter(ex, (S.codes as J)[STU.gap], STU.gap);
  await press(ex.getByRole("region", { name: "응시자 확인" }).getByRole("button", { name: "시험 시작" }));
  await expect(ex.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await tick(ex.getByRole("radio", { name: /가상 둘/ }));
  await press(ex.getByRole("button", { name: "다음 ▶" }));
  await tick(ex.getByRole("checkbox", { name: /가상 가/ }));
  await tick(ex.getByRole("checkbox", { name: /가상 다/ }));
  await press(ex.getByTestId("dx-quit"));
  await expect(ex.getByRole("dialog", { name: "시험을 그만둘까요?" })).toBeVisible();
  await shot(ex, "01_응시_그만두기_확인");
  S.quitText = await flat(ex.getByRole("dialog", { name: "시험을 그만둘까요?" }));
  await press(ex.getByTestId("dx-quit-go"));
  await expect(ex.getByLabel("입장 코드", { exact: true })).toBeVisible();
  await expect(ex.getByLabel("입장 코드", { exact: true })).toHaveValue("");
  await shot(ex, "02_그만둔뒤_입장화면");
  // 앞 코드로는 다시 못 들어옴(1회용) — 선생님이 이어하기 코드를 줘야
  await enter(ex, (S.codes as J)[STU.gap], STU.gap);
  await expect(ex.getByRole("alert")).toBeVisible();
  S.reuseMsg = await flat(ex.getByRole("alert"));
  console.log("QUIT", S.quitText, "| REUSE", S.reuseMsg);
  done("2. 응시 PC: 갑 1 · 2번 풀고 [그만두기]", "-", `앞 코드로 다시 넣으면: ${S.reuseMsg}`);

  // 3. 선생님: 응시 관리에서 갑 [이어하기 코드] → 새 코드
  await press(page.getByRole("button", { name: "다시 불러오기" }).first());
  await idle(page);
  const row = page.getByTestId("diag-sessions").locator("tr", { hasText: STU.gap });
  await expect(row.getByRole("button", { name: `${STU.gap} 이어하기 코드` })).toBeVisible();
  await expect(row, "그만둔 응시는 응시 중이 아니라 그만둠").toContainText("그만둠 · 이어서 볼 수 있음");
  S.rowBefore = await flat(row);
  await shot(page, "03_응시관리_그만둔갑");
  await press(row.getByRole("button", { name: `${STU.gap} 이어하기 코드` }));
  await press(page.getByRole("dialog", { name: "이어하기 코드" }).getByRole("button", { name: "새 코드 받기" }));
  const rc = dlg(page, "이어하기 코드");
  await expect(rc.getByTestId("diag-code")).toBeVisible();
  S.code2 = (await rc.getByTestId("diag-code").innerText()).trim();
  await shot(page, "04_이어하기코드");
  await press(rc.getByRole("button", { name: "확인" }));
  console.log("ROW before resume", S.rowBefore);
  done("3. 선생님: 갑 [이어하기 코드] → 새 코드 받기", "-", `그만둔 뒤 줄: ${S.rowBefore}`);

  // 4. 응시 PC: 새 코드로 들어오면 1 · 2번 답 그대로 → 3 · 4번 → 제출
  await enter(ex, S.code2 as string, STU.gap);
  const who = ex.getByRole("region", { name: "응시자 확인" });
  await expect(who).toBeVisible();
  S.resumeWho = await flat(who);
  await shot(ex, "05_이어하기_본인확인");
  await expect(who, "이어하기 본인 확인 글: 무엇을 누르는지 한 줄").toContainText("이어 보는 시험입니다. 이름이 맞으면 [시험 이어 하기]를 누르세요");
  await press(who.getByRole("button", { name: "시험 이어 하기" }));
  await expect(ex.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await expect(ex.getByRole("radio", { name: /가상 둘/ })).toBeChecked();
  S.resumeTimer = await flat(ex.getByRole("timer", { name: "남은 시간" }));
  console.log("RESUME who", S.resumeWho, "| timer", S.resumeTimer);
  await shot(ex, "06_이어하기_앞답그대로");
  await press(ex.getByRole("button", { name: "다음 ▶" }));
  await expect(ex.getByRole("checkbox", { name: /가상 가/ })).toBeChecked();
  await expect(ex.getByRole("checkbox", { name: /가상 다/ })).toBeChecked();
  await press(ex.getByRole("button", { name: "다음 ▶" }));
  await type(ex.getByLabel("3번 답"), "apple");
  await press(ex.getByRole("button", { name: "4번", exact: true }));
  await type(ex.getByLabel("4번 답"), "I read a book on Saturday. I played soccer on Sunday.");
  await press(ex.locator(".dx-bar").getByRole("button", { name: "제출" }));
  await press(ex.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }));
  await expect(ex.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await press(ex.getByRole("button", { name: "다음 응시자" }));
  done("4. 응시 PC: 새 코드로 들어와 앞 답 그대로 → 3 · 4번 → 제출", "앞 답 남음");

  // 을: 1번 틀리게 · 3번만(2 · 4번 빈 답) → 제출. 병은 같은 시험지를 서버로 응시(걸음 밖)
  await enter(ex, (S.codes as J)[STU.eul], STU.eul);
  await ex.getByRole("region", { name: "응시자 확인" }).getByRole("button", { name: "시험 시작" }).click();
  await ex.getByRole("radio", { name: /가상 하나/ }).check();
  await ex.getByRole("button", { name: "3번", exact: true }).click();
  await ex.getByLabel("3번 답").fill("apple");
  await ex.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  await ex.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await ex.getByRole("button", { name: "다음 응시자" }).click();
  const q = S.p.q as number[];
  S.aB = await diagTake(request, S.T.de, S.p.pid, STU.byeong, { [q[0]]: "2", [q[1]]: "2,4", [q[2]]: "apple", [q[3]]: "I went to the park. It was fun." }, "가상B반");

  // 5. 시간 넘김: 1분 시험지 — 정이 1번만 풀고 기다리면 쓴 답으로 자동 제출
  const c1 = await diagIssue(request, S.T.de, S.p1.pid, STU.jeong, "가상B반");
  await enter(ex, c1.code, STU.jeong);
  await expect(ex.getByRole("region", { name: "응시자 확인" })).toContainText("1분");
  await press(ex.getByRole("region", { name: "응시자 확인" }).getByRole("button", { name: "시험 시작" }));
  await tick(ex.getByRole("radio", { name: /가상 둘/ }));
  await shot(ex, "07_1분시험_남은시간");
  await expect(ex.getByText("시험 시간이 끝나 지금까지 쓴 답으로 제출했습니다.")).toBeVisible({ timeout: 90_000 });
  await shot(ex, "08_시간넘김_자동제출");
  const gl1 = (await apiCall(request, "diagGradeList", { paper_id: S.p1.pid }, S.T.de, WS)).rows;
  const one = await apiCall(request, "diagGradeGet", { attempt_id: gl1[0].id }, S.T.de, WS);
  S.timeup = one.items.map((i: J) => [i.no, i.answer, i.score]);
  console.log("TIMEUP", JSON.stringify(S.timeup));
  expect(S.timeup[0], "쓴 답(1번 둘)은 들어가 2점").toEqual(["1", "2", 2]);
  await ctx.close();
  done("5. 시간 넘김(1분 시험지): 1번만 풀고 기다림 → 자동 제출", "-", "쓴 답 1번 2점");

  // 6. 채점 관리: AI 결과(작문) → 병 작문 2점으로 고침 → 셋 확정
  await press(side(page, "채점 관리"));
  await idle(page);
  await paperPick(page, "가상 이어하기 진단");
  const gl = page.getByTestId("diag-grading");
  await expect(gl).toContainText(STU.byeong);
  for (let k = 0; k < 20 && /AI 대기|채점 중|AI 중/.test(await gl.innerText()); k++) { await page.waitForTimeout(1000); await page.getByRole("button", { name: "다시 불러오기" }).click(); await idle(page); }
  console.log("GRADING", await flat(gl));
  for (const [nm, t] of [[STU.gap, "9 / 10"], [STU.eul, "3 / 10"], [STU.byeong, "8 / 10"]]) await expect(gl.locator("tr", { hasText: nm })).toContainText(t);
  await shot(page, "09_채점관리_AI뒤");
  for (const nm of [STU.gap, STU.eul, STU.byeong]) {
    await press(gl.locator("tr", { hasText: nm }).getByRole("button", { name: "채점하기" }));
    const d = dlg(page, "채점");
    await expect(d).toBeVisible();
    await idle(page);
    if (nm === STU.byeong) {
      await type(d.getByTestId("diag-score-4"), "2");
      await press(d.getByTestId("diag-grade-save"));
      await expect(toast(page)).toContainText("저장했습니다.");
    }
    await press(d.getByTestId("diag-grade-confirm"));
    await expect(toast(page)).toContainText("확정했습니다.");
    await expect(d.getByText("보내는 중…")).toHaveCount(0); // 앞 학생의 알림이 남아 위 줄을 바로 지날 수 있다 — 이번 저장이 끝난 뒤 닫는다(도는 중에 닫으면 '닫을까요?'를 묻는다)
    if (await d.isVisible()) await press(d.locator(".df").getByRole("button", { name: "닫기" }));
  }
  await page.reload(); await idle(page);
  for (const [nm, t] of [[STU.gap, "9 / 10"], [STU.eul, "3 / 10"], [STU.byeong, "7 / 10"]]) await expect(gl.locator("tr", { hasText: nm })).toContainText(new RegExp(`${t}.*확정`));
  await shot(page, "10_채점관리_확정");
  done("6. 채점: AI 결과 확인 → 병 작문 2점 → 셋 확정", "확정 · 점수 남음", "갑 9 · 을 3 · 병 7");

  // 7. 통계 › 학생 통계: 전체 · 학급별 · 학급별 평균 점수 — 손 계산과 대조
  await press(side(page, "통계"));
  await idle(page);
  await press(page.getByRole("tab", { name: "학생 통계" }));
  const all = page.getByTestId("diag-sstats-all"), cls = page.getByTestId("diag-sstats-class");
  await expect(all.locator("tbody tr")).toContainText("3명");
  const cells = async (r: Locator) => (await r.locator("td").allInnerTexts()).map((x) => x.trim());
  const head = (await all.locator("thead th").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  S.sHead = head;
  S.sAll = await cells(all.locator("tbody tr").first());
  S.sA = await cells(cls.locator("tr", { hasText: "가상A반" }));
  S.sB = await cells(cls.locator("tr", { hasText: "가상B반" }));
  console.log("SSTATS head", JSON.stringify(head), "all", JSON.stringify(S.sAll), "A", JSON.stringify(S.sA), "B", JSON.stringify(S.sB));
  // 머리 차례: 구분 · 응시자 수 · 점수 · 문법 · 작문 · 독해 · 듣기 · 어휘(SECTIONS) — 이름으로 칸을 찾아 대조
  const col = (name: string) => head.findIndex((h) => h.startsWith(name));
  const want = (row: string[], v: Record<string, string>, who: string) => { for (const [k, x] of Object.entries(v)) expect(row[col(k)], `${who} ${k}`).toBe(x); };
  want(S.sAll as string[], { 응시자: "3명", 점수: "6.3", 듣기: "1.3", 문법: "0.3", 독해: "3", 작문: "1.7", 어휘: "-" }, "전체");
  want(S.sA as string[], { 응시자: "2명", 점수: "6", 듣기: "1", 문법: "0.5", 독해: "3", 작문: "1.5", 어휘: "-" }, "가상A반");
  want(S.sB as string[], { 응시자: "1명", 점수: "7", 듣기: "2", 문법: "0", 독해: "3", 작문: "2", 어휘: "-" }, "가상B반");
  expect(head[col("점수")], "만점 10 = 2+1+3+4").toContain("만점 10점");
  const bars = page.locator("svg[aria-label='중2 학급별 평균 점수']");
  await expect(bars).toHaveCount(1);
  S.bars = (await bars.locator("text").allTextContents()).map((x) => x.trim()).filter(Boolean);
  console.log("BARS", JSON.stringify(S.bars));
  expect(S.bars.join(" "), "큰 것부터: 가상B반 7 → 가상A반 6").toMatch(/가상B반.*7.*가상A반.*6/);
  await expect(page.locator(".dx-donut", { has: page.locator("svg[aria-label='중2 학생 수 비율']") }).locator("li")).toHaveText([/가상A반\s*2명/, /가상B반\s*1명/]);
  await shot(page, "11_학생통계_전체_학급별", true);
  await page.reload(); await idle(page);
  await expect(page.getByTestId("diag-student-stats")).toBeVisible();
  done("7. 통계 › 학생 통계(전체 · 학급별 · 학급별 평균 점수)", "탭 남음", "손 계산 같음");

  // 8. 성적표 → 갑 [보기] → 미리보기 → [인쇄] → 인쇄 모양(종이만 찍힘) — 걷기 3
  await press(side(page, "성적표"));
  await idle(page);
  await paperPick(page, "가상 이어하기 진단");
  await press(page.getByTestId("diag-report-list").locator("tr", { hasText: STU.gap }).getByRole("button", { name: "보기" }));
  const v = dlg(page, "진단 성적표");
  await expect(v.locator(".pv-pages")).toContainText(STU.gap);
  S.repText = await flat(v.locator(".pv-pages"));
  expect(S.repText, "성적표 글에 소수 꼬리 없음").not.toMatch(/\d\.\d{4,}/);
  await shot(page, "11b_성적표_미리보기");
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await press(v.getByRole("button", { name: "인쇄", exact: true }));
  const pr = page.locator("#paper-print .paper"), askP = dlg(page, "인쇄");
  await expect.poll(async () => (await pr.count()) + (await askP.count()), { timeout: 20_000 }).toBeGreaterThan(0);
  if (await askP.count()) { S.printAsk = await flat(askP); await press(askP.getByRole("button", { name: "인쇄", exact: true })); }
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length), { timeout: 20_000 }).toBe(1);
  await expect(pr.first()).toContainText(STU.gap);
  await page.emulateMedia({ media: "print" });
  expect(await page.evaluate(() => [...document.body.children].filter((e) => e.id !== "paper-print" && e.getBoundingClientRect().height > 0).map((e) => e.tagName)), "인쇄 모양: 종이 밖은 안 찍힘").toEqual([]);
  await shot(page, "11c_성적표_인쇄모양", true);
  await page.emulateMedia({ media: null });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  done("8. 성적표 → 갑 보기 → 인쇄(코멘트 없으면 묻기)", "-", `묻는 글: ${S.printAsk ?? "없음"}`);
});

test("(가-2) 진단 열람 계정 — 응시 기록만 보이고 나머지는 막힘(설계 Q-14, 서버도 같음)(1707)", async ({ page, request }) => {
  test.setTimeout(300_000);
  await teacher(page, VW, "가상dv");
  // 누르기 앞뒤의 주소 · 바쁜 요소를 남긴다(CI 51143242536 에서 이 목록이 빈 채로 읽힌 까닭을 가리려고 — 누름이 버려졌으면 주소가 그대로다)
  const where = () => page.evaluate(() => `${location.hash} busy=[${[...document.querySelectorAll("[aria-busy=true]")].map((e) => e.tagName).join(",")}]`);
  const before = await where();
  await top(page, "온라인 진단").click();
  console.log("VW click", before, "→", await where());
  await idle(page);
  // 기다려 읽는다(눌러 그린 직후 읽으면 앞 화면을 읽을 수 있다)
  await expect(page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link"), "왼쪽 목록은 응시 기록 하나").toHaveText(["응시 기록"]);
  // 응시 기록: 넷(이어하기 셋 · 1분 하나) · 점수 · 상태는 편집 계정이 본 것과 같고, 고치기 · 지우기 단추 없음
  const at = page.getByTestId("diag-attempts");
  for (const [nm, t] of [[STU.gap, "9 / 10"], [STU.eul, "3 / 10"], [STU.byeong, "7 / 10"], [STU.jeong, "2 / 10"]]) await expect(at.locator("tr", { hasText: nm })).toContainText(t);
  await expect(at.getByRole("button")).toHaveCount(0);
  await expect(at.getByRole("checkbox")).toHaveCount(0);
  await shot(page, "12_열람_응시기록");
  // 다른 화면을 주소로 열면 막힘 안내(무슨 권한이 필요한지)
  const denied: J = {};
  for (const scr of ["sessions", "grading", "stats", "report"]) {
    await page.goto(`/#/${WS}/diag/${scr}?p=${S.p.pid}`); await idle(page);
    denied[scr] = (await flat(page.locator(".main"))).slice(0, 160);
    expect(denied[scr], `${scr} 막힘 안내`).toContain("성적·온라인 진단 입력");
  }
  console.log("VW denied", JSON.stringify(denied));
  await shot(page, "13_열람_통계주소_막힘");
  // 서버도 막음: 열람 토큰으로 입장 코드 발급 · 채점 저장 · 학생 통계
  const vt = S.T.dv as string;
  const issue = await examLike(request, vt, "diagSessionIssue", { client_key: `w2v${Date.now()}`, paper_id: S.p.pid, taker_name: "가상막힘", grade: "중2", class_name: "" });
  const g = await apiCall(request, "diagGradeGet", { attempt_id: S.aB }, S.T.de, WS);
  const save = await examLike(request, vt, "diagGradeSave", { attempt_id: S.aB, ver: g.attempt.ver, scores: {}, confirm: false });
  const stats = await examLike(request, vt, "diagStats", { paper_id: S.p.pid });
  console.log("VW server", JSON.stringify([issue.error, save.error, stats.error]));
  expect([issue.ok, save.ok, stats.ok], "열람 계정: 발급 · 채점 저장 · 통계 모두 서버가 거절").toEqual([false, false, false]);
});

async function examLike(rq: import("@playwright/test").APIRequestContext, tk: string, action: string, body: J): Promise<J> {
  return examCall(rq, action, { token: tk, ws: WS, ...body });
}
