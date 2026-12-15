// 사용 안내 창(web/src/shell/guide) 시험 + 그림 만들기.
//   늘(CI): ① 글의 단계 · 누르는 동작(guide_steps.ts) · 그림 파일이 하나씩 맞고 그림은 300KB 이하 ② 단계를 실제 화면에서 끝까지 눌러 봄(단추가 없어지면 실패)
//   ③ 창: 위 띠·왼쪽 맨 아래 줄에서 열림, 지금 메뉴가 먼저, 갈래·하려는 일 바꾸기, [그 화면으로 가기], 1440·390 폭, 움직임 줄이기면 저절로 재생하지 않음.
//   GUIDE_CLIPS=1(npm run guide:clips): ②를 사람 빠르기로 돌리며 단계마다 영상(WebM)을 clips 폴더에 새로 찍는다(보이는 마우스 포함).
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { CURSOR, OWNER, S, TASKS, WS, seed, setPace } from "./guide_steps";
import { allClips, BY_MENU, GENERAL } from "../../web/src/shell/guide/content";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const CLIPS = `${import.meta.dirname}/../../web/src/shell/guide/clips`;
const REC = process.env.GUIDE_CLIPS === "1";
const MAX = 300 * 1024;
const OUT = process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const snap = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` }); };
const guide = (page: Page) => page.locator("dialog[open][aria-label='사용 안내']");

test("준비: 가상 자료(작업공간·센터 가명, 학생 6명, 모의고사 2개)", async ({ request }) => {
  test.setTimeout(120_000);
  await seed(request);
});

test("단계 = 글 한 줄 + 누르는 동작 하나 + 그림 하나(300KB 이하), 남는 그림 없음", () => {
  const clips = allClips();
  expect(new Set(clips).size, "그림 이름이 겹침").toBe(clips.length);
  const tasks = [...GENERAL, ...Object.values(BY_MENU).flatMap((m) => m.tasks)];
  expect(TASKS.map((t) => t.id), "하려는 일 차례").toEqual(tasks.map((t) => t.id));
  for (const t of tasks) expect(Object.keys(TASKS.find((x) => x.id === t.id)!.steps), t.id).toEqual(t.steps.map((s) => s.clip));
  for (const t of tasks) { expect(t.steps.length, `${t.title}: 단계 3~5개`).toBeGreaterThanOrEqual(3); expect(t.steps.length, t.title).toBeLessThanOrEqual(5); }
  if (REC) return; // 찍는 중에는 파일을 새로 만든다(찍은 뒤 아래 시험에서 본다)
  const files = readdirSync(CLIPS).filter((f) => f.endsWith(".webm")).map((f) => f.replace(/\.webm$/, ""));
  expect(files.sort(), "그림 파일 = 단계 그림").toEqual([...clips].sort());
  for (const c of clips) expect(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기`).toBeLessThanOrEqual(MAX);
});

test.describe(() => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test(`단계마다 실제 화면을 끝까지 눌러 봄(단추가 없어지면 실패)${REC ? " + 영상 찍기" : ""}`, async ({ page }, info) => {
    test.setTimeout(REC ? 900_000 : 180_000);
    await prepare(page);
    if (REC) await page.addInitScript(CURSOR);
    setPace(REC ? 1 : 0);
    // 찍는 동안은 임시 폴더에 쓰고 다 찍은 뒤 한꺼번에 옮긴다 — clips 폴더(web/src)에 쓰면 개발 서버가 바뀐 파일로 보고 화면을 새로 불러 단계가 끊긴다
    const tmp = REC ? mkdtempSync(`${tmpdir()}/guide-clips-`) : "";
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.name);
    for (const t of TASKS) {
      await t.prep(page);
      for (const [clip, act] of Object.entries(t.steps)) {
        if (REC) { await page.screencast.start({ path: `${tmp}/${clip}.webm`, size: { width: 800, height: 500 } }); await page.waitForTimeout(500); }
        // 실패하면 그때 화면을 붙인다(어느 단계의 무엇이 없어졌는지 보이게)
        try { await act(page); } catch (e) { const shot = info.outputPath(`실패_${clip}.png`); await page.screenshot({ path: shot }); await info.attach(`실패_${clip}`, { path: shot, contentType: "image/png" }); throw e; }
        if (REC) { await page.waitForTimeout(500); await page.screencast.stop(); }
      }
    }
    if (!REC) return;
    await page.close(); // 영상 파일을 다 쓰고 닫게
    for (const c of allClips()) copyFileSync(`${tmp}/${c}.webm`, `${CLIPS}/${c}.webm`);
    rmSync(tmp, { recursive: true, force: true });
    for (const c of allClips()) expect(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기(300KB 이하)`).toBeLessThanOrEqual(MAX);
  });
});

async function open(page: Page, path: string, w = 1440, h = 900): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(path);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
}

test("창(1440): 위 띠 [사용 안내] → 이 메뉴(모의고사)가 먼저, 하려는 일·갈래 바꾸기, 그림 재생, 왼쪽 맨 아래 줄로도 열림", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  const d = guide(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole("tab", { name: "이 메뉴 사용법 · 모의고사" })).toHaveAttribute("aria-selected", "true");
  const tasks = d.getByRole("navigation", { name: "하려는 일" }).getByRole("button");
  await expect(tasks).toHaveText(BY_MENU.mock.tasks.map((t) => t.title));
  await tasks.nth(1).click();
  const steps = d.locator(".gd-step");
  await expect(steps).toHaveCount(BY_MENU.mock.tasks[1].steps.length);
  for (const [i, s] of BY_MENU.mock.tasks[1].steps.entries()) {
    await expect(steps.nth(i).locator(".gd-t")).toContainText(s.text);
    await expect(steps.nth(i).locator("video")).toHaveCount(1);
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
  await expect(tasks).toHaveText(GENERAL.map((t) => t.title));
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
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  const d = guide(page);
  await expect(d.getByRole("tab", { name: "전체 사용법" })).toHaveAttribute("aria-selected", "true");
  await d.getByRole("tab", { name: "이 메뉴 사용법" }).click();
  await expect(d.locator(".gd-none")).toContainText("이 메뉴의 사용법은 아직 없습니다");
  await d.getByRole("tab", { name: "전체 사용법" }).click();
  await d.getByRole("button", { name: GENERAL[1].title }).click();
  await d.locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/mock/\\d+/input`));
  await expect(page.getByRole("heading", { level: 1, name: "성적 입력" })).toBeVisible();
});

test("창(390): 위 띠는 동그라미 단추 하나로 한 줄, 창은 화면 가득 · 넘침 없음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, 390, 844);
  const btn = page.locator("header.top").getByRole("button", { name: "사용 안내" });
  const b = (await btn.boundingBox())!;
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

test("위 띠 단추 자리: 1400 이상 글 단추 · 768~1399 는 위 띠에 없고 내 계정 창 [사용 안내]로 열림(메뉴 7개 자리) · 767 은 동그라미", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/home`, 1440, 800);
  const btn = page.locator("header.top .guide-btn");
  for (const [w, shown] of [[1440, true], [1400, true], [1399, false], [1360, false], [1100, false], [1024, false], [768, false], [767, true]] as const) {
    await page.setViewportSize({ width: w, height: 800 });
    await expect(btn, `${w}`).toBeVisible({ visible: shown });
  }
  for (const w of [1100, 768]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.locator("header.top .me > button").click();
    await page.locator("header.top .me .pop").getByRole("button", { name: "사용 안내" }).click();
    await expect(page.locator("header.top .me .pop")).toHaveCount(0);
    await expect(guide(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(guide(page)).toHaveCount(0);
  }
});

test("움직임 줄이기: 그림은 저절로 재생하지 않고 첫 장면에 멈춤(재생 단추는 있음)", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  const v = guide(page).locator(".gd-step video").first();
  await expect(v).toHaveAttribute("controls", "");
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 1)).toBe(true);
  await page.waitForTimeout(800);
  expect(await v.evaluate((e: HTMLVideoElement) => ({ paused: e.paused, t: e.currentTime, auto: e.autoplay }))).toEqual({ paused: true, t: 0, auto: false });
});
