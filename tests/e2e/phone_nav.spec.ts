// 휴대폰 폭에서 홈 → 일하는 화면까지 누름 수 · 화면 목록이 본문을 덮지 않음(항목 117 찾기 시험 390 '3번 넘음'·'덮음'):
//   위 띠에서 메뉴를 골라도 화면 목록은 접힌 채 — 본문 맨 위 한 줄(.schips, shell/layout.ts sideRow)에 [화면 목록] + 왼쪽 목록 줄 이름 그대로의 칸이 있어
//   메뉴 첫 화면이 아닌 화면도 홈 → 메뉴 → 칸 2번. [화면 목록]은 묶음 이름까지 든 전체 목록을 펼친다. 학생 목록 → 한 명도 접힌 채.
//   768·1024 는 접혀도 아이콘 줄이 남아 바로 누르므로 이 줄을 보이지 않음. 사진: SHOTS_DIR/pn_*.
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
/** 본문 맨 위 화면 바로가기 줄 */
const chips = (page: Page) => page.getByRole("navigation", { name: "화면 바로가기" });
const chip = (page: Page, name: string) => chips(page).getByRole("link", { name, exact: true });
const listBtn = (page: Page) => chips(page).getByRole("button", { name: "화면 목록", exact: true });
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

test("준비: 모의고사·실전특강(과정 둘·학기)·작업공간 B 입시 켜기 · 가상 학생 하나", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where (workspace_id = 'weiz' and area in ('scores_mock', 'class', 'scores_weekly')) or (workspace_id = 'yonsei' and area = 'admission')`);
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=owner`)).text();
  const tk = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  const call = async (rq: APIRequestContext, action: string, body: J): Promise<J> => {
    const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
  const sid = (await call(request, "studentSave", { name: "가상학생갑", center_id: ((await call(request, "me", {})).centers as J[]).find((c) => c.workspace_id === "weiz").id, school_name: "가상중" })).id;
  // 학생 목록 첫 화면(입시 관리 학생)에 보이게 올해 입시 등록
  const y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
  await call(request, "studentTrackSave", { student_id: sid, school_year: y + 1 });
  for (const n of ["가상 과정 갑", "가상 과정 을"]) await call(request, "classSetup", { kind: "course", name: n });
  const m = await call(request, "classMeta", {});
  for (const c of m.courses as J[]) await call(request, "classSetup", { kind: "term", course_id: c.id, name: `[1차] ${c.name}`, starts_on: "2025-03-01", ends_on: "2025-06-30" });
});

test("390: 홈 → 모의고사 → 성적표 2번 — 메뉴를 골라도 목록은 접힌 채(본문 보임), 본문 위 줄의 칸으로 바로", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "모의고사"));
  await expect(page.locator("main.main .head h1")).toHaveText("성적 입력", LOAD);
  await bodyShown(page, 844);
  // 줄: 맨 앞 [화면 목록] · 칸 이름 = 왼쪽 목록 줄 이름 그대로(설정 줄 맨 끝) · 지금 화면 칸 켜짐
  await expect(chips(page).locator(":scope > *").first()).toHaveText("화면 목록");
  const names = (await page.locator("aside.side nav.snav .item.nav:not(.gd-row) .tx").allTextContents()).map((t) => t.trim());
  const cn = (await chips(page).locator(".schip").allTextContents()).map((t) => t.trim());
  expect(cn, "칸 이름 = 왼쪽 목록 줄 이름(차례 그대로)").toEqual(names);
  expect(cn.at(-1), "설정 줄은 맨 끝").toBe("모의고사 설정");
  await expect(chips(page).locator(".schip.on")).toHaveText("성적 입력");
  // 옆으로 더 있음: 줄이 넘쳐 오른쪽 끝 칸이 잘려 보임
  const over = await chips(page).evaluate((n) => n.scrollWidth > n.clientWidth);
  expect(over, "줄이 화면 폭을 넘음(옆으로 밀 수 있음)").toBe(true);
  await shot(page, "pn_390_메뉴_고른_직후");
  await tap(chip(page, "성적표"));
  await expect(page).toHaveURL(/#\/weiz\/mock\/[^/]+\/report/);
  await expect(page.locator("main.main .head h1")).toHaveText("성적표", LOAD);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(2);
  // 켜진 칸이 줄 안에서 보이는 자리에 있음
  const vis = await chip(page, "성적표").evaluate((a) => { const r = a.getBoundingClientRect(), p = a.parentElement!.getBoundingClientRect(); return r.left >= p.left - 1 && r.right <= p.right + 1; });
  expect(vis, "켜진 칸이 줄 안에 보임").toBe(true);
  await shot(page, "pn_390_칸_고른_뒤");
  await page.goto("/#/weiz/mock/0/rank");
  await expect(page.locator("main.main .head h1")).toHaveText("순위별 정리", LOAD);
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
});

test("390: [화면 목록]은 묶음 이름까지 든 전체 목록을 펼치고, 이미 켜진 줄을 누르면 주소가 그대로여도 닫혀 본문", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "실전특강"));
  await bodyShown(page, 844);
  await tap(listBtn(page));
  const side = nav(page, "실전특강 화면");
  await expect(side).toBeVisible(LOAD);
  await expect(page.locator("aside.side.over")).toHaveCount(1);
  await expect(page.locator("aside.side.over .snav [role=group]").first(), "묶음 이름이 있는 전체 목록").toBeVisible();
  await shot(page, "pn_390_화면목록_펼침");
  const cur = side.getByRole("link", { name: "수업 진행 현황", exact: true });
  await expect(cur).toHaveAttribute("aria-current", "page");
  const path = () => new URL(page.url()).hash.split("?")[0];
  const before = path();
  expect(await cur.getAttribute("href"), "켜진 줄의 주소 = 지금 화면 주소").toBe(before);
  await cur.click();
  expect(path(), "화면 주소는 그대로").toBe(before);
  await bodyShown(page, 844);
});

test("390: 펼친 목록 닫기 — 목록 밖 본문 자리를 누르면 닫기만(본문 단추는 안 눌림) · Esc · 목록 안 [화면 목록 접기]", async ({ page }) => {
  await home(page, 390);
  await topMenu(page, "모의고사").click();
  await expect(page.locator("main.main .head h1")).toHaveText("성적 입력", LOAD);
  const open = async () => {
    await listBtn(page).click();
    await expect(nav(page, "모의고사 화면")).toBeVisible(LOAD);
    await expect(page.locator("aside.side.over")).toHaveCount(1);
  };
  await open();
  const fold = page.locator("aside.side.over").getByRole("button", { name: "화면 목록 접기", exact: true });
  await expect(fold).toBeVisible();
  await shot(page, "pn_390_목록펼침_닫기단추");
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
  await open();
  await page.keyboard.press("Escape");
  await expect(page.locator("aside.side.over")).toHaveCount(0);
  await bodyShown(page, 844);
  await open();
  await fold.click();
  await expect(page.locator("aside.side.over")).toHaveCount(0);
  await bodyShown(page, 844);
});

test("390: 학생 → 학생 한 명: 목록이 펼쳐지지 않아 [정보 고치기]가 바로 보임", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "학생"));
  await tap(page.locator(".main table tbody tr", { hasText: "가상학생갑" }).first());
  await expect(page).toHaveURL(/#\/weiz\/students\/[^/?]+/);
  await expect(page.locator("main.main .loading")).toHaveCount(0, LOAD);
  await bodyShown(page, 844);
  await expect(page.locator("main.main").getByRole("button", { name: "정보 고치기", exact: true })).toBeVisible(LOAD);
  expect(taps).toBe(2);
  await shot(page, "pn_390_학생_한명");
});

test("390: 실전특강 → 실전특강 설정 → 평가·경보 기준 3번 · 펼친 왼쪽 위 칸에서 과정을 바꿔도 초점이 고르기 칸에", async ({ page }) => {
  await home(page, 390);
  await tap(topMenu(page, "실전특강"));
  // 접힌 채이니 과정·학기 고르기는 조건 줄에(왼쪽 위 칸은 펼쳤을 때만 — 한 곳만)
  await expect(page.locator(".head .cond").getByLabel("과정", { exact: true })).toBeVisible(LOAD);
  await tap(chip(page, "실전특강 설정"));
  await tap(page.getByRole("tab", { name: "평가·경보 기준", exact: true }));
  await expect(page).toHaveURL(/#\/weiz\/class\/\d+\/rules/);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(3);
  // 키보드: 위 띠에서 실전특강을 다시 고르고 [화면 목록]으로 펼친 왼쪽 위 칸의 과정을 바꾸면, 목록이 닫혀도 초점은 조건 줄 맨 앞 고르기 칸에(#183 keepFocus)
  await topMenu(page, "실전특강").click();
  await expect(page.locator("main.main .head h1")).toHaveText("수업 진행 현황", LOAD);
  await listBtn(page).click();
  const pick = page.locator("aside.side .s1.mtop").getByLabel("과정", { exact: true });
  await expect(pick).toBeVisible(LOAD);
  await expect(page.locator(".head .cond").getByLabel("과정", { exact: true })).toHaveCount(0);
  await pick.focus();
  await pick.selectOption({ label: "가상 과정 을" });
  await expect(page.locator(".head .cond").getByLabel("과정", { exact: true })).toBeVisible(LOAD);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".mt-pick"))).toBe(true);
});

test("390: 작업공간 B 입시 → 면접 → 모의면접 일정 3번", async ({ page }) => {
  await home(page, 390, "yonsei");
  await tap(page.locator("header.top nav.menu a.mfold"));
  await tap(page.locator("header.top nav.msub").getByRole("link", { name: "면접", exact: true }));
  await bodyShown(page, 844);
  await tap(chip(page, "모의면접 일정"));
  await expect(page).toHaveURL(/#\/yonsei\/interview\/mock/);
  await bodyShown(page, 844);
  expect(taps, "홈에서 누른 횟수").toBe(3);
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
