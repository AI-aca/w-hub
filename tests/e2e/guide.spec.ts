// 사용 안내 창(web/src/shell/guide) 시험 + 그림 만들기.
//   늘(CI): ① 글의 단계 · 누르는 동작(guide_steps.ts) · 그림 파일 · 화면 뼈대 지문(prints.json)이 하나씩 맞고 그림은 300KB 이하
//   ② 단계를 실제 화면에서 끝까지 눌러 봄(단추가 없어지면 실패, 글의 [ ] 이름을 동작이 안 쓰면 실패, 단계 끝 화면 뼈대가 찍을 때와 다르면 '다시 찍어야 함')
//   ③ 창: 위 띠 단추(어느 폭이든 내 계정 단추 바로 앞)·왼쪽 맨 아래 줄에서 열림, 지금 메뉴가 먼저, 권한으로 거른 일, 메뉴에 맞춘 전체 사용법 예시,
//      입시 메뉴는 옛 입시 안내 글, [그 화면으로 가기], 1440·390 폭, 움직임 줄이기(저절로 재생 안 함·첫 장면은 그려짐), 그림을 못 불러오면 알림.
//   GUIDE_CLIPS=1(npm run guide:clips): ②를 사람 빠르기로 돌리며 단계마다 영상(WebM)과 화면 뼈대 지문을 clips 폴더에 새로 찍는다(보이는 마우스 포함).
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { CURSOR, OWNER, S, TASKS, USERS, WS, seed, setPace, skeleton, unusedUi } from "./guide_steps";
import { allClips, BY_MENU, clipTasks, GENERAL_BASE, GENERAL_BY_MENU } from "../../web/src/shell/guide/content";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const CLIPS = `${import.meta.dirname}/../../web/src/shell/guide/clips`;
const PRINTS = `${CLIPS}/prints.json`;
const REC = process.env.GUIDE_CLIPS === "1";
const MAX = 300 * 1024;
const OUT = process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const snap = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` }); };
const guide = (page: Page) => page.locator("dialog[open][aria-label='사용 안내']");
const topBtn = (page: Page) => page.locator("header.top").getByRole("button", { name: "사용 안내" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const titles = (page: Page) => guide(page).getByRole("navigation", { name: "하려는 일" }).getByRole("button");

test("준비: 가상 자료(작업공간·센터 가명, 학생 6명, 모의고사 2개, 열람·입력 계정)", async ({ request }) => {
  test.setTimeout(120_000);
  await seed(request);
});

test("단계 = 글 한 줄 + 누르는 동작 하나 + 그림 하나(300KB 이하) + 화면 뼈대 지문, 남는 그림 없음", () => {
  const clips = allClips();
  expect(new Set(clips).size, "그림 이름이 겹침").toBe(clips.length);
  const tasks = clipTasks();
  expect(TASKS.map((t) => t.id), "하려는 일 차례").toEqual(tasks.map((t) => t.id));
  for (const t of tasks) expect(Object.keys(TASKS.find((x) => x.id === t.id)!.steps), t.id).toEqual(t.steps.map((s) => s.clip));
  for (const t of [...tasks, ...GENERAL_BASE]) { expect(t.steps.length, `${t.title}: 단계 3~5개`).toBeGreaterThanOrEqual(3); expect(t.steps.length, t.title).toBeLessThanOrEqual(5); }
  for (const t of tasks) expect(t.steps.every((s) => s.clip), `${t.id}: 그림이 있는 일은 단계마다 그림`).toBe(true);
  if (REC) return; // 찍는 중에는 파일을 새로 만든다(찍은 뒤 아래 시험에서 본다)
  const files = readdirSync(CLIPS).filter((f) => f.endsWith(".webm")).map((f) => f.replace(/\.webm$/, ""));
  expect(files.sort(), "그림 파일 = 단계 그림").toEqual([...clips].sort());
  for (const c of clips) expect(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기`).toBeLessThanOrEqual(MAX);
  const prints = JSON.parse(readFileSync(PRINTS, "utf8")) as Record<string, string[]>;
  expect(Object.keys(prints).sort(), "화면 뼈대 지문 = 단계 그림").toEqual([...clips].sort());
});

test.describe(() => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test(`단계마다 실제 화면을 끝까지 눌러 봄(단추가 없어지면 실패, 화면 뼈대가 달라지면 다시 찍어야 함)${REC ? " + 영상 찍기" : ""}`, async ({ page }, info) => {
    test.setTimeout(REC ? 900_000 : 240_000);
    await prepare(page);
    if (REC) await page.addInitScript(CURSOR);
    setPace(REC ? 1 : 0);
    // 찍는 동안은 임시 폴더에 쓰고 다 찍은 뒤 한꺼번에 옮긴다 — clips 폴더(web/src)에 쓰면 개발 서버가 바뀐 파일로 보고 화면을 새로 불러 단계가 끊긴다
    const tmp = REC ? mkdtempSync(`${tmpdir()}/guide-clips-`) : "";
    const saved = REC ? {} as Record<string, string[]> : JSON.parse(readFileSync(PRINTS, "utf8")) as Record<string, string[]>;
    const now: Record<string, string[]> = {};
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.name);
    for (const t of TASKS) {
      await t.prep(page);
      for (const [clip, act] of Object.entries(t.steps)) {
        if (REC) { await page.screencast.start({ path: `${tmp}/${clip}.webm`, size: { width: 800, height: 500 } }); await page.waitForTimeout(500); }
        // 실패하면 그때 화면을 붙인다(어느 단계의 무엇이 없어졌는지 보이게)
        try { await act(page); } catch (e) { const shot = info.outputPath(`실패_${clip}.png`); await page.screenshot({ path: shot }); await info.attach(`실패_${clip}`, { path: shot, contentType: "image/png" }); throw e; }
        if (REC) { await page.waitForTimeout(500); await page.screencast.stop(); }
        now[clip] = await skeleton(page);
        if (!REC) expect.soft(now[clip], `${clip}: 화면 뼈대(보이는 단추·칸 이름)가 그림을 찍을 때와 다름 — 다시 찍어야 함(npm run guide:clips)`).toEqual(saved[clip]);
      }
    }
    expect(unusedUi(), "단계 글의 [ ] 이름 가운데 동작이 쓰지 않은 것").toEqual([]);
    if (!REC) return;
    await page.close(); // 영상 파일을 다 쓰고 닫게
    for (const c of allClips()) copyFileSync(`${tmp}/${c}.webm`, `${CLIPS}/${c}.webm`);
    writeFileSync(PRINTS, `${JSON.stringify(now, null, 1)}\n`);
    rmSync(tmp, { recursive: true, force: true });
    for (const c of allClips()) expect(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기(300KB 이하)`).toBeLessThanOrEqual(MAX);
  });
});

async function open(page: Page, path: string, w = 1440, h = 900, who: { email: string; name: string } = OWNER): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who.email, who.name);
  await page.goto(path);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
}

test("창(1440): 위 띠 [사용 안내] → 이 메뉴(모의고사)가 먼저, 하려는 일·갈래 바꾸기, 그림 재생, 왼쪽 맨 아래 줄로도 열림", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await expect(page.locator(".head").getByRole("button", { name: "사용법 안내" }), "모의고사 옛 [사용법 안내]는 없앰").toHaveCount(0);
  await topBtn(page).click();
  const d = guide(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole("tab", { name: "이 메뉴 사용법 · 모의고사" })).toHaveAttribute("aria-selected", "true");
  await expect(titles(page)).toHaveText(BY_MENU.mock.tasks.map((t) => t.title));
  await titles(page).nth(1).click();
  const steps = d.locator(".gd-step");
  await expect(steps).toHaveCount(BY_MENU.mock.tasks[1].steps.length);
  for (const [i, s] of BY_MENU.mock.tasks[1].steps.entries()) {
    await expect(steps.nth(i).locator(".gd-t")).toContainText(s.text);
    await expect(steps.nth(i).locator("video")).toHaveCount(1);
    await expect(steps.nth(i).locator("video"), "그림 이름은 단계 글을 되풀이하지 않음").toHaveAttribute("aria-label", `움직이는 그림 ${i + 1}`);
    await expect(steps.nth(i).getByRole("link", { name: "그 화면으로 가기" })).toHaveCount(1);
  }
  // 저절로 소리 없이 재생(움직임 줄이기가 아닐 때)
  const v = steps.first().locator("video");
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => !e.paused && e.muted && e.currentTime > 0), { timeout: 10_000 }).toBe(true);
  // 창이 화면 안(넘침 없음)
  const box = (await d.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(1440);
  await v.evaluate((e: HTMLVideoElement) => { e.pause(); e.currentTime = 2.2; });
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 2 && Math.abs(e.currentTime - 2.2) < 0.05)).toBe(true);
  await snap(page, "g01_사용안내_1440_이메뉴");
  if (OUT) await v.screenshot({ path: `${OUT}/g03_그림_한단계_${BY_MENU.mock.tasks[1].steps[0].clip}.png` });
  await d.getByRole("tab", { name: "전체 사용법" }).click();
  await expect(d.getByRole("tab", { name: "전체 사용법" })).toHaveAttribute("aria-selected", "true");
  await expect(titles(page), "모의고사가 보이는 계정 = 모의고사 예시 한 벌").toHaveText(GENERAL_BY_MENU.mock.map((t) => t.title));
  await snap(page, "g02_사용안내_1440_전체");
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  // 왼쪽 맨 아래 줄
  await page.locator("aside.side .s3").getByRole("button", { name: "사용 안내" }).click();
  await expect(guide(page)).toBeVisible();
  await guide(page).getByRole("button", { name: "닫기" }).click();
  await expect(guide(page)).toHaveCount(0);
});

test("창: 사용법이 없는 메뉴(홈)는 전체 사용법이 먼저 · [그 화면으로 가기]는 창을 닫고 그 화면으로", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/home`);
  await topBtn(page).click();
  const d = guide(page);
  await expect(d.getByRole("tab", { name: "전체 사용법" })).toHaveAttribute("aria-selected", "true");
  await d.getByRole("tab", { name: "이 메뉴 사용법" }).click();
  await expect(d.locator(".gd-none")).toContainText("이 메뉴의 사용법은 아직 없습니다");
  await d.getByRole("tab", { name: "전체 사용법" }).click();
  await d.getByRole("button", { name: GENERAL_BY_MENU.mock[1].title }).click();
  await d.locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/mock/\\d+/input`));
  await expect(page.getByRole("heading", { level: 1, name: "성적 입력" })).toBeVisible();
});

test("권한으로 거름: 열람은 '시험 열기'만 · 입력은 '되돌리기'(관리)가 없음 · 전체 사용법의 창 예시(학생 넣기)는 입력부터", async ({ browser }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const mock = BY_MENU.mock.tasks, gen = GENERAL_BY_MENU.mock;
  for (const [role, email, menu, all] of [
    ["viewer", USERS.viewer, ["m-open"], ["g-menu", "g-cond", "g-student"]],
    ["editor", USERS.editor, ["m-open", "m-score"], ["g-menu", "g-cond", "g-student", "g-dialog"]],
  ] as const) {
    const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(page, `/#/${WS}/mock/${S.e2}/input`, 1440, 900, { email, name: email });
    await topBtn(page).click();
    await expect(titles(page), `${role}: 이 메뉴 사용법`).toHaveText(mock.filter((t) => (menu as readonly string[]).includes(t.id)).map((t) => t.title));
    await guide(page).getByRole("tab", { name: "전체 사용법" }).click();
    await expect(titles(page), `${role}: 전체 사용법`).toHaveText(gen.filter((t) => (all as readonly string[]).includes(t.id)).map((t) => t.title));
    if (role === "viewer") await snap(page, "g05_사용안내_열람계정_전체");
    await page.context().close();
  }
});

test("전체 사용법 예시는 켜진 메뉴에 맞춤: 모의고사가 없는 작업공간 B 는 공통 글(그림 없음, 글만이라고 알림)", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/yonsei/home`);
  await expect(page.locator("header.top nav.menu").getByRole("link", { name: "모의고사", exact: true })).toHaveCount(0);
  await topBtn(page).click();
  await expect(titles(page)).toHaveText(GENERAL_BASE.map((t) => t.title));
  await expect(guide(page).locator(".gd-step video")).toHaveCount(0);
  await expect(guide(page).locator(".gd-note")).toHaveText("이 일은 그림 없이 글로만 안내합니다.");
  await expect(guide(page).getByRole("link", { name: "그 화면으로 가기" })).toHaveCount(0);
  await snap(page, "g06_사용안내_모의고사없음_공통글");
});

test("그림을 불러오지 못하면 빈 상자 대신 알림 한 줄", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  // 영상 파일 자체만 막는다(개발 서버의 "?url" 모듈 요청은 그대로 — 막으면 화면이 안 뜸)
  await page.route("**/*.webm*", (r) => (r.request().resourceType() === "media" ? r.fulfill({ status: 404, body: "" }) : r.continue()));
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await topBtn(page).click();
  const st = guide(page).locator(".gd-step");
  await expect(st.locator("video")).toHaveCount(0, { timeout: 10_000 });
  await expect(st.locator(".gd-note")).toHaveText(BY_MENU.mock.tasks[0].steps.map(() => "그림을 불러오지 못했습니다. 글을 따라 해 주세요."));
});

test("창(390): 위 띠는 동그라미 단추(44px) 하나로 한 줄, 창은 화면 가득 · 넘침 없음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, 390, 844);
  const btn = topBtn(page);
  const b = (await btn.boundingBox())!;
  expect([Math.round(b.width), Math.round(b.height)]).toEqual([44, 44]);
  expect(b.x + b.width).toBeLessThanOrEqual(390);
  expect(await page.locator("header.top").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await btn.click();
  const d = guide(page);
  await expect(d).toBeVisible();
  await d.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished))); // 열리는 움직임이 끝난 뒤 잼(움직이는 동안은 조금 작음)
  const box = (await d.boundingBox())!;
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(388);
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await d.locator(".db").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await snap(page, "g04_사용안내_390");
});

test("홈·학생·기출 분석·입시 자소서: 위 띠 단추로 열림(1280·1024) · 입시는 '이 메뉴 사용법'에 옛 입시 안내 글 · 입시 왼쪽 아래는 '사용 안내' 한 줄", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`); // 기출 분석·입시 켜기(시험 DB 만, 끝에 resetDb)
  await open(page, `/#/${WS}/home`, 1280, 800);
  for (const w of [1280, 1024]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const [name, path, h1] of [["홈", "home", ""], ["학생", "students", "학생"], ["기출 분석", "naesin/qinput", ""], ["입시 자소서", "essay", ""]] as const) {
      await page.goto(`/#/${WS}/${path}`);
      await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
      if (h1) await expect(page.locator(".head h1")).toHaveText(h1);
      await topBtn(page).click();
      await expect(guide(page), `${w} ${name}`).toBeVisible();
      if (name === "입시 자소서") {
        await expect(guide(page).getByRole("tab", { name: "이 메뉴 사용법 · 입시" })).toHaveAttribute("aria-selected", "true");
        await expect(guide(page).locator(".gd-legacy")).toContainText("선생님 사용 안내");
        await expect(guide(page).locator(".gd-legacy .head")).toBeHidden();
        if (w === 1280) await snap(page, "g08_사용안내_입시_옛안내글");
      }
      await page.keyboard.press("Escape");
      await expect(guide(page)).toHaveCount(0);
      if (name === "입시 자소서" && w === 1280) {
        await expect(page.locator("aside.side .s3").getByText("입시 사용 안내")).toHaveCount(0);
        await expect(page.locator("aside.side .s3").getByRole("button", { name: "사용 안내" })).toHaveCount(1);
      }
    }
  }
});

test("움직임 줄이기: 그림은 저절로 재생하지 않고 첫 장면에 멈춤(재생 단추 있음) · 첫 장면은 빈 상자가 아니라 그려져 있음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await topBtn(page).click();
  const v = guide(page).locator(".gd-step video").first();
  await expect(v).toHaveAttribute("controls", "");
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 2), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(800);
  expect(await v.evaluate((e: HTMLVideoElement) => ({ paused: e.paused, t: e.currentTime, auto: e.autoplay }))).toEqual({ paused: true, t: 0, auto: false });
  // 첫 장면을 그림판에 옮겨 색이 여럿인지(빈 상자 = 한 가지 색)
  const colors = await v.evaluate((e: HTMLVideoElement) => {
    const c = document.createElement("canvas"); c.width = 80; c.height = 50;
    const x = c.getContext("2d")!; x.drawImage(e, 0, 0, 80, 50);
    const d = x.getImageData(0, 0, 80, 50).data, seen = new Set<string>();
    for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return seen.size;
  });
  expect(colors, "첫 장면이 그려짐(색 여럿)").toBeGreaterThan(8);
  await snap(page, "g09_움직임줄이기_첫장면");
});

/** 위 띠: 메뉴가 숨은 것(메뉴 칸 밖) · 메뉴 줄을 밀 수 있는지 · 사용 안내 단추 자리(내 계정 단추 바로 앞) */
const bar = (page: Page) => page.evaluate(() => {
  const menu = document.querySelector<HTMLElement>(".top .menu")!, m = menu.getBoundingClientRect();
  const btn = document.querySelector<HTMLElement>(".top .guide-btn")!, me = document.querySelector<HTMLElement>(".top .me")!;
  const b = btn.getBoundingClientRect(), r = me.getBoundingClientRect();
  return {
    hidden: [...menu.querySelectorAll<HTMLElement>("a")].filter((a) => a.offsetParent !== null).filter((a) => { const x = a.getBoundingClientRect(); return x.right > m.right + 1 || x.left < m.left - 1; }).map((a) => a.textContent),
    scroll: menu.scrollWidth > menu.clientWidth + 1,
    btn: [Math.round(b.width), Math.round(b.height)], visible: btn.checkVisibility() && b.right <= innerWidth,
    beforeMe: btn.nextElementSibling === me && b.right <= r.left + 1 && Math.abs(b.top + b.height / 2 - (r.top + r.height / 2)) < 2,
    afterMenu: b.left >= m.right - 1, // 767 아래는 메뉴가 둘째 줄이라 볼 것 없음
    text: getComputedStyle(btn.querySelector("span")!).display !== "none",
  };
});

test("위 띠 단추 자리: 어느 폭이든 내 계정 단추 바로 앞에 보임 — 1400 이상 글 단추 · 1399 아래 동그라미(44px) · 메뉴 7개(모든 영역 켬)는 768~1366 에서 밀지 않고 다 보임", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(120_000);
  // 시험 DB 처음 이름(작업공간·센터)으로 — 준비의 가명('작업공간 A' 등)은 그림용이라 실제보다 길다. 이름 '원장'(top_narrow 와 같음)
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`); // 시험 DB 만. 끝에 resetDb
  await open(page, `/#/${WS}/students`, 1440, 800, { email: OWNER.email, name: "원장" });
  await expect(page.locator(".top .menu a:visible")).toHaveCount(10, { timeout: 15_000 }); // 홈·학생·모의고사·내신·일일보고·실전특강·입시(네 메뉴 상자)·관리
  const rows: Record<string, unknown>[] = [];
  for (const w of [1440, 1400, 1399, 1366, 1280, 1100, 1099, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(250);
    const m = await bar(page);
    rows.push({ w, ...m });
    expect.soft([m.visible, m.beforeMe], `${w}: 단추가 보이고 내 계정 단추 바로 앞(${JSON.stringify(m)})`).toEqual([true, true]);
    if (w >= 1400) expect.soft(m.text, `${w}: 글 단추`).toBe(true);
    else expect.soft([m.text, ...m.btn], `${w}: 글 없는 동그라미 44px`).toEqual([false, 44, 44]);
    if (w >= 768) expect.soft([m.hidden, m.scroll, m.afterMenu], `${w}: 메뉴가 밀지 않아도 모두 보임 · 단추는 메뉴 오른쪽(${JSON.stringify(m)})`).toEqual([[], false, true]);
    if ([1366, 1280, 1100, 1024, 768].includes(w)) await page.locator("header.top").screenshot({ path: `${OUT ?? test.info().outputPath()}/g07_위띠_${w}.png` });
  }
  if (OUT) writeFileSync(`${OUT}/g07_위띠_측정.json`, JSON.stringify(rows, null, 1));
});

test("끝: 시험 DB 다시 처음 상태로(작업공간·센터 이름, 켠 영역, 가상 계정)", () => {
  resetDb();
});
