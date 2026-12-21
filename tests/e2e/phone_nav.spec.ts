// 휴대폰 폭에서 홈 → 일하는 화면까지 누름 수(항목 117 찾기 시험 390 '3번 넘음'): 위 띠에서 메뉴를 고르면 그 메뉴의 화면 목록이 펼친 채 열려
//   [화면 목록]을 한 번 더 누르지 않는다(shell/layout.ts menuTap). 줄을 고르면 곧 닫혀 본문이 화면 절반 넘게 보인다.
//   768·1024 는 접혀도 아이콘 줄이 남아 바로 누르므로 그대로(펼친 채 열지 않음). 사진: SHOTS_DIR/pn_*.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
type J = any;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const LOAD = { timeout: 15_000 };

/** 누른 횟수(홈에서 시작) */
let taps = 0;
async function tap(l: Locator): Promise<void> { await l.click(); taps++; }
const topMenu = (page: Page, name: string) => page.locator("header.top nav.menu").getByRole("link", { name, exact: true });
const nav = (page: Page, name: string) => page.getByRole("navigation", { name });
/** 왼쪽 목록이 펼쳐져 있지 않음(접힘) + 본문이 화면 높이의 절반 넘게 보임 */
async function bodyShown(page: Page, h: number): Promise<void> {
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  const vis = await page.locator("main.main").evaluate((m) => { const r = m.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); });
  expect(vis, "본문이 보이는 높이").toBeGreaterThan(h / 2);
}
async function home(page: Page, w: number, ws = "weiz", h = 844): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/${ws}/home`);
  await expect(page.locator("main.main .loading")).toHaveCount(0, LOAD);
  taps = 0;
}

test("준비: 모의고사·실전특강(과정 둘·학기)·작업공간 B 입시 켜기", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where (workspace_id = 'weiz' and area in ('scores_mock', 'class', 'scores_weekly')) or (workspace_id = 'yonsei' and area = 'admission')`);
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=owner`)).text();
  const tk = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  const call = async (rq: APIRequestContext, action: string, body: J): Promise<J> => {
    const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
  for (const n of ["가상 과정 갑", "가상 과정 을"]) await call(request, "classSetup", { kind: "course", name: n });
  const m = await call(request, "classMeta", {});
  for (const c of m.courses as J[]) await call(request, "classSetup", { kind: "term", course_id: c.id, name: `[1차] ${c.name}`, starts_on: "2025-03-01", ends_on: "2025-06-30" });
});

test("390: 홈 → 모의고사 → 성적표 2번 — 메뉴를 고르면 화면 목록이 펼친 채, 줄을 고르면 닫혀 본문", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "모의고사"));
  const row = nav(page, "모의고사 화면").getByRole("link", { name: "성적표", exact: true });
  await expect(row, "메뉴를 고른 직후 화면 목록이 펼쳐져 있음([화면 목록]을 누르지 않음)").toBeVisible(LOAD);
  await expect(page.locator("aside.side.over")).toHaveCount(1);
  await shot(page, "pn_390_메뉴_고른_직후");
  await tap(row);
  await expect(page).toHaveURL(/#\/weiz\/mock\/[^/]+\/report/);
  await expect(page.locator("main.main .head h1")).toHaveText("성적표", LOAD);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(2);
  await shot(page, "pn_390_줄_고른_뒤");
  // 왼쪽 목록을 연 채로 본문 링크·주소가 바뀌어도 다시 저절로 펼치지 않음(위 띠에서 고를 때만)
  await page.goto("/#/weiz/mock/0/rank");
  await expect(page.locator("main.main .head h1")).toHaveText("순위별 정리", LOAD);
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
});

test("390: 메뉴의 첫 화면에서 하는 일(모의고사 성적 입력)은 2번 — 펼친 목록에서 이미 켜진 줄을 누르면 주소가 그대로여도 닫혀 본문", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "모의고사"));
  const on = nav(page, "모의고사 화면").getByRole("link", { name: "성적 입력", exact: true });
  await expect(on).toBeVisible(LOAD);
  await expect(on).toHaveAttribute("aria-current", "page");
  await tap(on);
  await expect(page.locator("main.main .head h1")).toHaveText("성적 입력", LOAD);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(2);
  // 주소가 바뀌지 않는 누름도 닫힘(closeOnPick): 실전특강은 첫 화면 주소(class/<학기>/overview)로 바꿔 적으므로 켜진 줄 '수업 현황'의 주소가 지금 주소와 같다
  await topMenu(page, "실전특강").click();
  const cur = nav(page, "실전특강 화면").getByRole("link", { name: "수업 현황", exact: true });
  await expect(cur).toBeVisible(LOAD);
  await expect(cur).toHaveAttribute("aria-current", "page");
  const path = () => new URL(page.url()).hash.split("?")[0];
  const before = path();
  expect(await cur.getAttribute("href"), "켜진 줄의 주소 = 지금 화면 주소").toBe(before);
  await cur.click();
  expect(path(), "화면 주소는 그대로").toBe(before);
  await bodyShown(page, 844);
});

test("390: 위 띠 메뉴로 펼친 목록은 켜진 줄을 찾지 않아도 닫힘 — 목록 밖 본문 자리를 누르면 닫기만(본문 단추는 안 눌림) · Esc · 목록 안 [화면 목록 접기]", async ({ page }) => {
  await home(page, 390);
  const open = async () => {
    await topMenu(page, "모의고사").click();
    await expect(nav(page, "모의고사 화면")).toBeVisible(LOAD);
    await expect(page.locator("aside.side.over")).toHaveCount(1);
    await expect(page.locator("main.main .head h1")).toHaveText("성적 입력", LOAD);
  };
  await open();
  // 닫는 단추가 펼친 목록 안에 보임
  const fold = page.locator("aside.side.over").getByRole("button", { name: "화면 목록 접기", exact: true });
  await expect(fold).toBeVisible();
  await shot(page, "pn_390_목록펼침_닫기단추");
  // 목록 밖 본문 자리: 가운데가 목록 밖인 본문 단추(모의고사 첫 화면이면 [+ 새 시험 만들기] — 눌리면 창이 뜸)를 눌러도 닫기만 하고 단추는 눌리지 않음
  const side = (await page.locator("aside.side.over").boundingBox())!;
  const target = await page.locator("main.main button:visible").evaluateAll((bs, right) => {
    for (const b of bs) { const r = b.getBoundingClientRect(); if (r.left + r.width / 2 > right + 4 && r.width > 0 && r.bottom < innerHeight) return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: b.textContent?.trim() ?? "" }; }
    return null;
  }, side.x + side.width);
  expect(target, "목록 밖에 본문 단추가 있음").not.toBeNull();
  const url = page.url();
  await page.mouse.click(target!.x, target!.y);
  await expect(page.locator("aside.side.over")).toHaveCount(0);
  await bodyShown(page, 844);
  expect(page.url(), `본문 단추(${target!.name})는 눌리지 않음 — 주소 그대로`).toBe(url);
  await expect(page.locator("dialog[open]"), `본문 단추(${target!.name})는 눌리지 않음 — 창 안 뜸`).toHaveCount(0);
  // Esc
  await open();
  await page.keyboard.press("Escape");
  await expect(page.locator("aside.side.over")).toHaveCount(0);
  await bodyShown(page, 844);
  // 목록 안 [화면 목록 접기]
  await open();
  await fold.click();
  await expect(page.locator("aside.side.over")).toHaveCount(0);
  await bodyShown(page, 844);
});

test("390: 실전특강 → 실전특강 설정 → 평가·경보 기준 3번 · 펼친 왼쪽 위 칸에서 과정을 바꿔도 초점이 고르기 칸에", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "실전특강"));
  const side = nav(page, "실전특강 화면");
  await expect(side.getByRole("link", { name: "실전특강 설정", exact: true })).toBeVisible(LOAD);
  // 펼친 채 열렸으니 과정·학기 고르기는 왼쪽 위 칸에(조건 줄에는 없음 — 한 곳만)
  await expect(page.locator("aside.side .s1.mtop").getByLabel("과정", { exact: true })).toBeVisible();
  await expect(page.locator(".head .cond").getByLabel("과정", { exact: true })).toHaveCount(0);
  await tap(side.getByRole("link", { name: "실전특강 설정", exact: true }));
  await tap(page.getByRole("tab", { name: "평가·경보 기준", exact: true }));
  await expect(page).toHaveURL(/#\/weiz\/class\/\d+\/rules/);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(3);
  // 키보드: 위 띠에서 실전특강을 다시 골라 펼친 왼쪽 위 칸의 과정을 바꾸면, 목록이 닫혀도 초점은 조건 줄 맨 앞 고르기 칸에(#183 keepFocus)
  await topMenu(page, "실전특강").click();
  const pick = page.locator("aside.side .s1.mtop").getByLabel("과정", { exact: true });
  await expect(pick).toBeVisible(LOAD);
  const c0 = await pick.inputValue();
  await pick.focus();
  await pick.selectOption({ label: "가상 과정 을" });
  // 390 은 보기 탭이 있는 화면이라 과정·학기가 접힌 조건 줄의 [바꾸기] 안에 있다(실전특강 cond.ts classCond) — 펴서 값과 초점을 본다
  const cond = page.locator(".head .cond");
  await expect(cond.locator(".cond-sum")).toBeVisible(LOAD);
  await cond.locator(".cond-sum").click();
  const cp = cond.getByLabel("과정", { exact: true });
  await expect(cp).toBeVisible();
  await expect(cp.locator("option:checked")).toHaveText("가상 과정 을");
  // 조건 줄의 과정 칸을 키보드로 바꾸면 다시 그린 뒤에도 초점이 같은 칸에(#183 keepFocus — class_pick 1024 와 같은 길)
  const url0 = page.url();
  await cp.focus();
  await cp.selectOption(c0);
  await expect.poll(() => page.url()).not.toBe(url0);
  await expect(cond.getByLabel("과정", { exact: true })).toHaveValue(c0);
  await expect(cond.getByLabel("과정", { exact: true })).toBeFocused();
});

test("390: 작업공간 B 입시 → 면접 → 모의면접 일정 3번", async ({ page }) => {
  await home(page, 390, "yonsei");
  // 390 위 띠도 입시 네 메뉴를 접지 않고 상자째(원장님 12-19, 항목 117 공용 틀) — '입시' 한 칸 · 아래 네 칸 줄이 없어 한 번 덜 누름
  await tap(topMenu(page, "면접"));
  const row = nav(page, "입시 화면").getByRole("link", { name: "모의면접 일정", exact: true });
  await expect(row, "하위 메뉴를 고른 직후 화면 목록이 펼쳐져 있음").toBeVisible(LOAD);
  await tap(row);
  await expect(page).toHaveURL(/#\/yonsei\/interview\/mock/);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수(위 띠 면접 → 모의면접 일정)").toBe(2);
});

// 사람이 펼친 목록은 화면이 자료를 받아 다시 그려도 닫히지 않는다(닫는 것은 줄 고르기·목록 밖 누름·Esc·다른 메뉴로 옮김뿐).
//   화면 틀([화면 목록] 단추)이 그려진 뒤에 화면이 서버에 묻는 것을 붙잡아 둔 채 목록을 펴고, 답을 놓아 화면이 다 그려진 뒤에도 펼쳐져 있는지 잰다
//   — 메뉴 셋(틀을 먼저 그리고 받으며 주소를 고쳐 쓰는 화면: 합격 사례 · 실전특강 첫 화면 · 모의면접 일정)
// 작업공간 A 입시(합격 사례)는 이 파일 준비에서 켜지 않으므로 그 시험 안에서만 켜고 끝나면 끈다(합격 사례 시험과 같은 방식)
for (const [ws, path, navName, area] of [["weiz", "record/exemplars", "입시 화면", "admission"], ["weiz", "class", "실전특강 화면", ""], ["yonsei", "interview/mock", "입시 화면", ""]] as const) {
  test(`390: 받는 중에 편 화면 목록은 답이 온 뒤에도 펼쳐져 있음 — ${ws} ${path}`, async ({ page }) => {
    if (area) sql(`update core.workspace_areas set ready = true where workspace_id = '${ws}' and area = '${area}'`);
    try {
      await home(page, 390, ws);
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => { release = r; });
      let held = 0;
      const open = page.getByRole("button", { name: "화면 목록" });
      await page.route(API, async (r) => {
        // 틀이 그려지기 전 물음(틀을 그리는 데 드는 것)은 그대로 보낸다 — 틀이 그려진 뒤 물음만 붙잡음
        if (r.request().method() !== "POST" || !(await open.isVisible().catch(() => false))) return r.continue();
        held++;
        await gate;
        await r.continue().catch(() => {});
      });
      await page.evaluate((h) => { location.hash = h; }, `#/${ws}/${path}`);
      await expect(open).toBeVisible(LOAD);
      await open.click();
      await expect(nav(page, navName)).toBeVisible();
      await expect.poll(() => held, "화면이 서버에 물은 것이 붙잡혀 있음").toBeGreaterThan(0);
      release();
      await expect(page.locator("main.main[aria-busy=true], main.main .loading")).toHaveCount(0, LOAD);
      await page.waitForTimeout(500); // 답을 받고 다시 그린 뒤(주소를 고쳐 쓰는 화면 포함)
      await expect(nav(page, navName), "답이 온 뒤에도 사람이 편 목록은 그대로").toBeVisible();
      await expect(page.locator("aside.side.over")).toHaveCount(1);
      await page.unroute(API);
    } finally { if (area) sql(`update core.workspace_areas set ready = false where workspace_id = '${ws}' and area = '${area}'`); }
  });
}

for (const w of [768, 1024]) {
  test(`${w}: 메뉴를 골라도 펼치지 않음(접힌 아이콘 줄에서 바로) — 홈 → 모의고사 → 성적표 2번`, async ({ page }) => {
    await home(page, w);
    await tap(topMenu(page, "모의고사"));
    await expect(page.locator("aside.side.mini")).toHaveCount(1, LOAD);
    await shot(page, `pn_${w}_메뉴_고른_직후`);
    await tap(nav(page, "모의고사 화면").getByRole("link", { name: "성적표", exact: true }));
    await expect(page.locator("main.main .head h1")).toHaveText("성적표", LOAD);
    await bodyShown(page, 844);
    expect(taps).toBe(2);
    await shot(page, `pn_${w}_줄_고른_뒤`);
  });
}
