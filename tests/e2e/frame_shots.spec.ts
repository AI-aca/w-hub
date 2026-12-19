// 공용 틀 앞뒤 사진(항목 117 1단계): 가상 자료(click_audit_seed 보통)로 원장 계정의 화면 몇 개를 폭 1920 · 1440 · 390 에서 찍는다.
//   FRAME_SHOTS=1 일 때만 돈다. FRAME_SEED=1 이면 시험 DB 를 지우고 가상 자료를 넣는다(자기 자리 DB 에서만). 실서버에 아무것도 보내지 않는다.
//   FRAME_OUT = 사진 폴더(폭마다 하위 폴더) · FRAME_SCREENS = 찍을 화면 '이름=주소꼬리' 쉼표 목록(주소꼬리 앞에 작업공간 열쇠 A·B).
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare } from "./fixtures";
import { OWNER } from "./click_audit_seed";
import { frameWs, oneCenter } from "./frame_seed";
// FRAME_ONE=1: 센터 하나만 맡은 가상 계정(작업공간 A 모든 영역 관리, 첫 센터만)으로 찍는다 — 센터 표시가 이름만인 모양

test.skip(!process.env.FRAME_SHOTS, "FRAME_SHOTS=1 일 때만");
test.setTimeout(30 * 60_000);
const OUT = process.env.FRAME_OUT ?? "";
const WIDTHS = (process.env.FRAME_WIDTHS ?? "1920,1440,390").split(",").map(Number);
const H: Record<number, number> = { 1920: 1080, 1440: 900, 390: 844, 2560: 1440, 1707: 960 };
// 글자 크기 견줌(FRAME_FS = 14.5 · 15.5): 본문과 함께 작은 글·표 머리·칸 높이를 비례해 올린 벌을 화면 위에 덮어 찍는다(코드 기본값은 13.5)
const FS_SET: Record<string, string> = {
  "14.5": ":root:root{--fs-xs:13px;--fs-s:13px;--fs-m:14.5px;--fs-l:16px;--fs-xl:20px;--fs-xxl:23px;--fs-num:30px;--ctl:36px;--row:40px} main table.t th{height:42px} main table.t td{height:46px} .btn.sm{height:30px}",
  "15.5": ":root:root{--fs-xs:14px;--fs-s:14px;--fs-m:15.5px;--fs-l:17px;--fs-xl:21px;--fs-xxl:24px;--fs-num:32px;--ctl:38px;--row:42px} main table.t th{height:44px} main table.t td{height:50px} .btn.sm{height:32px}",
};
const FS = FS_SET[process.env.FRAME_FS ?? ""] ?? "";
const SCREENS = (process.env.FRAME_SCREENS ?? "home=A/home,record=A/record,naesin=A/naesin/input").split(",").map((s) => s.split("="));

async function calm(page: Page): Promise<void> {
  await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(500);
}

/** 보이는 표(table.t)에서 이웃한 두 칸 글자 사이 빈 폭의 최댓값(px) */
async function widestGap(page: Page): Promise<number> {
  return page.evaluate(() => {
    let max = 0;
    for (const t of Array.from(document.querySelectorAll<HTMLTableElement>("main table.t"))) {
      if (!t.offsetParent) continue;
      const head = t.tHead?.rows[0];
      if (!head) continue;
      // 칸마다 글자(내용)가 차지하는 가장 왼쪽·가장 오른쪽 → 이웃 두 칸 글자 사이 빈 폭 = 오른칸 가장 왼쪽 - 왼칸 가장 오른쪽
      const n = head.cells.length, lo: number[] = [], hi: number[] = [];
      for (let i = 0; i < n; i++) {
        let l = Infinity, r = -Infinity;
        for (const row of Array.from(t.rows)) {
          const c = row.cells[i];
          if (!c || c.colSpan > 1 || row.cells.length !== n || !c.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(c);
          const b = range.getBoundingClientRect();
          if (b.width) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
        }
        lo.push(l); hi.push(r);
      }
      for (let i = 1; i < n; i++) if (isFinite(lo[i]) && isFinite(hi[i - 1])) max = Math.max(max, lo[i] - hi[i - 1]);
    }
    return Math.round(max);
  });
}

test("공용 틀 사진", async ({ page, request }) => {
  expect(OUT, "FRAME_OUT 이 필요합니다").not.toBe("");
  mkdirSync(OUT, { recursive: true });
  const ws = await frameWs(request, OUT);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  const who = process.env.FRAME_ONE ? await oneCenter(request, ws.A) : OWNER;
  await loginAs(page, who.email, who.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const gaps: Record<string, number> = {}, more: Record<string, string> = {}, rows: Record<string, number> = {};
  for (const w of WIDTHS) {
    mkdirSync(`${OUT}/${w}`, { recursive: true });
    await page.setViewportSize({ width: w, height: H[w] ?? 900 });
    for (const [name, tail] of SCREENS) {
      const [k, ...rest] = tail.split("/");
      await page.goto(`/#/${ws[k]}/${rest.join("/")}`);
      await calm(page);
      if (FS) await page.addStyleTag({ content: FS });
      // FRAME_FOLD=1: 왼쪽 화면 목록을 접은 모양(아이콘만 남는 좁은 띠)
      const tog = page.locator(".side .tog[aria-expanded=true]");
      if (process.env.FRAME_FOLD && await tog.count()) { await tog.click(); await page.waitForTimeout(300); }
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${OUT}/${w}/${name}.png` });
      gaps[`${w}/${name}`] = await widestGap(page);
      // 한 화면(스크롤 없이)에 다 보이는 표 줄 수(묶음 머리 줄 빼고)
      rows[`${w}/${name}`] = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLTableRowElement>("main table tbody tr"))
        .filter((r) => r.cells.length > 1 && r.offsetParent && r.getBoundingClientRect().bottom <= innerHeight).length);
      more[`${w}/${name}`] = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("main :is(.tbox,.gridwrap)")).filter((b) => b.offsetParent).map((b) => `${b.className} ${b.scrollWidth}/${b.clientWidth} more=${b.dataset.more ?? ""}`).join(" | "));
    }
  }
  writeFileSync(`${OUT}/gaps.json`, JSON.stringify({ gaps, rows, more }, null, 1));
});
