// 원장(관리) 하루 걷기(PC 1707) — 관리 메뉴와 메뉴마다의 'OO 설정' 화면을 원장 계정으로 눌러 본다. 자료는 모두 가상.
//   볼 것: 틀린 값(빈 값 · 음수 · 아주 큰 수 · 겹치는 이름)에 무슨 일이 생기는지 · 새로 고친 뒤 그대로인지 · 다른 메뉴에 바로 따라오는지 · 되돌릴 수 없는 동작에 묻는지.
//   이미 다른 시험이 걸은 곳(계정 승인·거절·권한 주기/넓히기/빼기·메뉴 켜기·끄기 = admin_walk2 · 센터/학교/강사 추가·로고 = admin_walk ·
//   일일보고 설정 = daily_setup · 머리말 → 문자 복사 = admission_yonsei)은 여기서 다시 걷지 않는다. 걸음마다 본 것은 results.jsonl 로 남는다.
//   사진은 SHOTS_DIR 아래 owner_settings_walk/. 작업공간 · 씨앗 센터 이름은 사진 찍기 전에 화면 글에서 바꿔 가린다(이름은 DB 에서 받음 — 코드에 적지 않음).
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { apiCall, type J, token } from "./daily_kit";
import { execFileSync } from "node:child_process";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000, viewport: { width: 1707, height: 897 } });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/owner_settings_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};

test.beforeAll(() => {
  resetDb();
  sql("update core.workspace_areas set ready = true");
});

/** 화면 글에서 작업공간 · 씨앗 센터 이름을 가명으로 바꾼다(사진용) */
async function mask(page: Page) {
  await page.evaluate((pairs: [string, string][]) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let t = n.nodeValue ?? "";
      for (const [a, b] of pairs) if (a && t.includes(a)) t = t.split(a).join(b);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
    for (const el of document.querySelectorAll("input, textarea")) {
      const i = el as HTMLInputElement;
      for (const [a, b] of pairs) if (a && i.value.includes(a)) i.value = i.value.split(a).join(b);
    }
  }, S.pairs as [string, string][]);
}
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.mouse.move(1, 1);
  await mask(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 지금 화면의 입력 칸 목록(이름 · 종류 · 값 · 범위) */
async function controls(page: Page): Promise<J[]> {
  return await page.locator(".content input, .content select, .content textarea, .content button").evaluateAll((els) => els.map((e) => {
    const i = e as HTMLInputElement;
    const lab = i.getAttribute("aria-label") || (i.id && document.querySelector(`label[for="${i.id}"]`)?.textContent) || i.closest("label")?.textContent || i.textContent || i.placeholder || "";
    return { tag: e.tagName.toLowerCase(), type: i.type, label: lab.trim().replace(/\s+/g, " ").slice(0, 60), value: e.tagName === "BUTTON" ? "" : String(i.value).slice(0, 40), min: i.min || "", max: i.max || "", maxlength: i.maxLength > 0 ? i.maxLength : "", disabled: i.disabled };
  }));
}

test("준비: 원장 토큰 · 사진 가림 이름", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const me = await apiCall(request, "me", {}, S.owner, "weiz");
  const ws = (me.workspaces as J[]).map((w) => String(w.name));
  const centers = (me.centers as J[]).map((c) => String(c.name));
  S.ws = (me.workspaces as J[]).map((w) => String(w.id));
  S.pairs = [...ws.map((n, i) => [n, `작업공간 ${"AB"[i] ?? i}`]), ...centers.filter((n) => n.length > 1 && !n.startsWith("가상")).map((n, i) => [n, `센터 ${i + 1}`])];
});


// 걸음마다 본 것(보고 표용) — 끝에 results.json 으로 남긴다
const R: J[] = [];
/** 지금 보이는 안내: 알림 · 상태 · 토스트 · 칸 아래 오류 · 열린 창 제목 */
async function seen(page: Page): Promise<string> {
  const read = async () => {
    const t = await page.locator("[role=alert]:visible, #toasts .toast:visible, .fld .err:visible, [role=dialog] h2:visible, [role=dialog] h3:visible").allInnerTexts();
    return [...new Set(t.map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean))].join(" | ");
  };
  // 안내가 뜰 때까지 5초까지 기다리고, 뜨면 0.4초 더 기다려 함께 뜬 것까지 읽는다(아무것도 안 뜨면 빈 글)
  for (let i = 0; i < 25; i++) { if (await read()) { await page.waitForTimeout(400); return await read(); } await page.waitForTimeout(200); }
  return "";
}
/** 본 것을 남기고, 기대한 글이 있으면 그 글이 보였는지 확인 */
const must = (step: string, value: string, saw: string, want: string) => { note(step, value, saw); expect(saw, `${step} «${value}»`).toContain(want); };
const clear = (page: Page) => page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
const note = (step: string, value: string, saw: string) => { R.push({ step, value, saw }); mkdirSync(OUT, { recursive: true }); appendFileSync(`${OUT}/results.jsonl`, JSON.stringify({ step, value, saw }) + "\n"); console.log(`[걷기] ${step} «${value}» → ${saw}`); };
async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}

test("관리 › 센터: 빈 이름 · 41자 · 겹치는 이름 · 순서 음수·아주 큰 수 → 막음 / 바른 값 → 새로 고쳐도 남음 · 다른 메뉴 센터 고르기에 바로", async ({ page }) => {
  await owner(page);
  await page.goto("/#/weiz/admin/org");
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "센터", exact: true }) });
  const open = async () => { await card.getByRole("button", { name: "+ 추가" }).click(); return page.getByRole("dialog", { name: "센터 추가" }); };
  const tryOne = async (step: string, name: string, sort: string) => {
    const d = await open();
    await d.getByLabel("이름 (40자까지)").fill(name);
    await d.getByLabel("순서").fill(sort);
    await clear(page); await d.getByRole("button", { name: "저장", exact: true }).click();
    const saw = await seen(page);
    note(step, `${name.length > 12 ? `${name.slice(0, 6)}…(${name.length}자)` : name} / 순서 ${sort}`, saw);
    if (await d.isVisible()) { if (step.startsWith("겹침")) await shot(page, "01_센터_겹치는이름"); await d.getByRole("button", { name: "취소" }).click(); const q = page.getByRole("dialog", { name: "닫을까요?" }); if (await q.isVisible()) await q.getByRole("button").last().click(); await expect(d).toBeHidden(); }
    return saw;
  };
  expect(await tryOne("빈 이름", "", "1")).toContain("센터 이름을 입력하세요.");
  expect(await tryOne("41자", "가".repeat(41), "1")).toContain("40자");
  await tryOne("순서 음수", "가상걷기센터", "-5");
  // 순서 음수는 받는다(-10,000~100,000 — lib/admin_check.ts sortInt)
  expect(await tryOne("순서 아주 큰 수", "가상걷기센터둘", "99999999999")).toContain("순서는");
  await tryOne("겹침(먼저 하나 만듦)", "가상걷기센터셋", "3");
  expect(await tryOne("겹침", "가상걷기센터셋", "4")).toContain("같은 이름의 센터가 이미 있습니다");
  await page.reload();
  await expect(card.getByText("가상걷기센터셋")).toBeVisible();
  note("새로 고친 뒤", "가상걷기센터셋", "목록에 남음");
  await page.goto("/#/weiz/students");
  const opts = await page.locator("select").evaluateAll((ss) => ss.flatMap((s) => [...(s as HTMLSelectElement).options].map((o) => o.text)));
  note("학생 메뉴 센터 고르기", "가상걷기센터셋", opts.some((o) => o.includes("가상걷기센터셋")) ? "바로 보임" : "안 보임");
});

test("생기부 설정(작업공간 A): 목표·구간 틀린 값 → 막음 · 바른 값 → 새로 고쳐도 남음 · 구간 삭제는 묻기", async ({ page }) => {
  await owner(page);
  await page.goto("/#/weiz/record/settings");
  const tg = page.getByLabel("목표 점수", { exact: true });
  await expect(tg).toBeEnabled({ timeout: 30_000 });
  const save = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지']").getByRole("button", { name: "저장", exact: true });
  const orig = await tg.inputValue();
  for (const v of ["", "-5", "99999"]) { await tg.fill(v); await clear(page); await save.click(); must("목표 점수", v || "(빈 값)", await seen(page), "목표 점수는 0~400 사이 정수로 넣으세요."); }
  // 소수도 막는다(정수만 — 총괄 결정 12-23)
  await tg.fill("350.5"); await clear(page); await save.click(); must("목표 점수", "350.5", await seen(page), "목표 점수는 0~400 사이 정수로 넣으세요.");
  await tg.fill("350");
  const c1 = page.getByLabel("1번째 구간 점수"), c2 = page.getByLabel("2번째 구간 점수");
  const o2 = await c2.inputValue();
  await c2.fill(await c1.inputValue()); await clear(page); await save.click(); must("구간 점수 겹침", `${await c1.inputValue()} = ${await c1.inputValue()}`, await seen(page), "구간이 두 줄입니다. 점수를 서로 다르게 넣으세요.");
  await c2.fill("-2000"); await clear(page); await save.click(); must("구간 점수 음수 큰 수", "-2000", await seen(page), "-999~400 사이 숫자로 넣으세요");
  await c2.fill(o2);
  await page.getByLabel("1번째 구간 문구").fill(""); await clear(page); await save.click(); must("구간 문구 빈 값", "", await seen(page), "1번째 구간의 문구를 넣으세요.");
  await page.getByLabel("1번째 구간 문구").fill("가상 문구");
  await clear(page); await save.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다. 이후 진단부터 적용됩니다." })).toBeVisible();
  note("바른 값", "목표 350 · 1번째 문구 '가상 문구'", "저장했습니다. 이후 진단부터 적용됩니다.");
  await shot(page, "02_생기부설정_저장");
  await page.reload();
  await expect(tg).toHaveValue("350");
  await expect(page.getByLabel("1번째 구간 문구")).toHaveValue("가상 문구");
  note("새로 고친 뒤", "350 · 가상 문구", "남음");
  await page.getByRole("button", { name: "1번째 구간 삭제" }).click();
  const d = page.getByRole("dialog", { name: "구간 삭제" });
  await expect(d).toBeVisible();
  note("구간 삭제", "1번째", (await d.isVisible()) ? `확인 창: ${(await d.innerText()).replace(/\s+/g, " ").slice(0, 80)}` : "확인 창 없음");
  await page.waitForTimeout(500); // 창이 다 뜬 뒤 찍는다
  await shot(page, "03_생기부설정_구간삭제_확인창");
  if (await d.isVisible()) await d.getByRole("button", { name: "취소" }).click();
  await tg.fill(orig); await clear(page); await save.click();
});

test("내신 설정: 새 과목 빈 이름 · 겹치는 이름 → 막음 · 새 과목 → 새로 고쳐도 남음 · 삭제는 묻기", async ({ page }) => {
  await owner(page);
  await page.goto("/#/weiz/naesin/qsettings");
  const nm = page.getByLabel("새 과목 이름");
  await expect(nm).toBeVisible({ timeout: 30_000 });
  const add = page.getByRole("button", { name: "+ 과목 추가" });
  await nm.fill(""); await clear(page); await add.click(); must("새 과목", "(빈 값)", await seen(page), "과목 이름을 입력하세요.");
  await nm.fill("가상과목"); await clear(page); await add.click(); await page.locator("#toasts .toast").first().waitFor({ timeout: 10_000 }).catch(() => {}); note("새 과목", "가상과목", await seen(page)); await expect(add).toBeEnabled({ timeout: 15_000 });
  await nm.fill("가상과목"); await clear(page); await add.click(); await page.locator("#toasts .toast").first().waitFor({ timeout: 10_000 }).catch(() => {}); must("새 과목 겹침", "가상과목", await seen(page), "같은 이름의 과목이 이미 있습니다.");
  await shot(page, "04_내신설정_과목겹침");
  await page.reload();
  await expect(page.getByText("가상과목", { exact: true }).first()).toBeVisible();
  note("새로 고친 뒤", "가상과목", "남음");
  // 기록 수를 다 센 뒤에야 [삭제]가 눌린다(세는 동안은 꺼 둠) — 느린 PC 에서 15초를 넘길 때가 있어 기다린다
  const del = page.getByRole("button", { name: "가상과목 삭제" });
  await expect(del).toBeEnabled({ timeout: 45_000 });
  await del.click();
  const d = page.getByRole("dialog", { name: "과목 삭제" });
  await expect(d).toBeVisible();
  note("과목 삭제", "가상과목", (await d.isVisible()) ? `확인 창: ${(await d.innerText()).replace(/\s+/g, " ").slice(0, 80)}` : "확인 창 없음");
  if (await d.isVisible()) await d.getByRole("button", { name: "삭제" }).click();
  note("삭제 뒤", "가상과목", await seen(page));
});

test("온라인 진단 설정(작업공간 B): 학년 빈 이름 · 학급 빈 이름 · 같은 학급 이름 → 막음 · 저장 → 새로 고쳐도 남음 · 학급을 모두 비우면 묻기", async ({ page }) => {
  await owner(page);
  await page.goto("/#/yonsei/diag/settings");
  const g = page.getByLabel("새 학년 이름");
  await expect(g).toBeVisible({ timeout: 30_000 });
  const more = page.getByRole("button", { name: "학년 추가" });
  await expect(more).toBeDisabled();
  note("새 학년", "(빈 값)", "단추 꺼짐");
  const save = page.getByTestId("diag-classes-save");
  await g.fill("가상9"); await more.click();
  // 학급 없는 새 학년은 저장하지 않고 막는다('저장했습니다'인데 사라지지 않게 — 총괄 결정 12-23). 쓰던 학년은 그대로 남아 이어서 넣는다
  await clear(page); await save.click(); must("새 학년 + 학급 빈 이름 저장", "가상9 · (빈 값)", await seen(page), "학급을 하나 이상 넣어 주세요.");
  await page.getByLabel("1번째 학급 이름").fill("가상반");
  await page.getByRole("button", { name: "+ 1개 학급" }).click();
  await page.getByLabel("2번째 학급 이름").fill("가상반");
  await clear(page); await save.click(); must("같은 학급 이름", "가상반 · 가상반", await seen(page), "같은 이름의 학급이 둘 있습니다.");
  await shot(page, "05_진단설정_같은학급");
  await page.getByLabel("2번째 학급 이름").fill("가상반둘");
  await clear(page); await save.click(); note("저장", "가상9: 가상반 · 가상반둘", await seen(page));
  await page.reload();
  await page.getByLabel("학년", { exact: true }).selectOption("가상9");
  await expect(page.getByLabel("1번째 학급 이름")).toHaveValue("가상반");
  note("새로 고친 뒤", "가상9", "남음");
  await page.getByLabel("1번째 학급 이름").fill(""); await page.getByLabel("2번째 학급 이름").fill("");
  // 있던 학년을 통째로 비우면 묻는다(학년이 빠짐 · 딸린 응시 수 — 총괄 결정 12-23). [취소]면 저장하지 않고, [모두 빼고 저장]이면 빠진다
  const opts = () => page.getByLabel("학년", { exact: true }).locator("option").allInnerTexts();
  await clear(page); await save.click();
  const d = page.getByRole("dialog", { name: "학년 빼기" });
  await expect(d).toBeVisible();
  await expect(d).toContainText("가상9 학년의 학급 2개(가상반, 가상반둘)를 모두 빼면 이 학년이 학급 목록에서 빠집니다.");
  await expect(d).toContainText("응시 기록은 없습니다");
  await page.waitForTimeout(500); // 창이 다 뜬 뒤 찍는다
  await shot(page, "05b_진단설정_학년빼기_확인창");
  note("학급을 모두 비우고 저장", "가상9", `확인 창: ${(await d.innerText()).replace(/\s+/g, " ").slice(0, 120)}`);
  await d.getByRole("button", { name: "취소" }).click();
  expect(await opts(), "취소 → 그대로").toContain("가상9");
  await save.click();
  await d.getByRole("button", { name: "모두 빼고 저장" }).click();
  await expect.poll(opts).not.toContain("가상9");
  note("확인 뒤", "가상9", "목록에서 빠짐");
});

// 머리말이 [문자 복사]에 따라오는지는 admission_yonsei.spec.ts '작업공간 B 문자 복사'가 본다
test("지원·합격 설정(작업공간 B): 문자 첫 줄 41자 → 자르지 않고 알림 · 줄이면 저장 → 새로 고쳐도 남음", async ({ page }) => {
  await owner(page);
  await page.goto("/#/yonsei/apply/settings");
  const h = page.getByLabel("문자 첫 줄");
  await expect(h).toBeEnabled({ timeout: 30_000 });
  const orig = await h.inputValue();
  await h.fill("가".repeat(41));
  await expect(page.locator("#toasts")).toContainText("문자 첫 줄: 40자까지입니다(지금 41자)");
  await expect(h).toHaveValue("가".repeat(41));
  note("문자 첫 줄 41자", "가×41", "칸에 41자가 남고 알림");
  await h.fill("가상 머리말");
  await page.getByRole("button", { name: "저장", exact: true }).first().click();
  note("문자 첫 줄 저장", "가상 머리말", await seen(page));
  await page.reload();
  await expect(h).toHaveValue("가상 머리말");
  note("새로 고친 뒤", "가상 머리말", "남음");
  await shot(page, "06_지원합격설정_머리말");
  await h.fill(orig);
  await page.getByRole("button", { name: "저장", exact: true }).first().click();
});

test("정리: 본 것 남기기", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/results.json`, JSON.stringify(R, null, 1));
});
