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
import { apiCall } from "./daily_kit";
import { diagPaper, diagTake } from "./diag_kit";
import { cands, explore, type Edge, type Graph, reach } from "./find_audit_lib";

const ON = process.env.FIND_AUDIT === "1";
const OUT = process.env.FIND_AUDIT_OUT ?? `${import.meta.dirname}/../../test-results/find-audit`;
const DEPTH = Number(process.env.FIND_AUDIT_DEPTH ?? 4);
const WIDTHS = (process.env.FIND_AUDIT_WIDTHS ?? "1440,390").split(",").map(Number);
const ONLY = (process.env.FIND_AUDIT_ONLY ?? "").split(",").filter(Boolean);
interface Task { id: string; say: string; why?: string; ws: "A" | "B"; role: string; at: string; tab?: string; or?: { at: string; tab?: string }[]; do?: string; doSel?: string; note?: string }
const LIST = JSON.parse(readFileSync(`${import.meta.dirname}/../../tools/find-audit/tasks.json`, "utf8")) as { tasks: Task[]; menus?: Record<string, string[]> };
const ALL = LIST.tasks;
const TASKS = ALL.filter((t) => !ONLY.length || ONLY.includes(t.id));
/** 이름 판정 낱말: say 를 띄어 쓴 낱말마다 끝의 조사·'하기'를 떼고 두 글자 넘는 것만, 넓은 낱말(새·반·학생·관리·보기·기록)은 뺀다 */
const BROAD = new Set(["새", "반", "학생", "관리", "보기", "기록"]);
const TAIL = ["에서부터", "으로", "에서", "에게", "부터", "까지", "끼리", "마다", "하기", "보다", "처럼", "을", "를", "이", "가", "은", "는", "에", "의", "와", "과", "로", "도", "만", "께", "기"];
export function words(say: string): string[] {
  const out = new Set<string>();
  for (let w of say.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean)) {
    const t = TAIL.find((x) => w.endsWith(x) && w.length - x.length >= 2);
    if (t) w = w.slice(0, -t.length);
    if (w.length >= 2 && !BROAD.has(w)) out.add(w);
  }
  return [...out];
}
/** 메뉴 낱말(tasks.json menus): 주소 첫 마디 → 그 메뉴를 가리키는 말에서 나온 낱말 */
const MENU_WORDS = new Map(Object.entries(LIST.menus ?? {}).map(([k, v]) => [k, new Set(words(v.join(" ")))]));
const menuOf = (path?: string) => (path ?? "").split("/")[0];

test.describe.configure({ mode: "serial" });
test.skip(!ON, "찾기 시험은 npm run audit:find 로만 돈다");

// 화면 상태·길 모으기(state·cands·reach·explore)는 tests/e2e/find_audit_lib.ts — 자기 시험(audit_tool_self.spec.ts)과 같이 쓴다

// ---------- 일마다 재기 ----------
const hit = (e: { label: string; text: boolean }, keys: string[]) => e.text && keys.some((k) => e.label.includes(k));
const cost = (e: Edge) => (e.push ? 2 : 1);
/** weaker · passed = 헷갈림으로 세지 않은 까닭 둘(12-26) — 보고서가 따로 세어 옛 자로 잰 수도 낸다 */
interface Step { weaker?: string[]; passed?: string[]; label: string; where: string; named: boolean; push: boolean; confuse: string[]; confuseTo?: string[]; shortcut?: string[]; menuSkip?: string[]; next?: string; from?: string; to?: string }
function judge(g: Graph, t: Task): { found: boolean; clicks: number; steps: Step[]; goal: string; viaTab: boolean; words: string[] } {
  const keys = words(t.say);
  // 닿음 자리: at(+tab) 또는 or 의 하나(입시 새 뼈대 주소 #160 처럼 주소가 바뀌는 중인 일)
  const goals = [{ at: t.at, tab: t.tab }, ...(t.or ?? [])].map((x) => ({ re: new RegExp(x.at), tab: x.tab }));
  const isGoal = (k: string) => { const n = g.nodes.get(k)!; return goals.some((x) => x.re.test(n.path) && (!x.tab || n.tab.includes(x.tab))); };
  // 목표까지의 거리(거꾸로, 누름 1 · 밀어야 보이는 것 2 — 작은 그래프라 단순한 다익스트라)
  const dist = new Map<string, number>();
  const rev = new Map<string, { from: string; w: number }[]>();
  for (const [from, es] of g.edges) for (const e of es) rev.set(e.to, [...(rev.get(e.to) ?? []), { from, w: cost(e) }]);
  const open = new Set<string>();
  for (const k of [...g.nodes.keys()].filter(isGoal)) { dist.set(k, 0); open.add(k); }
  while (open.size) {
    const k = [...open].reduce((a, b) => (dist.get(a)! <= dist.get(b)! ? a : b));
    open.delete(k);
    for (const p of rev.get(k) ?? []) { const nd = dist.get(k)! + p.w; if (nd < (dist.get(p.from) ?? Infinity)) { dist.set(p.from, nd); open.add(p.from); } }
  }
  const d0 = dist.get(g.start);
  if (d0 === undefined) return { found: false, clicks: -1, steps: [], goal: "", viaTab: false, words: keys };
  // 가장 짧은 길 가운데 이름이 맞는 단계가 가장 많은 길(뒤에서부터 셈)
  const best = new Map<string, { score: number; steps: Step[] }>();
  const walk = (k: string): { score: number; steps: Step[] } => {
    if (isGoal(k)) return { score: 0, steps: [] };
    if (best.has(k)) return best.get(k)!;
    const d = dist.get(k)!;
    const es = (g.edges.get(k) ?? []).filter((e) => dist.get(e.to) === d - cost(e));
    let top: { score: number; steps: Step[] } = { score: -1, steps: [] };
    for (const e of es) {
      const rest = walk(e.to);
      const named = hit(e, keys);
      const sc = rest.score + (named ? 1 : 0);
      if (sc > top.score) top = { score: sc, steps: [{ label: e.label, where: e.where, named, push: e.push, confuse: [], from: k, to: e.to }, ...rest.steps] };
    }
    best.set(k, top);
    return top;
  };
  const w = walk(g.start);
  // 헷갈림(③): 고른 길을 앞에서부터 따라가며, 같은 화면의 다른 누를 것 가운데 일의 낱말을 가진 것(후보).
  //   앞 단계에서 이미 쓴 낱말(예: 1단계 '모의고사' 뒤 2단계 옆의 '모의고사 설정')과 위로 돌아가는 것(앞 화면·메뉴 첫 화면)은 후보에서 뺀다.
  //   후보 가운데 헷갈림으로 세는 것은 "다른 곳으로 가고, 누르면 일이 끝나는 화면에서 멀어지는 것"뿐이다(총괄 결정 2, 12-17):
  //     - 고른 길의 다음 화면과 같은 주소 경로로 가면(홈 할 일 카드 → 그 메뉴의 그 화면 등) 같은 곳 → 지름길
  //     - 눌러도 목표까지 남은 거리가 지금(d)보다 늘지 않으면(한 번 더 누르면 같은 거리로 돌아옴) → 지름길
  //   지름길은 판정에 넣지 않고 shortcut 에 '이름 → 가는 곳'으로 적는다(보고서가 따로 센다). confuseTo = 헷갈림 후보가 가는 곳(같은 차례).
  //   12-26 더함(헛짚음 둘 — 뺀 것은 weaker · passed 에 적는다):
  //     - 고른 것이 후보보다 일의 낱말을 더 많이 담으면 헷갈림이 아니다('온라인 진단 채점' 옆의 '진단 전')
  //     - 앞 단계에서 같은 이름 · 같은 곳이 이미 보였는데 지나친 것(왼쪽 목록은 화면마다 따라온다)은 다시 세지 않는다
  const count = (l: string) => keys.filter((x) => l.includes(x)).length;
  const saw = new Set<string>();
  const used = new Set<string>();
  for (const st of w.steps) {
    const k = st.from!, d = dist.get(k)!, depth = g.nodes.get(k)!.depth;
    const fresh = keys.filter((x) => !used.has(x));
    const pool0 = (g.edges.get(k) ?? []).filter((o) => o.label !== st.label && o.to !== k && (dist.get(o.to) ?? 99) >= d &&
      (g.nodes.get(o.to)?.depth ?? 99) >= depth && hit(o, fresh));
    // 메뉴 낱말(총괄 결정 12-17): 고른 길과 같은 메뉴 안으로 가는 후보는 그 메뉴를 가리키는 낱말을 빼고 다시 본다 — 남는 낱말이 없으면 후보에서 뺀다(menuSkip 에 적음)
    const nm = menuOf(st.to && g.nodes.get(st.to)?.path), mw = MENU_WORDS.get(nm);
    const sameMenu = (o: Edge) => !!mw && menuOf(g.nodes.get(o.to)?.path) === nm;
    const pool = pool0.filter((o) => !sameMenu(o) || hit(o, fresh.filter((x) => !mw!.has(x))));
    const samePlace = (o: Edge) => !!st.to && g.nodes.get(o.to)?.path === g.nodes.get(st.to)?.path;
    const away = (o: Edge) => !samePlace(o) && (dist.get(o.to) ?? Infinity) > d;
    const far = pool.filter(away), line = (o: Edge) => `${o.label} → ${o.to}`;
    const passed = far.filter((o) => saw.has(line(o))), weaker = far.filter((o) => !passed.includes(o) && count(o.label) < count(st.label));
    const conf = far.filter((o) => !passed.includes(o) && !weaker.includes(o));
    st.passed = [...new Set(passed.map(line))]; st.weaker = [...new Set(weaker.map(line))];
    for (const o of g.edges.get(k) ?? []) saw.add(line(o));
    const cut = pool.filter((o) => !away(o));
    // 이 규칙이 없었으면 헷갈림으로 셌을 후보만(보고서가 '메뉴 낱말로 뺀 줄'로 따로 센다)
    st.menuSkip = [...new Set(pool0.filter((o) => !pool.includes(o) && away(o)).map((o) => `${o.label} → ${o.to}`))];
    st.confuse = [...new Set(conf.map((o) => o.label))];
    st.confuseTo = st.confuse.map((l) => conf.find((o) => o.label === l)!.to);
    st.shortcut = [...new Set(cut.map((o) => `${o.label} → ${o.to}`))];
    st.next = st.to; // 고른 길이 가는 곳(보고서의 헷갈림 표에서 후보가 가는 곳과 나란히 적음)
    for (const x of keys) if (st.label.includes(x)) used.add(x);
    delete st.from; delete st.to;
  }
  // 재는 화면 = 고른 길의 끝(같은 일의 다른 닿음 자리 — 예: 기록 없는 학생 — 를 재지 않게)
  const goalKey = w.steps.at(-1)?.next ?? [...g.nodes.keys()].filter(isGoal).sort((a, b) => g.nodes.get(a)!.depth - g.nodes.get(b)!.depth)[0];
  return { found: true, clicks: d0, steps: w.steps, goal: goalKey, viaTab: w.steps.some((s) => s.where === "탭"), words: keys };
}
/** 닿지 못했을 때 가장 가까이 간 화면: 목표 주소의 첫 마디로 시작하는 화면 가운데 가장 얕은 것(없으면 홈) */
function nearest(g: Graph, t: Task): string {
  const heads = [t.at, ...(t.or ?? []).map((x) => x.at)].map((a) => a.replace(/^\^/, "").split(/[/$(|]/)[0]).filter(Boolean);
  const c = [...g.nodes.entries()].filter(([, n]) => heads.some((h) => n.path === h || n.path.startsWith(`${h}/`))).sort((a, b) => a[1].depth - b[1].depth);
  return c[0]?.[0] ?? g.start;
}
/** 닿은 화면에서 일을 하는 칸·단추: 첫 화면에 보임 · 밀어야 보임(아래·옆으로 굴려야, 한 번 누름으로 셈) · 숨어 있음(접힘·더보기·닫힌 펼침) · 못 찾음 · 재지 않음(do·doSel 없음 — 통과로 치지 않음) */
async function doCheck(page: Page, t: Task): Promise<string> {
  if (!t.do && !t.doSel) return "재지 않음";
  return page.evaluate(({ re, sel }) => {
    const els = sel ? [...document.querySelectorAll(sel)] : [...document.querySelectorAll("main button, main a, main label, main th, main summary, main [role=tab], main input[type=button]")]
      .filter((e) => new RegExp(re).test(((e as HTMLElement).innerText || e.getAttribute("aria-label") || e.getAttribute("title") || "").trim()));
    if (!els.length) return "못 찾음";
    const shown = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden"; };
    const vis = els.filter(shown);
    if (!vis.length) return els.some((e) => e.closest("details:not([open]), .cond:not(.open)")) ? "숨어 있음(접힌 칸 안)" : "숨어 있음(보이지 않는 자리)";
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
    return vis.some(onScreen) ? "첫 화면에 보임" : "밀어야 보임";
  }, { re: t.do ?? "", sel: t.doSel ?? "" });
}
/** 밀어야 보임일 때 잴 것(총괄 결정 4, 12-17): 일을 하는 칸 가운데 가장 위의 것이 화면 맨 위에서 몇 px 아래인가(top) · 창 높이(vh) ·
 *  그 위에 쌓인 덩어리(본문 안에서 그 칸의 조상마다 앞 형제 — 무엇 · 높이 px). 사진은 로컬에만(가상 자료지만 작업공간 이름이 보임) */
async function pushInfo(page: Page, t: Task, shot: string): Promise<J> {
  const m = await page.evaluate(({ re, sel }) => {
    const els = (sel ? [...document.querySelectorAll(sel)] : [...document.querySelectorAll("main button, main a, main label, main th, main summary, main [role=tab], main input[type=button]")]
      .filter((e) => new RegExp(re).test(((e as HTMLElement).innerText || e.getAttribute("aria-label") || e.getAttribute("title") || "").trim())))
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!els.length) return null;
    const el = els.reduce((a, b) => (a.getBoundingClientRect().top <= b.getBoundingClientRect().top ? a : b));
    const what = (e: Element) => {
      const head = e.querySelector("h1, h2, h3")?.textContent?.trim() || e.getAttribute("aria-label") || ((e as HTMLElement).innerText ?? "").trim().split("\n")[0];
      return `${e.tagName.toLowerCase()}${e.classList.length ? "." + [...e.classList].join(".") : ""}${head ? ` '${head.slice(0, 30)}'` : ""}`;
    };
    const above: { what: string; h: number }[] = [];
    for (let e: Element | null = el; e && e.tagName !== "MAIN" && e !== document.body; e = e.parentElement)
      for (let p = e.previousElementSibling; p; p = p.previousElementSibling) { const h = Math.round(p.getBoundingClientRect().height); if (h > 0) above.unshift({ what: what(p), h }); }
    return { top: Math.round(el.getBoundingClientRect().top), vh: innerHeight, target: what(el), above };
  }, { re: t.do ?? "", sel: t.doSel ?? "" }).catch(() => null);
  await page.screenshot({ path: `${OUT}/${shot}` }).catch(() => {});
  return { ...(m ?? {}), shot };
}

test("찾기 시험", async ({ page, request }) => {
  test.setTimeout(6 * 3600_000);
  // 시험 DB 포트: tools/find-audit.sh 가 '이 자리의 DB' 임을 확인한 뒤에만 준다(스크립트 없이 돌려 남의 DB 를 지우지 않게)
  expect(process.env.FIND_AUDIT_DB_OK, "FIND_AUDIT_DB_OK 가 없습니다 — npm run audit:find 로 돌리세요(자리·DB 확인을 거쳐야 함)").toBeTruthy();
  expect(process.env.PGPORT, "PGPORT 가 확인된 DB 포트와 다릅니다").toBe(process.env.FIND_AUDIT_DB_OK);
  // 고른 일(FIND_AUDIT_ONLY)이 하나도 없거나 없는 id 가 있으면 실패 — 아무것도 재지 않고 '흠 0'으로 끝나지 않게
  const unknown = ONLY.filter((id) => !ALL.some((t) => t.id === id));
  expect(unknown, `FIND_AUDIT_ONLY 에 없는 일 id: ${unknown.join(", ")}`).toEqual([]);
  expect(TASKS.length, "잴 일이 없습니다").toBeGreaterThan(0);
  mkdirSync(`${OUT}/shots`, { recursive: true });
  resetDb();
  const { owner, me } = await seedBase(request);
  const n: J = await seedNormal(request, owner, me);
  // 온라인 진단(작업공간 B): 학급 · 시험지 하나 · 응시 둘(하나는 채점 확정) — 없으면 그 메뉴의 일 칸이 그려지지 않는다
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, owner, n.wsB);
  const dp = await diagPaper(request, owner, "가상 진단지", 40);
  await diagTake(request, owner, dp.pid, "가상응시하나", { [dp.q[0]]: "2", [dp.q[1]]: "1,3", [dp.q[2]]: "apple", [dp.q[3]]: "가상 작문" }, "가상A반");
  await diagTake(request, owner, dp.pid, "가상응시둘", { [dp.q[0]]: "1", [dp.q[3]]: "가상 글" }, "가상B반");
  const at = ((await apiCall(request, "diagAttempts", { paper_id: dp.pid }, owner, n.wsB)).rows as J[]).find((x) => x.taker_name === "가상응시하나")!.id as number;
  const dg = await apiCall(request, "diagGradeGet", { attempt_id: at }, owner, n.wsB);
  await apiCall(request, "diagGradeSave", { attempt_id: at, ver: dg.attempt.ver, confirm: true, scores: Object.fromEntries((dg.items as J[]).filter((x) => x.score == null).map((x) => [x.item_id, x.max - 1])) }, owner, n.wsB);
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
      let g: Graph | null = null, crash = "";
      try { g = await explore(page, `#/${wsId[ws]}/home`, DEPTH, (l) => appendFileSync(`${OUT}/progress.log`, `${new Date().toISOString().slice(11, 19)} ${l}\n`)); } catch (e) { crash = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 200); }
      // 왼쪽 목록이 빈 메뉴 화면(홈 밖, 넓은 화면만 — 좁은 화면은 서랍 안)— 길 모으기가 왼쪽 목록을 못 읽었을 수 있어 보고서에 따로 적는다(일 판정에는 넣지 않음)
      //   왼쪽 칸(aside.side)을 일부러 두지 않는 화면(학생 목록·자소서 편집창·예상질문 등)은 빼고, 왼쪽 칸이 있는데 그 줄을 못 읽은 화면만 적는다
      const emptySide = g && w >= 768 ? [...g.nodes.values()].filter((x) => x.path && x.path !== "home" && !x.drawer && x.side && (g!.edges.get(x.key)?.length ?? 0) > 0 && g!.edges.get(x.key)!.every((e) => e.where !== "왼쪽")).map((x) => x.key) : [];
      graphs.push({ w, ws, role, crash, nodes: g?.nodes.size ?? 0, edges: g ? [...g.edges.values()].reduce((a, e) => a + e.length, 0) : 0, sec: Math.round((Date.now() - t0) / 1000), skipped: g?.skipped.length ?? 0, skippedKeys: g?.skipped ?? [],
        screens: g ? [...g.nodes.values()].map((x) => ({ key: x.key, title: x.title, depth: x.depth })) : [], emptySide });
      for (const t of TASKS.filter((x) => x.ws === ws && x.role === role)) {
        if (!g) { results.push({ id: t.id, say: t.say, ws, role, w, note: t.note ?? "", found: false, clicks: -1, steps: [], goal: "", viaTab: false, words: words(t.say), look: `길 모으기 실패: ${crash}`, crash: true }); continue; }
        const j = judge(g, t);
        let look = "닿지 못함", near: J | undefined, push: J | undefined;
        if (j.found) {
          await reach(page, g, j.goal).catch(() => {});
          look = await doCheck(page, t).catch(() => "못 찾음");
          if (look === "밀어야 보임") push = await pushInfo(page, t, `shots/find_${t.id}_${w}_push.png`);
        }
        else {
          // 가장 가까이 간 화면 · 거기서 보인 이름 · 사진(사진은 로컬에만 — 가상 자료지만 작업공간 이름이 보여 공유하지 않음)
          const nk = nearest(g, t);
          await reach(page, g, nk).catch(() => {});
          const shot = `shots/find_${t.id}_${w}.png`;
          await page.screenshot({ path: `${OUT}/${shot}` }).catch(() => {});
          near = { key: nk, title: g.nodes.get(nk)?.title ?? "", seen: [...new Set((await cands(page).catch(() => [])).map((c) => c.label))].slice(0, 40), shot };
        }
        results.push({ id: t.id, say: t.say, ws, role, w, note: t.note ?? "", ...j, look, near, push });
      }
      writeFileSync(`${OUT}/results.json`, JSON.stringify({ head: process.env.FIND_AUDIT_HEAD ?? "", depth: DEPTH, graphs, results }, null, 1));
    }
  }
});
