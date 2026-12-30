// 숫자 칸에 읽히지 않는 글(95+)을 치면 있던 점수가 말없이 지워지던 것(shared/ui/numguard.ts). 칸 종류마다 '있던 값 → 95+ → Tab → 알림 · 새로 고침 뒤 그대로'. 자료는 모두 가상.
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { diagPaper } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { failShown } from "./toast_kit";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.term = (m.terms as J[]).find((t) => t.name === "가상 학기")!.id;
  S.cls = (m.classes as J[])[0].id; S.sub = (m.subjects as J[]).find((x) => x.name === "대수")!.id;
  S.p = await diagPaper(request, owner, "가상 숫자 칸 시험지", 40);
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const said = (page: Page) => failShown(page).last();
const REFUSED = /저장하지 않았습니다|넣지 않았습니다/;
/** 저장 요청이 끝날 때까지 */
const sent = (page: Page, action: string, f: () => Promise<void>) =>
  Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes(`"${action}"`)), f()]);
/** 그동안 간 저장 요청 이름 */
function writes(page: Page): string[] {
  const out: string[] = [];
  page.on("request", (r) => { const a = /"action":"(\w*(?:Save|Set|Paste|Cell|Add))"/.exec(r.postData() ?? "")?.[1]; if (a) out.push(a); });
  return out;
}
const put = async (el: Locator, v: string) => { await el.fill(v); await el.press("Tab"); };
/** 있던 값 끝에 + 를 치고 key 를 누르면: 알림이 뜨고 있던 값이 그대로 */
async function junk(page: Page, el: Locator, old: string, key = "Tab"): Promise<void> {
  await expect(el).toHaveValue(old);
  await el.click(); await el.press("End"); await page.keyboard.type("+");
  await expect.poll(() => el.evaluate((x: HTMLInputElement) => x.type !== "number" || x.validity.badInput)).toBe(true);
  await page.keyboard.press(key);
  await expect(said(page)).toContainText(REFUSED);
  await expect(said(page), "칸 이름 자리에 화면 틀의 표시 글이 나오지 않음(틀61)").not.toContainText("lit$");
  await expect(el).toHaveValue(old);
}
const paste = (el: Locator, text: string) => el.evaluate((x: HTMLInputElement, t) => {
  x.focus(); x.select();
  const d = new DataTransfer(); d.setData("text/plain", t);
  x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
}, text);
const shot = async (page: Page, n: string) => {
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/shots/number_cells/${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};

test("실전특강 주간 기록: 95 → 95+ 는 저장하지 않고 95 그대로 · 정말 비우면 지워짐 · 글자만 쳐 넣어도 그대로", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/week/now/${S.cls}/${S.sub}`);
  const cells = page.locator('.main input[type="number"][data-gr="0"]');
  await expect(cells.first()).toBeVisible();
  const n = await cells.count(), old: string[] = [];
  expect(n).toBeGreaterThan(2);
  for (let i = 0; i < n; i++) {
    old[i] = (await cells.nth(i).getAttribute("max")) === "100" ? "95" : String(i + 1);
    await sent(page, (await cells.nth(i).getAttribute("data-f"))!.startsWith("rev") ? "reviewSave" : "recordSave", () => put(cells.nth(i), old[i]));
  }
  await expect(page.locator(".main")).toContainText("저장됨");
  const w = writes(page);
  for (let i = 0; i < n; i++) await junk(page, cells.nth(i), old[i]);
  await shot(page, "1_주간기록");
  // 칸을 골라 놓고 글자만 침(브라우저가 글자를 버려 빈칸만 남던 것)
  await cells.first().focus(); await cells.first().press("Control+a"); await page.keyboard.insertText("가");
  await page.keyboard.press("Tab");
  await expect(cells.first()).toHaveValue(old[0]);
  expect(w).toEqual([]);
  await page.reload();
  for (let i = 0; i < n; i++) await expect(cells.nth(i)).toHaveValue(old[i]);
  // Enter 로도 막히고 칸에 남음
  await junk(page, cells.first(), old[0], "Enter");
  // 정말 지우기
  await cells.first().fill("");
  await sent(page, (await cells.first().getAttribute("data-f"))!.startsWith("rev") ? "reviewSave" : "recordSave", () => cells.first().press("Tab"));
  await page.reload();
  await expect(cells.nth(1)).toHaveValue(old[1]);
  await expect(cells.first()).toHaveValue("");
});

test("실전특강 항목별(테스트 · 복습) · 학생·반편성 점수", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/week/item/${S.cls}/${S.sub}/beh`);
  const beh = page.locator('.main input[type="number"]:enabled').first();
  await sent(page, "recordSave", () => put(beh, "3"));
  await junk(page, beh, "3"); await page.reload(); await expect(beh).toHaveValue("3");
  sql(`update class.rules set test_mode = 'review'`); // 복습 차수로 셈하는 과정
  await page.goto(`/#/${S.wsA}/class/${S.term}/week/now/${S.cls}/${S.sub}`);
  await page.reload();
  await page.getByRole("tab", { name: "한 항목씩 쓰기" }).click();
  await page.getByRole("combobox", { name: "항목" }).selectOption({ label: "복습 테스트" });
  const rev = page.getByLabel(/복습 1차 점수$/).first();
  await sent(page, "reviewSave", () => put(rev, "88"));
  await junk(page, rev, "88"); await page.reload(); await expect(rev).toHaveValue("88");
  await page.goto(`/#/${S.wsA}/class/${S.term}/week/now/${S.cls}/${S.sub}`);
  const now = page.locator('.main input[data-f^="rev"]:enabled').first();
  await sent(page, "reviewSave", () => put(now, "77"));
  await junk(page, now, "77"); await page.reload(); await expect(now).toHaveValue("77");
  await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
  const alg = page.getByLabel("가상학생11 대수", { exact: true });
  await sent(page, "rosterSave", () => put(alg, "30"));
  await junk(page, alg, "30"); await shot(page, "2_반편성");
  await page.reload(); await expect(alg).toHaveValue("30");
  // 붙여넣기: 단위 · 앞뒤 빈칸 · 전각은 숫자로 읽고, 못 읽으면 그대로 두고 알림
  for (const [t, v] of [["31점", "31"], [" 32 ", "32"], ["３３", "33"], ["1,034", "1034"], ["35\r\n", "35"]]) { await paste(alg, t); await expect(alg).toHaveValue(v); }
  for (const t of ["3O", "삼십", "30/40", "36\n37"]) { await paste(alg, t); await expect(said(page)).toContainText("숫자로 읽을 수 없어 넣지 않았습니다"); await expect(alg).toHaveValue("35"); }
  await sent(page, "rosterSave", () => alg.press("Tab"));
  await page.reload(); await expect(alg).toHaveValue("35");
});

test("실전특강 설정: 비율 칸이 0 으로 바뀌지 않고, 틀린 채 [저장]을 바로 눌러도 저장하지 않음", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/rules`);
  const pen = page.getByLabel("1회당"), save = page.locator(".main").getByRole("button", { name: "저장", exact: true }).first();
  await junk(page, pen, "2");
  await pen.fill("3");
  await expect(save).toBeEnabled();
  const w = writes(page);
  await pen.click(); await pen.press("End"); await page.keyboard.type("+");
  await save.click();
  await expect(said(page)).toContainText(REFUSED);
  await expect(pen).toHaveValue("2");
  expect(w).toEqual([]);
  await page.reload(); await expect(pen).toHaveValue("2");
});

test("모의고사: 배점 · 커트라인 · 학년도 · 점수 칸 · '95점' 여러 칸 붙여넣기가 커트라인을 지우지 않음", async ({ page }) => {
  await open(page, `${S.wsA}/mock/${S.mock}/settings`);
  const max = page.locator('.main input[type="number"][aria-label$="배점"]').first(), cut = page.locator('.main input[type="number"][data-gc="41"]').first(), yr = page.getByRole("spinbutton", { name: "학년도" });
  const y = await yr.inputValue();
  expect(y).toMatch(/^\d{4}$/);
  const w = writes(page);
  await junk(page, max, "10"); await junk(page, cut, "20"); await junk(page, yr, y);
  expect(w).toEqual([]);
  await paste(cut, "21점\t16점"); // 두 칸(수학 · 과학)
  const ask = page.getByRole("dialog", { name: "붙여넣기로 계산 값 바꾸기" });
  await sent(page, "mockSetupPaste", () => ask.getByRole("button", { name: "붙여넣기", exact: true }).click());
  await expect(said(page)).toContainText("올바르지 않습니다");
  await page.reload();
  await expect(max).toHaveValue("10"); await expect(cut).toHaveValue("20"); await expect(yr).toHaveValue(y);
  await expect(page.locator('.main input[type="number"][data-gc="42"]').first()).toHaveValue("15");
  await page.goto(`/#/${S.wsA}/mock/${S.mock}/input`);
  const sc = page.locator('.main input[data-gr="0"][data-gc="0"]'), v = await sc.inputValue();
  expect(v).not.toBe("");
  // 점수 칸은 되돌리지 않는다: 쓴 값이 빨간 칸에 남고 까닭이 줄 아래에, 저장된 값은 그대로(총괄 결정 12-28)
  const n = w.length;
  await sc.click(); await sc.press("End"); await page.keyboard.type("+"); await sc.press("Tab");
  await expect(page.locator("tr.row-note.bad")).toContainText(`"${v}+": 숫자가 아닙니다(저장된 점수 ${v})`);
  await expect(sc).toHaveValue(`${v}+`); expect(w.length).toBe(n);
  await page.reload(); await expect(sc).toHaveValue(v);
});

test("내신: 우수자 기준 점수", async ({ page }) => {
  await open(page, `${S.wsA}/naesin/honor`);
  await junk(page, page.getByLabel("기준 점수"), "90");
});

test("입시: 목표 점수 · 구간 점수 — 틀린 채 [저장]을 눌러도 저장하지 않음 · 외고 채점 출결", async ({ page }) => {
  await open(page, `${S.wsA}/record/settings`);
  const card = page.getByLabel("목표 점수 · 몇 점이면 무엇이라고 적을지"), t = card.getByLabel("목표 점수", { exact: true }), c1 = card.getByLabel("1번째 구간 점수"), save = card.getByRole("button", { name: "저장", exact: true });
  await expect(t).toHaveValue(/\d/);
  const v = await t.inputValue(), c = await c1.inputValue();
  await junk(page, c1, c);
  const w = writes(page);
  await t.click(); await t.press("End"); await page.keyboard.type("+");
  await save.click();
  await expect(said(page)).toContainText(REFUSED);
  await expect(t).toHaveValue(v);
  expect(w).toEqual([]);
  await sent(page, "admScoringSave", () => save.click()); // 알림을 보고 다시 누르면 저장됨
  await page.reload(); await expect(t).toHaveValue(v); await expect(c1).toHaveValue(c);
  await page.goto(`/#/${S.wsB}/record/${S.idsB[0]}/basis`);
  const ab = page.getByLabel("미인정 결석", { exact: true });
  await ab.fill("4"); await ab.press("Tab");
  await junk(page, ab, "4");
});

test("온라인 진단: 점수 직접 넣기 점수 · 시험지 제한 시간(창 안 알림)", async ({ page }) => {
  await open(page, `${S.wsB}/diag/manual?p=${S.p.pid}`);
  await page.getByTestId("diag-man-sections").click();
  const sc = page.getByLabel("듣기 점수");
  await sc.fill("2"); await sc.press("Tab");
  await junk(page, sc, "2");
});

test("학생: 등록 창의 중1 입학 연도 · 새 시험 만들기 차수 — Enter 로도 넘어가지 않음", async ({ page }) => {
  await open(page, `${S.wsA}/mock`);
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).click();
  const d = page.getByRole("dialog", { name: "새 시험 만들기" }), r = d.getByLabel("차수", { exact: true });
  await expect(r).toHaveValue(/\d/);
  const v = await r.inputValue(), w = writes(page);
  await junk(page, r, v, "Enter");
  await shot(page, "3_창안알림");
  await r.click(); await r.press("End"); await page.keyboard.type("+");
  await d.getByRole("button", { name: "만들기" }).click();
  await expect(r).toHaveValue(v);
  await expect(d).toBeVisible();
  expect(w).toEqual([]);
});

/** 보이는 숫자 칸마다(꼴이 같은 칸은 하나만) '+' 를 쳐서 뜬 알림의 칸 이름: 화면 틀의 표시 글(lit$)이나 이름 없는 '숫자 칸'이 아니라 그 칸 앞에 보이는 글이어야 함(고칠 것 틀61) */
async function names(page: Page, where: string, at: Locator): Promise<string[]> {
  const cells = at.locator('input[type="number"]:enabled:visible:not([readonly])'), seen = new Set<string>(), out: string[] = [];
  await expect(cells.first(), `${where}: 숫자 칸이 있음`).toBeVisible();
  for (let i = 0, n = await cells.count(); i < n; i++) {
    const el = cells.nth(i), [shape, near] = await el.evaluate((x: HTMLInputElement) => { const a = x.getAttribute("aria-label"), l = x.labels?.[0]?.textContent ?? ""; return [(a ?? l).replace(/[\d\s]+/g, ""), (a ?? l).replace(/\s+/g, "")]; });
    if (seen.has(shape)) continue;
    seen.add(shape);
    await page.evaluate(() => document.querySelectorAll<HTMLElement>("#toasts .toast-x").forEach((x) => x.click()));
    await expect(page.locator("#toasts .toast"), "사라지는 중인 앞 알림까지 없어진 뒤").toHaveCount(0);
    await el.click(); await el.press("End"); await page.keyboard.type("+"); await page.keyboard.press("Tab");
    await expect(said(page), `${where} · ${near}`).toContainText(REFUSED);
    const name = ((await said(page).textContent()) ?? "").split("\n").pop()!.split(": 숫자로")[0].trim(); // 창 안 알림은 1초 안에 난 실패를 줄을 바꿔 같이 보인다 → 마지막 줄이 이 칸
    expect(name, `${where} · ${near}`).toMatch(/^[가-힣A-D\d]/);
    expect(name, `${where} · ${near}: 이름을 못 찾음`).not.toBe("숫자 칸");
    expect(near, `${where}: 그 칸 앞에 보이는 글`).toContain(name.replace(/\s+/g, ""));
    out.push(name);
  }
  return out;
}
const box = (page: Page) => page.getByRole("dialog").last();
const shut = async (page: Page) => {
  await box(page).getByRole("button", { name: /^(취소|닫기)$/ }).first().click();
  const ask = page.getByRole("button", { name: "버리고 닫기" });
  await page.waitForTimeout(300);
  if (await ask.isVisible()) await ask.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const go = async (page: Page, path: string) => { await page.goto(`/#/${path}`); await page.reload(); await expect(page.locator(".main h1, .main h2").first()).toBeVisible(); };

test("알림의 칸 이름: 실전특강 설정 · 시간표 · 센터 · 학교 · 학생", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/rules`);
  const main = page.locator(".main"), got = await names(page, "평가 · 경보 기준", main);
  expect(got).toEqual(expect.arrayContaining(["수학", "과학", "A", "B", "C", "D", "1회당"]));
  await main.locator(".rules label", { hasText: /^수학/ }).locator("input").first().click();
  await page.keyboard.press("End"); await page.keyboard.type("+"); await page.keyboard.press("Tab");
  await expect(said(page)).toContainText("수학: 숫자로 읽을 수 없는 글이라");
  await shot(page, "4_칸이름");
  // 창을 열기 어려운 화면의 꼴(시간표 몇 주 · 학생 동명 번호 · for 로 이어진 이름 · 이름 없음)
  for (const [html, want] of [
    ["<label><!--?lit$1$--><span><!--?lit$1$-->몇 주</span><input type=number value=1></label>", "몇 주"],
    ["<label><!--?lit$1$--><span>동명 번호 <small class=note>같은 이름이 있을 때만</small></span><input type=number value=1></label>", "동명 번호"],
    ["<label for=zz-n><!--?lit$1$-->가상 이름</label><input id=zz-n type=number value=1>", "가상 이름"],
    ["<label><!--?lit$1$--><input type=number value=1> 회</label>", "숫자 칸"],
  ]) {
    await page.evaluate((h) => { document.querySelector("#zz")?.remove(); const d = document.createElement("div"); d.id = "zz"; d.style.cssText = "position:fixed;left:300px;top:80px;z-index:99;background:#fff"; d.innerHTML = h; document.body.append(d); }, html);
    const el = page.locator("#zz input");
    await el.click(); await el.press("End"); await page.keyboard.type("+"); await page.keyboard.press("Tab");
    await expect(said(page)).toContainText(new RegExp(`^${want}: 숫자로`));
  }
  await page.evaluate(() => document.querySelector("#zz")?.remove());
  await go(page, `${S.wsA}/class/${S.term}/setup`);
  const add = page.getByRole("button", { name: "+ 추가", exact: true });
  const own = page.getByRole("button", { name: /^\+ (과정|학기|과목|반) 추가$/ });
  await expect(own).toHaveCount(4);
  for (let i = 0; i < 4; i++) { await own.nth(i).click(); await names(page, `수업 설정 추가 창 ${i + 1}`, box(page)); await shut(page); }
  await go(page, `${S.wsA}/admin/org`);
  for (const i of [0, 1]) { await add.nth(i).click(); await names(page, `관리 추가 창 ${i + 1}`, box(page)); await shut(page); }
});

test("알림의 칸 이름: 온라인 진단 창들", async ({ page }) => {
  const at = (scr: string) => `${S.wsB}/diag/${scr}?p=${S.p.pid}`;
  await open(page, at("papers"));
  await page.getByTestId("diag-paper-new").click();
  expect(await names(page, "새 시험지", box(page))).toContain("제한 시간(분)"); await shut(page);
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 숫자 칸 시험지 설정", exact: true }).click();
  await box(page).getByTestId("diag-paper-copy").click();
  await expect(page.getByRole("dialog", { name: "시험지 복사" })).toBeVisible();
  expect(await names(page, "시험지 복사", box(page))).toContain("제한 시간(분)"); await shut(page);
  await go(page, at("questions"));
  for (const [id, want] of [["diag-paste-new", "배점(모두)"], ["diag-b-new", "최대 재생 횟수"], ["diag-q-new", "배점"]]) { await page.getByTestId(id).click(); expect(await names(page, want, box(page))).toContain(want); await shut(page); }
  await go(page, at("sessions"));
  await page.getByTestId("diag-issue").first().click();
  expect(await names(page, "입장 코드", box(page))).toContain("코드 기한(시간)"); await shut(page);
});
