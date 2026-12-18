// 세부 점수표(항목 171) 화면 측정: 계정 종류마다 메뉴·왼쪽 목록·탭을 실제로 눌러 닿는 화면 주소를 모으고(손으로 적지 않음),
//   주소 × 폭(1707·390) × 상태(자료 있음 · 긴 글 · 불러오는 중 · 실패 · 빈 자료) × 계정마다 그려진 화면을 ui_probe(공용 틀 일꾼 도구, 고치지 않음)로 잰다.
//   SCORE_OUT 이 있을 때만 돈다(tools/score/score-all.mjs 가 넣음). 결과 = SCORE_OUT/screens.jsonl(한 줄 = 화면 하나의 잰 값 전부) · screens_addr.json.
//   상태 만들기(일꾼 제안 P4): 자료 있음 = frame_seed 가상 자료 · 긴 글 = 서버 응답의 한글 글자를 8배로 늘려 그림 · 불러오는 중 = 응답을 붙잡은 채 잼 ·
//   실패 = 응답을 500 으로 바꿔 잼 · 빈 자료 = 시험 DB 를 지우고 계정만 넣은 뒤 잼. 로그인·내 정보(config·login·me)는 늘 그대로 보냄.
//   SCORE_ONLY='계정|주소|폭|상태' = 그 한 화면만 다시 잼(score-all --row).
//   자료는 모두 가상(시험 DB). 실서버에 아무것도 보내지 않는다.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { OWNER, ROLES, seedBase } from "./click_audit_seed";
import { frameWs, oneCenter } from "./frame_seed";
import { uiProbe } from "./ui_probe";

const OUT = process.env.SCORE_OUT ?? "";
test.skip(!OUT, "SCORE_OUT 이 있을 때만(npm run score-all)");
test.setTimeout(12 * 60 * 60_000);
const WIDTHS = [1707, 390];
const H: Record<number, number> = { 1707: 960, 390: 844 };
const STATES = ["자료 있음", "긴 글", "불러오는 중", "실패", "빈 자료"] as const;
type State = (typeof STATES)[number];
const KEEP = new Set(["config", "login", "me", "logout"]);
const GONE: { name: string; where: "top" | "all"; re?: string }[] = JSON.parse(readFileSync("docs/ui-score/없앤이름.json", "utf8")).names;
const ONE = { key: "한센터", email: "one-center@test.kr", name: "가상한센터" };
const MAXA = Number(process.env.SCORE_MAXADDR || 0); // 시험 삼아 앞 몇 주소만(0 = 전부)
/** 화면 종류(docs/ui-score/화면종류.json kinds — 재는 도구 E·S.N3 이 읽음). 열쇠 = 주소에서 작업공간 다음 부분(물음표 뒤 뺌) */
const KINDS: Record<string, string> = JSON.parse(readFileSync("docs/ui-score/화면종류.json", "utf8")).kinds;
const keyOf = (a: string) => a.replace(/^#\/[^/]+\//, "").split("?")[0];
/** 일부 화면만 잴 때(총괄 msg_1681d23c79aa — 세 장 먼저): SCORE_SCREENS=home,record,naesin/input → 모은 주소 가운데 그 열쇠인 것만 */
const ONLY_KEYS = (process.env.SCORE_SCREENS ?? "").split(",").filter(Boolean);
const ONLY = process.env.SCORE_ONLY ? process.env.SCORE_ONLY.split("|") : null;

// deno-lint-ignore no-explicit-any
type J = any;
/** 긴 글: 한글이 든 글자 값을 8배로(200자까지) */
const lengthen = (v: J): J => typeof v === "string" ? (/[가-힣]/.test(v) && v.length >= 2 ? v.repeat(8).slice(0, Math.max(200, v.length)) : v)
  : Array.isArray(v) ? v.map(lengthen) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lengthen(x)])) : v;

interface Ctl { mode: State; release: (() => void) | null; held: number }
async function routeFor(page: Page, c: Ctl): Promise<void> {
  await page.route((u) => u.href === API, async (r: Route) => {
    let a = "";
    try { a = String(r.request().postDataJSON()?.action ?? ""); } catch { /* 몸통 없음 */ }
    if (c.mode === "자료 있음" || c.mode === "빈 자료" || KEEP.has(a)) return r.continue();
    if (c.mode === "실패") return r.fulfill({ status: 500, contentType: "application/json; charset=utf-8", body: JSON.stringify({ ok: false, error: "점수표 시험: 일부러 낸 서버 실패" }) });
    if (c.mode === "불러오는 중") { c.held++; await new Promise<void>((ok) => { const prev = c.release; c.release = () => { prev?.(); ok(); }; }); return r.continue().catch(() => {}); }
    const res = await r.fetch();
    let body: J;
    try { body = await res.json(); } catch { return r.fulfill({ response: res }); }
    return r.fulfill({ response: res, json: lengthen(body) });
  });
}

const accounts = () => [{ key: "원장", email: OWNER.email, name: OWNER.name }, ...ROLES.map((r) => ({ key: r.key, email: r.email, name: r.name })), ONE];

async function open(browser: Browser, acct: { email: string; name: string }, c: Ctl): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await routeFor(page, c);
  await page.goto("/");
  await loginAs(page, acct.email, acct.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  return page;
}

/** 이 계정이 닿는 화면 주소: 작업공간마다 위 띠 메뉴 → 왼쪽 목록 → 머리 탭(주소가 있는 것) */
async function crawl(page: Page, wss: string[]): Promise<string[]> {
  const seen = new Set<string>();
  const hrefs = async (sel: string) => (await page.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))).filter((h) => h.startsWith("#/"));
  for (const ws of wss) {
    await page.goto(`/#/${ws}/home`);
    await page.waitForTimeout(800);
    const menus = await hrefs("nav[aria-label='메뉴'] a[href]");
    for (const m of [`#/${ws}/home`, ...menus]) {
      seen.add(m);
      await page.goto(`/${m}`);
      await page.waitForTimeout(800);
      for (const s of await hrefs("aside.side a[href]")) {
        if (seen.has(s)) continue;
        seen.add(s);
        await page.goto(`/${s}`);
        await page.waitForTimeout(600);
        for (const t of await hrefs("main [role=tab][href]")) seen.add(t);
      }
      for (const t of await hrefs("main [role=tab][href]")) seen.add(t);
    }
  }
  return [...seen].sort();
}

async function settle(page: Page, mode: State): Promise<void> {
  if (mode === "불러오는 중") { await page.waitForTimeout(900); return; }
  await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(700);
}
/** 안내류 단추가 여는 것(B5) — 자료 있음 상태에서만(ui_score.spec 과 같은 방법) */
async function helpsOf(page: Page): Promise<{ zone: string; text: string; opens: string }[]> {
  const out: { zone: string; text: string; opens: string }[] = [];
  const hs = page.locator("header.top :is(a,button), aside.side :is(a,button), main :is(a,button)").filter({ hasText: /안내|도움|사용법/ }); // 본문(.content) 안내류 단추도(총괄 msg_e4f117a06902 나 3)
  for (let i = 0; i < await hs.count(); i++) {
    const b = hs.nth(i);
    if (!(await b.isVisible())) continue;
    const text = (await b.innerText()).trim(), zone = await b.evaluate((e) => e.closest("header.top") ? "top" : e.closest("aside.side") ? "side" : e.closest("main .head") ? "head" : "main");
    const before = page.url();
    await b.click();
    await page.waitForTimeout(400);
    const dlg = page.locator("dialog[open]").last();
    const opens = await dlg.count() ? (await dlg.locator("h1,h2,h3,.dh,.dt").first().innerText().catch(() => "창")).trim() : page.url() !== before ? page.url() : "";
    out.push({ zone, text, opens });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    if (page.url() !== before) { await page.goto(before); await page.waitForTimeout(700); }
  }
  return out;
}
/** 없애라고 하신 이름(G) — ui_score.spec.ts(80061e6c)와 같은 방법: 위 띠·화면 전체 글자에서 그대로 찾음 */
//   더함(총괄 msg_f553881130bd 가 일부만 4 · 5): CSS ::before · ::after 로 넣은 글자(이모지 등)도 봄 — innerText 에는 들어가지 않음.
//   위 띠(top) 이름은 정규식(앞뒤 빈칸) 말고도 앞뒤가 한글 · 영문 · 숫자가 아니면 걸림('입시▾' · '입시:' 처럼 붙은 꼴).
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
async function forbiddenOf(page: Page): Promise<string[]> {
  const pseudo = (root: string) => page.evaluate((sel) => {
    const out: string[] = [];
    for (const r of document.querySelectorAll(sel)) for (const e of [r, ...r.querySelectorAll("*")]) for (const w of ["::before", "::after"]) {
      const s = getComputedStyle(e, w);
      if (s.display === "none" || s.visibility === "hidden") continue;
      const c = s.content;
      if (c && c !== "none" && c !== "normal" && /^["']/.test(c)) out.push(c.slice(1, -1));
    }
    return out.join("\n");
  }, root).catch(() => "");
  const seen = { all: `${await page.locator("body").innerText()}\n${await pseudo("body")}`, top: `${await page.locator("header.top").innerText().catch(() => "")}\n${await pseudo("header.top")}` };
  const glued = (g: { name: string }) => new RegExp(`(^|[^가-힣A-Za-z0-9])${esc(g.name.replace(/\(.*\)$/, ""))}(?![가-힣A-Za-z0-9])`, "u");
  return GONE.filter((g) => (g.re ? new RegExp(g.re, "u").test(seen[g.where]) || (g.where === "top" && glued(g).test(seen.top)) : seen[g.where].includes(g.name))).map((g) => g.name);
}
/** 지우는 동작을 누르면 묻는가(C) — ui_score.spec.ts(80061e6c)는 처음 보이는 지우는 단추 하나만 눌렀다. 보이는 지우는 단추를 글자마다 하나씩(12개까지) 눌러 확인 창이 뜨는지 보고 취소
 *  (총괄 msg_f553881130bd 나 6). 묻지 않은 단추가 나오면 자료가 지워졌을 수 있어 거기서 멈춤. 돌려주는 꼴은 재는 도구가 읽는 그대로(sel · asked · how) + all */
async function delAskOf(page: Page): Promise<{ sel: string; asked: boolean; how: string; all: { sel: string; asked: boolean; how: string }[] } | null> {
  const dels = page.locator("main :is(button, a[href]):not([disabled])").filter({ hasText: /(삭제|지우기|없애기)\s*$/ });
  const labels: string[] = [];
  for (let i = 0; i < await dels.count(); i++) { const d = dels.nth(i); if (await d.isVisible()) { const t = (await d.innerText()).trim(); if (!labels.includes(t)) labels.push(t); } }
  if (!labels.length) return null;
  const all: { sel: string; asked: boolean; how: string }[] = [];
  for (const label of labels.slice(0, 12)) {
    const del = page.locator("main :is(button, a[href]):not([disabled])").filter({ hasText: /(삭제|지우기|없애기)\s*$/ }).filter({ hasText: label }).first();
    if (!(await del.count()) || !(await del.isVisible())) continue;
    let how = "";
    const onDlg = (d: { dismiss: () => Promise<void> }) => { how = "브라우저 확인"; void d.dismiss(); };
    page.once("dialog", onDlg);
    await del.click();
    await page.waitForTimeout(400);
    if (await page.locator("dialog[open]").count()) { how = "확인 창"; await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
    page.off("dialog", onDlg);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    all.push({ sel: label, asked: !!how, how });
    if (!how) break;
  }
  if (!all.length) return null;
  const bad = all.find((x) => !x.asked);
  return { ...(bad ?? all[0]), asked: !bad, all };
}

async function measure(browser: Browser, acct: { key: string; email: string; name: string }, addrs: string[], states: State[], file: string): Promise<void> {
  const c: Ctl = { mode: "자료 있음", release: null, held: 0 };
  const page = await open(browser, acct, c);
  for (const st of states) {
    c.mode = st;
    for (const w of WIDTHS) {
      if (ONLY && Number(ONLY[2]) !== w) continue;
      await page.setViewportSize({ width: w, height: H[w] });
      for (const a of (MAXA ? addrs.slice(0, MAXA) : addrs).filter((x) => !ONLY_KEYS.length || ONLY_KEYS.includes(keyOf(x)))) {
        if (ONLY && ONLY[1] !== a) continue;
        c.held = 0;
        const at = new Date().toISOString();
        let line: J;
        try {
          // 새로 불러 그림(같은 주소를 앞 상태에서 받아 둔 자료로 그리지 않게) — 로그인은 남아 있음
          await page.goto("about:blank");
          await page.goto(`/${a}`);
          await settle(page, st);
          await page.mouse.move(-10, -10); // 마우스 올림 꼴이 남지 않게(ui_score.spec 과 같음)
          const probe = await page.evaluate(uiProbe);
          const forbidden = await forbiddenOf(page);
          // 누르는 재료(안내류 단추 · 지우는 것)는 자료 있음에서만 — 다른 상태는 자료가 없거나 응답을 바꿔 둠
          const helps = st === "자료 있음" ? await helpsOf(page) : null;
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.mouse.move(-10, -10);
          const delAsk = st === "자료 있음" ? await delAskOf(page) : null;
          line = { acct: acct.key, addr: a, w, state: st, at, url: page.url(), held: c.held, kind: KINDS[keyOf(a)] ?? null, probe: { ...probe, forbidden, delAsk, helps } }; // helps 도 재는 도구가 p.helps 로 읽음(ui_score.spec 80061e6c 와 같은 자리)
        } catch (e) {
          line = { acct: acct.key, addr: a, w, state: st, at, kind: KINDS[keyOf(a)] ?? null, err: String((e as Error).message).slice(0, 300) };
        }
        c.release?.(); c.release = null;
        appendFileSync(file, JSON.stringify(line) + "\n");
      }
    }
  }
  c.mode = "자료 있음"; c.release?.();
  await page.context().close();
}

test("세부 점수표 화면 측정", async ({ browser, request }) => {
  mkdirSync(OUT, { recursive: true });
  const file = `${OUT}/screens.jsonl`;
  const want = ONLY ? STATES.filter((s) => s === ONLY[3]) : [...STATES];
  // 1) 자료 있음 쪽: 가상 자료(frame_seed) + 한 센터 계정 → 주소 모으기 → 네 상태
  const dataStates = want.filter((s) => s !== "빈 자료");
  let addrs: Record<string, string[]>;
  if (ONLY) addrs = JSON.parse(readFileSync(`${OUT}/screens_addr.json`, "utf8")).accounts;
  else addrs = {};
  if (dataStates.length) {
    process.env.FRAME_SEED = "1"; process.env.FRAME_ADM = "1";
    const ws = await frameWs(request, OUT);
    await oneCenter(request, ws.A as string);
    for (const acct of accounts()) {
      if (ONLY && ONLY[0] !== acct.key) continue;
      if (!ONLY) {
        const c: Ctl = { mode: "자료 있음", release: null, held: 0 };
        const page = await open(browser, acct, c);
        addrs[acct.key] = await crawl(page, [ws.A as string, ws.B as string]);
        await page.context().close();
      }
      await measure(browser, acct, addrs[acct.key] ?? [], dataStates, file);
    }
    if (!ONLY) writeFileSync(`${OUT}/screens_addr.json`, JSON.stringify({ at: new Date().toISOString(), accounts: addrs, addrs: [...new Set(Object.values(addrs).flat())].sort() }, null, 1));
  }
  // 2) 빈 자료: 시험 DB 를 지우고 계정만(가상 자료 없음) → 같은 주소
  if (want.includes("빈 자료")) {
    resetDb();
    const { me } = await seedBase(request);
    const wsA = (me.workspaces as J[])[0].id as string;
    await oneCenter(request, wsA);
    for (const acct of accounts()) {
      if (ONLY && ONLY[0] !== acct.key) continue;
      await measure(browser, acct, addrs[acct.key] ?? [], ["빈 자료"], file);
    }
  }
});
