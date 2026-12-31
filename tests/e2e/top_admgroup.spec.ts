// 위 띠 입시 묶음(뼈대 확정 1절, 항목 117 PR 1 · 12-16 차례 고침): 작업공간 A = 홈 · 학생 · 내신 · 모의고사 · 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕 · 실전특강 · (빈 칸) · 관리(오른쪽 끝).
//   작업공간 B = 홈 · 학생 · 내신 · 〔입시 넷〕 · 일일보고 · (빈 칸) · 관리. 관리는 밀리는 메뉴 줄(.mlist) 밖이라 넘치는 폭에서도 보이고, 글 차례(Tab)는 보이는 차례 그대로.
//   넷은 한 상자(옅은 바탕·가는 테두리, 넓은 화면의 이름표 '입시'는 원장님 말씀으로 없앰 — 상자 이름은 aria-label). 1440·1280·1024 는 한 줄에 다 보임(밀지 않음).
//   휴대폰(390)도 접지 않고 같은 상자(원장님 12-19 '입시 안눌렀으면' — 메뉴 줄은 옆으로 밀어 봄). 작업공간 B 도 같은 묶음 모양이고 각 메뉴가 열린다.
//   옛 주소 보내기는 shell.spec 의 옛 주소 시험. 자료는 시험 DB(영역 켜기만). 사진은 SHOTS_DIR/top_admgroup.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/top_admgroup`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
/** 위 띠에 보이는 메뉴 글자(차례대로, 묶음 이름표 포함) */
const barText = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".top .menu .mlist > a, .top .menu .mgrp > *, .top .menu > a")]
  .filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.textContent!.trim()));
/** 칸 밖으로 나가 밀어야 보이는 메뉴(메뉴 줄의 것은 메뉴 줄 칸, 관리는 메뉴 칸에 대어) */
const hidden = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".top .menu a")].filter((a) => (a as HTMLElement).offsetParent !== null)
  .filter((a) => { const m = (a.closest(".mlist") ?? a.closest(".menu"))!.getBoundingClientRect(), b = a.getBoundingClientRect(); return b.right > m.right + 1 || b.left < m.left - 1; })
  .map((a) => a.textContent));
const idle = async (page: Page) => {
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
};

test("작업공간 A: 입시 넷이 한 상자 · 차례 · 누르면 그 메뉴 · 1440·1280·1024 한 줄", async ({ page }) => {
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz','yonsei')`); // 시험 DB 만(끝에 resetDb)
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record");
  await idle(page);
  expect(await barText(page)).toEqual(["홈", "학생", "내신", "모의고사", "생기부", "자소서", "면접", "지원·합격", "실전특강", "관리"]);
  const grp = page.locator(".top .menu .mgrp");
  await expect(grp).toHaveAttribute("aria-label", "입시");
  // 상자: 바탕·테두리가 있다(띠 바탕과 다름)
  const box = await grp.evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor !== "rgba(0, 0, 0, 0)", s.borderTopWidth]; });
  expect(box).toEqual([true, "1px"]);
  await expect(grp.getByRole("link", { name: "생기부" })).toHaveAttribute("aria-current", "page");
  for (const [name, key, h1] of [["자소서", "essay", "과학고 자소서"], ["면접", "interview", "생기부로 만든 질문"], ["지원·합격", "apply", "지원 결과"], ["생기부", "record", "생기부 진단"]]) {
    await grp.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/weiz/${key}(\\?.*)?$`));
    await idle(page);
    await expect(grp.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".head h1")).toHaveText(h1);
    await expect(page.locator(".side a.item.on")).toContainText(h1);
  }
  for (const w of [1440, 1280, 1024]) {
    await page.setViewportSize({ width: w, height: 860 });
    await page.waitForTimeout(250);
    expect.soft(await hidden(page), `${w}: 위 띠 메뉴가 밀지 않아도 모두 보임`).toEqual([]);
    expect.soft(await page.locator(".top .menu .mlist").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${w}: 메뉴 줄을 밀 것 없음`).toBe(true);
    await shot(page, `A_위띠_${w}`);
  }
  // 위 띠 [물어보기] 창: 물음 → 안내 걸음과 그림 → 그림을 키우고 Esc 는 그림만 접음(창은 남음) → 닫았다 열어도 앞 물음이 남음
  //   (1099 아래에서는 단추를 두지 않는다 — ask.css. 바로 앞 1024 에서 없음을 보고, 원장님 화면 폭으로 넓혀 연다)
  await expect(page.locator(".top .ask-btn")).toBeHidden();
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.getByRole("button", { name: "물어보기", exact: true }).click();
  const box2 = page.getByRole("dialog", { name: "물어보기" });
  await box2.getByLabel("물어볼 말").fill("잘못 넣은 모의고사 점수 되돌리기");
  await page.keyboard.press("Enter");
  await expect(box2.locator(".ask-ol li.best")).toBeVisible({ timeout: 15_000 });
  await expect(box2.getByRole("heading", { level: 3 })).toContainText("잘못 넣은 점수 되돌리기");
  await expect.poll(() => box2.locator("video.gd-clip").evaluate((v) => (v as HTMLVideoElement).readyState), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await prPhoto(page, 914, "ask-answer");
  await box2.locator(".gd-zoom").click();
  await expect(page.locator(".gd-big")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".gd-big")).toHaveCount(0);
  await expect(box2).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box2).toHaveCount(0);
  await page.getByRole("button", { name: "물어보기", exact: true }).click();
  await expect(box2.locator(".ask-q")).toHaveText("잘못 넣은 모의고사 점수 되돌리기");
  await box2.getByRole("link", { name: "그 화면으로 가기" }).first().click();
  await expect(box2).toHaveCount(0);
  await expect(page).toHaveURL(/#\/weiz\/mock\//);
  // 말로 열기: 성을 뺀 이름 + 화면 → 창이 닫히고 그 학생의 그 화면. 같은 이름이 둘이면 고르는 줄(누르면 그 학생)
  const kid = (n: number) => `00000000-0000-4000-8000-00000000091${n}`;
  sql(`insert into people.students (id, workspace_id, name, school_name, entry_year, center_id, created_by)
    select v.id::uuid, 'weiz', v.name, v.school, 2025, (select min(id) from org.centers where workspace_id = 'weiz'), 'ask-e2e'
    from (values ('${kid(1)}', '가서연', '가상일중'), ('${kid(2)}', '나민준', '가상일중'), ('${kid(3)}', '다민준', '가상이중')) v(id, name, school)`);
  const ask = async (q: string) => { await page.getByRole("button", { name: "물어보기", exact: true }).click(); await box2.getByLabel("물어볼 말").fill(q); await page.keyboard.press("Enter"); };
  await ask("서연이 내신 보여줘");
  await expect(page).toHaveURL(new RegExp(`#/weiz/naesin/${kid(1)}`), { timeout: 15_000 });
  await expect(box2).toHaveCount(0);
  await idle(page);
  await expect(page.locator(".head h1")).toContainText("가서연");
  await prPhoto(page, 914, "ask-opened");
  await ask("민준이 내신 보여줘");
  await expect(box2.locator(".ask-kids li")).toHaveCount(2, { timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`#/weiz/naesin/${kid(1)}`)); // 여럿이면 옮기지 않음
  await prPhoto(page, 914, "ask-students");
  await prPhoto(page, 914, "ask-students-1280", 1280);
  await box2.locator(".ask-kids li").filter({ hasText: "가상이중" }).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/naesin/${kid(3)}`));
  await expect(box2).toHaveCount(0);
  // 답을 기다리는 사이 창을 닫으면 화면을 옮기지 않는다
  let letGo = () => {};
  const held = new Promise<void>((r) => { letGo = r; });
  let done = 0;
  await page.route((u) => u.href.endsWith("/api"), async (r) => { if (!(r.request().postData() ?? "").includes("guideAsk")) return r.fallback(); await held; await r.continue(); done++; });
  await ask("서연이 내신 보여줘");
  await expect(box2.getByText("찾는 중…")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box2).toHaveCount(0);
  const back = page.waitForResponse((r) => (r.request().postData() ?? "").includes("guideAsk"));
  letGo();
  await back;
  await page.waitForTimeout(500);
  expect(done).toBe(1);
  await expect(page).toHaveURL(new RegExp(`#/weiz/naesin/${kid(3)}`));
  await page.getByRole("button", { name: "물어보기", exact: true }).click();
  await expect(box2.getByRole("link", { name: "가서연 내신" })).toBeVisible();
});

test("휴대폰 390: 입시 네 메뉴를 접지 않고 넓은 화면과 같은 상자(원장님 12-19) · 메뉴 줄은 옆으로 밀어 봄 · 아래 네 칸 줄 없음", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".head h1")).toBeVisible();
  expect(await barText(page)).toEqual(["홈", "학생", "내신", "모의고사", "생기부", "자소서", "면접", "지원·합격", "실전특강", "관리"]);
  await expect(page.locator(".top .msub")).toBeHidden();
  await expect(page.locator(".top .menu .mfold")).toBeHidden();
  const grp = page.locator(".top .menu .mgrp");
  await grp.getByRole("link", { name: "면접", exact: true }).click(); // 밀어야 보이는 칸은 누를 때 보이는 곳으로 옴
  await expect(page).toHaveURL(/#\/weiz\/interview(\?.*)?$/);
  await expect(grp.getByRole("link", { name: "면접", exact: true })).toHaveAttribute("aria-current", "page");
  await idle(page);
  // 몸통은 띠 바로 아래에서 시작(띠가 본문을 가리지 않음)
  const gap = await page.evaluate(() => Math.round(document.querySelector(".body")!.getBoundingClientRect().top - document.querySelector(".top")!.getBoundingClientRect().bottom));
  expect(gap).toBe(0);
  await shot(page, "A_위띠_390_면접");
});

test("작업공간 B: 같은 묶음 모양 · 네 메뉴가 열림(안쪽 화면은 다음 차례)", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/yonsei/record");
  await idle(page);
  expect(await barText(page)).toEqual(["홈", "학생", "내신", "온라인 진단", "생기부", "자소서", "면접", "지원·합격", "일일보고", "관리"]);
  for (const key of ["record", "essay", "interview", "apply"]) {
    await page.goto(`/#/yonsei/${key}`);
    await idle(page);
    await expect(page.locator(".head h1")).toBeVisible();
    await expect(page.getByTestId("denied")).toHaveCount(0);
  }
  await page.goto("/#/yonsei/interview/mock");
  await idle(page);
  await expect(page.locator(".side a.item.on")).toContainText("모의면접 일정");
  await shot(page, "B_위띠_1440");
});

/** 관리 자리: 메뉴 줄 마지막 칸과의 빈 칸 · 메뉴 칸 오른쪽 끝까지 · 사용 안내 단추보다 앞 · 메뉴 줄과 같은 줄 */
const admAt = (page: Page) => page.evaluate(() => {
  const links = [...document.querySelectorAll<HTMLElement>(".top .menu a")].filter((a) => a.offsetParent !== null);
  const adm = links.at(-1)!, last = links.at(-2)!.getBoundingClientRect(), b = adm.getBoundingClientRect();
  const nav = document.querySelector(".top .menu")!.getBoundingClientRect(), guide = document.querySelector(".top .guide-btn")!.getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return { name: adm.textContent!.trim(), gap: Math.round(b.left - last.right), toEnd: Math.round(nav.right - b.right), beforeGuide: b.right <= guide.left + 1,
    sameRow: Math.abs(b.top - last.top) < 2, onScreen: b.right <= innerWidth && !!hit && adm.contains(hit) };
});

test("관리는 메뉴 줄과 떨어져 오른쪽 끝(사용 안내·내 계정 앞) — 1440·1024 · 390 은 밀어서 닿음 · 메뉴가 넘치는 폭에서도 숨지 않음 · 글 차례(Tab)는 보이는 차례", async ({ page }) => {
  test.setTimeout(90_000);
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz','yonsei')`); // 이 시험만 돌려도 되게(시험 DB 만)
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await idle(page);
  for (const w of [1440, 1024, 390]) {
    await page.setViewportSize({ width: w, height: 860 });
    await page.waitForTimeout(250);
    // 767 아래는 메뉴 칸 전체가 한 줄로 밀리고 관리는 그 줄 끝(총괄 12-19 M1 — frame.css) → 끝까지 밀어 본 뒤 잰다(밀면 닿는지)
    if (w < 768) { await page.locator(".top .menu").evaluate((e) => { e.scrollLeft = e.scrollWidth; }); await page.waitForTimeout(150); }
    const a = await admAt(page);
    expect.soft(a.name, `${w}: 메뉴 칸 맨 끝은 관리`).toBe("관리");
    expect.soft(a.toEnd, `${w}: 관리는 메뉴 칸 오른쪽 끝`).toBeLessThanOrEqual(8);
    expect.soft(a.sameRow, `${w}: 관리는 메뉴 줄과 같은 줄`).toBe(true);
    expect.soft(a.onScreen, `${w}: 관리가 가려지지 않고 화면 안`).toBe(true);
    if (w >= 768) expect.soft(a.beforeGuide, `${w}: 관리는 사용 안내 단추 앞`).toBe(true);
    if (w === 1440) expect.soft(a.gap, `${w}: 메뉴 줄과 관리 사이 빈 칸`).toBeGreaterThan(40);
    await shot(page, `A_관리_${w}`);
    if (w < 768) await page.locator(".top .menu").evaluate((e) => { e.scrollLeft = 0; });
  }
  // 메뉴 줄이 넘치게(칸 사이를 억지로 넓힘): 줄은 밀리고 관리는 그대로 오른쪽 끝에 보임
  await page.setViewportSize({ width: 1024, height: 860 });
  const wide = await page.addStyleTag({ content: ".top .mlist a{padding:0 48px !important}" });
  await page.waitForTimeout(250);
  expect(await page.locator(".top .menu .mlist").evaluate((e) => e.scrollWidth > e.clientWidth + 1), "메뉴 줄이 넘쳐 밀어야 함").toBe(true);
  const o = await admAt(page);
  expect(o.name).toBe("관리");
  expect(o.onScreen, "넘치는 폭에서도 관리는 보이고 가려지지 않음").toBe(true);
  expect(o.toEnd).toBeLessThanOrEqual(8);
  await shot(page, "A_관리_넘침_1024");
  await wide.evaluate((e) => e.remove());
  // 글 차례: 로고에서 Tab 으로 지나가는 메뉴 = 보이는 차례(묶음 이름표 '입시'는 누를 수 없어 빠짐)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".top .logo").focus();
  const seen: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    const t = await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; return e?.closest(".top .menu") ? e.textContent!.trim() : e?.closest(".top .me") ? "#me" : ""; });
    if (t === "#me") break;
    if (t) seen.push(t);
  }
  expect(seen).toEqual(["홈", "학생", "내신", "모의고사", "생기부", "자소서", "면접", "지원·합격", "실전특강", "관리"]);
});

const ORDER = ["home", "students", "naesin", "mock", "record", "essay", "interview", "apply", "class", "daily", "admin"]; // menu.ts 차례 그대로(관리 맨 뒤)
/** 홈 카드·할 일 묶음이 가는 메뉴의 차례 번호(차례대로) */
const homeRanks = (page: Page, sel: string) => page.evaluate(([sel, order]) => [...document.querySelectorAll<HTMLAnchorElement>(sel)]
  .map((a) => order.indexOf((a.getAttribute("href") ?? "").replace(/^#\/?/, "").split(/[/?]/)[1] ?? "")), [sel, ORDER] as const);

test("보통 계정(관리 없음)도 같은 차례 A·B · 내 권한 차례", async ({ page }) => {
  test.setTimeout(90_000);
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz','yonsei')`); // 이 시험만 돌려도 되게(시험 DB 만)
  sql(`insert into core.users (email, name, status) values ('mo-t@test.kr', '가상보통', 'approved') on conflict do nothing;
    insert into core.memberships (email, workspace_id, area, role) values
      ('mo-t@test.kr', 'weiz', 'students', 'viewer'), ('mo-t@test.kr', 'weiz', 'scores_mock', 'viewer'), ('mo-t@test.kr', 'weiz', 'scores_naesin', 'viewer'),
      ('mo-t@test.kr', 'weiz', 'class', 'viewer'), ('mo-t@test.kr', 'weiz', 'admission', 'viewer'),
      ('mo-t@test.kr', 'yonsei', 'students', 'viewer'), ('mo-t@test.kr', 'yonsei', 'daily', 'viewer'), ('mo-t@test.kr', 'yonsei', 'scores_naesin', 'viewer'),
      ('mo-t@test.kr', 'yonsei', 'admission', 'viewer') on conflict do nothing;`);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "mo-t@test.kr", "가상보통");
  await page.goto("/#/weiz/home");
  await idle(page);
  expect(await barText(page)).toEqual(["홈", "학생", "내신", "모의고사", "생기부", "자소서", "면접", "지원·합격", "실전특강"]);
  // 내 권한(내 계정 창): 영역 차례도 위 띠 차례
  await page.getByRole("button", { name: "내 계정" }).click();
  expect(await page.locator(".myperm li").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-area"))))
    .toEqual(["students", "scores_naesin", "scores_mock", "admission", "class"]);
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.goto("/#/yonsei/home");
  await idle(page);
  expect(await barText(page)).toEqual(["홈", "학생", "내신", "생기부", "자소서", "면접", "지원·합격", "일일보고"]);
});

test("원장 홈: 숫자 판이 가는 메뉴가 위 띠 차례(서버가 고른 것 안에서 — 관리 카드는 맨 뒤) · 학생 구분 고르기 차례", async ({ page }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz','yonsei')`); // 이 시험만 돌려도 되게(시험 DB 만)
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await idle(page);
  // 항목 117 홈: 숫자 카드는 진행 판 줄의 수 하나 판(a.pg-one, 갈 곳 메뉴의 위 띠 차례). 할 일 묶음은 급한 차례(원장님 12-19)라 여기서 재지 않음
  await expect(page.getByRole("region", { name: "진행" })).toBeVisible();
  const r = await homeRanks(page, ".home .hm-prog a.pg-one");
  expect(r.length, "숫자 판이 둘 이상(차례를 잴 수 있음)").toBeGreaterThan(1);
  expect(r, "숫자 판 차례 = 위 띠 차례").toEqual([...r].sort((x, y) => x - y));
  await shot(page, "A_홈_차례_1440");
  // 학생 구분 고르기: 전체(처음 값 — 총괄 결정 12-23) · 내신 · 입시 관리 · 생기부 진단만 · 실전특강(그 구분이 속한 메뉴의 차례) · 구분 없음
  await page.goto("/#/weiz/students");
  await idle(page);
  expect(await page.getByLabel("구분", { exact: true }).first().locator(":scope > option").evaluateAll((os) => os.map((o) => o.textContent!.replace(/\s*\d+$/, "").trim())))
    .toEqual(["전체", "내신", "입시 관리", "생기부 진단만", "실전특강", "구분 없음"]);
});

test("끝: 시험 DB 영역 다시 처음 상태로", () => {
  resetDb();
});
