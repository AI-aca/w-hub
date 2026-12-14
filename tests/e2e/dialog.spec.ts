// 공용 창 부품(shared/ui/dialog.ts, docs/화면_기준.md 4-6) · 알림(4-6) 시험 — 1440 · 1024 · 390.
//   가운데 창(관리 › 센터·학교·강사 [+ 추가]): 크기 · 첫 커서 · Tab 이 창 밖으로 안 나감 · Esc · 바깥 누르기 · [닫기] · 고친 채 닫으면 묻기(확인 창만 위에 겹침) ·
//     닫으면 연 단추로 커서 · 뒤 화면 안 움직임 · 390 화면 가득 · 움직임은 변수(움직임 줄이기면 꺼짐)
//   옆 창(실전특강 › 진도 [바뀐 내역]): 오른쪽 끝·폭 하나 · Esc · 커서 돌려주기
//   알림: 한 자리(머리 줄을 가리지 않음) · 같은 알림 합침 · 셋까지
//   자료는 모두 가상(가상 과정·학기). 사진: SHOTS_DIR/dlg_*.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const WIDTHS = [[1440, 900], [1024, 768], [390, 844]] as const;
let term = "";

async function owner(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
}
/** 지금 커서가 이 창 안에 있나 */
/** 여는 움직임이 끝날 때까지(크기·자리는 그 뒤에 잰다) */
const settle = (d: Locator) => d.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => undefined));
const focusIn = (d: Locator) => d.evaluate((el) => el.contains(document.activeElement));

test("준비: 영역 켜기 · 가상 과정·학기", async ({ page }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`);
  await owner(page, "/#/weiz/class");
  const dlg = page.locator("dialog[open]");
  for (const [card, name] of [["과정", "2029 가상반"], ["학기", "[1차] 가상 학기"]]) {
    await page.locator(".card", { has: page.getByRole("heading", { name: card, exact: true }) }).getByRole("button", { name: "+ 추가" }).click();
    await dlg.getByLabel("이름").fill(name);
    await dlg.getByRole("button", { name: "저장" }).click();
    await expect(dlg).toHaveCount(0, { timeout: 10_000 });
  }
  await expect(page.locator(".head h1")).toHaveText("수업 현황");
  term = /#\/weiz\/class\/([^/]+)/.exec(page.url())![1];
  expect(term).toBeTruthy();
});

for (const [w, h] of WIDTHS) {
  test(`가운데 창 ${w}: 크기·커서·Esc·바깥·닫기·고친 채 닫으면 묻기·뒤 화면 멈춤`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await owner(page, "/#/weiz/admin/org");
    const add = page.locator(".card", { has: page.getByRole("heading", { name: "학교", exact: true }) }).getByRole("button", { name: "+ 추가" });
    const dlg = page.getByRole("dialog", { name: "학교 추가" });
    const content = page.locator(".content");
    const before = await content.evaluate((el) => el.scrollTop);

    // 열기: 크기(보통 m = 760, 좁은 화면은 가득) · 첫 커서는 첫 입력 칸 · 뒤 화면 멈춤 표시
    await add.click();
    await expect(dlg).toBeVisible();
    await expect(dlg).toHaveClass(/\bdlg\b.*size-m|size-m.*\bdlg\b/);
    await settle(dlg);
    const box = (await dlg.boundingBox())!;
    if (w < 768) expect([Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)], "390: 화면 가득").toEqual([0, 0, w, h]);
    else expect(Math.round(box.width), `${w}: 보통 크기`).toBe(Math.min(760, Math.floor(w * 0.94)));
    await expect(dlg.getByLabel("이름 (40자까지)")).toBeFocused();
    await expect(page.locator("html")).toHaveClass(/dlg-open/);
    // 머리(제목·닫기)와 아래 줄(주 단추 하나, 오른쪽 끝)은 그대로, 본문만 굴러간다
    const parts = await dlg.evaluate((d) => {
      const r = d.getBoundingClientRect(), dh = d.querySelector(".dh")!.getBoundingClientRect(), df = d.querySelector(".df")!.getBoundingClientRect();
      const pri = d.querySelectorAll(".df .btn.pri"), last = d.querySelector(".df")!.lastElementChild!;
      return { top: Math.round(dh.top - r.top), bottom: Math.round(r.bottom - df.bottom), pri: pri.length, priLast: last.classList.contains("pri"), body: getComputedStyle(d.querySelector(".db")!).overflowY };
    });
    expect(parts).toEqual({ top: 0, bottom: 0, pri: 1, priLast: true, body: "auto" });
    await shot(page, `dlg_가운데_${w}`);

    // Tab 을 여러 번 눌러도 커서는 창 안
    for (let i = 0; i < 14; i++) { await page.keyboard.press("Tab"); expect(await focusIn(dlg), `Tab ${i + 1}번째도 창 안`).toBe(true); }
    for (let i = 0; i < 3; i++) { await page.keyboard.press("Shift+Tab"); expect(await focusIn(dlg), `Shift+Tab ${i + 1}번째도 창 안`).toBe(true); }

    // 뒤 화면: 바퀴를 굴려도 본문이 움직이지 않는다
    await page.mouse.move(w < 768 ? w / 2 : 8, h - 8);
    await page.mouse.wheel(0, 600);
    expect(await content.evaluate((el) => el.scrollTop)).toBe(before);

    // Esc(고친 것 없음) → 바로 닫힘, 커서는 [+ 추가] 로
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect(page.locator("html")).not.toHaveClass(/dlg-open/);

    // 바깥 누르기(고친 것 없음) → 닫힘(390 은 화면 가득이라 바깥이 없음 → [닫기])
    await add.click();
    await expect(dlg).toBeVisible();
    if (w < 768) await dlg.getByRole("button", { name: "닫기" }).click();
    else await page.mouse.click(8, h - 8);
    await expect(dlg).toHaveCount(0);
    await expect(add).toBeFocused();

    // 고친 채 Esc → 확인 창이 위에 겹쳐 묻는다 → [취소] 면 고친 값 그대로
    await add.click();
    await dlg.getByLabel("이름 (40자까지)").fill("가상 학교");
    await page.keyboard.press("Escape");
    const conf = page.getByRole("dialog", { name: "닫을까요?" });
    await expect(conf).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(2);
    await expect(conf).toHaveClass(/confirm/);
    await settle(dlg);
    await settle(conf);
    await shot(page, `dlg_묻기_${w}`);
    await conf.getByRole("button", { name: "취소" }).click();
    await expect(conf).toHaveCount(0);
    await expect(dlg.getByLabel("이름 (40자까지)")).toHaveValue("가상 학교");
    // 고친 채 [닫기](✕) → 묻기 → [버리고 닫기] 면 둘 다 닫히고 커서는 [+ 추가] 로
    await dlg.getByRole("button", { name: "닫기" }).click();
    await conf.getByRole("button", { name: "버리고 닫기" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(add).toBeFocused();
    // 고친 채 [취소](아래 줄) 도 묻는다
    await add.click();
    await dlg.getByLabel("이름 (40자까지)").fill("가상 학교");
    await dlg.getByRole("button", { name: "취소" }).click();
    await expect(conf).toBeVisible();
    await conf.getByRole("button", { name: "버리고 닫기" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
}

test("옆 창 1440·1024·390: 오른쪽 끝·폭 하나·Esc·커서 돌려주기", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/math`);
  const open = page.locator(".head").getByRole("button", { name: "바뀐 내역" });
  const sheet = page.getByRole("dialog", { name: "바뀐 내역" });
  for (const [w, h] of WIDTHS) {
    await page.setViewportSize({ width: w, height: h });
    await open.click();
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveClass(/\bsheet\b/);
    await expect(sheet.locator(".loading")).toHaveCount(0);
    await settle(sheet);
    const b = (await sheet.boundingBox())!;
    expect([Math.round(b.x + b.width), Math.round(b.y), Math.round(b.height)], `${w}: 오른쪽 끝·위아래 가득`).toEqual([w, 0, h]);
    expect(Math.round(b.width), `${w}: 폭 하나(780, 좁으면 가득)`).toBe(Math.min(780, w));
    // 옆 창 안의 표는 안쪽 폭을 채운다
    const fill = await sheet.evaluate((d) => { const db = d.querySelector<HTMLElement>(".db")!, t = db.querySelector("table.t")!; const cs = getComputedStyle(db); return Math.round(db.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - t.getBoundingClientRect().width); });
    expect(fill, `${w}: 옆 창 표가 안쪽 폭을 채움`).toBeLessThanOrEqual(1);
    await shot(page, `dlg_옆창_${w}`);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(open).toBeFocused();
  }
});

test("아직 옮기지 않은 입력 창(dirty 없음): 바깥 누르기로는 안 닫힘(고치던 값 보호) · Esc·[닫기] 는 닫힘", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/setup`);
  const add = page.locator(".card", { has: page.getByRole("heading", { name: "과정", exact: true }) }).getByRole("button", { name: "+ 추가" });
  const dlg = page.locator("dialog[open]");
  await add.click();
  await dlg.getByLabel("이름").fill("고치던 값");
  await page.mouse.click(8, 892);
  await expect(dlg.getByLabel("이름")).toHaveValue("고치던 값");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("움직임: 열 때 변수 시간, 움직임 줄이기면 꺼짐(닫힐 때 빈 판도 안 만듦)", async ({ page }) => {
  await owner(page, "/#/weiz/admin/org");
  const add = page.locator(".card", { has: page.getByRole("heading", { name: "학교", exact: true }) }).getByRole("button", { name: "+ 추가" });
  const dlg = page.getByRole("dialog", { name: "학교 추가" });
  const anim = () => dlg.evaluate((d) => { const cs = getComputedStyle(d); return [cs.animationName, cs.animationDuration]; });
  await add.click();
  expect(await anim()).toEqual(["dlg-in", "0.2s"]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".dlg-ghost")).toHaveCount(0); // 빈 판은 잠깐(120ms) 뒤 사라진다
  await page.emulateMedia({ reducedMotion: "reduce" });
  await add.click();
  expect((await anim())[1]).toBe("0.001s");
  await page.keyboard.press("Escape");
  expect(await page.locator(".dlg-ghost").count(), "움직임 줄이기: 닫힐 때 빈 판 없음").toBe(0);
  await page.emulateMedia({ reducedMotion: null });
});

for (const [w, h] of WIDTHS) {
  test(`알림 ${w}: 한 자리 · 머리 줄 안 가림 · 같은 알림 합침 · 셋까지`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await owner(page, `/#/weiz/class/${term}/overview`);
    await expect(page.locator(".head h1")).toHaveText("수업 현황");
    // 화면이 쓰는 것과 같은 toast()(개발 서버의 같은 모듈)
    const say = (m: string, k = "ok") => page.evaluate(([m, k]) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, k as "ok")), [m, k]);
    const live = page.locator("#toasts .toast:not(.out)");
    await say("저장했습니다.");
    await say("저장했습니다.");
    await expect(live, "같은 알림 두 번 → 하나").toHaveCount(1);
    for (const m of ["가상 알림 1", "가상 알림 2", "가상 알림 3", "가상 알림 4"]) await say(m);
    await expect(live, "셋까지만").toHaveCount(3);
    await expect(live).toHaveText(["가상 알림 2", "가상 알림 3", "가상 알림 4"]);
    await expect(page.locator("#toasts .toast"), "사라지는 중인 것까지 셋").toHaveCount(3);
    await page.locator("#toasts").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const geo = await page.evaluate(() => {
      const t = document.getElementById("toasts")!.getBoundingClientRect(), hd = document.querySelector(".head")!.getBoundingClientRect();
      return { right: Math.round(innerWidth - t.right), bottom: Math.round(innerHeight - t.bottom), center: Math.round(Math.abs((t.left + t.right) / 2 - innerWidth / 2)), overHead: t.top < hd.bottom && t.bottom > hd.top };
    });
    expect(geo.overHead, "머리 줄(제목·조건)을 가리지 않음").toBe(false);
    if (w < 768) expect([geo.bottom, geo.center], "좁은 화면: 아래 가운데").toEqual([16, 0]);
    else expect([geo.right, geo.bottom], "오른쪽 아래").toEqual([24, 24]);
    await shot(page, `dlg_알림_${w}`);
    // 남는 시간은 변수(--toast-life 2500ms) 뒤 사라진다
    await expect(page.locator("#toasts .toast")).toHaveCount(0, { timeout: 6000 });
  });
}
