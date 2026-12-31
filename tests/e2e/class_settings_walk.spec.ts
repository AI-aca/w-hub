// 원장(관리) 실전특강 설정 › 평가·경보 기준 걷기(1707x897): 틀린 칸 표시(화면 · 서버) · [저장] 전 확인 창(총괄 결정 12-23) · 새로 고침 · 바뀐 내역,
//   그리고 물은 뒤 저장하면 이미 쌓인 평가(evalClass)가 다시 계산되는지. 자료는 모두 가상(click_audit_seed 의 보통 묶음).
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { call, seedBase, seedNormal, type J } from "./click_audit_seed";
import { API, WEB } from "./urls";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_settings_walk`;
const S: J = {};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 이 반 평가 줄의 숫자 칸만(학생 이름 → 숫자 칸들) */
async function evalNums(rq: import("@playwright/test").APIRequestContext): Promise<Record<string, Record<string, number>>> {
  const r = await call(rq, S.owner, "evalClass", { term_id: S.term, class_id: S.cls }, S.ws);
  const out: Record<string, Record<string, number>> = {};
  for (const row of r.rows as J[]) {
    const nums: Record<string, number> = {};
    const walk = (o: J, p: string) => { for (const [k, v] of Object.entries(o ?? {})) { if (typeof v === "number" && !/id$|^rank_grp$/.test(k)) nums[p + k] = v; else if (v && typeof v === "object" && !Array.isArray(v)) walk(v, `${p}${k}.`); } };
    walk(row, "");
    out[String(row.name ?? row.student_id)] = nums;
  }
  return out;
}

test.beforeAll(() => { resetDb(); });

test("준비: 보통 묶음(과정 · 학기 · 반 둘 · 학생 · 지난 모의고사 · 기록)", async ({ request }) => {
  test.setTimeout(600_000);
  const { owner, me } = await seedBase(request);
  const n = await seedNormal(request, owner, me);
  S.owner = owner; S.ws = n.wsA; S.term = n.term;
  const m = await call(request, owner, "classMeta", {}, S.ws);
  S.cls = (m.classes as J[])[0].id;
  S.before = await evalNums(request);
  expect(Object.keys(S.before).length, "평가 줄이 있어야 비교가 뜻이 있다").toBeGreaterThan(0);
});

test("평가·경보 기준: 틀린 값 · 합 100 · [저장] · 새로 고침 · 이미 쌓인 평가가 바뀌는지", async ({ page, request }) => {
  test.setTimeout(480_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  await idle(page);
  const card = page.locator(".card").filter({ has: page.locator("b", { hasText: "항목 가중치" }) });
  await expect(card).toBeVisible({ timeout: 30_000 });
  const w = card.locator("input[type=number]");
  const save = page.getByRole("button", { name: "저장", exact: true });
  const vals = async () => Promise.all((await w.all()).map((x) => x.inputValue()));
  S.w0 = await vals();
  const drop0 = page.getByRole("button", { name: "고친 것 버리기" });
  await expect(drop0, "고친 것이 없으면 꺼짐").toBeDisabled();
  await shot(page, "01_평가기준_처음");

  // 1) 합이 100 이 아니면 [저장]이 꺼지고 까닭이 보임
  await w.nth(0).fill(String(Number(S.w0[0]) + 5));
  await expect(page.getByText(/항목 가중치 합이 100 이어야 저장됩니다/)).toBeVisible();
  await expect(save).toBeDisabled();
  await shot(page, "02_합100아님_저장꺼짐");

  // 2) 음수로 합 100 을 맞추면 그 칸에 빨간 테두리 · 틀린 칸 글 · [저장] 꺼짐(화면). 서버도 칸 이름으로 막음
  await page.getByRole("button", { name: "고친 것 버리기" }).click();
  await w.nth(0).fill(String(Number(S.w0[0]) + 10));
  await w.nth(1).fill(String(Number(S.w0[1]) - 10)); // 둘째 칸(교재)이 5 이면 -5, 합은 그대로 100
  await expect(w.nth(1)).toHaveAttribute("aria-invalid", "true");
  await expect(w.nth(0)).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator("#rules-bad-why")).toHaveText("틀린 칸: 항목 가중치 교재 칸은 0~100 사이 수로 넣어 주세요.");
  await expect(save).toBeDisabled();
  await shot(page, "03_음수_가중치_칸표시");
  const cid = (await call(request, S.owner, "classMeta", {}, S.ws)).courses[0].id;
  const g = await call(request, S.owner, "rulesGet", { course_id: cid }, S.ws);
  S.used = g.used;
  const neg = await (await request.post(API, { headers: { origin: WEB }, data: { action: "rulesSave", token: S.owner, ws: S.ws, course_id: cid, ...g.rules, weights: { ...g.rules.weights, att: Number(g.rules.weights.att) + 10, book: Number(g.rules.weights.book) - 10 } } })).json();
  expect([neg.ok, neg.error], "서버도 칸 이름으로 막음").toEqual([false, "항목 가중치 교재 칸은 0~100 사이 수로 넣어 주세요."]);
  await page.getByRole("button", { name: "고친 것 버리기" }).click();
  expect(await vals(), "고친 것 버리기 → 처음 값").toEqual(S.w0);
  await expect(drop0, "버리면 다시 꺼짐").toBeDisabled();

  // 3) 바른 값: 첫 칸 +5, 마지막 칸 -5(합 100 그대로) → [저장] → 확인 창(학기 · 학생 수) → [취소]면 저장 안 함 → 다시 [저장] → [바꾸기]
  expect(S.used?.students, "보통 묶음에 기록이 있는 학생").toBeGreaterThan(0);
  const last = S.w0.length - 1;
  await w.nth(0).fill(String(Number(S.w0[0]) + 5));
  await w.nth(last).fill(String(Number(S.w0[last]) - 5));
  await expect(save).toBeEnabled();
  await save.click();
  const ask = page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" });
  await expect(ask).toContainText(`바꾼 기준(항목 가중치)으로 이 과정에 이미 기록이 있는 ${S.used.terms}개 학기 · 학생 ${S.used.students}명의 평가 점수(과목 점수 · 수학 평균 · 과학 평균 · 총점)가 다시 계산됩니다`);
  await page.waitForTimeout(500); // 창이 다 열린 뒤 찍는다
  await shot(page, "04_저장_확인창");
  await ask.getByRole("button", { name: "취소" }).click();
  expect((await evalNums(request)), "취소하면 평가 그대로").toEqual(S.before);
  await save.click();
  await ask.getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("저장했습니다.", { timeout: 15_000 });
  await page.reload(); await idle(page);
  await expect(card).toBeVisible({ timeout: 30_000 });
  const after = await vals();
  expect(after[0], "새로 고쳐도 남음(첫 칸)").toBe(String(Number(S.w0[0]) + 5));
  expect(after[last], "새로 고쳐도 남음(마지막 칸)").toBe(String(Number(S.w0[last]) - 5));

  // 4) 이미 쌓인 평가가 바뀌었는가(같은 학기 · 같은 반)
  const now = await evalNums(request);
  const diff: string[] = [];
  for (const [n, o] of Object.entries(S.before as Record<string, Record<string, number>>)) {
    for (const [k, v] of Object.entries(o)) if (now[n]?.[k] !== v) diff.push(`${n}.${k}: ${v} → ${now[n]?.[k]}`);
  }
  console.log("가중치 칸:", JSON.stringify(S.w0), "→", JSON.stringify(after));
  console.log("걸리는 기록:", JSON.stringify(S.used));
  console.log(`바뀐 평가 값 ${diff.length}개:`, JSON.stringify(diff.slice(0, 12)));
  expect(diff.length, "물은 뒤 저장하면 평가가 다시 계산됨").toBeGreaterThan(0);

  // 5) [바뀐 내역]에 앞 값 → 새 값
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody")).toContainText("평가·경보 기준");
  await shot(page, "05_바뀐내역");

});

test("학기마다 다른 기준(0047): 학기를 골라 저장 → 그 학기만 바뀜(주간 기록 칸 · 환산 글 · 평가) · 과정 공통은 그대로 · 되돌리기", async ({ page, request }) => {
  test.setTimeout(480_000);
  const cid = (await call(request, S.owner, "classMeta", {}, S.ws)).courses[0].id;
  await call(request, S.owner, "rulesSave", { course_id: cid, ...(await call(request, S.owner, "rulesGet", { course_id: cid }, S.ws)).rules, mock_mode: "subject", act_mode: "count", test_mode: "week" }, S.ws);
  const base = await evalNums(request);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  // 주간 기록을 먼저 열어 둔다(기준을 바꾼 뒤 받아 둔 옛 표가 남지 않는지 보려고)
  await page.goto(`/#/${S.ws}/class/${S.term}/week/now`);
  await idle(page);
  const heads = page.getByRole("table", { name: /주간 기록 표$/ }).locator("thead");
  await expect(heads).toContainText("발표(횟수)", { timeout: 30_000 });
  await expect(page.getByTestId("week-way")).toHaveText("이 학기는 발표를 횟수로, 테스트를 점수로 넣습니다."); // 표 바로 위 한 줄도 같은 기준에서
  await expect(page.locator(".main")).toContainText("과제 점수: A 100점");

  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  await idle(page);
  const at = page.getByLabel("기준을 쓸 곳", { exact: true }), why = page.getByTestId("rules-at-why");
  await expect(at).toHaveValue("0", { timeout: 30_000 });
  await expect(why).toContainText("모든 학기가 아래 기준을 씁니다");
  // 고친 값이 있으면 옮기기 전에 묻는다
  const card = (t: string) => page.locator(".card").filter({ has: page.locator(".ch b", { hasText: new RegExp(`^${t}$`) }) });
  await card("노트 미흡 감점").locator("input").fill("7");
  await at.selectOption(String(S.term));
  const drop = page.getByRole("dialog", { name: "고친 것 버리기" });
  await drop.getByRole("button", { name: "취소" }).click();
  await expect(at).toHaveValue("0");
  await expect(card("노트 미흡 감점").locator("input"), "취소하면 고치던 값 그대로").toHaveValue("7");
  await at.selectOption(String(S.term));
  await drop.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(why).toContainText("이 학기만의 기준이 생깁니다");

  // 엑셀 비율(모의 35 · 복습 25 · 과제 15 · 태도 10 · 출결 · 교재 · 적극성 5)과 엑셀 셈 방식을 이 학기에만
  const w = card("항목 가중치").locator("input[type=number]");
  for (const [i, v] of [5, 5, 10, 5, 15, 25, 35].entries()) await w.nth(i).fill(String(v));
  const modes = card("셈 방식").locator("select");
  for (const [i, v] of ["avg", "grade", "review"].entries()) await modes.nth(i).selectOption(v);
  await card("과제 등급 → 점수").locator("input").nth(1).fill("70");
  await expect(card("감점 · 가점").locator("input").first(), "정하지 않으면 고정값").toHaveValue("5");
  await card("감점 · 가점").getByLabel("결석 1번마다 뺌").fill("10"); // 0048
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" });
  await expect(ask).toContainText("으로 이 학기(");
  await ask.getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(why).toContainText("이 학기의 주간 기록 · 평가 · 관리 대상 · 학생 리포트만", { timeout: 15_000 });
  await expect(at.locator("option:checked")).toContainText("따로 정함");
  await shot(page, "06_학기기준_저장");
  await card("감점 · 가점").scrollIntoViewIfNeeded(); await shot(page, "06b_감점가점");
  expect(await evalNums(request), "이 학기 평가가 다시 계산됨").not.toEqual(base);

  // 열어 둔 적 있는 주간 기록도 새 셈 방식의 칸 · 환산 글로
  await page.goto(`/#/${S.ws}/class/${S.term}/week/now`);
  await expect(heads).toContainText("수업 참여(A~C)", { timeout: 30_000 });
  await expect(page.locator(".main")).toContainText("B 70");
  await expect(page.locator(".main")).toContainText("과제 점수: A 100점 · B 70점");
  await shot(page, "07_학기기준_주간기록");
  // 과정 공통 · 다른 학기는 그대로
  const other = (await call(request, S.owner, "classMeta", {}, S.ws)).terms.find((t: J) => t.course_id === cid && t.id !== S.term);
  for (const b of [{ course_id: cid }, { term_id: other.id }]) {
    const g = await call(request, S.owner, "rulesGet", b, S.ws);
    expect([g.rules.own, g.rules.act_mode, g.rules.hw_scale.B, g.rules.points.abs, g.own_terms]).toEqual([false, "count", 60, 5, [S.term]]);
  }

  // 새로 열면 따로 정한 학기의 기준으로 열린다 → 되돌리면 과정 공통
  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  await page.reload(); await idle(page);
  await expect(at).toHaveValue(String(S.term), { timeout: 30_000 });
  await expect(w.nth(6)).toHaveValue("35");
  await expect(card("감점 · 가점").getByLabel("결석 1번마다 뺌")).toHaveValue("10");
  await page.getByRole("button", { name: "과정 공통으로 되돌리기" }).click();
  await page.getByRole("dialog", { name: "과정 공통 기준으로 되돌리기" }).getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(why).toContainText("이 학기는 지금 과정 공통 기준을 씁니다", { timeout: 15_000 });
  expect(await evalNums(request), "되돌리면 처음 값").toEqual(base);
});

test("기준을 쓸 곳을 바꿔 받는 동안에는 칸 · [저장]이 없음(친 값이 답에 덮여 사라지지 않게) · 또 바꾸면 늦게 온 앞 답은 버림 · 받은 뒤 친 값은 저장됨", async ({ page, request }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  const at = page.getByLabel("기준을 쓸 곳", { exact: true }), beh = page.locator(".rules").getByLabel("태도 점수");
  await expect(at).toBeVisible({ timeout: 30_000 });
  await idle(page);
  const save = page.getByRole("button", { name: "저장", exact: true }), T = String(S.term), get = async (b: J) => (await call(request, S.owner, "rulesGet", b, S.ws)).rules as J;
  const cid = (await call(request, S.owner, "classMeta", {}, S.ws)).courses[0].id, before = await get({ course_id: cid });
  // 답마다 붙들어 둔다: 부른 차례대로 하나씩 놓아준다
  const held: (() => void)[] = [];
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "rulesGet") await new Promise<void>((ok) => { held.push(ok); }); await r.continue(); });
  if ((await at.inputValue()) !== "0") { await at.selectOption("0"); await expect.poll(() => held.length, { timeout: 15_000 }).toBe(1); held.shift()!(); await expect(beh).toBeVisible({ timeout: 30_000 }); }
  await at.selectOption(T);
  await expect.poll(() => held.length, { timeout: 15_000 }).toBe(1);
  await expect(beh, "답을 기다리는 동안 칠 칸이 없음").toHaveCount(0);
  await expect(save, "[저장]도 없음").toHaveCount(0);
  await expect(page.locator(".main .loading").first()).toContainText("불러오는 중");
  // 받는 중에 과정 공통으로 또 바꿈 → 뒤에 고른 것의 답이 먼저, 앞에 고른 것(학기)의 답이 늦게 옴
  await at.selectOption("0");
  await expect.poll(() => held.length, { timeout: 15_000 }).toBe(2);
  held[1]();
  await expect(beh).toBeVisible({ timeout: 30_000 });
  await expect(at).toHaveValue("0");
  await beh.fill("9");
  held[0]();
  await page.waitForTimeout(1500);
  await expect(at, "늦게 온 앞 답은 버림").toHaveValue("0");
  await expect(beh, "친 값 그대로").toHaveValue("9");
  await page.unroute(API);
  // 학기로 옮겨 답을 받은 뒤 친 값이 그대로 저장됨 · 과정 공통은 그대로
  await at.selectOption(T);
  await page.getByRole("dialog", { name: "고친 것 버리기" }).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(beh).toBeVisible({ timeout: 30_000 });
  await expect(at, "커서는 고른 칸으로").toBeFocused();
  const pen = page.locator(".rules").getByLabel("1회당");
  await pen.fill("4");
  await save.click();
  await page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(page.getByTestId("rules-at-why")).toContainText("이 학기의 주간 기록", { timeout: 30_000 });
  expect(Number((await get({ course_id: cid, term_id: S.term })).note_penalty)).toBe(4);
  expect((await get({ course_id: cid })).note_penalty, "과정 공통은 그대로").toEqual(before.note_penalty);
  await call(request, S.owner, "rulesTermClear", { term_id: S.term, from: await get({ course_id: cid, term_id: S.term }) }, S.ws);
});
