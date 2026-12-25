// 찾기 시험(find_audit.spec.ts)과 그 자기 시험(audit_tool_self.spec.ts)이 같이 쓰는 길 모으기(항목 117 도구 고침 B).
//   화면 상태 · 누를 수 있는 길 · 그 상태로 돌아가기(reach) · 홈에서 모든 상태 모으기(explore). 화면 코드는 고치지 않고 누르기만 한다.
import type { Page } from "@playwright/test";

// ---------- 화면 상태 ----------
/** 상태 = 주소 경로(숫자·긴 id 는 묶음) + 고른 본문 탭 + (좁은 화면) 왼쪽 서랍이 열렸는지.
 *  side = 이 화면에 왼쪽 칸(aside.side)이 있는가 — 학생 목록·자소서 편집창·예상질문 화면처럼 왼쪽 칸을 일부러 두지 않는 화면을
 *  '왼쪽 목록을 읽지 못함'으로 적지 않게(총괄 결정 3, 12-17) */
export interface St { key: string; path: string; hash: string; tab: string; drawer: boolean; title: string; side: boolean }
const norm = (h: string) => h.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean).slice(1)
  .map((x) => decodeURIComponent(x)).map((x) => (/^\d+$/.test(x) ? ":n" : /^[0-9a-f-]{20,}$/i.test(x) ? ":id" : x)).join("/");
export async function state(page: Page): Promise<St> {
  const s = await page.evaluate(() => {
    const vis = (e: Element | null) => !!e && !!(e as HTMLElement).offsetParent;
    const tab = document.querySelector("main [role=tab][aria-selected=true]");
    const side = document.querySelector("aside.side");
    return { hash: location.hash, tab: (tab?.textContent ?? "").trim().replace(/\s+/g, " ").replace(/\s*\d+$/, ""),
      drawer: !!side && vis(side) && !side.classList.contains("mini") && innerWidth < 768,
      title: (document.querySelector("main h1")?.textContent ?? "").trim(), side: !!side };
  });
  const path = norm(s.hash);
  return { key: `${path}|${s.tab}${s.drawer ? "|서랍" : ""}`, path, hash: s.hash, tab: s.tab, drawer: s.drawer, title: s.title, side: s.side };
}
/** 누를 수 있는 길(보이는 것만): 위 띠 메뉴 · 왼쪽 목록 · [화면 목록] · 본문 탭 · 본문 머리·카드의 링크 · 표 첫 줄 */
/** href = 그 길이 링크(#주소)면 그 주소 — 같은 주소는 한 번만 열어 보고 다음부터는 그 결과를 쓴다(누른 것과 같은 결과, 시간을 줄임) */
/** text = 눈에 보이는 글자(innerText)가 있는가 — aria-label·title 만 있는 것(그림 단추)은 이름으로 길을 가리키지 못한 것으로 친다.
 *  push = 그려져 있지만 지금 화면(창 안·굴림 칸 안) 밖이라 밀어야(굴려야) 보임 — 한 번 누름으로 더 센다(무게 2) */
export interface Cand { label: string; where: string; sel: string; nth: number; href: string; text: boolean; push: boolean }
export async function cands(page: Page): Promise<Cand[]> {
  return page.evaluate(() => {
    const out: Cand[] = [];
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const txt = (e: Element) => ((e as HTMLElement).innerText ?? "").trim().replace(/\s+/g, " ");
    const name = (e: Element) => (txt(e) || e.getAttribute("aria-label") || e.getAttribute("title") || "").trim().replace(/\s+/g, " ");
    // 지금 보이는 자리 안인가: 창(뷰포트)과, 넘침을 자르는 조상(굴림 칸)마다 겹쳐야 한다(가운데 점 기준)
    const onScreen = (e: Element) => {
      const r = e.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 8), y = r.top + Math.min(r.height / 2, 8);
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (!/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) continue;
        const q = p.getBoundingClientRect();
        if (x < q.left || x > q.right || y < q.top || y > q.bottom) return false;
      }
      return true;
    };
    const add = (where: string, sel: string, max = 40) => {
      const all = [...document.querySelectorAll(sel)];
      all.forEach((e, i) => { if (i < max && vis(e) && name(e)) out.push({ label: name(e).slice(0, 40), where, sel, nth: i, href: e.tagName === "A" ? (e.getAttribute("href") ?? "") : "", text: !!txt(e), push: !onScreen(e) }); });
    };
    add("위 띠", "header nav a");
    add("왼쪽", "aside a.item");
    add("화면 목록", "main .sidebtn");
    add("탭", "main [role=tab]");
    // 본문 위 작은 고르기(.seg — 생기부 진단 ↔ 점수 근거처럼 보기를 바꾸는 단추). 앞에는 읽지 않아 그 보기로 가는 길을 다른 메뉴로 돌아 찾았다(12-17 adm-basis)
    add("고르기", "main .seg button", 6);
    add("본문 링크", "main a[href^='#']:not(tbody a):not([role=tab])", 30);
    add("표 첫 줄", "main tbody tr.click", 1);
    add("표 첫 줄 링크", "main tbody tr:first-child a[href^='#']", 1);
    return out;
  });
}
export async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(120);
  for (let i = 0; i < 60; i++) {
    const busy = await page.evaluate(() => !!document.querySelector("main .loading, #net .net-bar, main[aria-busy=true]")).catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(150);
}

// ---------- 길 모으기(너비·작업공간·역할마다 한 번) ----------
export interface Edge { label: string; where: string; to: string; text: boolean; push: boolean }
/** skipped = 돌아가지 못해(reach 뒤에도 상태 열쇠가 다름) 길을 읽지 않은 상태 열쇠 */
export interface Graph { start: string; nodes: Map<string, St & { depth: number }>; edges: Map<string, Edge[]>; byKey: Map<string, { parent: string; cand: Cand }>; skipped: string[] }
export async function reach(page: Page, g: Graph, key: string): Promise<void> {
  // 그 상태로 돌아간다(앞 단계로 돌아가기): 그 주소로 가고, 같은 주소 안에서 누른 것(탭·서랍)만 처음 닿을 때처럼 다시 누른다
  // 열쇠가 같아도 다른 학생일 수 있다(번호를 :id 로 묶음 — [다음 학생]을 눌러 본 뒤 점수 없는 학생의 탭을 재던 것, 12-26) → 주소까지 같아야 그대로 둔다
  const n = g.nodes.get(key)!, bare = (h: string) => h.split("?")[0], s0 = await state(page);
  if (s0.key === key && (!key.includes(":id") || bare(s0.hash) === bare(n.hash))) return;
  const chain: Cand[] = [];
  let root = key; // 같은 주소로 처음 닿은 상태(주소만 열면 되는 곳)
  for (let k = key; k !== g.start;) {
    const b = g.byKey.get(k)!;
    if (g.nodes.get(b.parent)!.hash !== n.hash) break;
    chain.unshift(b.cand); k = b.parent; root = k;
  }
  const cur = await page.evaluate(() => location.hash);
  if (cur === n.hash) await page.reload(); else await page.evaluate((h) => { location.hash = h; }, n.hash);
  await settle(page);
  // 화면이 고른 탭을 기억하면(새로 열어도 마지막 탭) 주소만으로는 처음 닿은 상태가 아니다 — 그 상태의 탭을 글자로 눌러 맞춘다(5절 4-2: 좁은 화면 모의고사 '수학만|서랍'을 건너뜀)
  if ((await state(page)).tab !== g.nodes.get(root)!.tab) await pickTab(page, g.nodes.get(root)!.tab);
  for (const c of chain) {
    if ((await state(page)).key === key) return;
    await page.locator(c.sel).nth(c.nth).click({ timeout: 3000 }).catch(() => {});
    await settle(page);
  }
  // 그래도 다르면 한 번만 더: 탭 → 서랍 순으로 맞춘다
  const now = await state(page);
  if (now.key === key) return;
  if (now.tab !== n.tab) await pickTab(page, n.tab);
  if (n.drawer && !(await state(page)).drawer) { await page.locator("main .sidebtn").first().click({ timeout: 3000 }).catch(() => {}); await settle(page); }
}
/** 본문 탭을 글자로 누른다(state() 의 tab 과 같은 방법으로 글자를 다듬어 견줌). 없으면 그대로 */
async function pickTab(page: Page, tab: string): Promise<void> {
  if (!tab) return;
  const i = await page.locator("main [role=tab]").evaluateAll((els, t) => els.findIndex((e) => (e.textContent ?? "").trim().replace(/\s+/g, " ").replace(/\s*\d+$/, "") === t), tab);
  if (i < 0) return;
  await page.locator("main [role=tab]").nth(i).click({ timeout: 3000 }).catch(() => {});
  await settle(page);
}
/** 홈(startHash)에서 depth 번 누름까지 닿는 상태를 모두 모은다. log = 진행 한 줄씩(없으면 적지 않음) */
export async function explore(page: Page, startHash: string, depth: number, log?: (line: string) => void): Promise<Graph> {
  await page.evaluate((h) => { location.hash = h; }, startHash);
  await settle(page);
  const s0 = await state(page);
  const g: Graph = { start: s0.key, nodes: new Map([[s0.key, { ...s0, depth: 0 }]]), edges: new Map(), byKey: new Map(), skipped: [] };
  const queue = [s0.key];
  const seen = new Map<string, St>();
  while (queue.length) {
    const key = queue.shift()!;
    const node = g.nodes.get(key)!;
    if (node.depth >= depth) continue;
    await reach(page, g, key);
    const here = await state(page);
    if (here.key !== key) { g.edges.set(key, []); g.skipped.push(key); continue; }
    const cs = await cands(page);
    log?.(`깊이 ${node.depth} ${key} 길 ${cs.length} · 모은 화면 ${g.nodes.size} · 남은 줄 ${queue.length}`);
    const es: Edge[] = [];
    for (const c of cs) {
      let to: St;
      const hit = c.href.startsWith("#/") ? seen.get(c.href) : undefined; // 주소 링크만 한 번 열어 본 결과를 다시 씀
      if (hit) to = hit;
      else {
        await page.locator(c.sel).nth(c.nth).click({ timeout: 3000 }).catch(() => {});
        await settle(page);
        for (const p of page.context().pages()) if (p !== page) await p.close();
        to = await state(page);
        if (c.href.startsWith("#/") && !to.drawer) seen.set(c.href, to);
      }
      es.push({ label: c.label, where: c.where, to: to.key, text: c.text, push: c.push });
      if (!g.nodes.has(to.key)) { g.nodes.set(to.key, { ...to, depth: node.depth + 1 }); g.byKey.set(to.key, { parent: key, cand: c }); queue.push(to.key); }
      await reach(page, g, key);
    }
    g.edges.set(key, es);
  }
  return g;
}
