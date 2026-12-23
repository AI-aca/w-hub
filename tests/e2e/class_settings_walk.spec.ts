// 원장(관리) 실전특강 설정 › 평가·경보 기준 걷기(1707x897): 틀린 값 · [저장] · 새로 고침 · 확인 창,
//   그리고 기준을 바꾸면 이미 쌓인 평가(evalClass)가 묻지 않고 바뀌는지. 자료는 모두 가상(click_audit_seed 의 보통 묶음).
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { call, seedBase, seedNormal, type J } from "./click_audit_seed";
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
  test.setTimeout(300_000);
  const { owner, me } = await seedBase(request);
  const n = await seedNormal(request, owner, me);
  S.owner = owner; S.ws = n.wsA; S.term = n.term;
  const m = await call(request, owner, "classMeta", {}, S.ws);
  S.cls = (m.classes as J[])[0].id;
  S.before = await evalNums(request);
  expect(Object.keys(S.before).length, "평가 줄이 있어야 비교가 뜻이 있다").toBeGreaterThan(0);
});

test("평가·경보 기준: 틀린 값 · 합 100 · [저장] · 새로 고침 · 이미 쌓인 평가가 바뀌는지", async ({ page, request }) => {
  test.setTimeout(300_000);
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

  // 2) 음수로 합 100 을 맞추면? (칸은 min=0 이지만 손으로 넣을 수 있음) → 서버가 막는지
  await page.getByRole("button", { name: "고친 것 취소" }).click();
  await w.nth(0).fill(String(Number(S.w0[0]) + 10));
  await w.nth(1).fill(String(Number(S.w0[1]) - 10)); // 둘째 칸이 5 이면 -5, 합은 그대로 100
  S.negSum = (await page.locator(".card .ch .note").filter({ hasText: "합 " }).first().innerText()).trim();
  if (await save.isEnabled()) {
    await save.click();
    await expect(page.locator("#toasts .toast")).toHaveCount(1, { timeout: 15_000 });
    S.negToast = (await page.locator("#toasts").innerText()).trim();
  } else S.negToast = "(저장 꺼짐)";
  await shot(page, "03_음수_가중치");
  await page.getByRole("button", { name: "고친 것 취소" }).click();
  expect(await vals(), "고친 것 취소 → 처음 값").toEqual(S.w0);

  // 3) 바른 값: 첫 칸 +5, 마지막 칸 -5(합 100 그대로) → [저장]. 확인 창이 뜨는지 본 그대로 적는다
  const last = S.w0.length - 1;
  await w.nth(0).fill(String(Number(S.w0[0]) + 5));
  await w.nth(last).fill(String(Number(S.w0[last]) - 5));
  await expect(save).toBeEnabled();
  await save.click();
  S.dialog = await page.locator("dialog[open]").count();
  await expect(page.locator("#toasts")).toContainText("저장했습니다.", { timeout: 15_000 });
  await shot(page, "04_저장");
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
  console.log("음수 가중치:", S.negSum, "|", S.negToast);
  console.log("저장 때 확인 창:", S.dialog);
  console.log(`바뀐 평가 값 ${diff.length}개:`, JSON.stringify(diff.slice(0, 12)));

});
