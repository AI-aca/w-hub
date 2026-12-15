// 찾기 시험(항목 117): "처음 보는 사람이 하려는 일을 바로 찾는가"를 명령 하나로 잰다 — npm run audit:find (tools/find-audit.sh).
//   평소 전체 시험에서는 건너뛴다(FIND_AUDIT=1 일 때만). 일 목록은 tools/find-audit/tasks.json.
//   하는 일: 작업공간·역할·너비(1440·390)마다 홈에서 시작해 화면에 보이는 것만 눌러(위 띠 → 왼쪽 목록 → 본문의 탭·링크) 3번 넘게(4단계까지) 닿는 화면을 모두 모은다.
//     주소를 직접 넣어 길을 만들지 않는다(앞 단계로 돌아갈 때만 그 단계의 주소로 돌아감). 그다음 일마다 가장 짧은 길을 골라
//     ① 누름 수 ② 단계마다 누른 것의 이름에 일을 부르는 말이 있는가 ③ 같은 단계에 그 말이 들어간 다른 길(일에서 멀어지는 것)이 있는가
//     ④ 닿은 화면에서 일을 하는 칸·단추가 첫 화면(굴리기 전)에 보이는가 ⑤ 접힌 것·더보기·탭 안에 숨어 있는가 를 적는다.
//   결과: $FIND_AUDIT_OUT/results.json → tools/find-audit-report.mjs 가 표(md)로. 자료는 가상(누름 점검 씨앗), 실서버에 아무것도 보내지 않음.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { type J, OWNER, ROLES, seedBase, seedNormal } from "./click_audit_seed";

const ON = process.env.FIND_AUDIT === "1";
const OUT = process.env.FIND_AUDIT_OUT ?? `${import.meta.dirname}/../../test-results/find-audit`;
const DEPTH = Number(process.env.FIND_AUDIT_DEPTH ?? 4);
const WIDTHS = (process.env.FIND_AUDIT_WIDTHS ?? "1440,390").split(",").map(Number);
const ONLY = (process.env.FIND_AUDIT_ONLY ?? "").split(",").filter(Boolean);
interface Task { id: string; say: string; keys: string[]; ws: "A" | "B"; role: string; at: string; tab?: string; or?: { at: string; tab?: string }[]; do?: string; doSel?: string; note?: string }
const TASKS = (JSON.parse(readFileSync(`${import.meta.dirname}/../../tools/find-audit/tasks.json`, "utf8")) as { tasks: Task[] }).tasks
  .filter((t) => !ONLY.length || ONLY.includes(t.id));

test.describe.configure({ mode: "serial" });
test.skip(!ON, "찾기 시험은 npm run audit:find 로만 돈다");

// ---------- 화면 상태 ----------
/** 상태 = 주소 경로(숫자·긴 id 는 묶음) + 고른 본문 탭 + (좁은 화면) 왼쪽 서랍이 열렸는지 */
interface St { key: string; path: string; hash: string; tab: string; drawer: boolean; title: string }
const norm = (h: string) => h.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean).slice(1)
  .map((x) => decodeURIComponent(x)).map((x) => (/^\d+$/.test(x) ? ":n" : /^[0-9a-f-]{20,}$/i.test(x) ? ":id" : x)).join("/");
async function state(page: Page): Promise<St> {
  const s = await page.evaluate(() => {
    const vis = (e: Element | null) => !!e && !!(e as HTMLElement).offsetParent;
    const tab = document.querySelector("main [role=tab][aria-selected=true]");
    const side = document.querySelector("aside.side");
    return { hash: location.hash, tab: (tab?.textContent ?? "").trim().replace(/\s+/g, " ").replace(/\s*\d+$/, ""),
      drawer: !!side && vis(side) && !side.classList.contains("mini") && innerWidth < 768,
      title: (document.querySelector("main h1")?.textContent ?? "").trim() };
  });
  const path = norm(s.hash);
  return { key: `${path}|${s.tab}${s.drawer ? "|서랍" : ""}`, path, hash: s.hash, tab: s.tab, drawer: s.drawer, title: s.title };
}
/** 누를 수 있는 길(보이는 것만): 위 띠 메뉴 · 왼쪽 목록 · [화면 목록] · 본문 탭 · 본문 머리·카드의 링크 · 표 첫 줄 */
/** href = 그 길이 링크(#주소)면 그 주소 — 같은 주소는 한 번만 열어 보고 다음부터는 그 결과를 쓴다(누른 것과 같은 결과, 시간을 줄임) */
interface Cand { label: string; where: string; sel: string; nth: number; href: string }
async function cands(page: Page): Promise<Cand[]> {
  return page.evaluate(() => {
    const out: { label: string; where: string; sel: string; nth: number; href: string }[] = [];
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const name = (e: Element) => ((e as HTMLElement).innerText || e.getAttribute("aria-label") || e.getAttribute("title") || "").trim().replace(/\s+/g, " ");
    const add = (where: string, sel: string, max = 40) => {
      const all = [...document.querySelectorAll(sel)];
      all.forEach((e, i) => { if (i < max && vis(e) && name(e)) out.push({ label: name(e).slice(0, 40), where, sel, nth: i, href: e.tagName === "A" ? (e.getAttribute("href") ?? "") : "" }); });
    };
    add("위 띠", "header nav a");
    add("왼쪽", "aside a.item");
    add("화면 목록", "main .sidebtn");
    add("탭", "main [role=tab]");
    add("본문 링크", "main a[href^='#']:not(tbody a):not([role=tab])", 30);
    add("표 첫 줄", "main tbody tr.click", 1);
    add("표 첫 줄 링크", "main tbody tr:first-child a[href^='#']", 1);
    return out;
  });
}
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(120);
  for (let i = 0; i < 60; i++) {
    const busy = await page.evaluate(() => !!document.querySelector("main .loading, #net .net-bar, main[aria-busy=true]")).catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(150);
}

// ---------- 길 모으기(너비·작업공간·역할마다 한 번) ----------
interface Edge { label: string; where: string; to: string }
interface Graph { start: string; nodes: Map<string, St & { depth: number }>; edges: Map<string, Edge[]>; byKey: Map<string, { parent: string; cand: Cand }> }
async function reach(page: Page, g: Graph, key: string): Promise<void> {
  // 그 상태로 돌아간다(앞 단계로 돌아가기): 그 주소로 가고, 같은 주소 안에서 누른 것(탭·서랍)만 처음 닿을 때처럼 다시 누른다
  if ((await state(page)).key === key) return;
  const n = g.nodes.get(key)!;
  const chain: Cand[] = [];
  for (let k = key; k !== g.start;) {
    const b = g.byKey.get(k)!;
    if (g.nodes.get(b.parent)!.hash !== n.hash) break;
    chain.unshift(b.cand); k = b.parent;
  }
  const cur = await page.evaluate(() => location.hash);
  if (cur === n.hash) await page.reload(); else await page.evaluate((h) => { location.hash = h; }, n.hash);
  await settle(page);
  for (const c of chain) {
    if ((await state(page)).key === key) return;
    await page.locator(c.sel).nth(c.nth).click({ timeout: 3000 }).catch(() => {});
    await settle(page);
  }
}
async function explore(page: Page, startHash: string): Promise<Graph> {
  await page.evaluate((h) => { location.hash = h; }, startHash);
  await settle(page);
  const s0 = await state(page);
  const g: Graph = { start: s0.key, nodes: new Map([[s0.key, { ...s0, depth: 0 }]]), edges: new Map(), byKey: new Map() };
  const queue = [s0.key];
  const seen = new Map<string, St>();
  while (queue.length) {
    const key = queue.shift()!;
    const node = g.nodes.get(key)!;
    if (node.depth >= DEPTH) continue;
    await reach(page, g, key);
    const here = await state(page);
    if (here.key !== key) { g.edges.set(key, []); continue; }
    const cs = await cands(page);
    appendFileSync(`${OUT}/progress.log`, `${new Date().toISOString().slice(11, 19)} 깊이 ${node.depth} ${key} 길 ${cs.length} · 모은 화면 ${g.nodes.size} · 남은 줄 ${queue.length}\n`);
    const es: Edge[] = [];
    for (const c of cs) {
      let to: St;
      const hit = c.href.startsWith("#") ? seen.get(c.href) : undefined;
      if (hit) to = hit;
      else {
        await page.locator(c.sel).nth(c.nth).click({ timeout: 3000 }).catch(() => {});
        await settle(page);
        for (const p of page.context().pages()) if (p !== page) await p.close();
        to = await state(page);
        if (c.href.startsWith("#") && !to.drawer) seen.set(c.href, to);
      }
      es.push({ label: c.label, where: c.where, to: to.key });
      if (!g.nodes.has(to.key)) { g.nodes.set(to.key, { ...to, depth: node.depth + 1 }); g.byKey.set(to.key, { parent: key, cand: c }); queue.push(to.key); }
      await reach(page, g, key);
    }
    g.edges.set(key, es);
  }
  return g;
}

// ---------- 일마다 재기 ----------
const hit = (label: string, keys: string[]) => keys.some((k) => label.includes(k));
interface Step { label: string; where: string; named: boolean; confuse: string[]; from?: string }
function judge(g: Graph, t: Task): { found: boolean; clicks: number; steps: Step[]; goal: string; viaTab: boolean } {
  // 닿음 자리: at(+tab) 또는 or 의 하나(입시 새 뼈대 주소 #160 처럼 주소가 바뀌는 중인 일)
  const goals = [{ at: t.at, tab: t.tab }, ...(t.or ?? [])].map((x) => ({ re: new RegExp(x.at), tab: x.tab }));
  const isGoal = (k: string) => { const n = g.nodes.get(k)!; return goals.some((x) => x.re.test(n.path) && (!x.tab || n.tab.includes(x.tab))); };
  // 목표까지의 거리(거꾸로 BFS)
  const dist = new Map<string, number>();
  const rev = new Map<string, string[]>();
  for (const [from, es] of g.edges) for (const e of es) rev.set(e.to, [...(rev.get(e.to) ?? []), from]);
  const q = [...g.nodes.keys()].filter(isGoal);
  for (const k of q) dist.set(k, 0);
  while (q.length) { const k = q.shift()!; for (const p of rev.get(k) ?? []) if (!dist.has(p)) { dist.set(p, dist.get(k)! + 1); q.push(p); } }
  const d0 = dist.get(g.start);
  if (d0 === undefined) return { found: false, clicks: -1, steps: [], goal: "", viaTab: false };
  // 가장 짧은 길 가운데 이름이 맞는 단계가 가장 많은 길(뒤에서부터 셈)
  const best = new Map<string, { score: number; steps: Step[] }>();
  const walk = (k: string): { score: number; steps: Step[] } => {
    if (isGoal(k)) return { score: 0, steps: [] };
    if (best.has(k)) return best.get(k)!;
    const d = dist.get(k)!;
    const es = (g.edges.get(k) ?? []).filter((e) => dist.get(e.to) === d - 1);
    let top: { score: number; steps: Step[] } = { score: -1, steps: [] };
    for (const e of es) {
      const rest = walk(e.to);
      const named = hit(e.label, t.keys);
      const sc = rest.score + (named ? 1 : 0);
      if (sc > top.score) top = { score: sc, steps: [{ label: e.label, where: e.where, named, confuse: [], from: k }, ...rest.steps] };
    }
    best.set(k, top);
    return top;
  };
  const w = walk(g.start);
  // 헷갈림(③): 고른 길을 앞에서부터 따라가며, 같은 화면의 다른 누를 것 가운데 일의 낱말을 가진 것(목표에 가까워지지 않는 것).
  //   앞 단계에서 이미 쓴 낱말(예: 1단계 '모의고사' 뒤 2단계 옆의 '모의고사 설정')과 위로 돌아가는 것(앞 화면·메뉴 첫 화면)은 뺀다.
  const used = new Set<string>();
  for (const st of w.steps) {
    const k = st.from!, d = dist.get(k)!, depth = g.nodes.get(k)!.depth;
    const fresh = t.keys.filter((x) => !used.has(x));
    st.confuse = [...new Set((g.edges.get(k) ?? []).filter((o) => o.label !== st.label && o.to !== k && (dist.get(o.to) ?? 99) >= d &&
      (g.nodes.get(o.to)?.depth ?? 99) >= depth && hit(o.label, fresh)).map((o) => o.label))];
    for (const x of t.keys) if (st.label.includes(x)) used.add(x);
    delete st.from;
  }
  const goalKey = [...g.nodes.keys()].filter(isGoal).sort((a, b) => g.nodes.get(a)!.depth - g.nodes.get(b)!.depth)[0];
  return { found: true, clicks: d0, steps: w.steps, goal: goalKey, viaTab: w.steps.some((s) => s.where === "탭") };
}
/** 닿은 화면에서 일을 하는 칸·단추: 첫 화면(굴리기 전)에 보임 · 굴려야 보임 · 숨어 있음(접힘·더보기·닫힌 펼침) · 못 찾음 */
async function doCheck(page: Page, t: Task): Promise<string> {
  if (!t.do && !t.doSel) return "따로 볼 칸 없음";
  return page.evaluate(({ re, sel }) => {
    const els = sel ? [...document.querySelectorAll(sel)] : [...document.querySelectorAll("main button, main a, main label, main th, main summary, main [role=tab], main input[type=button]")]
      .filter((e) => new RegExp(re).test(((e as HTMLElement).innerText || e.getAttribute("aria-label") || e.getAttribute("title") || "").trim()));
    if (!els.length) return "못 찾음";
    const shown = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden"; };
    const vis = els.filter(shown);
    if (!vis.length) return els.some((e) => e.closest("details:not([open]), .cond:not(.open)")) ? "숨어 있음(접힌 칸 안)" : "숨어 있음(보이지 않는 자리)";
    if (vis.some((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight && r.left < innerWidth; })) return "첫 화면에 보임";
    return "굴려야 보임";
  }, { re: t.do ?? "", sel: t.doSel ?? "" });
}

test("찾기 시험", async ({ page, request }) => {
  test.setTimeout(6 * 3600_000);
  // 시험 DB 포트: tools/find-audit.sh 가 '이 자리의 DB' 임을 확인한 뒤에만 준다(스크립트 없이 돌려 남의 DB 를 지우지 않게)
  expect(process.env.FIND_AUDIT_DB_OK, "FIND_AUDIT_DB_OK 가 없습니다 — npm run audit:find 로 돌리세요(자리·DB 확인을 거쳐야 함)").toBeTruthy();
  expect(process.env.PGPORT, "PGPORT 가 확인된 DB 포트와 다릅니다").toBe(process.env.FIND_AUDIT_DB_OK);
  mkdirSync(OUT, { recursive: true });
  resetDb();
  const { owner, me } = await seedBase(request);
  const n: J = await seedNormal(request, owner, me);
  const wsId = { A: n.wsA as string, B: n.wsB as string };
  const who = (role: string) => (role === "원장" ? OWNER : ROLES.find((r) => r.key === role)!);
  const results: J[] = [];
  const graphs: J[] = [];
  const groups = [...new Set(TASKS.map((t) => `${t.ws}|${t.role}`))];
  await prepare(page);
  // 창 닫기 경고(beforeunload)는 받아들이고, 그 밖의 브라우저 창은 닫는다(길 찾기만 하므로 무엇도 고치지 않는다)
  page.on("dialog", (d) => void (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}));
  page.on("download", (d) => void d.cancel().catch(() => {}));
  for (const w of WIDTHS) {
    for (const gk of groups) {
      const [ws, role] = gk.split("|") as ["A" | "B", string];
      const u = who(role);
      await page.context().clearCookies();
      await page.setViewportSize({ width: w, height: w < 768 ? 844 : 900 });
      await page.goto("/");
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.goto("/");
      await loginAs(page, u.email, u.name);
      await expect(page.locator("header nav a").first()).toBeVisible();
      const t0 = Date.now();
      const g = await explore(page, `#/${wsId[ws]}/home`);
      graphs.push({ w, ws, role, nodes: g.nodes.size, edges: [...g.edges.values()].reduce((a, e) => a + e.length, 0), sec: Math.round((Date.now() - t0) / 1000),
        screens: [...g.nodes.values()].map((x) => ({ key: x.key, title: x.title, depth: x.depth })) });
      for (const t of TASKS.filter((x) => x.ws === ws && x.role === role)) {
        const j = judge(g, t);
        let look = "닿지 못함";
        if (j.found) { await reach(page, g, j.goal); look = await doCheck(page, t); }
        results.push({ id: t.id, say: t.say, ws, role, w, note: t.note ?? "", ...j, look });
      }
      writeFileSync(`${OUT}/results.json`, JSON.stringify({ head: process.env.FIND_AUDIT_HEAD ?? "", depth: DEPTH, graphs, results }, null, 1));
    }
  }
});
