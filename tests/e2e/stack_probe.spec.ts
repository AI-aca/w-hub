// 찾는 도구(시험 아님): 표의 한 칸 · 목록의 한 줄 · 단추 묶음 안에 누르는 것(단추 · 링크)이 둘 이상 세로로 쌓인 곳을 화면에서 잰다(1707×897).
//   STACK_OUT=<폴더> 일 때만 돈다(CI 에서는 건너뜀). 가상 자료는 frame_seed(FRAME_SEED=1 이면 시험 DB 를 비우고 넣음 — 자기 자리 DB 에서만).
//   두 작업공간의 위 메뉴 → 왼쪽 목록 화면을 모두 열어 잰다. 찾은 곳은 <폴더>/stack.json, 찾은 화면은 <폴더>/<화면>.png.
//   창(대화상자) 안은 열지 않는다 — 창 안은 코드로 따로 본다(flex-direction:column 인 단추 묶음).
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { OWNER } from "./click_audit_seed";
import { loginAs, prepare } from "./fixtures";
import { frameWs } from "./frame_seed";

const OUT = process.env.STACK_OUT ?? "";
test.skip(!OUT, "STACK_OUT 이 있을 때만");
test.setTimeout(40 * 60_000);

interface Hit { where: string; texts: string[]; tops: number[] }
/** 화면 안(본문 · 열린 창)의 칸마다: 보이는 누르는 것 둘 이상이 가로로 겹치면서 위아래로 떨어져 있으면(한 열에 세로로 쌓임) 적는다 */
function probe(): Hit[] {
  const vis = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const root = document.querySelector("dialog[open]") ?? document.querySelector("main") ?? document.body;
  const boxes = [...root.querySelectorAll<HTMLElement>("td, [role=listitem], li, [class*=acts], [class*=-act], .row-acts, .cell-acts")];
  const out: Hit[] = [], seen = new Set<string>();
  for (const b of boxes) {
    const cs = [...b.querySelectorAll<HTMLElement>("button, a[href], [role=button]")].filter((e) => vis(e) && !e.closest("[aria-hidden=true]"));
    // 안쪽 칸이 따로 잡히므로, 이 칸 바로 안의 것만(더 안쪽 td · li 에 든 것은 그 칸이 맡음)
    const own = cs.filter((e) => e.parentElement?.closest("td, [role=listitem], li, [class*=acts], [class*=-act]") === b);
    if (own.length < 2) continue;
    const rs = own.map((e) => e.getBoundingClientRect());
    let stacked = false;
    for (let i = 0; i < rs.length && !stacked; i++) for (let j = 0; j < rs.length && !stacked; j++) {
      if (i === j) continue;
      const a = rs[i], c = rs[j];
      stacked = c.top >= a.bottom - 2 && Math.min(a.right, c.right) - Math.max(a.left, c.left) > 4;
    }
    if (!stacked) continue;
    const t = b.closest("table"), th = (() => {
      if (!t || b.tagName !== "TD") return "";
      const idx = [...(b.parentElement?.children ?? [])].indexOf(b);
      return t.querySelector(`thead tr:last-child > :nth-child(${idx + 1})`)?.textContent?.trim() ?? "";
    })();
    const where = t ? `표 "${t.getAttribute("aria-label") ?? t.className}" › 칸 "${th}"` : `${b.tagName.toLowerCase()}.${[...b.classList].join(".")}`;
    if (seen.has(where)) continue;
    seen.add(where);
    out.push({ where, texts: own.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30)), tops: rs.map((r) => Math.round(r.top)) });
  }
  return out;
}

async function settle(page: Page): Promise<void> {
  await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector("main.main[data-net], .net-bar"), null, { timeout: 20_000 }).catch(() => {});
  await page.mouse.move(-10, -10);
  await page.waitForTimeout(600);
}

test("한 칸 · 한 줄 안에 세로로 쌓인 단추·링크 찾기", async ({ page, request }) => {
  mkdirSync(OUT, { recursive: true });
  const ws = await frameWs(request, OUT);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const hrefs = (sel: string) => page.locator(sel).evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href") ?? "").filter((h) => h.startsWith("#/")))]);
  const all = new Set<string>();
  for (const k of ["A", "B"]) {
    await page.goto(`/#/${ws[k]}/home`); await settle(page);
    for (const top of await hrefs("nav.menu a[href]")) {
      all.add(top);
      await page.goto(`/${top}`); await settle(page);
      for (const s of await hrefs("aside.side a[href]")) all.add(s);
    }
  }
  const res: Record<string, Hit[]> = {};
  for (const h of [...all].sort()) {
    await page.goto(`/${h}`); await settle(page);
    const hits = await page.evaluate(probe);
    if (!hits.length) continue;
    const name = h.replace(/^#\//, "").replace(/[^\w가-힣-]+/g, "_");
    res[h] = hits;
    await page.screenshot({ path: `${OUT}/${name}.png` });
  }
  writeFileSync(`${OUT}/stack.json`, JSON.stringify({ screens: [...all].sort(), hits: res }, null, 2));
  console.log(`잰 화면 ${all.size}개 · 찾은 화면 ${Object.keys(res).length}개`);
});

test("찾는 규칙 확인: 한 칸에 세로로 쌓인 단추 둘은 잡고, 가로로 놓인 둘은 안 잡음(서버 없이)", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  const cell = (style: string) => `<td><div style="${style}"><button>저장</button><button>바뀐 내역</button></div></td>`;
  await page.setContent(`<main><table aria-label="가"><thead><tr><th>세로</th><th>가로</th><th>좁아서 꺾임</th></tr></thead><tbody><tr>${cell("display:flex;flex-direction:column")}${cell("display:flex;gap:8px")}<td style="width:60px;max-width:60px"><button>저장</button> <button>바뀐 내역</button></td></tr></tbody></table>
    <div class="dr-acts" style="display:flex;flex-direction:column;width:200px"><button>저장</button><button>AI</button></div></main>`);
  const hits = await page.evaluate(probe);
  expect(hits.map((h) => h.where).sort()).toEqual(["div.dr-acts", "표 \"가\" › 칸 \"세로\"", "표 \"가\" › 칸 \"좁아서 꺾임\""].sort());
});
