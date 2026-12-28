// 공용 창 부품(shared/ui/dialog.ts, docs/화면_기준.md 4-6) · 알림(4-6) 시험 — 1440 · 1024 · 390.
//   가운데 창(관리 › 센터·학교·강사 [+ 추가]): 크기 · 첫 커서 · Tab 이 창 밖으로 안 나감 · Esc · 바깥 누르기 · [닫기] · 고친 채 닫으면 묻기(확인 창만 위에 겹침) ·
//     닫으면 연 단추로 커서 · 뒤 화면 안 움직임 · 390 화면 가득 · 움직임은 변수(움직임 줄이기면 꺼짐)
//   옆 창(실전특강 › 진도 [바뀐 내역]): 오른쪽 끝·폭 하나 · Esc · 커서 돌려주기
//   알림: 한 자리(머리 줄을 가리지 않음) · 같은 알림 합침 · 셋까지
//   자료는 모두 가상(가상 과정·학기). 사진: SHOTS_DIR/dlg_*.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { inflateSync } from "node:zlib";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
/** 화면의 한 점 색(1×1 사진을 풀어 RGB) — 맨 위 층 겹침은 elementFromPoint 로 잴 수 없어(창이 열린 동안 창 밖은 비활성) 실제 그린 색으로 본다 */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, scale: "css" });
  const parts: Buffer[] = [];
  for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i), type = png.toString("latin1", i + 4, i + 8); if (type === "IDAT") parts.push(png.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts));
  return [raw[1], raw[2], raw[3]];
}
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
    if (w < 768) await dlg.getByRole("button", { name: "닫기", exact: true }).click();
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
    await conf.getByRole("button", { name: "머무르기" }).click();
    await expect(conf).toHaveCount(0);
    await expect(dlg.getByLabel("이름 (40자까지)")).toHaveValue("가상 학교");
    // 고친 채 [닫기](✕) → 묻기 → [버리고 닫기] 면 둘 다 닫히고 커서는 [+ 추가] 로
    await dlg.getByRole("button", { name: "닫기", exact: true }).click();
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

test("dirty 를 넘기지 않은 창도 스스로 앎(#156 검수 L-1): 안 고쳤으면 바깥·[취소]·Esc 로 바로 닫힘 · 고쳤으면 바깥·[취소]·Esc·[닫기] 모두 묻기", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/setup`);
  const add = page.locator(".card", { has: page.getByRole("heading", { name: "과정", exact: true }) }).getByRole("button", { name: "+ 추가" });
  const dlg = page.locator("dialog[open]:not(.confirm)"), conf = page.getByRole("dialog", { name: "닫을까요?" });
  // 안 고침: 바깥 누르기·[취소]·Esc 모두 묻지 않고 닫힘
  for (const how of ["out", "취소", "Escape"]) {
    await add.click();
    await expect(dlg).toHaveCount(1);
    if (how === "out") await page.mouse.click(5, 5); else if (how === "Escape") await page.keyboard.press("Escape"); else await dlg.getByRole("button", { name: "취소", exact: true }).click();
    await expect(dlg, `안 고친 창 ${how}`).toHaveCount(0);
    await expect(conf).toHaveCount(0);
  }
  // 고침: 넷 다 묻고, [머무르기]면 값이 그대로 남음
  await add.click();
  await dlg.getByLabel("이름").fill("고치던 값");
  for (const how of ["out", "취소", "Escape", "닫기"]) {
    if (how === "out") await page.mouse.click(5, 5);
    else if (how === "Escape") await page.keyboard.press("Escape");
    else await dlg.getByRole("button", { name: how, exact: true }).first().click();
    await expect(conf, `고친 창 ${how} → 묻기`).toBeVisible();
    await conf.getByRole("button", { name: "머무르기", exact: true }).click();
    await expect(conf).toHaveCount(0);
    await expect(dlg.getByLabel("이름")).toHaveValue("고치던 값");
  }
  // 쓴 글이 사라지는 물음: [머무르기]가 색칠된 단추(오른쪽 끝)이고 커서도 거기 — Enter · Esc · 창 밖 · ✕ 가 모두 머무르기(총괄 12-29)
  for (const how of ["Enter", "Escape", "out", "✕"]) {
    await page.keyboard.press("Escape");
    await expect(conf).toBeVisible();
    await expect(conf.locator(".df .btn")).toHaveText(["버리고 닫기", "머무르기"]);
    await expect(conf.locator(".df .btn.pri")).toHaveText("머무르기");
    await expect(conf.locator(".df .btn.pri")).toBeFocused();
    if (how === "out") await page.mouse.click(5, 5); else if (how === "✕") await conf.locator(".dh button").click(); else await page.keyboard.press(how);
    await expect(conf, `물음에서 ${how} → 머무르기`).toHaveCount(0);
    await expect(dlg.getByLabel("이름"), `물음에서 ${how} → 쓴 글 그대로`).toHaveValue("고치던 값");
  }
  await page.keyboard.press("Escape");
  await conf.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(add).toBeFocused();
  // 고친 칸을 처음 값으로 되돌리면 고친 것이 아님 · 저장이 성공하면(성공 알림) 고친 표시를 지움 — 저장 뒤 거짓 물음 없음(#156 확인 검수 L-B)
  await add.click();
  await dlg.getByLabel("이름").fill("잠깐");
  await dlg.getByLabel("이름").fill("");
  await page.keyboard.press("Escape");
  await expect(dlg, "처음 값으로 되돌림 → 묻지 않고 닫힘").toHaveCount(0);
  await add.click();
  await dlg.getByLabel("이름").fill("저장된 값");
  // 이 창에서 보내지 않은(단추·Enter 없음) 성공 알림은 창과 상관없는 것 — 고친 표시를 지우지 않음(#156 확인 검수 낮음 3)
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("저장했습니다.", "ok")));
  await page.keyboard.press("Escape");
  await expect(conf, "상관없는 성공 알림 뒤에도 묻기").toBeVisible();
  await conf.getByRole("button", { name: "머무르기", exact: true }).click();
  // 보낸 뒤 더 고친 칸은 그대로 고친 것
  await dlg.getByLabel("이름").press("Enter");
  await dlg.getByLabel("이름").fill("저장된 값 더");
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("저장했습니다.", "ok")));
  await page.keyboard.press("Escape");
  await expect(conf, "보낸 뒤 더 고침 → 묻기").toBeVisible();
  await conf.getByRole("button", { name: "머무르기", exact: true }).click();
  // 보낸 그 값이 저장되면(성공 알림) 묻지 않고 닫힘
  await dlg.getByLabel("이름").press("Enter");
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("저장했습니다.", "ok")));
  await page.keyboard.press("Escape");
  await expect(dlg, "저장 성공 뒤 → 묻지 않고 닫힘").toHaveCount(0);
  await expect(conf).toHaveCount(0);
  // 확인 창은 본문 설명을 aria-describedby 로 잇는다(L-4)
  await add.click();
  await dlg.getByLabel("이름").fill("다시");
  await page.keyboard.press("Escape");
  const desc = await conf.getAttribute("aria-describedby");
  await expect(page.locator(`#${desc}`)).toContainText("고친 내용이 저장되지 않았습니다");
  await conf.getByRole("button", { name: "버리고 닫기" }).click();
});

test("긴 창의 실패 알림은 창 아래 단추 줄 위에 — [취소]·[저장]이 맨 위로 눌림(1024·1280·1440, #156 확인 검수 중간 1)", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/setup`);
  for (const [w, h] of [[1024, 640], [1280, 720], [1440, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.locator(".card", { has: page.getByRole("heading", { name: "과정", exact: true }) }).getByRole("button", { name: "+ 추가" }).click();
    const dlg = page.locator("dialog[open]");
    // 본문을 길게(창이 화면 높이만큼 — 아래 단추 줄이 화면 아래 끝에 옴)
    await dlg.locator(".db").evaluate((db) => { const x = document.createElement("div"); x.style.height = "1600px"; db.append(x); });
    // 꼭 볼 알림(keep)은 창이 열려 있어도 알림 상자에 뜬다(보통 실패는 창 안 오류 줄에만)
    for (const m of ["가상 실패 1", "가상 실패 2", "가상 실패 3"]) await page.evaluate((m) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, "bad", { keep: true })), m);
    await expect(dlg.locator("#toasts .toast.bad")).toHaveCount(3);
    await dlg.locator("#toasts .toast").last().evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    for (const name of ["취소", "저장"]) {
      const b = dlg.locator(".df").getByRole("button", { name, exact: true });
      const top = await b.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
      expect(top, `${w}: 아래 줄 [${name}]이 맨 위(알림이 덮지 않음)`).toBe(true);
    }
    const g = await dlg.evaluate((d) => { const f = d.querySelector(".df")!.getBoundingClientRect(); return [...d.querySelectorAll("#toasts .toast")].every((t) => t.getBoundingClientRect().bottom <= f.top); });
    expect(g, `${w}: 알림은 모두 아래 줄 위`).toBe(true);
    await shot(page, `d_긴창_실패알림_${w}`);
    for (const x of await dlg.getByRole("button", { name: "알림 닫기", exact: true }).all()) await x.click();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(await page.locator("body > #toasts").evaluate((b) => b.style.getPropertyValue("--toast-bottom")), "창이 닫히면 알림 자리는 본래대로").toBe("");
  }
});
test("Esc 거듭(5·10번)에도 묻지 않고 닫히지 않음 · 뒤 화면 멈춤은 열린 창 수와 늘 같음 · 확인 창 Esc 는 원래 창으로(#156 검수 H-1)", async ({ page }) => {
  await owner(page, "/#/weiz/admin/org");
  const add = page.locator(".card", { has: page.getByRole("heading", { name: "학교", exact: true }) }).getByRole("button", { name: "+ 추가" });
  const dlg = page.getByRole("dialog", { name: "학교 추가" }), conf = page.getByRole("dialog", { name: "닫을까요?" });
  const state = () => page.evaluate(() => ({ open: document.querySelectorAll("dialog[open]").length, all: document.querySelectorAll("dialog").length, lock: document.documentElement.classList.contains("dlg-open") }));
  for (const n of [5, 10]) {
    await add.click();
    await dlg.getByLabel("이름 (40자까지)").fill(`가상 학교 ${n}`);
    for (let i = 1; i <= n; i++) {
      await page.keyboard.press("Escape");
      await expect(dlg, `Esc ${i}: 고친 창은 남음`).toBeVisible();
      await expect(conf, `Esc ${i}: 홀수면 확인 창, 짝수면 원래 창으로`).toHaveCount(i % 2);
      expect(await state()).toEqual({ open: 1 + (i % 2), all: 1 + (i % 2), lock: true });
    }
    await expect(dlg.getByLabel("이름 (40자까지)")).toHaveValue(`가상 학교 ${n}`);
    if (n === 5) await conf.getByRole("button", { name: "버리고 닫기" }).click(); // 5번째 Esc 뒤 확인 창 → 버리고 닫기
    else { await page.keyboard.press("Escape"); await conf.getByRole("button", { name: "버리고 닫기" }).click(); }
    await expect(dlg).toHaveCount(0);
    expect(await state(), "닫은 뒤: 창·멈춤 남지 않음").toEqual({ open: 0, all: 0, lock: false });
  }
  // 고친 창이 열린 채 화면을 옮기려 하면(주소 이동·뒤로 가기) 옮기기 전에 묻는다(#156 확인 검수 M-B): 묻는 동안 주소는 그대로,
  //   [머무르기]면 창과 고친 글이 남고, [버리고 옮기기]면 창이 닫히고 그 화면으로. 멈춤은 남지 않음
  const leave = page.getByRole("dialog", { name: "화면을 옮길까요?" });
  await add.click();
  await dlg.getByLabel("이름 (40자까지)").fill("옮기기 전");
  await page.evaluate(() => { location.hash = "#/weiz/admin/users"; });
  await expect(leave).toBeVisible();
  await expect(page, "묻는 동안 주소는 그대로").toHaveURL(/#\/weiz\/admin\/org$/);
  await leave.getByRole("button", { name: "머무르기" }).click();
  await expect(leave).toHaveCount(0);
  await expect(dlg.getByLabel("이름 (40자까지)"), "머무르기: 고친 글 그대로").toHaveValue("옮기기 전");
  await expect(page).toHaveURL(/#\/weiz\/admin\/org$/);
  await page.evaluate(() => { location.hash = "#/weiz/admin/users"; });
  await leave.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/weiz\/admin\/users$/);
  expect(await state()).toEqual({ open: 0, all: 0, lock: false });
  // 뒤로 가기도 같다(조직 화면으로 옮겨 와 창을 고친 채 뒤로 → 사용자 화면으로 가려 함)
  await page.evaluate(() => { location.hash = "#/weiz/admin/org"; });
  await expect(add).toBeVisible();
  await add.click();
  await dlg.getByLabel("이름 (40자까지)").fill("뒤로 전");
  await page.goBack();
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "머무르기" }).click();
  await expect(dlg.getByLabel("이름 (40자까지)")).toHaveValue("뒤로 전");
  await page.keyboard.press("Escape");
  await conf.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  // 안 고친 창은 묻지 않고 닫힘(사용자 화면 → 조직 화면에서 창을 열고 뒤로)
  await page.evaluate(() => { location.hash = "#/weiz/admin/users"; });
  await page.evaluate(() => { location.hash = "#/weiz/admin/org"; });
  await add.click();
  await expect(dlg).toBeVisible();
  await page.goBack();
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await state()).toEqual({ open: 0, all: 0, lock: false });
});

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  test(`창이 열린 채 저장 실패 ${w}: 창 안 오류 줄 하나로만 알림(총괄 12-24) · 꼭 볼 알림은 창 위에 보이고 [닫기]까지 남음(#156 검수 M-1·L-2)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await owner(page, `/#/weiz/class/${term}/setup`);
    await page.route((u) => u.href === API, async (r) => {
      const b = JSON.parse(r.request().postData() ?? "{}");
      if (b.action !== "classSetup") return r.fallback();
      await r.fulfill({ status: 400, json: { ok: false, error: "가상 실패: 저장하지 못했습니다." } });
    });
    await page.locator(".card", { has: page.getByRole("heading", { name: "과정", exact: true }) }).getByRole("button", { name: "+ 추가" }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.getByLabel("이름").fill("실패할 과정");
    await dlg.getByRole("button", { name: "저장" }).click();
    // 알림 상자(하나)는 창이 열린 동안 맨 위 창 안에 붙는다(#156 확인 검수 M-A — 창 밖은 비활성이라 읽히지도 눌리지도 않음)
    await expect(dlg.locator(".dlg-err")).toHaveText("가상 실패: 저장하지 못했습니다.");
    await expect(page.locator("#toasts .toast"), "같은 글을 오른쪽 아래에 또 띄우지 않음").toHaveCount(0);
    await shot(page, `d_실패_창안_하나_${w}`);
    await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("가상 실패 꼭 볼 알림", "bad", { keep: true })));
    const t = dlg.locator("#toasts .toast.bad");
    await expect(t).toContainText("가상 실패");
    await expect(page.locator("#toasts"), "알림 상자는 하나").toHaveCount(1);
    await expect(dlg.getByRole("button", { name: "닫기", exact: true }), "창의 [닫기](✕) 하나").toHaveCount(1);
    await expect(dlg.getByRole("button", { name: "알림 닫기", exact: true }), "알림의 [알림 닫기] 하나").toHaveCount(1);
    // 비활성이 아님(화면 읽기 나무에 있음) · 머리 줄(제목·✕)을 가리지 않음 · 알림 [닫기]가 그 자리에서 맨 위(눌림)
    const g = await t.evaluate((el) => {
      const d = el.closest("dialog")!, hd = d.querySelector(":scope > .dh")!.getBoundingClientRect(), r = el.getBoundingClientRect(), x = el.querySelector(".toast-x")!.getBoundingClientRect();
      const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
      return { inert: !!el.closest("[inert]"), overHead: r.top < hd.bottom && r.bottom > hd.top && r.left < hd.right && r.right > hd.left, hitX: !!hit?.closest(".toast-x"), xw: Math.round(x.width), xh: Math.round(x.height) };
    });
    expect([g.inert, g.overHead, g.hitX], "비활성 아님 · 머리 줄 안 가림 · [알림 닫기]가 맨 위").toEqual([false, false, true]);
    expect(Math.min(g.xw, g.xh), "[알림 닫기] 누르는 자리 44 이상").toBeGreaterThanOrEqual(44);
    await expect(dlg.locator(".dlg-err")).toContainText("가상 실패");
    await expect(dlg.locator(".dlg-err")).toHaveAttribute("role", "alert");
    // 알림이 창·어두운 바탕 위에 보임: 알림 안쪽 가장자리 한 점의 화면 색이 알림 바탕색 그대로(가려지거나 어두워지지 않음)
    await t.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const want = await t.evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number));
    const box = (await t.boundingBox())!;
    const got = await pixel(page, box.x + 3, box.y + box.height / 2);
    expect(got.every((v, i) => Math.abs(v - want[i]) <= 8), `알림이 창 위에 보임 ${got} / ${want}`).toBe(true);
    await shot(page, `d_실패알림_창위_${w}`);
    // 실패 알림은 남는 시간이 지나도 남음 → [닫기]
    await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "200ms"));
    await page.waitForTimeout(700);
    await expect(t).toBeVisible();
    // 성공 알림 셋이 한 번에(1초 안) 와도 실패 알림은 밀리지 않음 — 성공 알림은 마지막 하나만 남음(총괄 결정 12-24)
    await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "4000ms")); // 세는 동안 성공 알림이 시간이 다 되어 빠지지 않게
    await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => { for (const m of ["가상 성공 1", "가상 성공 2", "가상 성공 3"]) u.toast(m, "ok"); }));
    await expect(t).toBeVisible();
    await expect(dlg.locator("#toasts .toast:not(.out):not(.more):visible")).toHaveText([/가상 실패/, "가상 성공 3"]);
    // 성공 알림은 누르면 바로 접힘 — 아래 확인이 알림에 가리지 않게
    await dlg.locator("#toasts .toast.ok", { hasText: "가상 성공 3" }).click();
    await expect(dlg.locator("#toasts .toast.ok")).toHaveCount(0);
    await expect(dlg.locator("#toasts .toast.more")).toHaveCount(0);
    // 확인 창이 위에 겹치면 알림 상자는 맨 위 창(확인 창)으로 옮겨 가고, 닫히면 돌아온다
    await dlg.getByLabel("이름").fill("겹침");
    await page.keyboard.press("Escape");
    const conf = page.getByRole("dialog", { name: "닫을까요?" });
    await expect(conf.locator("#toasts .toast.bad")).toContainText("가상 실패");
    await conf.getByRole("button", { name: "머무르기", exact: true }).click();
    await expect(dlg.locator("#toasts .toast.bad")).toContainText("가상 실패");
    // 다시 고치기 시작하면 오류 줄은 지워짐(쓴 글은 그대로)
    await dlg.getByLabel("이름").fill("다시");
    await expect(dlg.locator(".dlg-err")).toBeHidden();
    await expect(dlg.getByLabel("이름"), "오류 줄을 지워도 쓴 글은 그대로").toHaveValue("다시");
    // 창이 열린 채 알림의 [알림 닫기]가 눌린다
    await t.getByRole("button", { name: "알림 닫기", exact: true }).click();
    await expect(page.locator("#toasts .toast.bad")).toHaveCount(0);
    await expect(dlg).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.locator("body > #toasts"), "창이 닫히면 알림 상자는 본문으로").toHaveCount(1);
    await page.evaluate(() => document.documentElement.style.removeProperty("--toast-life"));
  });
}

test("보통 알림은 마우스를 올리면 멈춤, 떠나면 다시 셈(#156 검수 L-2)", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/overview`);
  await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "400ms"));
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("가상 멈춤 알림", "ok")));
  const t = page.locator("#toasts .toast", { hasText: "가상 멈춤 알림" });
  await t.hover();
  await page.waitForTimeout(900);
  await expect(t, "올려 둔 동안 남음").toBeVisible();
  await page.mouse.move(5, 5);
  await expect(t).toHaveCount(0, { timeout: 3000 });
});

test("390 창 본문은 창 폭을 넘지 않음(#156 검수 M-2): 학생 넣기", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await owner(page, `/#/weiz/class/${term}/roster`);
  await page.getByRole("button", { name: /학생 넣기/ }).first().click();
  const dlg = page.getByRole("dialog", { name: "학생 넣기" });
  await settle(dlg);
  const g = await dlg.evaluate((d) => { const b = d.querySelector(".db")!; const r = d.getBoundingClientRect(), x = b.getBoundingClientRect(); return { dr: Math.round(r.right), br: Math.round(x.right), sw: b.scrollWidth, cw: b.clientWidth }; });
  expect(g.br, "본문 오른쪽 끝 ≤ 창 오른쪽 끝").toBeLessThanOrEqual(g.dr);
  expect(g.sw, "본문 안에서 옆으로 넘치지 않음").toBeLessThanOrEqual(g.cw + 1);
  await shot(page, "d_학생추가_390");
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

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  test(`겹침 ${w}: 창 위에는 확인·고르기 창만(뼈대 9절) — 고르기 창은 조용히 겹치고 좁은 화면에서도 가득 아님 · 보통 창을 겹치면 개발 오류`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const errs: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await owner(page, "/#/weiz/admin/org");
    await page.locator(".card", { has: page.getByRole("heading", { name: "학교", exact: true }) }).getByRole("button", { name: "+ 추가" }).click();
    const base = page.getByRole("dialog", { name: "학교 추가" });
    await expect(base).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/\bdlg-full\b/);
    // 화면이 쓰는 고르기 창(출력물 저장 전 배경 고르기 = openChoice)을 같은 모듈로 연다
    await page.evaluate(() => { void import("/src/shared/ui/image_save.ts").then((m) => m.askTheme("가상 배경 고르기")); }); // 고른 값을 기다리지 않음(Esc 로 닫는다)
    const pick = page.getByRole("dialog", { name: "가상 배경 고르기" });
    await expect(pick).toBeVisible();
    await expect(pick).toHaveClass(/\bconfirm\b/);
    await expect(page.locator("dialog[open]")).toHaveCount(2);
    await expect(page.locator("html"), "맨 위가 고르기 창이면 가득 창 표시를 끈다").not.toHaveClass(/\bdlg-full\b/);
    await settle(pick);
    const box = (await pick.boundingBox())!;
    expect(box.width, "고르기 창은 좁은 화면에서도 화면 가득이 아님").toBeLessThan(w);
    await shot(page, `dlg_choice_over_${w}`);
    await page.keyboard.press("Escape");
    await expect(pick).toHaveCount(0);
    await expect(base, "Esc 는 맨 위(고르기 창)만 닫음").toBeVisible();
    expect(errs.filter((e) => e.includes("창 위에 보통 창"))).toEqual([]);
    // 규칙을 어기는 코드(보통 창 위에 보통 창)는 개발 중 오류로 드러난다
    await page.evaluate(() => import("/src/shared/ui/dialog.ts").then((m) => { m.openDialog("가상 겹친 창", () => "가상 본문" as never, { leave: null }); }));
    await expect(page.getByRole("dialog", { name: "가상 겹친 창" })).toBeVisible();
    await expect.poll(() => errs.filter((e) => e.includes("창 위에 보통 창을 열었습니다(가상 겹친 창)")).length).toBe(1);
  });
}

test("움직임 빈 자리(뼈대 10절): 탭·왼쪽 목록·저장 표시·좁은 목록·조건 줄·홈 숫자 카드 · 빈 상태 그림(표 칸에는 없음) — 변수 시간, 움직임 줄이기면 꺼짐", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/overview`);
  await expect(page.locator(".head h1")).toHaveText("수업 현황");
  // 실제 화면: 왼쪽 화면 목록의 켜진 줄
  const on = page.locator("aside.side .item.on").first();
  await expect(on).toBeVisible();
  expect(await on.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).animationDuration])).toEqual(["item-on", "0.2s"]);
  // 같은 규칙을 쓰는 다른 자리(그 상태가 되기까지 긴 준비가 필요한 것): 같은 문서에 붙인 가상 요소로 CSS 규칙을 본다
  const probe = () => page.evaluate(() => {
    const host = document.createElement("div");
    host.innerHTML = `<div class="tabs"><a class="on">가</a></div><span class="savest ok">저장됨</span><span class="savest bad">실패</span><span class="savest ing">저장 중</span>
      <aside class="side over"></aside><div class="cond open"><div class="cond-f"></div></div><div class="row-in"></div>
      <div class="home"><div class="kpis"><div class="kpi"></div><div class="kpi"></div><div class="kpi"></div><div class="kpi"></div></div></div><div class="empty">자료가 없습니다.</div>
      <table><tbody><tr><td class="empty">자료가 없습니다.</td></tr></tbody></table><div class="empty e0"></div><dialog><div class="empty">창 안 빈 상태</div></dialog>`;
    host.style.cssText = "position:absolute;left:-9999px;top:0";
    document.body.appendChild(host);
    const a = (sel: string) => { const cs = getComputedStyle(host.querySelector(sel)!); return `${cs.animationName} ${cs.animationDuration} ${cs.animationDelay}`; };
    const out = {
      tab: a(".tabs a.on"), ok: a(".savest.ok"), bad: a(".savest.bad"), ing: a(".savest.ing"), side: a(".side.over"), cond: a(".cond.open .cond-f"), row: a(".row-in"),
      kpi1: a(".kpi:nth-child(1)"), kpi4: a(".kpi:nth-child(4)"),
      // 그림이 실제로 그려지는가(숨김 규칙 display:none 이 이기는지까지)
      ...(() => { const pic = (sel: string) => { const cs = getComputedStyle(host.querySelector(sel)!, "::before"); return cs.display !== "none" && cs.maskImage.includes("svg"); };
        return { empty: pic("div.empty"), emptyTd: pic("td.empty"), emptyBlank: pic("div.empty.e0"), emptyDlg: pic("dialog div.empty") }; })(),
    };
    host.remove();
    return out;
  });
  expect(await probe()).toEqual({
    tab: "tab-on 0.2s 0s", ok: "st-ok 0.2s 0s", bad: "st-bad 0.2s 0s", ing: "breathe 0.96s 0s", side: "side-in 0.2s 0s", cond: "unfold 0.2s 0s", row: "unfold 0.2s 0s",
    kpi1: "kpi-in 0.32s 0s", kpi4: "kpi-in 0.32s 0.18s", empty: false, emptyTd: false, emptyBlank: false, emptyDlg: false, // 빈 상태 그림은 어디에도 없음(항목 117 공용 틀 frame.css — 왜 비었는지 한마디 + 단추 하나)
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const r = await probe();
  for (const k of ["tab", "ok", "bad", "ing", "side", "cond", "row", "kpi1", "kpi4"] as const) expect(r[k], `움직임 줄이기: ${k}`).toMatch(/ 0\.001s 0s$/);
  expect(await on.evaluate((el) => getComputedStyle(el).animationDuration)).toBe("0.001s");
  await page.emulateMedia({ reducedMotion: null });
});

for (const [w, h] of WIDTHS) {
  test(`알림 ${w}: 한 자리 · 머리 줄 안 가림 · 같은 알림 합침 · 앞의 성공 알림은 접음 · 실패 알림은 둘까지`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await owner(page, `/#/weiz/class/${term}/overview`);
    await expect(page.locator(".head h1")).toHaveText("수업 현황");
    // 화면이 쓰는 것과 같은 toast()(개발 서버의 같은 모듈)
    const say = (m: string, k = "ok") => page.evaluate(([m, k]) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, k as "ok")), [m, k]);
    const live = page.locator("#toasts .toast:not(.out)");
    // 둘까지·외 n건을 보는 동안 앞 알림이 시간이 다 되어 빠지지 않게 남는 시간을 넉넉히(4초, 변수)
    await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "4000ms"));
    await say("저장했습니다.");
    await say("저장했습니다.");
    await expect(live, "같은 알림 두 번 → 하나").toHaveCount(1);
    const shown = page.locator("#toasts .toast:not(.out):not(.more):visible");
    // 한 번에 함께 난 알림은 접지 않고 둘까지 보임 — 넘친 것은 '외 n건'
    await page.waitForTimeout(1200);
    for (const m of ["가상 알림 1", "가상 알림 2", "가상 알림 3"]) await say(m, "");
    await expect(shown, "1초 넘게 앞서 난 '저장했습니다.'는 접히고, 함께 난 셋 가운데 둘까지 보임").toHaveText(["가상 알림 2", "가상 알림 3"]);
    await expect(page.locator("#toasts .toast.more"), "넘친 것은 '외 n건'").toHaveText("외 1건"); // '가상 알림 1'
    // 다음 단계(1초 뒤)의 알림이 오면 앞 단계의 보통·성공 알림은 모두 접힘
    await page.waitForTimeout(1200);
    await say("가상 알림 0");
    await say("가상 알림 4"); // 성공 알림끼리는 함께 나도 마지막 하나만(총괄 결정 12-24)
    await expect(shown, "앞 단계 알림은 접힘").toHaveText(["가상 알림 4"]);
    await expect(page.locator("#toasts .toast.more")).toHaveCount(0);
    // 실패 알림은 접히지 않음 — 숨기는 차례: 보통·성공 먼저, 그다음 오래된 실패
    for (const m of ["가상 실패 1", "가상 실패 2", "가상 실패 3"]) await say(m, "bad");
    await expect(shown, "둘까지만 보임").toHaveText(["가상 실패 2", "가상 실패 3"]);
    await expect(page.locator("#toasts .toast.more"), "넘친 것은 '외 n건'").toHaveText("외 2건"); // '가상 알림 4'(방금 난 것이라 접히지 않고 숨음)·'가상 실패 1'
    await page.locator("#toasts").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const geo = await page.evaluate(() => {
      const t = document.getElementById("toasts")!.getBoundingClientRect(), hd = document.querySelector(".head")!.getBoundingClientRect();
      return { right: Math.round(innerWidth - t.right), bottom: Math.round(innerHeight - t.bottom), center: Math.round(Math.abs((t.left + t.right) / 2 - innerWidth / 2)), overHead: t.top < hd.bottom && t.bottom > hd.top };
    });
    expect(geo.overHead, "머리 줄(제목·조건)을 가리지 않음").toBe(false);
    if (w < 768) expect([geo.bottom, geo.center], "좁은 화면: 아래 가운데").toEqual([16, 0]);
    else expect([geo.right, geo.bottom], "오른쪽 아래").toEqual([24, 24]);
    await shot(page, `dlg_알림_${w}`);
    // 실패 알림은 [알림 닫기]까지 남고, 보통 알림은 남는 시간(--toast-life) 뒤 사라진다(숨었던 것은 보인 뒤부터 셈)
    for (let i = 0; i < 3; i++) await page.locator("#toasts .toast.bad:visible").first().getByRole("button", { name: "알림 닫기" }).click();
    await page.mouse.move(1, 300); // 마우스가 알림 위에 남아 있으면 남는 시간을 세지 않음(읽는 동안 멈춤)
    await expect(page.locator("#toasts .toast")).toHaveCount(0, { timeout: 14_000 });
  });
}

test("알림: 실패 알림 둘이 남아 있어도 방금 난 성공 알림은 보임(가장 오래된 실패 알림이 '외 1건'으로 숨음 — #280 CI naesin_ai 270)", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/overview`);
  await expect(page.locator(".head h1")).toHaveText("수업 현황");
  const shown = page.locator("#toasts .toast:not(.out):not(.more):visible");
  for (const m of ["가상 실패 가", "가상 실패 나"]) await page.evaluate((m) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, "bad")), m);
  await expect(shown).toHaveText([/가상 실패 가/, /가상 실패 나/]);
  await page.waitForTimeout(1200);
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("가상 성공 다", "ok")));
  await expect(shown, "방금 난 성공 알림은 보이고, 숨는 것은 가장 오래된 실패 알림").toHaveText([/가상 실패 나/, "가상 성공 다"]);
  await expect(page.locator("#toasts .toast.more")).toHaveText("외 1건");
  // 성공 알림이 빠지면 숨었던 실패 알림이 다시 보임
  await page.locator("#toasts .toast.ok", { hasText: "가상 성공 다" }).click();
  await expect(shown).toHaveText([/가상 실패 가/, /가상 실패 나/]);
  await expect(page.locator("#toasts .toast.more")).toHaveCount(0);
  for (const x of await page.locator("#toasts").getByRole("button", { name: "알림 닫기", exact: true }).all()) await x.click();
});
test("알림: 읽고 있는 알림(커서·마우스가 안에 있음)은 1초 뒤 새 알림이 와도 접히지 않고 커서도 그대로(#280 검수 1)", async ({ page }) => {
  await owner(page, `/#/weiz/class/${term}/overview`);
  await expect(page.locator(".head h1")).toHaveText("수업 현황");
  await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "10000ms"));
  const say = (m: string) => page.evaluate((m) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, "ok")), m);
  const shown = page.locator("#toasts .toast:not(.out):not(.more):visible");
  // 자판: 단추가 있는 성공 알림의 단추에 커서를 둔 채 1초 넘게 → 새 알림
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("가상 단추 알림", "ok", { act: { label: "가상 열기", run: () => {} } })));
  const act = page.locator("#toasts .toast-act", { hasText: "가상 열기" });
  await act.focus();
  await page.waitForTimeout(1200);
  await say("가상 다음 알림 1");
  await expect(shown, "커서가 있는 알림은 남음").toHaveText([/가상 단추 알림/, "가상 다음 알림 1"]);
  await expect(act, "커서도 그대로").toBeFocused();
  // 마우스: 알림 위에 마우스를 둔 채 1초 넘게 → 새 알림
  await page.locator("#toasts .toast", { hasText: "가상 다음 알림 1" }).hover();
  await act.blur();
  await page.waitForTimeout(1200);
  await say("가상 다음 알림 2");
  await expect(shown, "마우스가 있는 알림은 남고, 읽지 않던 앞 알림은 접힘").toHaveText(["가상 다음 알림 1", "가상 다음 알림 2"]);
  await page.evaluate(() => document.documentElement.style.removeProperty("--toast-life"));
});
