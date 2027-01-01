// 작업공간 B 걷기 (가) 온라인 진단 — 선생님 일 순서로 화면에서 끝까지(PC 1707). 걸음마다 누른 수 · 새로 고쳐도 값이 남는지 · 계산이 손 계산과 같은지.
//   학급 목록 · 학급 평균(설정) → 시험지 만들기(관리) → 문항 다섯 · 묶음 둘(그림 · 듣기) → 입장 코드 발급 → 학생 셋이 응시 PC(?diag=1)에서 응시 · 제출
//   → 자동 채점(객관형 · 단답형) · AI 채점(서술형, 가짜 AI) · 손 채점(고치기 · 확정) → 성적표(총점 · 영역 · 백분위 · 학급 추천) → 통계 → 점수 직접 넣기 → 응시 기록
//   → 진단 편집 계정으로 같은 메뉴(무엇이 막히는지).
//   누른 수 = 단추 · 링크 · 탭 · 고르기 · 켜기 한 번(글자 넣기는 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
// 자료는 모두 가상(학생 · 선생님 가명). AI 는 시험 DB 에만 넣는 가짜 키로 이 PC 안의 가짜 AI(tests/local/fake_ai.ts)를 부른다. 영역(bank · scores_diag)은 이 시험 DB 에서만 켠다.
//
// 손 계산(문항 다섯, 만점 12):
//   1 듣기 객관형 2점(정답 2) · 2 문법 객관형 2점(정답 1,3) · 3 독해 단답형 3점(정답 apple) · 4 어휘 객관형 1점(정답 1) · 5 작문 서술형 4점(정답 글자 없음 → AI)
//   갑(가상A반): 2 · 1,3 · "an apple" · 1 · 작문 → 2+2+3+1+AI(4-1=3) = 11
//   을(가상A반): 1 · 1 · "apple pie" · 2 · (빈 답) → 0+0+3+0+0 = 3
//   병(가상B반): 2 · 1,3 · "banana" · 1 · 작문 → 2+2+AI(3-1=2)+1+AI(3) = 10 → 선생님이 3번 0 · 5번 2 로 고침 → 2+2+0+1+2 = 7
//   백분위(상위 %, 0 보다 큰 점수 셋 11 · 7 · 3): 갑 = 0/3 → 1 · 병 = 1/3 → 33+1 = 34 · 을 = 2/3 → 67+1 = 68
//   학급 추천(설정 Total: 가상A반 10 · 가상B반 6, 미달반 하나): 갑 11 → A(차 1) · 병 7 → B(차 1) · 을 3 < 6×0.7=4.2 → 가상미달반
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { hop } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 }); // 시험 서버가 처음 부르는 길은 느릴 수 있음
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const WS = "yonsei";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_diag_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const ADM = "wd-adm@test.kr", ED = "wd-ed@test.kr";
const STU = { gap: "가상진단갑", eul: "가상진단을", byeong: "가상진단병" };
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
function silentWav(sec: number): Buffer {
  const rate = 8000, n = rate * sec, b = Buffer.alloc(44 + n, 0x80);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string) => { clicks++; await l.selectOption(v); };
const tick = async (l: Locator) => { clicks++; await l.check(); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name, exact: true });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const toast = (page: Page) => page.locator("#toasts .toast").last();
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0}.top .chip.wsname::after{font-size:12px;content:'작업공간 B'}.paper-org,.paper-f span:last-child{font-size:0!important}.paper-org::after,.paper-f span:last-child::after{content:'작업공간 B';font-size:11px}" }); // 화면에 보이는 기관 이름은 사진에서 가림
async function shot(page: Page, name: string, full = false) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where area in ('bank', 'scores_diag') and workspace_id = '${WS}'`);
  // 가짜 AI 를 부르게 시험 DB 에만 가짜 키 · 모델 이름(원장님이 서버 설정에 넣는 값 자리 — 진짜 키 아님)
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model'); insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
});

test("준비(다른 메뉴의 일): 계정 둘 — 진단 관리(문제은행 · 성적 관리) · 진단 편집(둘 다 편집) · AI 지시문", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [em, nm, role] of [[ADM, "가상관리쌤", "admin"], [ED, "가상편집쌤", "editor"]]) {
    await token(request, em, nm);
    await apiCall(request, "userSave", { email: em, name: nm, status: "approved", memberships: [
      { workspace_id: WS, area: "bank", role, center_ids: null }, { workspace_id: WS, area: "scores_diag", role, center_ids: null }] }, S.owner as string, WS);
  }
  // AI 지시문(온라인 진단 설정 › AI 지시문 — 원장님이 넣는 글 자리). 가짜 AI 표지만 담는다
  for (const [key, content] of [["grade", "<<GRADE>> 답 모양 score"], ["overall", "<<OVERALL>> 답 모양 comment"], ["section", "<<SECTION>> 답 모양 comments"]])
    await apiCall(request, "diagPromptSave", { key, content, base: 0 }, S.owner as string, WS);
});

test("(가) 온라인 진단 걷기 — 관리 계정(1707)", async ({ page, browser }) => {
  test.setTimeout(900_000);
  await prepare(page);
  page.on("response", async (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), (r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 200), (await r.text().catch(() => "")).slice(0, 200)); });
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible({ timeout: 60_000 }); // 화면 묶기가 처음이면 느림
  await loginAs(page, ADM, "가상관리쌤");
  await idle(page);

  // 1. 설정 › 학급 목록: 중2 학급 셋(미달반 하나)
  await press(top(page, "온라인 진단"));
  await idle(page);
  await shot(page, "01_메뉴_첫화면");
  await press(side(page, "온라인 진단 설정"));
  await idle(page);
  await type(page.getByLabel("새 학년 이름"), "중2");
  await press(page.getByRole("button", { name: "학년 추가" }));
  await type(page.getByLabel("1번째 학급 이름"), "가상A반");
  await press(page.getByRole("button", { name: "+ 1개 학급" }));
  await type(page.getByLabel("2번째 학급 이름"), "가상B반");
  await press(page.getByRole("button", { name: "+ 1개 학급" }));
  await type(page.getByLabel("3번째 학급 이름"), "가상미달반");
  await tick(page.getByLabel("3번째 학급 미달반"));
  await press(page.getByTestId("diag-classes-save"));
  await expect(toast(page)).toContainText(/저장/);
  await shot(page, "02_설정_학급목록");
  await page.reload(); await idle(page);
  await expect(page.getByLabel("3번째 학급 이름")).toHaveValue("가상미달반");
  done("1. 설정 › 학급 목록: 학년 중2 · 학급 셋(미달반 하나)", "남음");

  // 2. 설정 › 학급 평균: Total(학급 추천 기준)
  await press(page.getByRole("tab", { name: "학급 평균" }));
  await idle(page);
  await shot(page, "03_설정_학급평균_처음");
  if ((await page.getByTestId("diag-avg-grade").inputValue()) !== "중2") await pick(page.getByTestId("diag-avg-grade"), "중2");
  const AVG: Record<string, number[]> = { 가상A반: [2, 3, 2, 1, 2], 가상B반: [1, 2, 1, 1, 1] }; // Listening · Reading · Writing · Vocabulary · Grammar → Total 10 · 6
  for (const [cls, v] of Object.entries(AVG))
    for (const [i, k] of ["Listening", "Reading", "Writing", "Vocabulary", "Grammar"].entries()) await type(page.getByLabel(`${cls} ${k}`), String(v[i]));
  await expect(page.getByLabel("가상A반 Total")).toHaveValue(/^10(\.0)?$/);
  await expect(page.getByLabel("가상B반 Total")).toHaveValue(/^6(\.0)?$/);
  await press(page.getByTestId("diag-avg-save"));
  await expect(toast(page)).toContainText(/저장/);
  await shot(page, "04_설정_학급평균_저장");
  await page.reload(); await idle(page);
  await expect(page.getByLabel("가상A반 Total")).toHaveValue(/^10(\.0)?$/);
  await expect(page.getByLabel("가상B반 Total")).toHaveValue(/^6(\.0)?$/);
  done("2. 설정 › 학급 평균: 두 반 영역 평균(Total 은 영역 합 자동)", "남음", "Total 10 · 6 = 영역 합(손 계산 같음)");

  // 3. 시험지 만들기(관리): [시험지 관리] → [+ 새 시험지] → 이름 · 학년 · 시간 → [저장] → [문항 보기]
  await press(side(page, "시험지 관리"));
  await idle(page);
  await press(page.getByTestId("diag-paper-new"));
  const pd = dlg(page, "새 시험지");
  await type(pd.getByTestId("diag-paper-name"), "가상 걷기 진단");
  await type(pd.getByLabel("대상 학년"), "중2");
  await type(pd.getByLabel("제한 시간(분)"), "40");
  await shot(page, "05_새시험지_창");
  await press(pd.getByTestId("diag-paper-save"));
  await expect(pd).toHaveCount(0);
  await expect(page.getByTestId("diag-papers")).toContainText("가상 걷기 진단");
  await shot(page, "06_시험지목록");
  await press(page.getByTestId("diag-papers").getByRole("link", { name: "문항 보기" }));
  await expect(page.locator("h1.title")).toHaveText("문항 관리");
  await idle(page);
  S.pid = Number(new URL(page.url().replace("#/", "")).searchParams.get("p"));
  done("3. 시험지 만들기(이름 · 학년 · 제한 시간) → 문항 관리로", "-");

  // 4. 문항 다섯
  const Q = [
    { sec: "Listening", qt: "객관형", diff: "중", score: "2", title: "가상 듣기: 들은 내용과 맞는 것은?", choices: ["가상 듣기 하나", "가상 듣기 둘", "가상 듣기 셋"], ok: [2] },
    { sec: "Grammar", qt: "객관형", diff: "하", score: "2", title: "가상 문법: 맞는 것을 모두 고르세요.", choices: ["가상 문법 가", "가상 문법 나", "가상 문법 다", "가상 문법 라"], ok: [1, 3] },
    { sec: "Reading", qt: "주관형", diff: "상", score: "3", title: "가상 독해: 그림 속 과일 이름을 쓰세요.", answer: "apple" },
    { sec: "Vocabulary", qt: "객관형", diff: "중", score: "1", title: "가상 어휘: 뜻이 같은 낱말은?", choices: ["가상 어휘 하나", "가상 어휘 둘"], ok: [1] },
    { sec: "Writing", qt: "주관형", diff: "최상", score: "4", title: "가상 작문: 주말에 한 일을 두 문장으로 쓰세요.", answer: "", model: "가상 작문 모범답안 두 문장" },
  ];
  for (const [n, q] of Q.entries()) {
    await press(page.getByTestId("diag-q-new"));
    const d = dlg(page, "새 문항");
    if (q.sec !== "Reading") await pick(d.getByLabel("영역", { exact: true }), q.sec);
    if (q.qt !== "객관형") await pick(d.getByLabel("유형", { exact: true }), q.qt);
    if (q.diff !== "중") await pick(d.getByLabel("난이도", { exact: true }), q.diff);
    await type(d.getByTestId("diag-q-score"), q.score);
    await type(d.getByTestId("diag-q-title"), q.title);
    if (q.choices) {
      for (let i = (await d.locator("[data-testid^=diag-q-choice-]").count()); i < q.choices.length; i++) await press(d.getByRole("button", { name: "+ 1개 보기" }));
      for (const [i, c] of q.choices.entries()) await type(d.getByTestId(`diag-q-choice-${i + 1}`), c);
      for (const k of q.ok!) await tick(d.getByLabel(`보기 ${k} 정답`));
    } else {
      if (q.answer) await type(d.getByTestId("diag-q-answer"), q.answer);
      if (q.model) await type(d.getByLabel("모범답안"), q.model);
    }
    if (n === 1) await shot(page, "07_새문항_창_문법");
    await press(d.getByTestId("diag-q-save"));
    await expect(d).toHaveCount(0);
  }
  const rows = page.getByTestId("diag-questions").locator("tbody tr");
  await expect(rows).toHaveCount(5);
  await expect(page.locator(".head .hchips")).toContainText("배점 합 12");
  done("4. 문항 다섯(객관형 셋 · 단답형 · 서술형)", "-", "배점 합 12 = 2+2+3+1+4");

  // 5. 묶음 둘: 그림(3번) · 듣기(1번, 최대 2번)
  await press(page.getByTestId("diag-b-new"));
  let b = dlg(page, "새 묶음");
  await type(b.getByTestId("diag-b-title"), "가상 그림 묶음: 그림을 보고 답하세요.");
  await b.getByLabel("묶음 그림 파일").setInputFiles({ name: "가상그림.png", mimeType: "image/png", buffer: PNG }); clicks++;
  await expect(b.locator(".diag-media-now img")).toBeVisible();
  await tick(b.getByLabel("3번 묶기"));
  await press(b.getByTestId("diag-b-save"));
  await expect(b).toHaveCount(0);
  await press(page.getByTestId("diag-b-new"));
  b = dlg(page, "새 묶음");
  await type(b.getByTestId("diag-b-title"), "가상 듣기 묶음: 잘 듣고 답하세요.");
  await b.getByLabel("듣기 소리 파일").setInputFiles({ name: "가상듣기.wav", mimeType: "audio/wav", buffer: silentWav(2) }); clicks++;
  await type(b.getByLabel("최대 재생 횟수"), "2");
  await tick(b.getByLabel("1번 묶기"));
  await shot(page, "08_새묶음_창_듣기");
  await press(b.getByTestId("diag-b-save"));
  await expect(b).toHaveCount(0);
  await expect(page.getByTestId("diag-bundles")).toContainText("가상 듣기 묶음");
  await shot(page, "09_문항관리_다섯_묶음둘", true);
  await page.reload(); await idle(page);
  await expect(rows).toHaveCount(5);
  await expect(page.getByTestId("diag-bundles")).toContainText("가상 그림 묶음");
  await expect(page.getByTestId("diag-bundles")).toContainText("가상 듣기 묶음");
  done("5. 묶음 둘(그림 올리기 · 듣기 올리기 · 재생 2번)", "문항 다섯 · 묶음 둘 남음");

  // 6. 입장 코드 발급(응시 관리): 학생 셋
  await press(side(page, "응시 관리"));
  await idle(page);
  S.codes = {};
  const CLS: Record<string, string> = { [STU.gap]: "가상A반", [STU.eul]: "가상A반", [STU.byeong]: "가상B반" };
  for (const nm of Object.values(STU)) {
    await press(page.getByTestId("diag-issue"));
    const d = dlg(page, "입장 코드 발급");
    await type(d.getByTestId("diag-taker"), nm);
    await expect(d.locator("select[data-testid=diag-issue-class]")).toBeVisible(); // 처음 열 때는 등록 학급을 받기 전 잠깐 글자 칸
    await pick(d.getByTestId("diag-issue-class"), CLS[nm]);
    if (nm === STU.gap) await shot(page, "10_입장코드_발급창");
    await press(d.getByTestId("diag-issue-go"));
    const c = dlg(page, "입장 코드");
    (S.codes as J)[nm] = (await c.getByTestId("diag-code").innerText()).trim();
    if (nm === STU.gap) await shot(page, "11_입장코드_한번만");
    await press(c.getByRole("button", { name: "확인" }));
  }
  await expect(page.getByTestId("diag-sessions")).toContainText(STU.byeong);
  S.examUrl = (await page.getByTestId("diag-exam-url").innerText()).trim();
  await shot(page, "12_응시관리_셋");
  done("6. 입장 코드 발급 × 3(이름 · 학급)", "-", `응시 주소: ${S.examUrl}`);

  // 7. 학생 셋이 응시 PC(?diag=1)에서 응시 · 제출 — 갑의 누름 수만 적음
  const ctx = await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 } });
  const ex = await ctx.newPage();
  await prepare(ex);
  ex.on("response", async (r) => { if (r.status() >= 400) console.log("EXHTTP", r.status(), (r.request().postData() ?? "").replace(/"(token|session|code)":"[^"]+"/g, "").slice(0, 200), (await r.text().catch(() => "")).slice(0, 200)); });
  const ANS: Record<string, (string | string[] | null)[]> = {
    [STU.gap]: ["가상 듣기 둘", ["가상 문법 가", "가상 문법 다"], "an apple", "가상 어휘 하나", "On Saturday I read a book. On Sunday I played soccer."],
    [STU.eul]: ["가상 듣기 하나", ["가상 문법 가"], "apple pie", "가상 어휘 둘", null],
    [STU.byeong]: ["가상 듣기 둘", ["가상 문법 가", "가상 문법 다"], "banana", "가상 어휘 하나", "I went to the park. It was fun."],
  };
  for (const nm of Object.values(STU)) {
    const me = nm === STU.gap;
    const before = clicks; const btyped = typed;
    await ex.goto("/?diag=1");
    await type(ex.getByLabel("입장 코드", { exact: true }), (S.codes as J)[nm]);
    await type(ex.getByLabel("이름", { exact: true }), nm);
    if (me) await shot(ex, "13_응시_입장");
    await press(ex.getByRole("button", { name: "입장" }));
    const who = ex.getByRole("region", { name: "응시자 확인" });
    await expect(who).toContainText(nm);
    await expect(who).toContainText("40분");
    if (await who.getByRole("button", { name: "소리 확인" }).count()) {
      await press(who.getByRole("button", { name: "소리 확인" }));
      clicks++; await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 });
    }
    if (me) await shot(ex, "14_응시_본인확인");
    await press(who.getByRole("button", { name: "시험 시작" }));
    await expect(ex.getByRole("timer", { name: "남은 시간" })).toBeVisible();
    const a = ANS[nm];
    for (const [i, v] of a.entries()) {
      if (v == null) continue;
      const target = Array.isArray(v) ? ex.getByRole("checkbox", { name: new RegExp(v[0]) }) : i === 2 || i === 4 ? ex.getByLabel(`${i + 1}번 답`) : ex.getByRole("radio", { name: new RegExp(v) });
      for (let k = 0; k < 6 && !(await target.isVisible()); k++) { clicks++; await hop(ex, ex.getByRole("button", { name: "다음 ▶" })); }
      if (Array.isArray(v)) for (const c of v) await tick(ex.getByRole("checkbox", { name: new RegExp(c) }));
      else if (i === 2 || i === 4) await type(target, v);
      else await tick(target);
      if (me && i === 0) await shot(ex, "15_응시_듣기문항");
    }
    if (me) await shot(ex, "16_응시_마지막");
    await press(ex.locator(".dx-bar").getByRole("button", { name: "제출" }));
    const box = ex.getByRole("dialog", { name: "제출할까요?" });
    if (me) await shot(ex, "17_제출확인");
    await press(box.getByRole("button", { name: "제출" }));
    await expect(ex.getByRole("button", { name: "다음 응시자" })).toBeVisible();
    if (me) { await shot(ex, "18_제출뒤_잠금"); S.stuClicks = clicks - before; S.stuTyped = typed - btyped; }
    await press(ex.getByRole("button", { name: "다음 응시자" }));
  }
  clicks = Number(S.stuClicks); typed = Number(S.stuTyped);
  done("7. 학생 응시(한 명): 입장 → 소리 확인 → 시작 → 다섯 문항 → 제출 → 다음 응시자", "-", "셋 모두 제출");
  await ctx.close();

  // 8. 채점 관리: 자동 채점(객관형 · 단답형) + AI(서술형 · 병의 3번) 결과 → 병 손 채점(3번 0 · 5번 2) → 셋 확정
  await press(side(page, "채점 관리"));
  await idle(page);
  const gl = page.getByTestId("diag-grading");
  await expect(gl).toContainText(STU.byeong);
  // AI 는 제출 뒤 따로 돈다 — 끝날 때까지 [다시 불러오기]
  for (let k = 0; k < 20 && /AI 대기|채점 중|AI 중/.test(await gl.innerText()); k++) { await page.waitForTimeout(1000); await page.getByRole("button", { name: "다시 불러오기" }).click(); await idle(page); }
  await shot(page, "19_채점관리_목록");
  console.log("GRADING", (await gl.innerText()).replace(/\s+/g, " "));
  S.gradeList = (await gl.innerText()).replace(/\s+/g, " ");
  // 자동 + AI: 갑 11 · 을 3 · 병 10(3번 AI 2 · 5번 AI 3)
  for (const [nm, t] of [[STU.gap, "11 / 12"], [STU.eul, "3 / 12"], [STU.byeong, "10 / 12"]]) await expect(gl.locator("tr", { hasText: nm })).toContainText(t);
  done("8a. 채점 관리 열기(AI 채점 끝남 확인)", "-");
  for (const nm of [STU.gap, STU.eul, STU.byeong]) {
    await press(gl.locator("tr", { hasText: nm }).getByRole("button", { name: "채점하기" }));
    const d = dlg(page, "채점");
    await expect(d).toBeVisible();
    await idle(page);
    if (nm === STU.byeong) {
      await shot(page, "20_채점창_병_AI결과");
      console.log("BYEONG", (await d.innerText()).replace(/\s+/g, " ").slice(0, 1500));
      await type(d.getByTestId("diag-score-3"), "0");
      await type(d.getByTestId("diag-score-5"), "2");
      await press(d.getByTestId("diag-grade-save"));
      await expect(toast(page)).toContainText("저장했습니다.");
    }
    await press(d.getByTestId("diag-grade-confirm"));
    await expect(toast(page)).toContainText("확정했습니다.");
    await expect(d.getByText("보내는 중…")).toHaveCount(0); // 앞 학생의 알림이 남아 위 줄을 바로 지날 수 있다 — 이번 저장이 끝난 뒤 닫는다(도는 중에 닫으면 '닫을까요?'를 묻는다)
    if (await d.isVisible()) await press(d.locator(".df").getByRole("button", { name: "닫기" }));
  }
  await page.reload(); await idle(page);
  await shot(page, "21_채점관리_확정뒤");
  S.gradeAfter = (await gl.innerText()).replace(/\s+/g, " ");
  console.log("GRADED", S.gradeAfter);
  for (const [nm, t] of [[STU.gap, "11 / 12"], [STU.eul, "3 / 12"], [STU.byeong, "7 / 12"]]) await expect(gl.locator("tr", { hasText: nm })).toContainText(new RegExp(`${t}.*확정`));
  done("8. 채점: 셋 확정(병은 3번 0 · 5번 2 로 고침)", "확정 · 점수 남음");

  // 9. 성적표: 학생마다 [보기] → 총점 · 영역 · 백분위 · 학급 추천
  await press(side(page, "성적표"));
  await idle(page);
  await shot(page, "22_성적표_목록");
  S.rep = {};
  for (const nm of [STU.gap, STU.eul, STU.byeong]) {
    await press(page.getByTestId("diag-report-list").locator("tr", { hasText: nm }).getByRole("button", { name: "보기" }));
    const v = dlg(page, "진단 성적표");
    await expect(v.locator(".pv-pages")).toContainText(nm);
    await idle(page);
    await page.waitForTimeout(500);
    const kpi = `${await v.locator(".dr-kpi").innerText()} ${await v.locator(".dr-lad .dr-on").innerText()}`.replace(/\s+/g, " "); // 요약 기둥: 총점 · 백분위 + 성취 단계 사다리에서 칠한 칸
    const below = (await v.getByTestId("diag-report-below").innerText()).replace(/\s+/g, " ");
    const sec = (await v.locator(".pv-pages table").first().innerText()).replace(/\s+/g, " ");
    (S.rep as J)[nm] = { kpi, below, sec };
    const want = { [STU.gap]: ["총점 11 / 12", "상위 1%", "매우 우수", "추천: 가상A반"], [STU.eul]: ["총점 3 / 12", "상위 68%", "다소 부족", "추천: 가상미달반"], [STU.byeong]: ["총점 7 / 12", "상위 34%", "다소 우수", "추천: 가상B반"] }[nm]!;
    for (const w of want.slice(0, 3)) expect(kpi, `${nm} 손 계산`).toContain(w);
    expect(below, `${nm} 학급 추천`).toContain(want[3]);
    if (nm === STU.byeong) expect(sec, "병 작문 2/4 · 50% · 상위 51%(3·2 가운데 둘째)").toContain("작문 2 / 4 50% 상위 51%");
    if (nm === STU.gap) { // 막대 그림: 숫자 · 막대가 그림 밖으로 넘치지 않음(만점을 맞은 영역도), 총점 비교에 개인 점수
      await expect(v.locator(".pv-pages .dr-tb").locator("text.v").first()).toHaveText("11");
      const g = v.locator(".pv-pages svg[aria-label=\"영역별 점수 비교\"]");
      expect(await g.locator("text").allTextContents(), "만점 · 영역 이름").toEqual(expect.arrayContaining(["만점 2", "문법"]));
      expect(await g.locator("text").evaluateAll((ts) => Math.min(...ts.map((t) => Number(t.getAttribute("y"))))), "숫자가 그림 위로 넘치지 않음").toBeGreaterThan(8);
      expect(await g.locator("rect").evaluateAll((rs) => Math.min(...rs.map((r) => Number(r.getAttribute("y"))))), "막대 윗변이 그림 안").toBeGreaterThanOrEqual(0);
    }
    if (nm === STU.gap) expect(sec, "전체 평균 문법 1.3 = (2+0+2)/3 · 학급 평균 = 설정 2").toContain("문법 2 / 2 100% 상위 1% 매우 우수 1.3 2");
    console.log("REPORT", nm, "|", kpi, "|", below.slice(0, 200), "|", sec.slice(0, 600));
    await shot(page, `23_성적표_${nm}`);
    await page.keyboard.press("Escape");
    await expect(v).toHaveCount(0);
  }
  done("9. 성적표: 셋 보기(총점 · 영역 · 백분위 · 학급 추천)", "-");

  // 10. 통계
  await press(side(page, "통계"));
  await idle(page);
  await shot(page, "24_통계", true);
  const st = (await page.getByTestId("diag-stats").innerText()).replace(/\s+/g, " ");
  console.log("STATS", st.slice(0, 1500));
  for (const w of ["제출한 응시 3명", "총점 평균 7점", "최고 11점", "최저 3점", "문법 66.7%", "작문 41.7%", "독해 66.7%"]) expect(st, "통계 손 계산(평균 21/3 · 문법 4/6 · 작문 5/12 · 독해 6/9)").toContain(w);
  done("10. 통계", "-");

  // 11. 점수 직접 넣기(종이 시험): 영역별 점수 → 학급 추천 → 저장
  await press(side(page, "점수 직접 넣기"));
  await idle(page);
  await type(page.getByTestId("diag-man-name"), "가상종이정");
  await expect(page.locator("select[data-testid=diag-man-grade]")).toBeVisible(); // 등록 학급을 받기 전 잠깐 글자 칸
  await pick(page.getByTestId("diag-man-grade"), "중2");
  await press(page.getByTestId("diag-man-sections"));
  for (const [k, v] of [["듣기", "2"], ["문법", "2"], ["독해", "3"], ["어휘", "0"], ["작문", "0"]]) await type(page.getByLabel(`${k} 점수`), v);
  await shot(page, "25_수동입력_추천");
  S.manRec = await page.getByTestId("diag-man-class").inputValue();
  expect(S.manRec, "7점 → 가상B반(설정 Total 6 과 차 1)").toBe("가상B반");
  console.log("MANUAL class", S.manRec, (await page.locator(".content").innerText()).replace(/\s+/g, " ").slice(0, 800));
  await press(page.getByTestId("diag-man-save"));
  await expect(toast(page)).toContainText(/넣었습니다|저장/);
  await page.reload(); await idle(page);
  await expect(page.getByTestId("diag-man-list")).toContainText("가상종이정");
  await shot(page, "26_수동입력_목록");
  done("11. 점수 직접 넣기: 이름 · 학년 · 영역별 다섯 칸 → 저장", "목록에 남음");

  // 12. 응시 기록
  await press(side(page, "응시 기록"));
  await idle(page);
  await shot(page, "27_응시기록", true);
  console.log("ATTEMPTS", (await page.getByTestId("diag-attempts").innerText()).replace(/\s+/g, " ").slice(0, 1500));
  done("12. 응시 기록", "-");
});

test("(가) 진단 편집 계정 — 무엇이 막히는가(1707)", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible({ timeout: 60_000 }); // 화면 묶기가 처음이면 느림
  await loginAs(page, ED, "가상편집쌤");
  await idle(page);
  await top(page, "온라인 진단").click();
  await idle(page);
  const items = await page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link").allInnerTexts();
  console.log("ED side", JSON.stringify(items.map((x) => x.trim())));
  await shot(page, "30_편집_첫화면");
  await side(page, "온라인 진단 설정").click(); await idle(page);
  console.log("ED settings tabs", JSON.stringify(await page.getByRole("tab").allInnerTexts()));
  await shot(page, "31_편집_설정");
  await side(page, "시험지 관리").click(); await idle(page);
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 걷기 진단 설정", exact: true }).click();
  const pd = dlg(page, "시험지"); // 편집 계정은 보기만(제목도 '시험지')
  await expect(pd).toBeVisible();
  console.log("ED paper dlg buttons", JSON.stringify(await pd.getByRole("button").allInnerTexts()));
  await shot(page, "32_편집_시험지창");
  await page.keyboard.press("Escape");
  console.log("ED papers head", JSON.stringify(await page.locator(".head").getByRole("button").allInnerTexts()));
  await page.goto(`/#/${WS}/diag/questions?p=${S.pid}`); await idle(page); // 왼쪽 목록에 없음 — 주소로 바로 열면
  console.log("ED questions", (await page.locator(".main").innerText()).replace(/\s+/g, " ").slice(0, 300));
  await shot(page, "33_편집_문항관리");
  await side(page, "응시 기록").click(); await idle(page);
  console.log("ED attempts head", JSON.stringify(await page.locator(".head").getByRole("button").allInnerTexts()), JSON.stringify(await page.getByTestId("diag-attempts").getByRole("button").allInnerTexts()));
  await shot(page, "34_편집_응시기록");
});
