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

  // 3) 바른 값: 첫 칸 +5, 마지막 칸 -5(합 100 그대로) → [저장] → 확인 창(학기 · 학생 수) → [취소]면 저장 안 함 → 다시 [저장] → [바꾸기]
  expect(S.used?.students, "보통 묶음에 기록이 있는 학생").toBeGreaterThan(0);
  const last = S.w0.length - 1;
  await w.nth(0).fill(String(Number(S.w0[0]) + 5));
  await w.nth(last).fill(String(Number(S.w0[last]) - 5));
  await expect(save).toBeEnabled();
  await save.click();
  const ask = page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" });
  await expect(ask).toContainText(`바꾼 기준(항목 가중치)으로 이 과정에 이미 기록이 있는 ${S.used.terms}개 학기 · 학생 ${S.used.students}명의 평가 점수(과목 종합 · 수학 · 과학 · 최종)가 다시 계산됩니다`);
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
