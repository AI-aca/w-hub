// 새 줄을 서버에 만드는 동안 이어 친 글이 버려지지 않는가(내신 성적 입력 · 모의고사 커트라인 · 기출 문항 입력).
//   서버 답을 늦춘 채(0·150·600ms) 사람 손처럼 한 글자씩(60~100ms) 눌러: 커서가 이어지고 · 서버에 닿기 전에는 '저장됨'이 아니고 · 새로 고친 뒤에도 남는지 본다.
//   고치기 전: 새 줄에서 이름 → Enter → Tab → 95 를 치면 95 가 사라졌는데 머리에는 '저장됨'이었다(시연 준비 12-27).
// 자료는 모두 지어낸 가상 자료. 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { logoutAsks } from "./leave_kit";
import { shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 180_000 }); // 늦춘 답 · 한 글자씩 치기 · 새로 고침을 한 시험에서
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const NAMES = ["이음가", "이음나", "이음다", "이음라", "이음마", "이음바", "이음사", "이음아", "이음자", "이음차", "이음카", "이음타", "이음파", "이음하", "이음하2"];
const rowOf = async (rq: APIRequestContext, name: string) => ((await call(rq, "naesinExamGet", { id: S.exam })).rows as J[]).find((r) => r.name === name);
const cell = (page: Page, name: string, f = "점수") => page.getByLabel(`이음중 중2 ${name} ${f}`, { exact: true });
const savest = (page: Page) => page.locator(".hsave .savest");

/** 이 동작들의 서버 답을 ms 늦춘다(서버는 바로 처리하고 답만 늦게 — 줄이 이미 생긴 뒤에도 화면은 모름) */
async function slow(page: Page, actions: string[], ms: number): Promise<void> {
  await page.route(API, async (r) => {
    const a = /"action":"([^"]+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (!actions.includes(a) || !ms) return r.fallback();
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fulfill({ response: res });
  });
}
/** 지금 커서가 있는 칸의 이름(없으면 BODY) */
const at = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName ?? "");
/** 한 글자씩 60~100ms 사이로 */
async function type(page: Page, text: string): Promise<void> {
  let i = 0;
  for (const ch of text) { await page.keyboard.type(ch); await page.waitForTimeout(60 + (i++ % 3) * 20); }
}
async function openNaesin(page: Page): Promise<void> {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 60_000);
  await expect(page.locator(".main h1")).toHaveText("성적 입력", { timeout: 30_000 });
}
async function addLines(page: Page, n: 1 | 5): Promise<void> {
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: `${n}줄` }).click();
}
/** 새 줄(아직 이름을 안 고른 첫 줄)의 학교·학년을 고르고 이름을 쳐서 Enter 로 고른다 */
async function pickName(page: Page, name: string): Promise<void> {
  const school = page.getByLabel("새 줄 학교").first(), grade = page.getByLabel("새 줄 학년").first();
  if (!await school.inputValue()) await school.selectOption({ label: "이음중" });
  if (await grade.inputValue() !== "2") await grade.selectOption("2");
  await page.getByLabel("새 줄 이름").first().click();
  await type(page, name);
  await expect(page.getByRole("option", { name: new RegExp(`^${name}`) }).first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Enter");
}
/** 머리에 '저장됨'이 뜬 순간마다 이 답들이 모두 와 있었는지(거짓 '저장됨' 세기). want = 마지막으로 끝나야 하는 저장 */
async function watch(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { zzLog: string[] };
    w.zzLog = [];
    let last = "";
    new MutationObserver(() => {
      const t = document.querySelector(".hsave .savest")?.textContent?.trim() ?? "";
      if (t === last) return;
      last = t;
      // 그 순간 커서가 있는 점수 칸의 글도(친 글이 있는데 뜬 '저장됨'을 가려내게)
      const a = document.activeElement as HTMLInputElement | null;
      w.zzLog.push(t === "저장됨" && a?.getAttribute("aria-label")?.endsWith("점수") && a.value ? `${t}(${a.value})` : t);
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { zzLog: string[] }).zzLog);
}

test("준비: 내신 · 모의고사 · 기출 켜기, 가상 학교 · 학생 · 시험", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '이음중', '중')`);
  const school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "이음중")!.id;
  S.exam = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of NAMES) S[n] = (await call(request, "naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: school, grade_at: "중2", name: n })).student.id;
  await call(request, "naesinRowAdd", { id: S.exam, school_id: school, grade_at: "중2", student_id: S["이음타"], score: "70" });
  S.mock = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 이음 1차" })).id;
});

for (const [i, ms] of [0, 150, 600].entries()) {
  test(`내신 새 줄(답 ${ms}ms): 이름 → Enter → Tab → 95 → 커서가 점수 칸에 이어지고 · 저장된 뒤에만 '저장됨' · 새로 고쳐도 95`, async ({ page, request }) => {
    const name = NAMES[i];
    await openNaesin(page);
    await addLines(page, 1);
    await slow(page, ["naesinRowAdd", "naesinCell"], ms);
    const log = await watch(page);
    await pickName(page, name);
    await page.waitForTimeout(40);
    expect.soft(await at(page), "이름을 고른 뒤 커서가 점수 칸에").toMatch(/점수$/);
    await page.keyboard.press("Tab");
    await type(page, "95");
    if (ms === 600) await shot(page, "nrk_naesin_1_typed");
    await expect(cell(page, name)).toBeVisible();
    await expect.poll(() => at(page), "줄이 바뀐 뒤에도 커서가 그 칸에").toBe(`이음중 중2 ${name} 점수`);
    await expect.soft(cell(page, name), "친 점수가 칸에 남음").toHaveValue("95");
    await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
    if (ms === 600) await shot(page, "nrk_naesin_2_saved");
    expect((await rowOf(request, name))!.score, "'저장됨'이 떴을 때 서버 값").toBe(95);
    // 점수를 치기 전에 이름 저장이 먼저 끝나면(답이 아주 빠를 때) 그때의 '저장됨'은 맞는 말이다. 친 글이 있는데 뜬 것은 마지막 하나뿐이어야 한다
    const seen = await log();
    expect(seen.filter((t) => t.startsWith("저장됨(")), `친 뒤의 '저장됨'은 다 저장된 뒤 한 번: ${seen.join(" → ")}`).toEqual(["저장됨(95)"]);
    if (ms) expect(seen.filter((t) => t.startsWith("저장됨")).length, seen.join(" → ")).toBe(1);
    await page.reload();
    await expect(cell(page, name)).toHaveValue("95", { timeout: 30_000 });
  });
}

test("내신 새 줄(답 600ms): 답을 기다리는 동안 점수 · 상태 · 담당자 · 비고를 이어 넣어도 모두 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
  const name = NAMES[3];
  await openNaesin(page);
  await addLines(page, 1);
  await slow(page, ["naesinRowAdd", "naesinCell"], 600);
  await pickName(page, name);
  await page.keyboard.type("88");
  await page.keyboard.press("Tab");
  expect(await at(page), "상태 칸을 잠그지 않음").toBe("새 줄 상태");
  await page.getByLabel("새 줄 상태").first().selectOption("미응시");
  await page.keyboard.press("Tab");
  await page.keyboard.type("가상샘");
  await page.keyboard.press("Tab");
  await type(page, "이어 쓴 가상 비고"); // 치는 사이에 답이 와서 줄이 바뀐다
  await expect.poll(() => at(page), "답이 온 뒤에도 비고 칸에 커서").toBe(`이음중 중2 ${name} 비고`);
  await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
  const r = (await rowOf(request, name))!;
  expect([r.score, r.status, r.teacher_name, r.memo]).toEqual([88, "미응시", "가상샘", "이어 쓴 가상 비고"]);
  await page.reload();
  await expect(cell(page, name)).toHaveValue("88", { timeout: 30_000 });
  await expect(cell(page, name, "비고")).toHaveValue("이어 쓴 가상 비고");
  await expect(cell(page, name, "담당 선생님")).toHaveValue("가상샘");
});

for (const ms of [150, 600]) {
  test(`내신 새 줄 여러 개(답 ${ms}ms): 앞 줄 답이 오기 전에 다음 줄을 쳐도 두 줄 모두 제 점수로 저장`, async ({ page, request }) => {
    const [a, b] = ms === 150 ? [NAMES[4], NAMES[5]] : [NAMES[6], NAMES[7]];
    await openNaesin(page);
    await addLines(page, 5);
    await slow(page, ["naesinRowAdd", "naesinCell"], ms);
    // 두 줄에 학교 · 학년을 미리 골라 둔다
    for (const j of [0, 1]) { await page.getByLabel("새 줄 학교").nth(j).selectOption({ label: "이음중" }); await page.getByLabel("새 줄 학년").nth(j).selectOption("2"); }
    await pickName(page, a);
    await type(page, "91");
    await page.getByLabel(/^새 줄 이름$/).and(page.locator(":enabled")).first().click(); // 앞 줄이 아직 새 줄이어도 다음 줄로
    await type(page, b);
    await expect(page.getByRole("option", { name: new RegExp(`^${b}`) }).first()).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Enter");
    await type(page, "82");
    await expect(cell(page, b)).toHaveValue("82");
    await expect(cell(page, a)).toHaveValue("91");
    await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
    expect([(await rowOf(request, a))!.score, (await rowOf(request, b))!.score]).toEqual([91, 82]);
    await page.reload();
    await expect(cell(page, a)).toHaveValue("91", { timeout: 30_000 });
    await expect(cell(page, b)).toHaveValue("82");
  });
}

test("내신 새 줄(답 600ms): 틀린 점수를 이어 치면 '저장됨'이 아니라 까닭을 알리고 글이 남음 · 고치면 저장", async ({ page, request }) => {
  const name = NAMES[8];
  await openNaesin(page);
  await addLines(page, 1);
  await slow(page, ["naesinRowAdd", "naesinCell"], 600);
  await pickName(page, name);
  await type(page, "955");
  await expect(savest(page)).toContainText("저장 안 됨", { timeout: 30_000 });
  await expect(cell(page, name)).toHaveValue("955");
  expect((await rowOf(request, name))!.score).toBeNull();
  await cell(page, name).fill("95");
  await cell(page, name).blur();
  await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
  expect((await rowOf(request, name))!.score).toBe(95);
});

test("내신 새 줄(답 600ms): 이미 있는 학생이면 합치기 창 → 이 줄로 합치면 그사이 친 점수 · 비고가 들어감", async ({ page, request }) => {
  const name = NAMES[11];
  await openNaesin(page);
  await expect(cell(page, name)).toHaveValue("70");
  await addLines(page, 1);
  await slow(page, ["naesinRowAdd"], 600);
  await pickName(page, name);
  await page.keyboard.type("77");
  await page.getByLabel("새 줄 비고").first().fill("합칠 가상 비고");
  const d = page.getByRole("dialog", { name: "이미 입력된 학생입니다" });
  await d.getByRole("button", { name: "이 줄로 합치기" }).click();
  await expect(cell(page, name)).toHaveValue("77");
  await expect(cell(page, name, "비고")).toHaveValue("합칠 가상 비고");
  await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
  const r = (await rowOf(request, name))!;
  expect([r.score, r.memo]).toEqual([77, "합칠 가상 비고"]);
});

test("내신 새 줄(답 600ms): 한글을 조합하는 중에 답이 와도 글자가 갈라지지 않음", async ({ page, request }) => {
  const name = NAMES[9];
  await openNaesin(page);
  await addLines(page, 1);
  await slow(page, ["naesinRowAdd", "naesinCell"], 600);
  await pickName(page, name);
  await page.getByLabel("새 줄 비고").first().click();
  const cdp = await page.context().newCDPSession(page);
  for (const word of [["ㄱ", "가"], ["ㅅ", "사", "상"]]) {
    for (const t of word) { await cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await page.waitForTimeout(220); }
    await cdp.send("Input.insertText", { text: word.at(-1)! });
  }
  await expect(cell(page, name, "비고")).toHaveValue("가상");
  await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
  expect((await rowOf(request, name))!.memo).toBe("가상");
});

// 틀66: 이름을 빨리 치고 Enter 를 누르면 앞 글자까지의 옛 목록에서 첫 학생(이음가)이 골라져, 그 학생 줄에 점수가 들어갈 수 있었다
for (const [how, name, seen] of [["앞 글자 목록이 보일 때", "이음카", true], ["목록이 아직 하나도 없을 때", "이음파", false]] as const) {
  test(`내신 새 줄: 이름 찾기 답이 늦어도(${how}) Enter 는 친 이름의 학생만 고름`, async ({ page, request }) => {
    await openNaesin(page);
    await addLines(page, 1);
    await page.getByLabel("새 줄 학교").first().selectOption({ label: "이음중" }); await page.getByLabel("새 줄 학년").first().selectOption("2");
    const before = (await call(request, "naesinExamGet", { id: S.exam })).rows as J[];
    await page.route(API, async (r) => { // 이름을 다 친 뒤의 찾기 답만 1.5초 늦춤
      const b = r.request().postData() ?? "";
      if (!b.includes('"naesinStudents"') || !b.includes(`"${name}"`)) return r.fallback();
      const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ response: x });
    });
    const box = page.getByLabel("새 줄 이름").first(), first = page.getByRole("option", { name: /^이음가/ });
    await box.click();
    if (seen) { await type(page, name.slice(0, 2)); await expect(first).toBeVisible({ timeout: 30_000 }); await type(page, name.slice(2)); await shot(page, "nrk_pick_1_enter_before"); }
    else await box.fill(name);
    await page.keyboard.press("Enter");
    await shot(page, `nrk_pick_2_${seen ? "list" : "nolist"}`);
    await expect(cell(page, name)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => at(page), "고른 뒤 커서가 점수 칸에").toMatch(new RegExp(`^(새 줄|이음중 중2 ${name}) 점수$`));
    await type(page, "95");
    await expect(cell(page, name)).toHaveValue("95");
    await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
    const rows = (await call(request, "naesinExamGet", { id: S.exam })).rows as J[], sc = (x: J[]) => Object.fromEntries(x.map((r) => [r.name, r.score]));
    expect(sc(rows), "다른 학생은 그대로").toEqual({ ...sc(before), [name]: 95 });
  });
}
test("내신 새 줄: 이름 찾기 답을 기다리는 동안 누른 Enter 는 동명이인이면 고르지 않고 목록을 보임 · 다시 Enter 여도 넣지 않음 · 화살표로 고르면 그 학생", async ({ page, request }) => {
  await openNaesin(page);
  await addLines(page, 1);
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "이음중" }); await page.getByLabel("새 줄 학년").first().selectOption("2");
  await slow(page, ["naesinStudents"], 600);
  await page.getByLabel("새 줄 이름").first().fill("이음하");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: /^이음하 \(2\)/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("새 줄 이름").first()).toHaveValue("이음하");
  expect(await rowOf(request, "이음하"), "아직 넣지 않음").toBeUndefined();
  await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  expect(await rowOf(request, "이음하"), "같은 이름이 여럿이면 다시 Enter 여도 넣지 않음").toBeUndefined();
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await expect(cell(page, "이음하 (1)")).toBeVisible({ timeout: 30_000 });
});

for (const ms of [150, 600]) {
  test(`모의고사 커트라인 새 줄(답 ${ms}ms): 이름 → Tab → 수학 → Tab → 과학을 이어 쳐도 모두 저장 · 새로 고쳐도 그대로`, async ({ page, request }) => {
    const name = `가상이음고 ${ms}`;
    await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/settings`, 60_000);
    const card = page.locator(".card", { hasText: "학교별 합격 커트라인" });
    const n = await card.getByLabel(/^커트라인 \d+ 이름$/).count() + 1;
    await card.getByRole("button", { name: "+ 커트라인" }).click();
    await slow(page, ["mockCutoffAdd", "mockCutoffCell"], ms);
    await page.getByLabel("새 커트라인 줄 이름").click();
    await type(page, name);
    await page.keyboard.press("Tab");
    await type(page, "24");
    await page.keyboard.press("Tab");
    await type(page, "12");
    if (ms === 600) await shot(page, "nrk_cutoff_1_typed");
    await expect.soft(page.getByLabel(`커트라인 ${n} 수학`)).toHaveValue("24");
    await expect.soft(page.getByLabel(`커트라인 ${n} 과학`)).toHaveValue("12");
    await expect(savest(page)).toHaveText("저장됨", { timeout: 30_000 });
    if (ms === 600) await shot(page, "nrk_cutoff_2_saved");
    const c = ((await call(request, "mockGet", { id: S.mock })).cutoffs as J[]).filter((x) => x.name === name);
    expect(c.map((x) => [x.math, x.sci]), "한 줄에 두 값 모두").toEqual([[24, 12]]);
    await page.reload();
    await expect(page.getByLabel(`커트라인 ${n} 수학`)).toHaveValue("24", { timeout: 30_000 });
    await expect(page.getByLabel(`커트라인 ${n} 과학`)).toHaveValue("12");
  });
}

test("모의고사 커트라인 새 줄(답 600ms): 커서가 옮겨 간 칸에 숫자로 못 읽는 글을 쳐 두고 멈춰도 있던 값이 지워지지 않음(숫자 칸 지킴이와 함께)", async ({ page, request }) => {
  const name = "가상이음고 숫자", mine = async () => ((await call(request, "mockGet", { id: S.mock })).cutoffs as J[]).filter((x) => x.name === name).map((x) => [x.math, x.sci]);
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/settings`, 60_000);
  const card = page.locator(".card", { hasText: "학교별 합격 커트라인" });
  const n = await card.getByLabel(/^커트라인 \d+ 이름$/).count() + 1;
  await card.getByRole("button", { name: "+ 커트라인" }).click();
  await slow(page, ["mockCutoffAdd"], 600);
  await page.getByLabel("새 커트라인 줄 이름").click();
  await type(page, name);
  await page.keyboard.press("Tab");
  await type(page, "24");
  await expect(page.getByLabel(`커트라인 ${n} 수학`)).toBeFocused({ timeout: 30_000 });
  await expect.poll(mine, { timeout: 30_000 }).toEqual([[24, null]]);
  await page.keyboard.press("End");
  await type(page, "+");
  await page.waitForTimeout(2500); // 멈추면 저장(0.7초)이 지나감
  expect(await mine(), "멈춰도 그대로").toEqual([[24, null]]);
  await page.keyboard.press("Tab");
  await expect(page.locator("#toasts")).toContainText("숫자로 읽을 수 없는 글이라 저장하지 않았습니다");
  await expect(page.getByLabel(`커트라인 ${n} 수학`)).toHaveValue("24");
  await page.waitForTimeout(1000);
  expect(await mine()).toEqual([[24, null]]);
});

test("내신 새 줄: 이름을 고르기 전에 점수만 쓴 줄이 있으면 로그아웃 앞에서 물음 · 머무르면 그대로", async ({ page }) => {
  await openNaesin(page);
  await addLines(page, 1);
  const score = page.getByLabel("새 줄 점수").first();
  await score.fill("88"); await score.press("Tab");
  await logoutAsks(page, () => expect(score).toHaveValue("88"), "out", "logout-naesin-row");
});

test("끝: 켠 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
});
