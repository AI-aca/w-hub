// 작업공간 B 선생님의 하루(총괄 task_0fc524d6d83c): 센터 하나만 맡은 편집 선생님 계정으로 홈 → 일일보고 쓰기·고치기 → 온라인 진단
//   (시험지 고르기 · 입장 코드 · 학생 응시 · 채점 결과 · 성적표 · 점수 직접 넣기) → 내신 성적 입력 → 생기부 · 자소서 · 면접 · 지원·합격.
//   이미 걸은 B 차례(daily_walk_b · wsb_diag_walk 1·2 · wsb_naesin_walk · wsb_adm_walk 1~3)는 모두 '모든 센터' 계정이었다.
//   여기서는 B 에 센터를 하나 더 만들어 둘째 센터 학생이 이 선생님 화면에 섞이지 않는지 · 홈의 수와 화면의 수가 같은지를 본다.
//   볼 것: 새로 고친 뒤 값 · 눌러도 아무 일 없는 단추 · 권한 없는 단추 · 500/NaN/undefined.
// 자료는 모두 가상. 영역 켜기 · 둘째 센터는 이 시험 DB 에서만. 사진은 작업공간 · 센터 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, WEB } from "./urls";
import { calYear } from "./naesin_year";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const WS = "yonsei";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_teacher_day_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const T = { email: "wt-day@test.kr", name: "가상하루쌤" };
const SCH = "가상하루중학교", C2 = "가상센터둘";
const MINE = ["가상하루갑", "가상하루을", "가상하루병"], OTHER = "가상하루정"; // 앞 셋 = 선생님 센터 · 정 = 둘째 센터
const DAY = "2026-12-21";
const year = calYear;
const call = (rq: Parameters<typeof token>[0], action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const dside = (page: Page, name: string) => page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name, exact: true });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const toast = (page: Page) => page.locator("#toasts .toast").last();
const rows = (page: Page) => page.locator(".content table.t tbody tr");
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname,.chip.wsname{font-size:0}.top .chip.wsname::after,.chip.wsname::after{font-size:12px;content:'작업공간 B'}.paper-org,.paper-f span:last-child{font-size:0!important}.paper-org::after,.paper-f span:last-child::after{content:'작업공간 B';font-size:11px}" });
let n = 0;
async function shot(page: Page, name: string, full = false) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await maskWs(page);
  // 시드 센터 이름은 실제 이름처럼 보여 사진에서 가린다(글자 마디 · 고르기 칸 모두)
  if (S.c1name) await page.evaluate((nm) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) if (t.nodeValue?.includes(nm)) t.nodeValue = t.nodeValue.split(nm).join("센터 1"); }, String(S.c1name));
  await page.mouse.move(1, 1);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png`, fullPage: full });
}
/** 화면 본문에 깨진 값이 없는가 */
async function clean(page: Page, where: string) {
  const t = await page.locator(".content, .main").first().innerText();
  expect(t, `${where}: NaN · undefined · null · Infinity`).not.toMatch(/NaN|undefined|\bnull\b|Infinity/);
}
const BAD: string[] = [];
async function teacher(page: Page) {
  await prepare(page);
  page.on("response", async (r) => { if (r.status() >= 500) BAD.push(`${r.status()} ${(r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 120)}`); });
  page.on("pageerror", (e) => BAD.push(`pageerror ${e.message.slice(0, 160)}`));
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, T.email, T.name);
  await page.goto(`/#/${WS}/home`);
  await idle(page);
}
async function homeKey(page: Page, sel: string): Promise<string> {
  await page.goto(`/#/${WS}/home`);
  await expect(page.getByRole("region", { name: "진행" }).or(page.locator(".home-todo")).first()).toBeVisible({ timeout: 30_000 });
  await idle(page);
  const g = page.locator(sel);
  return (await g.count()) ? (await g.first().innerText()).replace(/\s+/g, " ") : "";
}
const num = (s: string, re: RegExp) => Number((s.match(re)?.[1] ?? "-1").replace(/,/g, ""));

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where area in ('students', 'scores_naesin', 'admission', 'daily', 'bank', 'scores_diag') and workspace_id = '${WS}'`);
});
test.afterAll(() => { writeFileSync(`${OUT}/bad.txt`, BAD.join("\n"), "utf8"); });

test("준비(다른 메뉴의 일): 둘째 센터 · 센터 하나만 맡은 선생님 · 가상 학생 넷(셋 + 둘째 센터 하나) · 영어 과목 · 시험지 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "centerSave", { name: C2, active: true });
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  const c1 = cs.find((c) => c.name !== C2)!.id as number, c2 = cs.find((c) => c.name === C2)!.id as number;
  S.c1 = c1; S.c2 = c2; S.c1name = cs.find((c) => c.id === c1)!.name;
  await token(request, T.email, T.name);
  const m = (area: string, role: string, center_ids: number[] | null) => ({ workspace_id: WS, area, role, center_ids });
  await call(request, "userSave", { email: T.email, name: T.name, status: "approved", memberships: [
    m("students", "editor", [c1]), m("scores_naesin", "editor", [c1]), m("admission", "editor", [c1]),
    m("daily", "editor", null), m("scores_diag", "editor", null)] });
  for (const c of [c1, c2]) {
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${c}, '${SCH}', '중')`);
    await call(request, "naesinSubjectSave", { center_id: c, name: "영어", layout: "english" });
  }
  for (const [nm, c] of [...MINE.map((x) => [x, c1] as const), [OTHER, c2] as const]) {
    const sid = (await call(request, "studentSave", { name: nm, center_id: c, school_name: SCH, entry_year: year - 1 })).id;
    await call(request, "studentTrackSave", { student_id: sid, school_year: year + 2 });
  }
  // 시험지 둘(객관형 둘 · 만점 3) — 선생님이 왼쪽 위에서 둘째를 고른다
  S.papers = [];
  for (const nm of ["가상하루 시험지 하나", "가상하루 시험지 둘"]) {
    const pid = (await call(request, "bankPaperSave", { client_key: `wt${Date.now()}${nm.length}a`, values: { name: nm, classification: "A", target_grade: "중2", time_limit_min: 20 } })).id;
    for (const [i, v] of [
      { section: "Listening", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 하루 질문 하나", choices: ["가상 하나", "가상 둘", "가상 셋"], answer: "2" },
      { section: "Grammar", qtype: "객관형", difficulty: "하", score: 1, title_html: "가상 하루 질문 둘", choices: ["가상 가", "가상 나"], answer: "1" },
    ].entries()) await call(request, "bankQuestionSave", { paper_id: pid, client_key: `wt${Date.now()}q${i}${nm.length}`, values: v });
    (S.papers as number[]).push(pid);
  }
});

test("1 홈: 기록 학생 · 생기부 · 진단할 학생 — 선생님 센터만 · 원장보다 하나 적음 · 화면 수와 같음", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await shot(page, "홈_선생님");
  await clean(page, "홈");
  const home = (await page.locator(".content, .main").first().innerText()).replace(/\s+/g, " ");
  console.log("홈:", home.slice(0, 1200));
  const roster = await homeKey(page, '.pg[data-key="students"]');
  const adm = await homeKey(page, '.ht-g[data-key="admission"]');
  const rN = num(roster, /기록 학생\s*([\d,]+)/), aN = num(adm, /([\d,]+)\s*명/);
  // 화면: 학생 목록 · 생기부 목록
  await press(top(page, "학생"));
  await idle(page);
  await expect(rows(page).filter({ hasText: MINE[0] })).toHaveCount(1);
  const stu = await rows(page).allInnerTexts();
  console.log("학생 목록:", stu.length, stu.map((x) => x.split(/\s+/)[0]).join(","));
  expect(stu.join("\n"), "둘째 센터 학생 안 보임").not.toContain(OTHER);
  await shot(page, "학생목록_선생님");
  // 원장 홈과 비교(둘째 센터 학생 하나 더)
  const op = await (await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 } })).newPage();
  await prepare(op); await op.goto("/"); await loginAs(op, "owner@test.kr", "원장");
  const oAdm = num(await homeKey(op, '.ht-g[data-key="admission"]'), /([\d,]+)\s*명/);
  const oRoster = num(await homeKey(op, '.pg[data-key="students"]'), /기록 학생\s*([\d,]+)/);
  await op.context().close();
  done("1. 홈 → 학생 목록", "-", `선생님 재원 ${rN} · 진단 전 ${aN} / 원장 재원 ${oRoster} · 진단 전 ${oAdm} / 학생 목록 ${stu.length}줄`);
  expect(rN, "홈 기록 학생 = 학생 목록 줄").toBe(stu.length);
  expect(rN, "선생님 센터 셋").toBe(MINE.length);
  expect(aN, "생기부 · 진단할 학생 = 원장 - 1").toBe(oAdm - 1);
  expect(oRoster, "원장 재원 = 넷").toBe(MINE.length + 1);
  // 진단 전 할 일 줄을 누르면 그 학생 생기부
  await page.goto(`/#/${WS}/home`); await idle(page);
  const it = page.locator('.ht-g[data-key="admission"] .ht-list a').first();
  const who = (await it.locator("b").innerText()).trim();
  await press(it);
  await idle(page);
  await expect(page.locator(".main .head")).toContainText(who.split(/\s|·/)[0]);
  await shot(page, "홈_진단전_줄_누름");
  done("1b. 홈 '생기부 · 진단할 학생' 줄 누름", "-", `${who} · ${decodeURIComponent(page.url().replace(/^.*#/, "#"))}`);
});

test("2 일일보고: 그날 줄 쓰기 → 새로 고침 → 고치기 → 새로 고침", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "일일보고"));
  await idle(page);
  await page.goto(`/#/${WS}/daily/day?d=${DAY}`);
  await idle(page);
  const cell = (k: number, f: string) => page.getByLabel(`${k}번째 줄 ${f}`, { exact: true });
  await press(page.locator(".head").getByRole("button", { name: "+ 그날 줄" }));
  await pick(cell(1, "유형"), "regular");
  await type(cell(1, "학생"), MINE[0]); await cell(1, "학생").press("Tab");
  await type(cell(1, "수강료"), "250,000"); await cell(1, "수강료").press("Tab");
  await pick(cell(1, "학년"), "2");
  await type(cell(1, "학교"), SCH); await cell(1, "학교").press("Tab");
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await shot(page, "일일보고_쓰기");
  await page.reload(); await idle(page);
  await expect(cell(1, "학생")).toHaveValue(MINE[0]);
  await expect(cell(1, "수강료")).toHaveValue("250,000");
  done("2a. 일일보고 → 그 날 → + 그날 줄(유형 · 학생 · 수강료 · 학년 · 학교)", "새로 고친 뒤 남음");
  await type(cell(1, "수강료"), "230,000"); await cell(1, "수강료").press("Tab");
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await page.reload(); await idle(page);
  await expect(cell(1, "수강료")).toHaveValue("230,000");
  await clean(page, "일일보고");
  await shot(page, "일일보고_고친뒤");
  done("2b. 수강료 고치기", "새로 고친 뒤 230,000");
});

test("3 온라인 진단: 시험지 고르기 → 입장 코드 → 학생 응시 · 제출 → 채점 결과 · 확정 → 성적표 → 점수 직접 넣기", async ({ page, browser }) => {
  test.setTimeout(600_000);
  await teacher(page);
  await press(top(page, "온라인 진단"));
  await idle(page);
  await press(dside(page, "응시 관리"));
  await idle(page);
  const pp = page.getByTestId("diag-paper-pick");
  await expect(pp.locator("option")).toHaveCount(3);
  const opts = await pp.locator("option").allTextContents();
  console.log("시험지 고르기:", opts.join(" / "));
  await pick(pp, { label: "가상하루 시험지 둘" });
  await idle(page);
  await shot(page, "진단_응시관리_시험지고름");
  await press(page.getByTestId("diag-issue"));
  const d = dlg(page, "입장 코드 발급");
  await type(d.getByTestId("diag-taker"), MINE[1]);
  await press(d.getByTestId("diag-issue-go"));
  const c = dlg(page, "입장 코드");
  const code = (await c.getByTestId("diag-code").innerText()).trim();
  await press(c.getByRole("button", { name: "확인" }));
  await expect(page.getByTestId("diag-sessions")).toContainText(MINE[1]);
  const url = (await page.getByTestId("diag-exam-url").innerText()).trim();
  done("3a. 온라인 진단 → 응시 관리 → 시험지 고르기 → 입장 코드 발급", "-", `응시 주소 끝 ${url.replace(/^.*\//, "/")}`);
  expect(url, "학생 링크 = 응시 화면").toMatch(/\?diag=1$/);
  // 학생(다른 창): 링크 → 코드 · 이름 → 시작 → 두 문항 → 제출
  const ex = await (await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 } })).newPage();
  await prepare(ex);
  await ex.goto("/?diag=1");
  await ex.getByLabel("입장 코드", { exact: true }).fill(code);
  await ex.getByLabel("이름", { exact: true }).fill(MINE[1]);
  await ex.getByRole("button", { name: "입장" }).click();
  const who = ex.getByRole("region", { name: "응시자 확인" });
  await expect(who).toContainText("가상하루 시험지 둘");
  await who.getByRole("button", { name: "시험 시작" }).click();
  // 답 저장(diagSave)을 2초 늦춘다(느린 연결) — 고친 앞: 1번에서 ②를 고르고 곧바로 2번 ②를 누르면, 같은 자리 input 이 1번 저장에 묶여 바빠 누름이 버려졌다
  await ex.route(API, async (r) => { if ((r.request().postData() ?? "").includes("\"diagSave\"")) await new Promise((ok) => setTimeout(ok, 2000)); await r.continue(); });
  for (const [i, a] of ["가상 둘", "가상 나"].entries()) {
    const g = ex.getByRole("radiogroup", { name: `${i + 1}번 보기` });
    await ex.getByRole("navigation", { name: "문항 번호" }).getByRole("button", { name: `${i + 1}번`, exact: true }).click();
    await expect(g).toBeVisible();
    await g.getByRole("radio", { name: new RegExp(a) }).check();
  }
  await ex.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  await ex.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(ex.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await ex.context().close();
  // 채점 관리: 자동 채점 2/3 → [채점하기] → 확정 → 새로 고침
  await press(dside(page, "채점 관리"));
  await idle(page);
  const gl = page.getByTestId("diag-grading");
  await expect(gl.locator("tr", { hasText: MINE[1] })).toContainText("2 / 3");
  await press(gl.locator("tr", { hasText: MINE[1] }).getByRole("button", { name: "채점하기" }));
  const g = dlg(page, "채점");
  await idle(page);
  await shot(page, "진단_채점창");
  await press(g.getByTestId("diag-grade-confirm"));
  await expect(toast(page)).toContainText("확정했습니다.");
  if (await g.isVisible()) await press(g.locator(".df").getByRole("button", { name: "닫기" }));
  await page.reload(); await idle(page);
  await expect(gl.locator("tr", { hasText: MINE[1] })).toContainText(/2 \/ 3.*확정/);
  await clean(page, "채점 관리");
  done("3b. 학생 제출 뒤 채점 관리 → 채점하기 → 확정", "새로 고친 뒤 확정");
  await press(dside(page, "성적표"));
  await idle(page);
  await press(page.getByTestId("diag-report-list").locator("tr", { hasText: MINE[1] }).getByRole("button", { name: "보기" }));
  const v = dlg(page, "진단 성적표");
  await expect(v.locator(".pv-pages")).toContainText(MINE[1]);
  await idle(page);
  const kpi = (await v.locator(".dr-kpi").innerText()).replace(/\s+/g, " ");
  expect(kpi).toContain("총점 2 / 3");
  expect(await v.innerText()).not.toMatch(/NaN|undefined/);
  await shot(page, "진단_성적표");
  await page.keyboard.press("Escape");
  done("3c. 성적표 보기", "-", kpi.slice(0, 80));
  await press(dside(page, "점수 직접 넣기"));
  await idle(page);
  await type(page.getByTestId("diag-man-name"), "가상하루종이");
  const gr = page.locator("select[data-testid=diag-man-grade]");
  if (await gr.count()) await pick(gr, "중2"); else await type(page.getByTestId("diag-man-grade"), "중2");
  await press(page.getByTestId("diag-man-sections"));
  for (const [k, val] of [["듣기", "2"], ["문법", "1"]]) await type(page.getByLabel(`${k} 점수`), val);
  await press(page.getByTestId("diag-man-save"));
  await expect(toast(page)).toContainText(/넣었습니다|저장/);
  await page.reload(); await idle(page);
  await expect(page.getByTestId("diag-man-list")).toContainText("가상하루종이");
  await clean(page, "점수 직접 넣기");
  await shot(page, "진단_수동입력_목록");
  done("3d. 점수 직접 넣기(영역별 두 칸) → 넣기", "새로 고친 뒤 목록에 남음");
});

test("4 내신: 성적 입력 둘 → 새로 고침 · 둘째 센터 학생은 고르기에 없음 → 홈 수 = 화면", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "내신"));
  await expect(page.getByLabel("학년도")).toBeVisible({ timeout: 30_000 });
  await idle(page);
  const centerSel = await page.getByRole("group", { name: "조건" }).getByLabel("센터").count();
  await shot(page, "내신_첫화면");
  const sc: Record<string, string> = { [MINE[0]]: "91", [MINE[2]]: "87.5" };
  let offered = "";
  for (const [nm, v] of Object.entries(sc)) {
    await pick(page.getByLabel("새 줄 학교").first(), { label: SCH });
    await pick(page.getByLabel("새 줄 학년").first(), "2");
    await type(page.getByLabel("새 줄 이름").first(), "가상하루");
    await expect(page.getByRole("option", { name: /^가상하루[갑을병정]/ }), "선생님 센터 셋만(둘째 센터 정은 없음)").toHaveCount(MINE.length);
    offered = (await page.getByRole("option", { name: /^가상하루[갑을병정]/ }).evaluateAll((os) => os.map((x) => (x.textContent ?? "").trim().split(/\s+/)[0]))).join(" / ");
    await type(page.getByLabel("새 줄 이름").first(), nm);
    await press(page.getByRole("option", { name: new RegExp(`^${nm}`) }).first());
    const cell = page.getByLabel(`${SCH} 중2 ${nm} 점수`);
    await type(cell, v);
    await cell.blur();
    await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  }
  console.log("이름 고르기:", offered);
  expect(offered, "둘째 센터 학생은 고르기에 없음").not.toContain(OTHER);
  await page.reload(); await idle(page);
  for (const [nm, v] of Object.entries(sc)) await expect(page.getByLabel(`${SCH} 중2 ${nm} 점수`)).toHaveValue(v);
  await clean(page, "내신 성적 입력");
  await shot(page, "내신_입력_새로고침뒤");
  done("4a. 내신 → 새 줄 × 2(학교 · 학년 · 이름 · 점수)", "새로 고친 뒤 남음", `센터 고르기 칸 ${centerSel}개 · 이름 고르기: ${offered}`);
  const card = await homeKey(page, '.pg[data-key="naesin"]');
  console.log("홈 내신:", card);
  expect(card, "홈 내신 점수 줄 = 넣은 둘").toMatch(/2\s*\/|점수 넣은 줄 2건|2줄/);
  done("4b. 홈 내신 칸", "-", card);
});

test("5 생기부 · 자소서 · 면접 · 지원·합격: 선생님 센터 학생 셋만 · 학생 열기", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  const got: string[] = [];
  for (const [menu, path] of [["생기부", "record"], ["자소서", "essay"], ["면접", "interview"], ["지원·합격", "apply"]]) {
    await press(top(page, menu));
    await idle(page);
    let t = (await rows(page).allInnerTexts()).join("\n");
    if (!MINE.some((x) => t.includes(x))) { await page.goto(`/#/${WS}/${path}?y=all`); await idle(page); t = (await rows(page).allInnerTexts()).join("\n"); }
    const mine = MINE.filter((x) => t.includes(x)).length;
    const centerF = await page.locator(".content").getByLabel("센터", { exact: true }).count();
    got.push(`${menu} ${mine}명 · 정 ${t.includes(OTHER) ? "보임" : "없음"} · 센터 거르기 ${centerF}`);
    await clean(page, menu);
    await shot(page, `입시_${menu}_목록`);
    expect(t, `${menu}: 둘째 센터 학생 안 보임`).not.toContain(OTHER);
    expect(mine, `${menu}: 셋 다 보임`).toBe(MINE.length);
  }
  done("5a. 위 메뉴 넷 목록", "-", got.join(" | "));
  // 지원·합격 목록 → 학생 이름 → 학생 화면 [지원·합격에서 넣기] → 그 학생 줄만 → 서류 전형 '합' → 새로 고침
  const p0 = await homeKey(page, '.ht-g[data-key="adm_pass"]');
  await page.goto(`/#/${WS}/apply?y=all`); await idle(page);
  await press(rows(page).filter({ hasText: MINE[0] }).first().getByText(MINE[0], { exact: true }).first());
  await expect(page.locator(".content").getByRole("link", { name: "지원·합격에서 넣기" }).first()).toBeVisible();
  await shot(page, "입시_지원합격_학생");
  await press(page.locator(".content").getByRole("link", { name: "지원·합격에서 넣기" }).last());
  await idle(page);
  await expect(page).toHaveURL(/apply[?].*s=/);
  await expect(rows(page)).toHaveCount(1);
  const k1 = () => page.getByLabel(new RegExp(`${MINE[0]}.* 서류 전형 합불$`));
  await pick(k1(), "합");
  await expect(page.locator(".head")).toContainText("저장됨");
  await page.reload(); await idle(page);
  await expect(k1()).toHaveValue("합");
  await clean(page, "지원·합격 한 학생");
  await shot(page, "입시_지원합격_한학생_합");
  done("5b. 지원·합격 → 학생 → [지원·합격에서 넣기] → 서류 전형 합", "새로 고친 뒤 남음", decodeURIComponent(page.url().replace(/^.*#/, "#")));
  const p1 = await homeKey(page, '.ht-g[data-key="adm_pass"]');
  done("5c. 홈 결과 안 넣은 학생 묶음", "-", `앞: ${p0 || "없음"} / 뒤: ${p1 || "없음"}`);
  expect(BAD, "500 · 화면 오류").toEqual([]);
});
