// 설정 걷기 3(1707x897) — 코드로만 보던 설정 화면을 원장 계정으로 연다: 실전특강 설정(과정 · 학기 · 과목 · 반) · 평가·경보 기준의 리포트 기간 ·
//   자소서 설정 · 면접 설정(작업공간 A · B) · 온라인 진단 설정의 다른 탭(세부영역·고유명사 · 학급 평균 · AI 지시문).
//   볼 것: 칸 목록(종류 · 범위) · 첫 [고치기] 창 · 숫자 칸에 틀린 값(-1 · 아주 큰 수 · 글자)을 넣고 칸을 떠났을 때 무슨 일이 생기는지. 자료는 모두 가상.
//   본 것은 results.jsonl 로 남긴다(보고 표용). 막지 못하는 곳을 찾는 걷기라, 무엇이 보였는지만 남기고 막혔는지는 단정하지 않는다.
import { appendFileSync, mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { call, seedBase, seedNormal, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000, viewport: { width: 1707, height: 897 } });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/settings_walk3`;
const S: J = {};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 60_000 });

/** 화면 글에서 작업공간 · 씨앗 센터 이름을 가명으로 바꾼다(사진용 — 이름은 DB 에서 받음) */
async function mask(page: Page) {
  await page.evaluate((pairs: [string, string][]) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let t = n.nodeValue ?? "";
      for (const [a, b] of pairs) if (a && t.includes(a)) t = t.split(a).join(b);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
  }, S.pairs as [string, string][]);
}
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await mask(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
const note = (step: string, value: string, saw: string) => {
  mkdirSync(OUT, { recursive: true });
  appendFileSync(`${OUT}/results.jsonl`, JSON.stringify({ step, value, saw }) + "\n");
  console.log(`[걷기] ${step} «${value}» → ${saw}`);
};
async function seen(page: Page): Promise<string> {
  const read = async () => {
    const t = await page.locator("[role=alert]:visible, #toasts .toast:visible, .fld .err:visible, [aria-invalid=true]:visible, dialog[open] h2:visible, dialog[open] h3:visible, [role=dialog] h2:visible")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-invalid") === "true" ? `틀린 칸 표시: ${e.getAttribute("aria-label") ?? ""}` : (e as HTMLElement).innerText));
    return [...new Set(t.map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean))].join(" | ");
  };
  for (let i = 0; i < 15; i++) { const r = await read(); if (r) { await page.waitForTimeout(400); return await read(); } await page.waitForTimeout(200); }
  return "";
}
const clear = (page: Page) => page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
/** 본문 칸 목록(이름 · 종류 · 범위 · 글자 수 제한) */
async function controls(page: Page, scope = ".content"): Promise<string> {
  const xs = await page.locator(`${scope} input:visible, ${scope} select:visible, ${scope} textarea:visible`).evaluateAll((els) => els.map((e) => {
    const i = e as HTMLInputElement;
    const lab = i.getAttribute("aria-label") || i.closest("label")?.textContent || i.placeholder || i.name || "";
    const lim = [i.min && `min ${i.min}`, i.max && `max ${i.max}`, i.maxLength > 0 && `최대 ${i.maxLength}자`].filter(Boolean).join(" ");
    return `${lab.trim().replace(/\s+/g, " ").slice(0, 30)}(${e.tagName === "INPUT" ? i.type : e.tagName.toLowerCase()}${lim ? ` ${lim}` : ""})`;
  }));
  return xs.length ? `${xs.length}칸: ${[...new Set(xs)].slice(0, 30).join(" · ")}` : "칸 없음";
}
/** 보이는 숫자 칸마다 틀린 값을 넣고 칸을 떠난 뒤 보인 것 · 칸에 남은 값을 적고, 원래 값으로 되돌린다(저장 단추는 누르지 않음) */
async function badNums(page: Page, where: string, scope = ".content", most = 3) {
  const nums = page.locator(`${scope} input[type=number]:visible:enabled, ${scope} input[inputmode=decimal]:visible:enabled, ${scope} input[inputmode=numeric]:visible:enabled`);
  const n = Math.min(await nums.count(), most);
  for (let i = 0; i < n; i++) {
    const x = nums.nth(i);
    const lab = (await x.getAttribute("aria-label")) ?? `${i + 1}번째 숫자 칸`;
    const orig = await x.inputValue();
    for (const v of ["-1", "99999999"]) {
      await clear(page);
      await x.fill(v); await x.blur();
      note(`${where} 숫자 칸`, `${lab} = ${v}`, `${await seen(page) || "안내 없음"} · 칸 값 ${await x.inputValue()}`);
    }
    await x.fill(orig); await x.blur();
  }
  if (!n) note(`${where} 숫자 칸`, "-", "숫자 칸 없음");
}
async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
}
/** 열린 창 하나를 닫는다(묻기 창이 뜨면 [닫기]·[취소] 쪽) */
async function closeDialog(page: Page) {
  const d = page.getByRole("dialog").last();
  if (!(await d.isVisible())) return;
  const btn = d.getByRole("button", { name: /^(취소|닫기)$/ }).first();
  if (await btn.isVisible()) await btn.click(); else await page.keyboard.press("Escape");
  const q = page.getByRole("dialog", { name: "닫을까요?" });
  if (await q.isVisible().catch(() => false)) await q.getByRole("button").filter({ hasText: /닫기|버리기|나가기/ }).first().click();
}

test.beforeAll(() => { resetDb(); });

test("준비: 보통 묶음 · 사진 가림 이름", async ({ request }) => {
  test.setTimeout(600_000);
  const { owner, me } = await seedBase(request);
  const n = await seedNormal(request, owner, me);
  S.owner = owner; S.ws = n.wsA; S.term = n.term;
  const m = await call(request, owner, "me", {}, S.ws);
  const ws = (m.workspaces as J[]).map((w) => String(w.name));
  const centers = (m.centers as J[]).map((c) => String(c.name));
  S.pairs = [...ws.map((x, i) => [x, `작업공간 ${"AB"[i] ?? i}`]), ...centers.filter((x) => x.length > 1 && !x.startsWith("가상")).map((x, i) => [x, `센터 ${i + 1}`])];
});

test("실전특강 설정 › 과정 · 학기 · 과목 · 반: 칸 · 첫 고치기 창 · 틀린 숫자", async ({ page }) => {
  test.setTimeout(480_000);
  await owner(page);
  await page.goto(`/#/${S.ws}/class/${S.term}/setup`);
  await idle(page);
  await expect(page.getByRole("table").first()).toBeVisible({ timeout: 60_000 });
  await shot(page, "01_실전특강설정_과정반");
  note("실전특강 설정", "본문", await controls(page));
  for (const kind of ["과정", "학기", "과목", "반"]) {
    const t = page.getByRole("table", { name: `${kind} 목록` });
    if (!(await t.isVisible().catch(() => false))) { note(`${kind} 고치기`, "-", "표 없음"); continue; }
    const ed = t.getByRole("button", { name: / 고치기$/ }).first();
    if (!(await ed.isVisible().catch(() => false))) { note(`${kind} 고치기`, "-", "고치기 단추 없음"); continue; }
    await ed.click();
    const d = page.getByRole("dialog").last();
    await expect(d).toBeVisible();
    note(`${kind} 고치기 창`, (await d.getByRole("heading").first().innerText().catch(() => "")).trim(), await controls(page, "dialog[open]"));
    await shot(page, `02_${kind}_고치기창`);
    await badNums(page, `${kind} 고치기 창`, "dialog[open]");
    // 이름 칸을 비우고 저장 → 무엇이 보이는지
    const name = d.locator("input[type=text]:visible, input:not([type]):visible").first();
    if (await name.isVisible().catch(() => false)) {
      await name.fill(""); await clear(page);
      const sv = d.getByRole("button", { name: /^저장/ }).first();
      if (await sv.isEnabled().catch(() => false)) { await sv.click(); note(`${kind} 이름 비우고 저장`, "(빈 값)", await seen(page) || "안내 없음"); }
      else note(`${kind} 이름 비우고 저장`, "(빈 값)", "저장 단추 꺼짐");
    }
    await closeDialog(page);
  }
});

test("평가·경보 기준 › 리포트 기간: 칸 · 고치기 · 빈 이름", async ({ page }) => {
  test.setTimeout(480_000);
  await owner(page);
  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  await idle(page);
  const card = page.locator("[data-card=report-periods]");
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.scrollIntoViewIfNeeded();
  await shot(page, "03_리포트기간");
  note("리포트 기간", "카드 글", (await card.innerText()).replace(/\s+/g, " ").slice(0, 200));
  const ed = card.getByRole("button", { name: "고치기" });
  if (await ed.isVisible().catch(() => false)) {
    await ed.click();
    note("리포트 기간 고치기", "칸", await controls(page, "[data-card=report-periods]"));
    const nm = card.locator("input[type=text]:visible, input:not([type]):visible").first();
    if (await nm.isVisible().catch(() => false)) {
      await nm.fill(""); await clear(page);
      const sv = card.getByRole("button", { name: /저장/ }).first();
      if (await sv.isEnabled().catch(() => false)) { await sv.click(); note("리포트 기간 이름 비우고 저장", "(빈 값)", await seen(page) || "안내 없음"); }
      else note("리포트 기간 이름 비우고 저장", "(빈 값)", "저장 단추 꺼짐");
      await shot(page, "04_리포트기간_빈이름");
    }
  } else note("리포트 기간 고치기", "-", "고치기 단추 없음(기간 없음 또는 권한)");
});

for (const [ws, wsName] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  for (const [part, title] of [["essay", "자소서 설정"], ["interview", "면접 설정"]] as const) {
    test(`${title}(작업공간 ${wsName}): 칸 · 첫 고치기 창 · 틀린 숫자`, async ({ page }) => {
      test.setTimeout(480_000);
      await owner(page);
      await page.goto(`/#/${ws}/${part}/settings`);
      await idle(page);
      await expect(page.locator(".content .card").first()).toBeVisible({ timeout: 60_000 });
      await shot(page, `05_${title}_${wsName}`);
      note(`${title} ${wsName}`, "본문", await controls(page));
      const ed = page.locator(".content").getByRole("button", { name: /^고치기$|고치기$/ }).first();
      if (await ed.isVisible().catch(() => false)) {
        await ed.click();
        const d = page.getByRole("dialog").last();
        if (await d.isVisible().catch(() => false)) {
          note(`${title} ${wsName} 첫 고치기 창`, (await d.getByRole("heading").first().innerText().catch(() => "")).trim(), await controls(page, "dialog[open]"));
          await shot(page, `06_${title}_${wsName}_고치기창`);
          await badNums(page, `${title} ${wsName} 고치기 창`, "dialog[open]", 2);
          // 글자수 -1 로 저장해 본다(저장 단추 이름이 '저장'으로 시작하지 않아 이름 끝으로 찾음)
          const lim = d.locator("input[type=number]:visible").first(), sv = d.getByRole("button", { name: /저장$/ }).first();
          if (await lim.isVisible().catch(() => false) && await sv.isVisible().catch(() => false)) {
            await lim.fill("-1"); await clear(page); await sv.click();
            note(`${title} ${wsName} 글자수 -1 저장`, "1번 글자수 -1", await seen(page) || "안내 없음");
            await shot(page, `06b_${title}_${wsName}_글자수음수`);
          }
          await closeDialog(page);
        } else note(`${title} ${wsName} 첫 고치기`, "-", "창이 아니라 그 자리에서 고침");
      } else note(`${title} ${wsName} 고치기`, "-", "고치기 단추 없음");
      await badNums(page, `${title} ${wsName}`);
    });
  }
}

test("온라인 진단 설정(작업공간 B) › 세부영역·고유명사 · 학급 평균 · AI 지시문", async ({ page, request }) => {
  test.setTimeout(480_000);
  // 학급 평균 탭에 칸이 나오게 가상 학년 · 학급을 먼저 넣는다(씨앗에는 진단 학급이 없음)
  await call(request, S.owner, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, "yonsei");
  await owner(page);
  for (const [t, label] of [["words", "세부영역·고유명사"], ["avg", "학급 평균"], ["ai", "AI 지시문"]] as const) {
    await page.goto(`/#/yonsei/diag/settings?t=${t}`);
    await idle(page);
    await expect(page.locator(".content").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await shot(page, `07_진단설정_${label.replace(/[·\s]/g, "")}`);
    note(`진단 설정 ${label}`, "본문", await controls(page));
    note(`진단 설정 ${label}`, "빈 자리 글", (await page.locator(".content .empty:visible").allInnerTexts()).join(" | ").replace(/\s+/g, " ").slice(0, 200) || "-");
    if (t === "avg") { const g = page.getByLabel("학년", { exact: true }); if ((await g.locator("option").allInnerTexts()).includes("중2")) await g.selectOption("중2"); await page.waitForTimeout(800); note("진단 설정 학급 평균 중2", "본문", await controls(page)); await shot(page, "07b_진단설정_학급평균_중2"); }
    await badNums(page, `진단 설정 ${label}`, ".content", 4);
    if (t === "avg") { await shot(page, "07c_진단설정_학급평균_틀린값뒤"); const sv = page.getByRole("button", { name: /^저장/ }).first(); if (await sv.isVisible().catch(() => false)) { const x = page.locator(".content input[inputmode=decimal]:visible, .content input[type=number]:visible").first(); if (await x.isVisible().catch(() => false)) { await x.fill("-1"); await clear(page); await sv.click(); note("진단 설정 학급 평균 -1 저장", "첫 칸 -1", await seen(page) || "안내 없음"); await shot(page, "07d_진단설정_학급평균_음수저장"); } } }
  }
});
