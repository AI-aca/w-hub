// 화면 머리 390 폭(항목 117 결정): 767 아래에서 머리의 보조 단추(actions)는 줄바꿈하지 않고 한 줄 — 넘치면 옆으로 밀고 끝을 흐림(공용 markMore).
//   감추지 않는다(더 보기로 묶지 않음). 주 단추(.btn.pri)는 제목 줄에(보조 단추 줄에 없음), 보조 단추 줄 차례는 자주 쓰는 것 · [사용법 안내] · [바뀐 내역](실전특강만 [바뀐 내역]이 줄 맨 왼쪽 — 낱말 표에서 정한 차례).
//   통과 조건: 390 에서 머리(제목 + 단추 한 줄 + lead + 요약, 화면 안 갈래 탭 제외)가 200px 를 넘는 화면이 없음. 넓은 화면(1440)은 전과 같이 제목 줄에 그대로.
//   가상 자료는 사용 안내 그림과 같은 것(guide_steps.seed)을 쓴다.
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { DAY0, NS, OWNER, S, WS, WSB, seed } from "./guide_steps";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
test.afterAll(resetDb);
const OUT = process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const MAX = 200;

/** 재 볼 화면(이름 → 주소). 모의고사 · 내신 · 기출 분석 · 실전특강 · 일일보고 · 학생 한 명 */
function screens(): [string, string][] {
  const nq = (s: string, e: string) => `/#/${WS}/naesin/${s}?c=${S.nc}&y=${NS.year}&s=${encodeURIComponent(NS.subject)}&e=${encodeURIComponent(e)}`;
  return [
    ...["input", "manage", "total", "rank", "report", "trend", "settings"].map((k): [string, string] => [`모의고사 ${k}`, `/#/${WS}/mock/${S.e2}/${k}`]),
    ...["input", "stats", "school", "student", "honor"].map((k): [string, string] => [`내신 ${k}`, nq(k, "1-기말")]),
    ...["qinput", "qreport", "qstats", "qlist", "qsettings"].map((k): [string, string] => [`기출 ${k}`, nq(k, "1-중간")]),
    ...["overview", "summary", "detail", "math", "roster", "week", "week/fill", "dash", "mock", "report", "focus", "alerts", "setup", "rules"]
      .map((k): [string, string] => [`실전특강 ${k}`, `/#/${WS}/class/${S.tA2}/${k}`]),
    ...["day", "week", "month", "settings"].map((k): [string, string] => [`일일보고 ${k}`, `/#/${WSB}/daily/${k}?d=${DAY0}`]),
    ["학생 한 명", `/#/${WS}/students/${S.hb}`],
  ];
}

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator("main.main[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".main .head h1")).toBeVisible();
  // markMore 는 크기 바뀜을 다음 그림에서 잰다(감시 콜백 → requestAnimationFrame) — 두 그림 기다린 뒤 잰다
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** 머리 높이(화면 안 갈래 탭 줄 위까지) · 보조 단추 줄의 단추 이름·윗변·주 단추 수 */
const measure = (page: Page) => page.locator(".main .head").first().evaluate((h) => {
  // 390 은 머리 상자를 풀어(display:contents — 시험 탭 줄만 위에 붙게, 항목 117 총괄 051252 고침 7) 머리 자리 = 속 줄들을 합친 자리
  const rect = (e: Element): { top: number; bottom: number } => {
    if (getComputedStyle(e).display !== "contents") return e.getBoundingClientRect();
    const rs = [...e.children].filter((c) => c.getClientRects().length || getComputedStyle(c).display === "contents").map(rect).filter((r) => r.bottom > r.top);
    return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  };
  const hb = rect(h);
  const tb = h.querySelector(":scope > .tabs")?.getBoundingClientRect();
  const acts = h.querySelector<HTMLElement>(".hacts");
  const kids = acts ? [...acts.children].filter((e) => (e as HTMLElement).checkVisibility()) as HTMLElement[] : [];
  return {
    core: Math.round((tb ? tb.top : hb.bottom) - hb.top),
    names: kids.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()),
    // 한 줄 = 단추·글의 세로 가운데가 모두 같음(높이가 다른 글·체크 칸이 섞여도)
    mids: kids.map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); }),
    pri: acts?.querySelectorAll(".btn.pri").length ?? 0,
    over: acts ? acts.scrollWidth > acts.clientWidth + 1 : false,
    more: acts?.dataset.more ?? "",
  };
});

/** 'ResizeObserver loop' 경고 모으기 — 창의 error 사건으로만 와서(pageerror 로 안 잡힘) 콘솔 오류로 옮겨 센다(admission_annot.spec.ts 와 같은 방법).
 *  머리 단추 묶음의 폭(--hacts-min)을 감시 콜백 안에서 바로 고치면 나던 경고(shell/layout.ts markMore) */
async function roLoop(page: Page): Promise<string[]> {
  const errs: string[] = [];
  await page.addInitScript(() => addEventListener("error", (e) => console.error(`[창 오류] ${e.message}`)));
  page.on("console", (m) => { if (m.type() === "error" && m.text().includes("ResizeObserver loop")) errs.push(m.text()); });
  return errs;
}

test("준비: 가상 자료", async ({ request }) => {
  test.setTimeout(120_000);
  await seed(request);
});

test("390: 화면마다 머리 200px 이하 · 보조 단추는 한 줄(감추지 않음) · 주 단추는 제목 줄 · 차례는 [사용법 안내] · [바뀐 내역]이 맨 뒤(실전특강은 [바뀐 내역]이 맨 앞) · 넘치면 끝을 흐림", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const ro = await roLoop(page);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  const rows: string[] = [];
  for (const [name, url] of screens()) {
    await ready(page, url);
    const m = await measure(page);
    rows.push(`${name}\t${m.core}`);
    expect.soft(m.core, `${name}: 머리 높이`).toBeLessThanOrEqual(MAX);
    expect.soft(m.mids.length ? Math.max(...m.mids) - Math.min(...m.mids) : 0, `${name}: 보조 단추가 한 줄(${m.names.join(" · ")})`).toBeLessThanOrEqual(2);
    expect.soft(m.pri, `${name}: 주 단추는 보조 단추 줄에 두지 않음`).toBe(0);
    // 실전특강 시간표 · 주간 기록 · 반별 성적은 [바뀐 내역]이 단추 줄 맨 왼쪽
    const logFirst = ["summary", "detail", "week", "dash", "report"].some((k) => name === `실전특강 ${k}`);
    if (logFirst) expect.soft(m.names[0], `${name}: [바뀐 내역]이 맨 앞`).toBe("바뀐 내역");
    const tail = m.names.filter((n) => n === "사용법 안내" || (n === "바뀐 내역" && !logFirst));
    expect.soft(m.names.slice(m.names.length - tail.length), `${name}: [사용법 안내] · [바뀐 내역]이 맨 뒤`).toEqual(tail);
    if (tail.length === 2) expect.soft(tail, `${name}: 사용법 안내 다음 바뀐 내역`).toEqual(["사용법 안내", "바뀐 내역"]);
    if (m.over) expect.soft(m.more, `${name}: 넘치면 오른쪽 끝을 흐림`).toContain("r");
    if (OUT) await page.screenshot({ path: `${OUT}/h390_${name.replace(/\s/g, "_")}.png` });
  }
  console.log(`머리 높이(390)\n${rows.join("\n")}`);
  expect(ro, "ResizeObserver loop 경고 없음").toEqual([]);
});

test("390: 시간표 날짜별 수업 · 실전특강 주간 기록 — 머리 높이, 줄 끝 단추를 밀어서 누름, 키보드 초점이 가면 그 단추가 보이게 밀림", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const ro = await roLoop(page);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  for (const [name, path] of [["시간표 날짜별 수업", "detail"], ["실전특강 주간 기록", "week"]] as const) {
    await ready(page, `/#/${WS}/class/${S.tA2}/${path}`);
    const m = await measure(page);
    expect(m.core, `${name}: 머리 높이`).toBeLessThanOrEqual(MAX);
    const acts = page.locator(".main .head .hacts");
    const log = acts.getByRole("button", { name: "바뀐 내역", exact: true }), last = acts.getByRole("button").last();
    const lastName = ((await last.textContent()) ?? "").trim();
    expect(lastName, `${name}: 줄 끝 단추 이름`).not.toBe("");
    // 밀어서 누름: 줄 끝까지 밀면 마지막 단추가 줄 안에 보이고, 처음으로 돌리면 맨 앞 [바뀐 내역]이 보이고 눌림
    await acts.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    const inside = await last.evaluate((b) => { const r = b.getBoundingClientRect(), p = b.parentElement!.getBoundingClientRect(); return r.left >= p.left - 1 && r.right <= p.right + 1; });
    expect(inside, `${name}: 끝까지 밀면 [${lastName}]이 줄 안에 보임`).toBe(true);
    if (m.over) await expect(acts).toHaveAttribute("data-more", /l/);
    if (OUT) await page.screenshot({ path: `${OUT}/h390_끝까지밂_${name.replace(/\s/g, "_")}.png` });
    await acts.evaluate((e) => { e.scrollLeft = 0; });
    await log.click();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    // 키보드: 줄을 처음으로 돌린 뒤 첫 단추부터 Tab 으로 마지막까지 — 초점 간 단추가 줄 안에 보이게 밀림(보이는 차례 = Tab 차례)
    await acts.evaluate((e) => { e.scrollLeft = 0; });
    const focusable = acts.locator("button:not([disabled]), a[href], input:not([disabled])");
    await focusable.first().focus();
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) {
      const at = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null, box = el?.closest(".hacts");
        if (!el || !box) return null;
        const r = el.getBoundingClientRect(), p = box.getBoundingClientRect();
        return { name: (el.textContent ?? "").trim() || el.getAttribute("aria-label") || el.tagName, inside: r.left >= p.left - 1 && r.right <= p.right + 1 };
      });
      if (!at) break;
      seen.push(at.name);
      expect(at.inside, `${name}: 초점 간 [${at.name}]이 줄 안에 보임`).toBe(true);
      await page.keyboard.press("Tab");
    }
    expect(seen.at(-1), `${name}: Tab 으로 줄 끝 [${lastName}]까지(${seen.join(" · ")})`).toBe(lastName);
    expect(seen.length, `${name}: 초점 갈 곳 수 = 줄의 누를 것 수`).toBe(await focusable.count());
  }
  expect(ro, "ResizeObserver loop 경고 없음").toEqual([]);
});

test("1440: 넓은 화면은 그대로 — 보조 단추가 제목 줄에(상자 없음)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  for (const path of ["detail", "week"]) {
    await ready(page, `/#/${WS}/class/${S.tA2}/${path}`);
    const r = await page.locator(".main .head").first().evaluate((h) => {
      const t = h.querySelector("h1")!.getBoundingClientRect();
      const acts = h.querySelector<HTMLElement>(".hacts")!;
      const b = acts.querySelector("button")!.getBoundingClientRect();
      return { display: getComputedStyle(acts).display, same: b.top < t.bottom && b.bottom > t.top };
    });
    expect(r.display, `${path}: 상자 없음`).toBe("contents");
    expect(r.same, `${path}: 제목과 같은 줄`).toBe(true);
  }
  if (OUT) await page.screenshot({ path: `${OUT}/h1440_실전특강_주간기록.png` });
});
