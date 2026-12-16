// 메뉴에서 닿는 화면의 '누르면 반응하는가' 점검 도구(항목 117). 평소 전체 시험에서는 건너뛴다 — CLICK_AUDIT=1 일 때만(npm run audit:click).
// 범위는 아래 '무엇을 누르나'뿐이다(사이트의 모든 단추가 아님). 건너뛴 것(DENY 단추·첫 줄 밖의 줄·탭 8개·첫 줄 단추 6개 넘는 것)은 수를 세어 R.skipped 에 남긴다.
// 쓰기·읽기는 이름으로 짐작하지 않고 tests/server/race_map.json(서버 동작 전부의 '읽기'·'저장' 목록, arch-check write-race 가 빠짐없음을 지킨다)을 읽는다.
//   목록에 없는 동작을 보면 R.unknownActions 에 적고(보고서가 실패로 끝남) 다시 부르지 않는다.
// 화면 코드는 고치지 않고 재기만 한다. 결과: CLICK_AUDIT_OUT(기본 test-results/click-audit) 아래 results.json · shots/ — 표는 tools/click-audit-report.mjs 가 만든다.
//
// 무엇을 누르나(손으로 목록을 적지 않는다):
//   위 띠 메뉴 = 화면에 그려진 위 띠의 링크(메뉴 정의 web/src/shared/core/menu.ts 와 대조 — 정의에 있는데 안 보이는 메뉴는 '닿지 못함'으로 적음)
//   왼쪽 목록 = 메뉴마다 왼쪽에 그려진 화면 목록의 모든 줄(각 영역이 screenNav 로 그리는 것)
//   화면 안 = 탭(role=tab) · 목록 첫 줄(줄 누르기·줄 안 링크) · 첫 줄의 단추 · 한 건을 연 화면의 옆 건 명단 한 줄
// 잴 것(누를 때마다): 첫 변화까지(주소·DOM·불러오는 표시 가운데 가장 빠른 것, 화면 안 시계로) · 본문 첫 변화 · 다 뜰 때까지 · 서버 요청 수·되풀이·응답 크기 ·
//   콘솔 오류·경고 · 실패한 요청. 깊이 재기(CLICK_AUDIT_DEEP 자료, 관리 역할): 응답 3초(두 번 누르기 포함)·8초 늦춤, 실패 3가지(500·시간 넘김·연결 끊김),
//   새로 고침·뒤로 가기, 늦은 응답이 덮는가(옆 건 명단·조건 줄 고르기를 빠르게 두 번), 저장 단추 두 번 누르기.
// 서버 쪽(CLICK_AUDIT_SERVER 자료 = 기본 many): 화면이 부른 읽기 동작을 하나씩 다시 불러 걸린 시간을 재고, 시험 DB 기록(CLICK_AUDIT_PGLOG)에서 그 사이의 느린 질의를 찾는다.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page, type Request } from "@playwright/test";
import { testDb } from "./test_db";
import { resolve } from "../local/db_local.mjs";
import { ADMIN_MENU, MENUS } from "../../web/src/shared/core/menu";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { call, type J, OWNER, ROLES, seedBase, seedMany, seedNormal, token } from "./click_audit_seed";

test.skip(!process.env.CLICK_AUDIT, "CLICK_AUDIT=1 일 때만(npm run audit:click)");
// 시험 DB 포트: tools/click-audit.sh 가 '이 자리의 DB' 임을 확인한 뒤에만 준다(없으면 멈춤 — 기본 포트로 남의 DB 를 지우지 않게)
const DB_PORT = Number(process.env.CLICK_AUDIT_DB_OK ?? 0);
test.describe.configure({ mode: "serial" });

const OUT = process.env.CLICK_AUDIT_OUT ?? `${import.meta.dirname}/../../test-results/click-audit`;
const SETS = (process.env.CLICK_AUDIT_SETS ?? "empty,normal,many").split(",").filter(Boolean);
const DEEP = process.env.CLICK_AUDIT_DEEP ?? "normal";
const SERVER_SET = process.env.CLICK_AUDIT_SERVER ?? "many";
const ONLY_ROLES = (process.env.CLICK_AUDIT_ROLES ?? "").split(",").filter(Boolean);
const ONLY_WS = (process.env.CLICK_AUDIT_WS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const ONLY_MENUS = (process.env.CLICK_AUDIT_MENUS ?? "").split(",").filter(Boolean);
// 빠른 두 번(늦은 응답 덮음) 시험만 다시 볼 때: CLICK_AUDIT_ONLY_RACE=1 (늦춤·실패·새로 고침·저장 두 번은 건너뜀)
const ONLY_RACE = !!process.env.CLICK_AUDIT_ONLY_RACE;
const MAX_MENUS = Number(process.env.CLICK_AUDIT_MAX_MENUS ?? 99);
const NO_RESPONSE_MS = 200;
const DENY = /수강 중|그만둠|등록|저장|추가|삭제|지우|빼기|없애|보관|끝냄|끝내|되돌|되살|로그아웃|내보내|내려받|PDF|ZIP|인쇄|이미지|올리|가져오|AI|생성|만들기|보내|복사|연결 끊|잠금|풀기|링크 새로|초기화|전체 선택|붙여넣/;
const SAVE = /^(저장|추가|등록|반영|확인|저장하기)$/;
// 서버 동작의 읽기·저장(한 곳: tests/server/race_map.json). 목록에 없는 것은 '모름'
const RACE_MAP = JSON.parse(readFileSync(`${import.meta.dirname}/../server/race_map.json`, "utf8")) as { 읽기: string[]; 저장: Record<string, string> };
const READS = new Set(RACE_MAP.읽기), WRITES = new Set(Object.keys(RACE_MAP.저장));
const kindOf = (a: string): "읽기" | "저장" | "모름" => READS.has(a) ? "읽기" : WRITES.has(a) ? "저장" : "모름";
/** 화면이 몇 초마다 스스로 부르는 확인(tools/click-audit-report.mjs 의 POLL 과 같은 목록) — 저장 두 번 시험에서 '누른 단추의 저장이 나갔는가'를 볼 때만 뺀다 */
const POLL_ACTIONS = new Set(["mockRev", "naesinRev", "naesinPing", "admEssayAiJob", "admIqAiJob", "admJobGet"]);
/** 건너뛴 것(범위 밖) 세기: 화면마다 한 번 */
const SKIP = new Map<string, { deny: number; denyLabels: string[]; overBtn: number; rows: number; overTab: number }>();

const RUN = Date.now().toString(36);
const R: J = { started: new Date().toISOString(), head: process.env.CLICK_AUDIT_HEAD ?? "", sets: SETS, deep: DEEP, clicks: [], screens: {}, unreachable: [], reload: [], back: [], race: [], save: [], server: [], notes: [], unknownActions: [], skipped: {} };
/** 진행 기록(어디서 멈췄는지 보려고): 누르기 하나마다 한 줄 */
const progress = (s: string) => appendFileSync(`${OUT}/progress.log`, `${new Date().toISOString().slice(11, 19)} ${s}\n`);
const save = () => {
  const t = { deny: 0, denyLabels: [] as string[], overBtn: 0, rows: 0, overTab: 0, screens: SKIP.size };
  for (const v of SKIP.values()) { t.deny += v.deny; t.overBtn += v.overBtn; t.rows += v.rows; t.overTab += v.overTab; for (const l of v.denyLabels) if (!t.denyLabels.includes(l)) t.denyLabels.push(l); }
  R.skipped = t;
  R.unknownActions = [...new Set([...BODIES.values()].map((b) => b.action).filter((a) => kindOf(a) === "모름"))];
  writeFileSync(`${OUT}/results.json`, JSON.stringify(R, null, 1));
};

// ---------- 화면 안 기록기(누른 순간부터의 시계) ----------
const RECORDER = () => {
  const w = window as unknown as { __ca: J };
  type J = Record<string, any>;
  const main = () => document.querySelector("main");
  const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };
  const vis = (el: Element | null) => !!el && (el as HTMLElement).offsetParent !== null;
  const state = () => {
    const m = main(), t = (m?.textContent ?? "").replace(/\s+/g, " ").trim();
    const loading = [...document.querySelectorAll(".loading,[aria-busy=true],[role=progressbar],.spin,.spinner")].some(vis) || /불러오는 중|불러오고 있|읽는 중|잠시만/.test(t);
    // 누르기 전부터 떠 있던 경고(늘 있는 경고 줄 등)는 세지 않는다 — 누른 뒤 새로 생긴 것만
    const old: Set<Element> = w.__ca?.oldAlerts ?? new Set();
    const alerts = [...document.querySelectorAll("[role=alert],.toast.bad,.err")].filter((e) => !old.has(e) && vis(e) && (e.textContent ?? "").trim());
    const errSent = (t.match(/[^.!?]{0,40}(못했습니다|실패했|응답하지 않|연결하지 못|오류가)/g) ?? []).filter((x) => !(w.__ca?.oldErrText ?? "").includes(x));
    const error = alerts.length > 0 || errSent.length > 0;
    const retry = [...document.querySelectorAll("button,a")].some((b) => vis(b) && /다시 (시도|불러|읽)|새로 고침/.test(b.textContent ?? ""));
    const noneMsg = /자료가 없습니다|없습니다\.|아직 없|0명/.test(t);
    const h1 = (document.querySelector("main h1")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    return { hash: location.hash, h1, txt: t.slice(0, 3000), loading, error, retry, blank: t.length < 15, noneMsg, sig: hash(t), errText: alerts.map((a) => (a.textContent ?? "").trim()).join(" / ").slice(0, 120) };
  };
  w.__ca = { armed: false, t0: 0, first: null, firstKind: "", content: null, samples: [], timer: 0, state, el: null, oldAlerts: new Set(), oldErrText: "" };
  /** 누르기 직전에: 지금 떠 있는 경고·오류 글을 적어 둔다(그 뒤 새로 생긴 것만 센다) */
  w.__ca.arm = () => {
    const c = w.__ca;
    c.oldAlerts = new Set(document.querySelectorAll("[role=alert],.toast.bad,.err"));
    c.oldErrText = (main()?.textContent ?? "").replace(/\s+/g, " ").trim();
    c.armed = true;
  };
  const mark = (kind: string, inMain: boolean) => {
    const c = w.__ca;
    if (!c.t0) return;
    const t = Math.round(performance.now() - c.t0);
    if (c.first === null) { c.first = t; c.firstKind = kind; }
    if (inMain && c.content === null) c.content = t;
  };
  document.addEventListener("pointerdown", (ev) => {
    const c = w.__ca;
    if (!c.armed) return;
    c.el = ev.target instanceof Element ? (ev.target.closest("button,a,[role=tab],[role=button],summary,select,input,tr") ?? ev.target) : null;
    c.armed = false; c.t0 = performance.now(); c.first = null; c.firstKind = ""; c.content = null; c.samples = [];
    clearInterval(c.timer);
    const until = c.sampleFor ?? 3000;
    c.timer = setInterval(() => {
      const t = Math.round(performance.now() - c.t0);
      c.samples.push({ t, ...state() });
      if (t > until) clearInterval(c.timer);
    }, 100) as unknown as number;
  }, true);
  addEventListener("hashchange", () => mark("주소", false));
  new MutationObserver((ms) => {
    const c = w.__ca;
    if (!c.t0) return;
    const m = main();
    for (const x of ms) {
      const el = (x.target.nodeType === 1 ? x.target : x.target.parentElement) as Element | null;
      if (!el) continue;
      // 반응으로 세는 것: 누른 요소 · main · aside · dialog (주소는 hashchange). 토스트·head·위 띠의 다른 곳 변화는 누른 것과 상관없을 수 있어 뺀다
      if (el.closest("#toasts") || document.head.contains(el)) continue;
      const pressed = !!c.el && (c.el === el || c.el.contains(el));
      if (!pressed && !el.closest("main, aside, dialog")) continue;
      const inMain = !!(m && m.contains(el) && !el.closest(".head"));
      mark(el.closest("aside") ? "왼쪽" : el.closest("header") ? "위 띠" : el.closest("dialog") ? "창" : "본문", inMain);
      if (inMain) break;
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};

// ---------- 서버 요청 기록 ----------
type Req = { action: string; body: string; t: number; ms?: number; bytes?: number; status?: number; failed?: string };
class Tracker {
  inflight = 0; last = Date.now(); reqs: Req[] = []; logs: string[] = []; ds = ""; ws = "";
  private map = new Map<Request, Req>();
  attach(page: Page) {
    page.on("request", (r) => {
      if (!this.isApi(r)) return;
      let action = "?", body = "";
      try { const j = JSON.parse(r.postData() ?? "{}"); action = j.action ?? "?"; delete j.token; delete j.action; body = JSON.stringify(j); } catch { /* 글이 아님 */ }
      const q: Req = { action, body, t: Date.now() };
      const bk = `${this.ds}|${action}|${body}`;
      const b = BODIES.get(bk) ?? { ds: this.ds, action, body, ws: this.ws, screens: new Set<string>() };
      try { b.screens.add(keyOf(new URL(page.url()).hash)); } catch { /* 주소 없음 */ }
      BODIES.set(bk, b);
      this.map.set(r, q); this.reqs.push(q); this.inflight++; this.last = Date.now();
    });
    page.on("requestfinished", async (r) => {
      const q = this.map.get(r); if (!q) return;
      this.inflight--; this.last = Date.now();
      q.ms = Math.round(r.timing().responseEnd);
      try { const res = await r.response(); q.status = res?.status(); q.bytes = (await res?.body())?.length ?? 0; } catch { q.bytes = -1; }
    });
    page.on("requestfailed", (r) => {
      const q = this.map.get(r); if (!q) return;
      this.inflight--; this.last = Date.now(); q.failed = r.failure()?.errorText ?? "실패";
    });
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") this.logs.push(`[${m.type()}] ${m.text().slice(0, 200)}`); });
    page.on("pageerror", (e) => this.logs.push(`[화면 오류] ${e.message.slice(0, 200)}`));
  }
  isApi(r: Request) { return r.url() === API && r.method() === "POST"; }
}

// 응답 가로채기: 늦추기·실패·빠른 두 번(앞 요청만 늦춤)
type Ctl = { delay: number; fail: "" | "500" | "timedout" | "reset"; raceUntil: number; raceDelay: number };
const ctlOf = new WeakMap<Page, Ctl>();
async function control(page: Page) {
  const ctl: Ctl = { delay: 0, fail: "", raceUntil: 0, raceDelay: 0 };
  ctlOf.set(page, ctl);
  await page.route((u) => u.href === API, async (route) => {
    const start = Date.now();
    if (ctl.fail === "500") return route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" });
    if (ctl.fail === "timedout") return route.abort("timedout");
    if (ctl.fail === "reset") return route.abort("connectionreset");
    const d = ctl.raceUntil ? (start < ctl.raceUntil ? ctl.raceDelay : 0) : ctl.delay;
    if (d) await new Promise((ok) => setTimeout(ok, d));
    try { await route.continue(); } catch { /* 화면을 닫은 뒤 */ }
  });
}
const setCtl = (page: Page, c: Partial<Ctl>) => Object.assign(ctlOf.get(page)!, { delay: 0, fail: "", raceUntil: 0, raceDelay: 0 }, c);

/** 조용해질 때까지(요청 없음 400ms + 불러오는 표시 없음). max 를 넘으면 그대로 돌아온다 */
async function settle(page: Page, tr: Tracker, max = 15_000): Promise<number> {
  const s = Date.now();
  await page.waitForTimeout(150);
  while (Date.now() - s < max) {
    if (tr.inflight <= 0 && Date.now() - tr.last >= 400) {
      const st = await page.evaluate(() => (window as unknown as { __ca: { state: () => { loading: boolean } } }).__ca.state()).catch(() => ({ loading: false }));
      if (!st.loading) return Date.now() - s;
    }
    await page.waitForTimeout(100);
  }
  return -1;
}

// ---------- 이름 가리기(보고서에 센터·작업공간 이름이 들어가지 않게 — 이름은 서버가 준 값으로 런타임에) ----------
let HIDE: [string, string][] = [];
const hide = (s: string) => { let x = s; for (const [a, b] of HIDE) if (a) x = x.split(a).join(b); return x; };
let WSL: Record<string, string> = {};
/** 주소 → 화면 열쇠: 작업공간 A/B · 메뉴 · 세부(번호·id 는 :n) */
function keyOf(h: string): string {
  const raw = h.replace(/^#\/?/, "").split("?")[0];
  const p = raw.split("/").filter(Boolean).map(decodeURIComponent);
  const parts = p.slice(1).map((x) => /^\d+$/.test(x) ? ":n" : /^[0-9a-f-]{20,}$/i.test(x) ? ":id" : x);
  return [WSL[p[0]] ?? p[0] ?? "?", ...parts].join("/");
}

/** 주소의 메뉴 마디(작업공간 다음): '#/ws/students?y=…' → 'students' */
const menuSeg = (h: string) => h.replace(/^#\/?/, "").split("?")[0].split("/")[1] ?? "";
/** 왼쪽 줄이 원래 없는 메뉴(홈·학생 — 화면에 aside 가 없다) */
const NO_SIDE = new Set(["home", "students"]);

// ---------- 누르기 하나 재기 ----------
type Spec = { by: "href"; scope: "header" | "aside" | "main"; href: string } | { by: "tab"; idx: number } | { by: "row" } | { by: "rowlink" } | { by: "rowbtn"; idx: number };
function loc(page: Page, s: Spec): Locator {
  if (s.by === "href") return page.locator(`${s.scope === "header" ? "header nav" : s.scope} a[href="${s.href}"]`).first();
  if (s.by === "tab") return page.locator("main [role=tab]").nth(s.idx);
  if (s.by === "row") return page.locator("main tbody tr.click").first();
  if (s.by === "rowlink") return page.locator("main tbody tr").first().locator('a[href^="#/"]').first();
  return page.locator("main tbody tr").first().locator("a.btn, button").nth(s.idx);
}
type Ctx = { ds: string; ws: string; role: string; page: Page; tr: Tracker; deep: boolean; shots: boolean };
type Mode = { delay?: number; fail?: Ctl["fail"]; dbl?: boolean; shot?: string };

/** 앞서 읽어 둔 주소(반·회차 번호가 붙음)가 지금 화면에 없으면 같은 모양(keyOf 가 같은) 주소의 링크를 쓴다 — 번호는 화면이 그때그때 고른다(누름 점검 다시 돌리기 3abb43b: 수업 현황 왼쪽 줄 3곳) */
async function liveSpec(page: Page, spec: Spec): Promise<Spec> {
  if (spec.by !== "href" || await loc(page, spec).count()) return spec;
  const scope = spec.scope === "header" ? "header nav" : spec.scope;
  const hs = await page.locator(`${scope} a[href^="#/"]`).evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? "")).catch(() => [] as string[]);
  const same = hs.find((x) => keyOf(x) === keyOf(spec.href));
  return same ? { ...spec, href: same } : spec;
}

async function measure(c: Ctx, spec0: Spec, kind: string, mode: Mode = {}): Promise<J | null> {
  const { page, tr } = c;
  const spec = await liveSpec(page, spec0);
  const el = loc(page, spec);
  if (!(await el.count()) || !(await el.isVisible().catch(() => false))) return null;
  const label = hide(((await el.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim()).slice(0, 40) || (await el.getAttribute("aria-label")) || "";
  const fromHash = await page.evaluate(() => location.hash);
  // 이미 켜진 줄(지금 화면)을 다시 누른 것: 바뀌지 않는 것이 맞다(무반응으로 세지 않음)
  const wasOn = await el.evaluate((e) => e.getAttribute("aria-current") === "page" || e.getAttribute("aria-selected") === "true" || e.classList.contains("on") || e.classList.contains("pick")).catch(() => false);
  await el.scrollIntoViewIfNeeded().catch(() => {});
  const box = await el.boundingBox();
  if (!box) return null;
  const delay = mode.delay ?? 0;
  progress(`${c.ds}/${c.ws}/${c.role} ${keyOf(fromHash)} ${kind} [${label}] ${delay ? `늦춤 ${delay}` : ""}${mode.fail ?? ""}${mode.dbl ? " 두 번" : ""}`);
  const sampleFor = mode.fail ? 2500 : delay ? delay + 2500 : 2500;
  const before = await page.evaluate((sf) => { const w = window as unknown as { __ca: J }; w.__ca.arm(); w.__ca.sampleFor = sf; return w.__ca.state(); }, sampleFor);
  const n0 = tr.reqs.length, l0 = tr.logs.length;
  setCtl(page, { delay, fail: mode.fail ?? "" });
  const x = box.x + Math.min(box.width / 2, 30), y = box.y + box.height / 2;
  const tClick = Date.now();
  await page.mouse.click(x, y);
  if (mode.dbl) { await page.waitForTimeout(150); await page.mouse.click(x, y).catch(() => {}); }
  if (mode.shot) {
    await page.waitForTimeout(Math.min(1500, Math.max(300, delay / 2)));
    await page.screenshot({ path: `${OUT}/shots/${mode.shot}.png` }).catch(() => {});
  }
  const settleMs = await settle(page, tr, mode.fail ? 4000 : delay + 15_000);
  const doneMs = settleMs < 0 ? -1 : Date.now() - tClick;
  if (mode.fail || delay) { const left = sampleFor - (Date.now() - tClick); if (left > 0) await page.waitForTimeout(left + 150); }
  const ca = await page.evaluate(() => { const w = window as unknown as { __ca: J }; const c = w.__ca; return { first: c.first, firstKind: c.firstKind, content: c.content, samples: c.samples, after: c.state() }; });
  setCtl(page, {});
  const reqs = tr.reqs.slice(n0);
  const seen = new Map<string, number>();
  for (const q of reqs) seen.set(q.action + q.body, (seen.get(q.action + q.body) ?? 0) + 1);
  const dup = [...seen.entries()].filter(([, n]) => n > 1).map(([k, n]) => `${k.slice(0, k.indexOf("{") < 0 ? k.length : k.indexOf("{"))}×${n}`);
  const dupKind = dup.map((d) => kindOf(d.split("×")[0]));
  // 기다리는 동안(250ms ~ 늦춘 시간 - 100ms) 화면 모양
  const win = (ca.samples as J[]).filter((s) => s.t >= 250 && s.t <= (delay ? delay - 100 : 0));
  const pend = delay ? {
    loading: win.some((s) => s.loading), frozen: win.length > 0 && win.every((s) => s.sig === before.sig), blank: win.some((s) => s.blank),
    noneWhileLoading: win.some((s) => s.noneMsg) && !ca.after.noneMsg, n: win.length,
  } : null;
  const rec: J = {
    ds: c.ds, ws: c.ws, role: c.role, kind, label, from: keyOf(fromHash), to: keyOf(ca.after.hash), fromTitle: hide(before.h1 ?? ""), toTitle: hide(ca.after.h1 ?? ""), urlChanged: ca.after.hash !== fromHash,
    first: ca.first, firstKind: ca.firstKind, content: ca.content, settle: doneMs,
    delay, fail: mode.fail ?? "", dbl: !!mode.dbl, wasOn,
    reqs: reqs.map((q) => ({ a: q.action, k: kindOf(q.action), ms: q.ms ?? -1, b: q.bytes ?? -1, s: q.status ?? 0, f: q.failed ?? "" })), dup, dupKind,
    logs: tr.logs.slice(l0).map(hide), pend,
    seen: { error: (ca.samples as J[]).some((s) => s.error), retry: (ca.samples as J[]).some((s) => s.retry), loading: (ca.samples as J[]).some((s) => s.loading), errText: hide(((ca.samples as J[]).find((s) => s.errText) ?? { errText: "" }).errText) },
    after: { loading: ca.after.loading, error: ca.after.error, retry: ca.after.retry, blank: ca.after.blank, same: ca.after.sig === before.sig, errText: hide(ca.after.errText) },
    spec, fromHash,
  };
  R.clicks.push(rec);
  await closeDialogs(page);
  return rec;
}
async function closeDialogs(page: Page) {
  for (let i = 0; i < 3; i++) {
    if (!(await page.locator("dialog[open]").count())) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const b = page.locator("dialog[open]").getByRole("button", { name: /닫기|취소|아니/ }).first();
    if (await b.count()) await b.click({ timeout: 1000 }).catch(() => {});
  }
}
async function goHash(c: Ctx, h: string) {
  await c.page.evaluate((x) => { if (location.hash !== x) location.hash = x; }, h);
  await settle(c.page, c.tr);
}

// ---------- 한 화면 돌기 ----------
type Trig = { from: string; spec: Spec; kind: string; reqs: number; key: string };
async function visit(c: Ctx, trigs: Trig[], explored: Set<string>, depth: number) {
  const { page } = c;
  const h = await page.evaluate(() => location.hash);
  const key = keyOf(h);
  const scr = R.screens[key] ??= { key, by: [] as string[], shot: "" };
  if (!scr.by.includes(`${c.ds}/${c.role}`)) scr.by.push(`${c.ds}/${c.role}`);
  if (c.shots && !scr.shot) {
    scr.shot = `scr_${createHash("sha1").update(key).digest("hex").slice(0, 10)}`;
    await page.screenshot({ path: `${OUT}/shots/${scr.shot}.png`, fullPage: false }).catch(() => {});
  }
  if (explored.has(key)) return;
  explored.add(key);
  // 새로 고침: 같은 화면이 뜨는가(주소·제목·왼쪽 켜진 줄)
  if (c.deep && !ONLY_RACE) {
    progress(`${c.ds}/${c.ws}/${c.role} ${key} 새로 고침`);
    const s0 = await page.evaluate(() => ({ h: location.hash, t: document.querySelector("main h1")?.textContent?.trim() ?? "", on: document.querySelector("aside .on")?.getAttribute("href") ?? "" }));
    await page.reload({ waitUntil: "domcontentloaded" }).catch((e) => R.notes.push(`${c.ds}/${c.ws}/${c.role}: ${key} 새로 고침 실패 ${String(e).slice(0, 80)}`));
    await settle(c.page, c.tr, 20_000);
    const s1 = await page.evaluate(() => ({ h: location.hash, t: document.querySelector("main h1")?.textContent?.trim() ?? "", on: document.querySelector("aside .on")?.getAttribute("href") ?? "" }));
    R.reload.push({ ds: c.ds, ws: c.ws, role: c.role, key, same: s0.h === s1.h && s0.t === s1.t && s0.on === s1.on, before: { ...s0, h: keyOf(s0.h), t: hide(s0.t) }, after: { ...s1, h: keyOf(s1.h), t: hide(s1.t) } });
    if (s1.h !== s0.h) await goHash(c, s0.h);
  }
  // 탭
  const tabs = await page.locator("main [role=tab]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-selected") === "true" || e.classList.contains("on")));
  const sk = { deny: 0, denyLabels: [] as string[], overBtn: 0, rows: 0, overTab: Math.max(0, tabs.length - 8) };
  SKIP.set(`${c.ds}|${c.ws}|${c.role}|${key}`, sk);
  for (let i = 0; i < Math.min(tabs.length, 8); i++) {
    if (tabs[i]) continue;
    const r = await measure(c, { by: "tab", idx: i }, "탭");
    if (r) { trigs.push({ from: h, spec: { by: "tab", idx: i }, kind: "탭", reqs: r.reqs.length, key }); if (r.urlChanged && depth < 2) await visit(c, trigs, explored, depth + 1); }
    await goHash(c, h);
  }
  // 목록 첫 줄 · 첫 줄의 단추
  if (depth < 2) {
    for (const spec of [{ by: "row" }, { by: "rowlink" }] as Spec[]) {
      const r = await measure(c, spec, spec.by === "row" ? "첫 줄" : "첫 줄 링크");
      if (!r) continue;
      trigs.push({ from: h, spec, kind: r.kind, reqs: r.reqs.length, key });
      if (r.urlChanged) {
        const inner = await page.evaluate(() => location.hash);
        // 뒤로 가기: 앞 화면(목록)으로 가는가 — 들어간 바로 뒤에
        await page.goBack(); await settle(page, c.tr);
        const back = await page.evaluate(() => location.hash);
        R.back.push({ ds: c.ds, ws: c.ws, role: c.role, from: keyOf(inner), expect: keyOf(h), got: keyOf(back), ok: back.split("?")[0] === h.split("?")[0] });
        await goHash(c, inner);
        await visit(c, trigs, explored, depth + 1);
        // 옆 건 명단(왼쪽)에서 다른 한 건
        await goHash(c, inner);
        await entity(c, inner, trigs, key);
        await goHash(c, h);
      } else await goHash(c, h);
      break;
    }
    sk.rows = Math.max(0, (await page.locator("main tbody tr").count()) - 1);
    const all = await page.locator("main tbody tr").first().locator("a.btn, button").evaluateAll((els, deny) => els.map((e) => {
      const t = (e.textContent ?? "").trim();
      const usable = (e as HTMLElement).offsetParent !== null && !(e as HTMLButtonElement).disabled && t.length > 0;
      return { usable, denied: usable && new RegExp(deny).test(t + (e.getAttribute("aria-label") ?? "") + (e.getAttribute("title") ?? "")), t: t.slice(0, 20) };
    }), DENY.source).catch(() => [] as { usable: boolean; denied: boolean; t: string }[]);
    const btns = all.map((b) => b.usable && !b.denied);
    for (const b of all) if (b.denied) { sk.deny++; if (!sk.denyLabels.includes(b.t)) sk.denyLabels.push(b.t); }
    sk.overBtn = btns.slice(6).filter(Boolean).length;
    for (let i = 0; i < Math.min(btns.length, 6); i++) {
      if (!btns[i]) continue;
      const r = await measure(c, { by: "rowbtn", idx: i }, "첫 줄 단추");
      if (!r) continue;
      trigs.push({ from: h, spec: { by: "rowbtn", idx: i }, kind: "첫 줄 단추", reqs: r.reqs.length, key });
      if (r.urlChanged && depth < 1) await visit(c, trigs, explored, depth + 1);
      await goHash(c, h);
    }
  }
  if (c.deep && !ONLY_RACE) await saveProbe(c, key);
}

/** 한 건을 연 화면의 왼쪽 옆 건 명단: 켜진 줄 다음 줄을 누른다(+ 깊이 재기에서는 '빠른 두 번') */
async function entity(c: Ctx, inner: string, trigs: Trig[], key: string) {
  const { page } = c;
  const hrefs = await page.locator("aside a[href^='#/']").evaluateAll((els) => els.map((e) => ({ h: e.getAttribute("href") ?? "", on: e.classList.contains("on") || e.getAttribute("aria-current") === "page" })));
  const i = hrefs.findIndex((x) => x.on);
  const rest = hrefs.filter((x, j) => j > i && !x.on && x.h !== inner);
  if (i < 0 || rest.length < 1) return;
  const spec: Spec = { by: "href", scope: "aside", href: rest[0].h };
  const r = await measure(c, spec, "옆 건 명단");
  if (r) trigs.push({ from: inner, spec, kind: "옆 건 명단", reqs: r.reqs.length, key });
  if (c.deep && rest.length >= 2) await race(c, inner, rest[0].h, rest[1].h, keyOf(inner));
}

/** 늦은 응답이 덮는가: A 를 누르고(응답 3초) 0.3초 뒤 B 를 누름(응답 바로) → 끝 화면이 B 만 연 화면과 같은가 */
async function race(c: Ctx, from: string, a: string, b: string, key: string) {
  const { page, tr } = c;
  progress(`${c.ds}/${c.ws}/${c.role} ${key} 빠른 두 번(옆 건)`);
  await goHash(c, b);
  const want = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
  await goHash(c, from);
  const ctl = ctlOf.get(page)!;
  setCtl(page, { raceUntil: Number.MAX_SAFE_INTEGER, raceDelay: 3000 });
  await page.locator(`aside a[href="${a}"]`).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(300);
  ctl.raceUntil = Date.now();
  await page.locator(`aside a[href="${b}"]`).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(3500);
  await settle(page, tr, 8000);
  const got = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
  setCtl(page, {});
  R.race.push({ ds: c.ds, ws: c.ws, role: c.role, key, what: "옆 건 명단", ok: got.hash === want.hash && got.sig === want.sig, urlOk: got.hash === want.hash, want: want.hash.split("?")[1] ?? "", got: got.hash.split("?")[1] ?? "", wantH1: hide(want.h1), gotH1: hide(got.h1), diff: textDiff(want.txt, got.txt), loading: got.loading, error: got.error });
}

/** 두 글의 처음 다른 곳 앞뒤(늦은 응답 시험에서 무엇이 달랐는지 사람이 보게) */
const textDiff = (a: string, b: string): string => {
  if (a === b) return "";
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return hide(`기대 …${a.slice(Math.max(0, i - 20), i + 60)}… / 실제 …${b.slice(Math.max(0, i - 20), i + 60)}…`);
};
const CONDS = new Set<string>();
/** 조건 줄 고르기(목록 칸·묶음 단추)를 빠르게 두 번 */
async function condRace(c: Ctx, key: string) {
  const { page, tr } = c;
  const home = await page.evaluate(() => location.hash);
  // 조건 줄은 한 메뉴의 화면들이 같이 쓴다: 같은 메뉴·같은 칸 묶음은 한 번만(시간 한도 90초)
  const labels = await page.locator(".cond select, .cond .seg").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? "").join("|"));
  const sigKey = `${c.ds}|${c.ws}|${c.role}|${key.split("/").slice(0, 2).join("/")}|${labels}`;
  if (!labels || CONDS.has(sigKey)) return;
  CONDS.add(sigKey);
  const deadline = Date.now() + 90_000;
  progress(`${c.ds}/${c.ws}/${c.role} ${key} 빠른 두 번(조건 줄)`);
  const sels = await page.locator(".cond select").evaluateAll((els) => els.map((e) => [...(e as HTMLSelectElement).options].filter((o) => !o.disabled).map((o) => o.value)));
  for (let si = 0; si < Math.min(sels.length, 4) && Date.now() < deadline; si++) {
    const opts = sels[si];
    if (opts.length < 3) continue;
    const sel = page.locator(".cond select").nth(si);
    const cur = await sel.inputValue().catch(() => "");
    const [va, vb] = opts.filter((v) => v !== cur).slice(0, 2);
    if (va === undefined || vb === undefined) continue;
    await sel.selectOption(vb, { timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
    const want = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
    await goHash(c, home); await page.locator(".cond select").nth(si).selectOption(cur, { timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
    const ctl = ctlOf.get(page)!;
    setCtl(page, { raceUntil: Number.MAX_SAFE_INTEGER, raceDelay: 3000 });
    await page.locator(".cond select").nth(si).selectOption(va, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
    ctl.raceUntil = Date.now();
    // 앞 값을 고른 뒤 나중 값이 목록에서 없어졌으면(학교급에 따라 학교 목록이 바뀌는 등) 시험이 성립하지 않는다 — 판단 못 함으로 적음
    const picked2 = await page.locator(".cond select").nth(si).selectOption(vb, { timeout: 3000 }).then(() => true).catch(() => false);
    await page.waitForTimeout(3500); await settle(page, tr, 8000);
    const got = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
    setCtl(page, {});
    const label = hide((await page.locator(".cond select").nth(si).getAttribute("aria-label").catch(() => "")) ?? "");
    R.race.push({ ds: c.ds, ws: c.ws, role: c.role, key, what: `조건 줄 목록 칸 ${label || si + 1}`, skip: picked2 ? "" : "앞 값을 고른 뒤 나중 값이 목록에 없음", ok: got.hash === want.hash && got.sig === want.sig, urlOk: got.hash === want.hash, want: want.hash.split("?")[1] ?? "", got: got.hash.split("?")[1] ?? "", wantH1: hide(want.h1), gotH1: hide(got.h1), diff: textDiff(want.txt, got.txt), loading: got.loading, error: got.error });
    await goHash(c, home); await page.locator(".cond select").nth(si).selectOption(cur, { timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
  }
  // 묶음 단추(학기·반 등): 켜지지 않은 단추 둘
  const groups = await page.locator(".cond .seg").evaluateAll((els) => els.map((g) => [...g.querySelectorAll("button")].map((b) => b.classList.contains("on") || b.getAttribute("aria-selected") === "true")));
  for (let gi = 0; gi < Math.min(groups.length, 3) && Date.now() < deadline; gi++) {
    const off = groups[gi].map((on, i) => on ? -1 : i).filter((i) => i >= 0);
    const onIdx = groups[gi].findIndex((x) => x);
    if (off.length < 2 || onIdx < 0) continue;
    const btn = (i: number) => page.locator(".cond .seg").nth(gi).locator("button").nth(i);
    await btn(off[1]).click({ timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
    const want = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
    await btn(onIdx).click({ timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
    const ctl = ctlOf.get(page)!;
    setCtl(page, { raceUntil: Number.MAX_SAFE_INTEGER, raceDelay: 3000 });
    await btn(off[0]).click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
    ctl.raceUntil = Date.now();
    await btn(off[1]).click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(3500); await settle(page, tr, 8000);
    const got = await page.evaluate(() => (window as unknown as { __ca: J }).__ca.state());
    setCtl(page, {});
    R.race.push({ ds: c.ds, ws: c.ws, role: c.role, key, what: `조건 줄 묶음 단추 ${gi + 1}`, ok: got.hash === want.hash && got.sig === want.sig, urlOk: got.hash === want.hash, want: want.hash.split("?")[1] ?? "", got: got.hash.split("?")[1] ?? "", wantH1: hide(want.h1), gotH1: hide(got.h1), diff: textDiff(want.txt, got.txt), loading: got.loading, error: got.error });
    await btn(onIdx).click({ timeout: 3000 }).catch(() => {}); await settle(page, tr, 6000);
    await goHash(c, home);
  }
}

/** 저장 두 번 시험 앞에 main 의 보이는 입력 칸 하나를 고친다(창 안·읽기 전용·잠긴 칸 빼고 첫 번째). 숫자 칸은 1 더하고 글 칸은 끝에 '1'. 고친 칸 종류를 돌려준다(없으면 "") */
async function editOne(page: Page): Promise<string> {
  const f = page.locator("main input:not([type]), main input[type=text], main input[type=number], main textarea").filter({ visible: true });
  const n = await f.count();
  for (let i = 0; i < n; i++) {
    const el = f.nth(i);
    const ok = await el.evaluate((e) => !(e as HTMLInputElement).readOnly && !(e as HTMLInputElement).disabled && !e.closest("dialog")).catch(() => false);
    if (!ok) continue;
    const t = await el.evaluate((e) => (e as HTMLInputElement).type || e.tagName.toLowerCase()).catch(() => "");
    const v = await el.inputValue().catch(() => "");
    await el.fill(t === "number" ? String((Number(v) || 0) + 1) : `${v}1`).catch(() => {});
    await el.blur().catch(() => {});
    return t;
  }
  return "";
}

/** 저장 단추 두 번: 응답 3초 늦춤 중 같은 단추를 0.15초 뒤 한 번 더 → 같은 쓰기 요청이 두 번 나가는가 */
async function saveProbe(c: Ctx, key: string) {
  const { page, tr } = c;
  const home = await page.evaluate(() => location.hash);
  const n = await page.locator("main button").evaluateAll((els, re) => els.map((e) => (e as HTMLElement).offsetParent !== null && !(e as HTMLButtonElement).disabled && new RegExp(re).test((e.textContent ?? "").trim())), SAVE.source);
  for (let i = 0; i < n.length; i++) {
    if (!n[i]) continue;
    const b = page.locator("main button").nth(i);
    const label = ((await b.textContent()) ?? "").trim();
    progress(`${c.ds}/${c.ws}/${c.role} ${key} 저장 두 번 [${label}]`);
    // 고친 것이 없으면 화면이 저장 요청을 보내지 않아 두 번 눌림을 잴 수 없다(3abb43b 입시 설정 '판단 못 함' 3) — 보이는 입력 칸 하나를 먼저 고친다
    const edited = await editOne(page);
    const box = await b.boundingBox(); if (!box) continue;
    const n0 = tr.reqs.length, nd0 = NATIVE_DLG.n;
    setCtl(page, { delay: 3000 });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(150);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
    await page.waitForTimeout(3300); await settle(page, tr, 10_000);
    setCtl(page, {});
    const reqs = tr.reqs.slice(n0);
    const seen = new Map<string, number>();
    for (const q of reqs) seen.set(q.action + q.body, (seen.get(q.action + q.body) ?? 0) + 1);
    const dup = [...seen.entries()].filter(([, k]) => k > 1).map(([k, v]) => `${k.slice(0, Math.max(0, k.indexOf("{")) || k.length)}×${v}`);
    let dlg = await page.locator("dialog[open]").count();
    // 확인 창이 먼저 떠서 저장 요청이 안 나갔으면 그 창의 주 단추([확인]·[저장] 등 .df .btn.pri)를 같은 방법으로 두 번 누른다(중간 결과 '판단 못 함 1' — 입시 설정 [저장])
    let confirm = "";
    if (dlg && !reqs.some((q) => !POLL_ACTIONS.has(q.action) && kindOf(q.action) !== "읽기")) {
      const ok = page.locator("dialog[open] .df .btn.pri").last();
      const ob = await ok.isVisible().catch(() => false) ? await ok.boundingBox() : null;
      if (ob) {
        confirm = ((await ok.textContent()) ?? "").trim();
        setCtl(page, { delay: 3000 });
        await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2);
        await page.waitForTimeout(150);
        await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2).catch(() => {});
        await page.waitForTimeout(3300); await settle(page, tr, 10_000);
        setCtl(page, {});
        reqs.splice(0, reqs.length, ...tr.reqs.slice(n0));
        seen.clear();
        for (const q of reqs) seen.set(q.action + q.body, (seen.get(q.action + q.body) ?? 0) + 1);
        dup.splice(0, dup.length, ...[...seen.entries()].filter(([, k]) => k > 1).map(([k, v]) => `${k.slice(0, Math.max(0, k.indexOf("{")) || k.length)}×${v}`));
        dlg = await page.locator("dialog[open]").count();
      }
    }
    // 판단은 보고서가 한다: 주기 확인·읽기를 뺀 저장 요청이 없으면(빈 칸이라 막힘·확인 창이 먼저 뜸·주기 확인만 나감 등) '판단 못 함'
    R.save.push({ ds: c.ds, ws: c.ws, role: c.role, key, label, actions: reqs.map((q) => q.action), dup, dupKind: dup.map((d) => kindOf(d.split("×")[0])), dialog: dlg > 0, nativeDialog: NATIVE_DLG.n - nd0, confirm, edited });
    await closeDialogs(page);
    await goHash(c, home);
    break; // 화면마다 하나
  }
}

// ---------- 작업공간 × 역할 하나 돌기 ----------
/** 이 역할에 있어야 할 메뉴·왼쪽 줄이 보이지 않을 때: 그 자리(from)를 새로 열어 한 번 더 누른다. 그래도 안 되면 '닿지 못함'(hard — 보고서 머리 줄·끝 코드로 점검 실패).
 *  넘어가면 그 뒤 화면들의 늦춤·실패 시험이 통째로 빠져 흠 수가 '덜 눌러서' 줄어든다(다시 돌리기 검수 — 작업공간 A 관리 449 → 170) */
async function retryOrMiss(c: Ctx, from: string, spec: Spec, kind: string, what: string, why: string): Promise<J | null> {
  progress(`${c.ds}/${c.ws}/${c.role} ${what} 안 보임 — 다시 열어 봄`);
  await goHash(c, from);
  await c.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
  await settle(c.page, c.tr, 20_000);
  const r = await measure(c, spec, kind);
  if (r) { R.notes.push(`${c.ds}/${c.ws}/${c.role}: ${what} — 처음에는 보이지 않아 다시 열어 닿음`); return r; }
  await missEvidence(c, what, `${why}(다시 열어도)`);
  return null;
}
/** 닿지 못함의 증거: 그 순간의 사진(shots/miss_*.png)·주소·화면 상태(열린 창·왼쪽 줄 수·제목·불러오는 중)·최근 콘솔 — 도구 탓인지 화면 탓인지 가리게 */
async function missEvidence(c: Ctx, what: string, why: string): Promise<void> {
  const shot = `miss_${createHash("sha1").update(`${c.ds}|${c.ws}|${c.role}|${what}`).digest("hex").slice(0, 10)}`;
  await c.page.screenshot({ path: `${OUT}/shots/${shot}.png` }).catch(() => {});
  const url = hide(new URL(c.page.url()).hash);
  const dom = await c.page.evaluate(() => ({ dialogs: document.querySelectorAll("dialog[open]").length, asideLinks: document.querySelectorAll("aside a[href^='#/']").length,
    asideShown: [...document.querySelectorAll("aside")].some((a) => (a as HTMLElement).offsetParent !== null), menuLinks: document.querySelectorAll("header nav a").length,
    h1: (document.querySelector("main h1")?.textContent ?? "").trim().slice(0, 40), loading: !!document.querySelector(".loading") })).catch(() => null);
  R.unreachable.push({ ds: c.ds, ws: c.ws, role: c.role, what, why, hard: true, shot, url, dom, logs: c.tr.logs.slice(-8).map(hide) });
  progress(`${c.ds}/${c.ws}/${c.role} 닿지 못함: ${what} (${url}) ${JSON.stringify(dom)}`);
}

async function crawl(browser: Browser, ds: string, me: J, ws: string, role: { key: string; email: string; name: string }, deep: boolean, shots: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", baseURL: test.info().project.use.baseURL });
  let first: Page | null = null;
  ctx.on("page", (p) => { if (first && p !== first) { R.notes.push(`${ds}/${WSL[ws]}/${role.key}: 새 창이 열림(${hide(p.url()).slice(0, 80)}) — 닫음`); void p.close().catch(() => {}); } });
  const page = await ctx.newPage();
  first = page;
  page.setDefaultTimeout(10_000);
  page.setDefaultNavigationTimeout(30_000);
  // 떠날 때 묻는 창(beforeunload)은 받아 준다(새로 고침 시험) — 그 밖의 확인 창은 취소(지우기 등이 실제로 되지 않게)
  page.on("dialog", (d) => {
    if (d.type() === "beforeunload") { R.notes.push(`${ds}/${WSL[ws]}/${role.key}: ${keyOf(new URL(page.url()).hash)} 새로 고침 때 '떠나시겠습니까' 창이 뜸 — 받음`); void d.accept().catch(() => {}); return; }
    NATIVE_DLG.n++;
    R.notes.push(`${ds}/${WSL[ws]}/${role.key}: 확인 창 '${hide(d.message()).slice(0, 60)}' — 취소함`); void d.dismiss().catch(() => {});
  });
  page.on("download", (d) => { void d.cancel().catch(() => {}); });
  await prepare(page);
  await page.addInitScript(RECORDER);
  const tr = new Tracker(); tr.ds = ds; tr.ws = WSL[ws]; tr.attach(page);
  await control(page);
  await page.goto("/");
  await loginAs(page, role.email, role.name);
  const c: Ctx = { ds, ws: WSL[ws], role: role.key, page, tr, deep, shots };
  await goHash(c, `#/${ws}/home`);
  // 메뉴: 화면의 위 띠 ↔ 메뉴 정의
  const readShown = () => page.locator('header nav a[href^="#/"]').evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
  let shown = await readShown();
  const acc = (await meOf(role.email)).access?.[ws] ?? {};
  const ready = new Set((me.areas as J[]).filter((a) => a.workspace_id === ws && a.ready).map((a) => a.area));
  const MS = [...MENUS, ADMIN_MENU].map((m) => ({ m, should: m.key === "home" || m.areas.some((a) => acc[a] && ready.has(a)) || (m.key === "admin" && role.key === "원장") }));
  const isShown = (key: string) => shown.some((h) => h.split("?")[0].endsWith(`/${key}`));
  // 있어야 할 메뉴가 위 띠에 없으면 홈을 새로 열어 한 번 더 본다(그래도 없으면 '닿지 못함' — 점검 실패)
  if (MS.some((x) => x.should && !isShown(x.m.key))) {
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); await settle(page, tr, 20_000); shown = await readShown();
  }
  for (const { m, should } of MS) {
    const is = isShown(m.key);
    if (should && !is) await missEvidence(c, `메뉴 ${m.name}`, "메뉴 정의·권한으로는 보여야 하는데 위 띠에 없음(홈을 다시 열어도)");
    else if (!should && is) R.unreachable.push({ ds, ws: WSL[ws], role: role.key, what: `메뉴 ${m.name}`, why: "권한이 없는데 위 띠에 보임" });
  }
  const trigs: Trig[] = [];
  const explored = new Set<string>();
  for (const mh of shown.slice(0, MAX_MENUS)) {
    if (ONLY_MENUS.length && !ONLY_MENUS.some((m) => mh.split("?")[0].endsWith(`/${m}`))) continue;
    await goHash(c, `#/${ws}/home`);
    const r = (await measure(c, { by: "href", scope: "header", href: mh }, "위 띠 메뉴"))
      ?? await retryOrMiss(c, `#/${ws}/home`, { by: "href", scope: "header", href: mh }, "위 띠 메뉴", `메뉴 ${keyOf(mh)}`, "누를 수 없음(보이지 않음)");
    if (!r) continue;
    trigs.push({ from: `#/${ws}/home`, spec: { by: "href", scope: "header", href: mh }, kind: "위 띠 메뉴", reqs: r.reqs.length, key: keyOf(mh) });
    const menuHash = await page.evaluate(() => location.hash);
    await visit(c, trigs, explored, 0);
    if (deep) { await goHash(c, menuHash); await condRace(c, keyOf(menuHash)); }
    const readSides = async () => [...new Set(await page.locator("aside a[href^='#/']").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? "")))];
    let sides = await readSides();
    // 왼쪽 줄이 하나도 없으면(NO_SIDE 메뉴 말고는 늘 있다) 메뉴 첫 화면을 다시 열어 한 번 더 보고, 그래도 없으면 '닿지 못함'(점검 실패 — #167 검수 9).
    //   열쇠는 메뉴 마디로 견준다(keyOf 는 '작업공간 A/home' 이라 'home' 과 같을 수 없었다 — 홈·학생이 닿지 못함으로 셈, 3abb43b).
    //   왼쪽 줄이 보이는데 모두 갈 곳이 없으면(href="#" — 빈 자료의 실전특강: 반이 없어 주소를 못 만듦) 도구 탓이 아니라 화면 흠으로 따로 적는다(hard 아님).
    if (!sides.length && !NO_SIDE.has(menuSeg(mh))) {
      await goHash(c, menuHash); await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); await settle(page, tr, 20_000);
      sides = await readSides();
      const dead = sides.length ? 0 : await page.locator("aside a[href='#']").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).length).catch(() => 0);
      if (dead) R.unreachable.push({ ds: c.ds, ws: c.ws, role: c.role, what: `메뉴 ${keyOf(mh)} 의 왼쪽 목록`, why: `왼쪽 줄 ${dead}개가 보이지만 모두 갈 곳 없음(href="#") — 눌러도 아무 일 없음(화면 흠)`, hard: false, dead: true, url: hide(new URL(page.url()).hash) });
      else if (!sides.length) await missEvidence(c, `메뉴 ${keyOf(mh)} 의 왼쪽 목록`, "왼쪽 줄이 하나도 보이지 않음(다시 열어도)");
    }
    for (const sh of sides) {
      await goHash(c, menuHash);
      const s = (await measure(c, { by: "href", scope: "aside", href: sh }, "왼쪽 목록"))
        ?? await retryOrMiss(c, menuHash, { by: "href", scope: "aside", href: sh }, "왼쪽 목록", `왼쪽 줄 ${keyOf(sh)}`, "메뉴 첫 화면에서 보이지 않음");
      if (!s) continue;
      trigs.push({ from: menuHash, spec: { by: "href", scope: "aside", href: sh }, kind: "왼쪽 목록", reqs: s.reqs.length, key: keyOf(sh) });
      const sHash = await page.evaluate(() => location.hash);
      await visit(c, trigs, explored, 0);
      if (deep) { await goHash(c, sHash); await condRace(c, keyOf(sHash)); }
    }
    save();
  }
  // 깊이 재기: 서버를 부르는 누르기마다 늦춤 3초(두 번 누르기)·8초(사진) · 실패 3가지
  if (deep && !ONLY_RACE) {
    const done = new Set<string>();
    for (const t of trigs) {
      const id = `${t.kind}|${keyOf(t.from)}|${JSON.stringify(t.spec)}`;
      if (done.has(id)) continue;
      done.add(id);
      const shot = `slow_${createHash("sha1").update(`${ws}|${id}`).digest("hex").slice(0, 10)}`;
      for (const mode of [{ delay: 3000, dbl: true }, { delay: 8000, shot }, { fail: "500" }, { fail: "timedout" }, { fail: "reset" }] as Mode[]) {
        // 처음 여는 것처럼: 앞 화면 주소에서 새로 고친 뒤(화면이 기억해 둔 자료를 비움) 누른다 — 그래야 늦춤·실패가 그 화면의 첫 불러오기에 걸린다
        await goHash(c, t.from);
        await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
        await settle(page, tr, 20_000);
        const r = await measure(c, t.spec, t.kind, mode);
        if (r && mode.shot) r.shot = shot;
        // 새로 연 뒤에도 서버를 부르지 않는 누르기(화면 안에서만 바뀜)는 늦춤·실패를 볼 것이 없다
        if (!r || (mode.delay === 3000 && r.reqs.length === 0)) break;
        await goHash(c, t.from);
      }
      save();
    }
  }
  await ctx.close();
  return trigs;
}

let ME_CACHE: Record<string, J> = {};
let RQ: APIRequestContext;
async function meOf(email: string): Promise<J> {
  if (ME_CACHE[email]) return ME_CACHE[email];
  const tk = await token(RQ, email);
  return ME_CACHE[email] = await call(RQ, tk, "me");
}

/** 서버 쪽: 이 자료에서 화면이 부른 읽기 동작(race_map.json '읽기')만 하나씩 다시(관리 역할, 3번) → 걸린 시간 · 그 사이의 느린 질의(시험 DB 기록). 저장·모름은 부르지 않는다 */
const NATIVE_DLG = { n: 0 };
async function serverPhase(rq: APIRequestContext, ds: string) {
  // 요청 글(body)은 R 에 남기지 않았으므로 크롤 중 모은 원본에서 다시 쓴다
  const tk = await token(rq, ROLES[0].email, ROLES[0].name);
  const pg = testDb();
  let i = 0;
  for (const [, x] of BODIES) {
    if (x.ds !== ds || kindOf(x.action) !== "읽기") continue;
    i++;
    await pg.unsafe(`select pg_sleep(0.21), 'camark:${RUN}:${i}'`);
    const ms: number[] = [];
    let err = "";
    for (let k = 0; k < 3; k++) {
      const t = Date.now();
      try { await call(rq, tk, x.action, JSON.parse(x.body || "{}")); } catch (e) { err = String(e).slice(0, 120); }
      ms.push(Date.now() - t);
    }
    R.server.push({ ds, i, action: x.action, ws: x.ws, ms, med: [...ms].sort((a, b) => a - b)[1], err: hide(err), screens: [...x.screens] });
  }
  await pg.unsafe(`select pg_sleep(0.21), 'camark:${RUN}:end'`);
  await pg.end();
  // 시험 DB 기록에서 표시 사이의 느린 질의
  const log = process.env.CLICK_AUDIT_PGLOG;
  if (log && existsSync(log)) {
    const lines = readFileSync(log, "utf8").split(/\r?\n/);
    let cur = 0;
    const slow: Record<number, J[]> = {};
    let last: J | null = null;
    for (const ln of lines) {
      const mk = new RegExp(`camark:${RUN}:(\\d+|end)`).exec(ln);
      if (/camark:/.test(ln) && !mk) { cur = -1; last = null; continue; }
      if (mk && /duration:/.test(ln)) { cur = mk[1] === "end" ? -1 : Number(mk[1]); last = null; continue; }
      const d = /duration: ([\d.]+) ms\s+(?:execute [^:]*|statement): (.*)$/.exec(ln);
      if (d && cur > 0) { last = { ms: Math.round(Number(d[1])), q: d[2] }; (slow[cur] ??= []).push(last); continue; }
      if (last && /^\s/.test(ln) && !/DETAIL|parameters:/.test(ln)) last.q += " " + ln.trim();
      else if (!/^\s/.test(ln)) last = null;
    }
    for (const s of R.server as J[]) if (s.ds === ds && slow[s.i]) s.slowQ = slow[s.i].sort((a, b) => b.ms - a.ms).slice(0, 3).map((x) => ({ ms: x.ms, q: x.q.replace(/\s+/g, " ").slice(0, 300) }));
  } else R.notes.push("시험 DB 기록 파일(CLICK_AUDIT_PGLOG)이 없어 느린 질의는 찾지 않았다.");
}
// 크롤 중 본 서버 요청 원본(동작 + 글) — 서버 쪽 다시 부르기용(보고서에는 넣지 않는다)
const BODIES = new Map<string, { ds: string; action: string; body: string; ws: string; screens: Set<string> }>();

for (const ds of SETS) {
  test(`누름 점검: 자료 ${ds}`, async ({ browser, request }) => {
    test.setTimeout(6 * 3600_000);
    expect(DB_PORT, "CLICK_AUDIT_DB_OK 가 없습니다 — tools/click-audit.sh(npm run audit:click)로 돌리세요(자리·DB 확인을 거쳐야 함)").toBeGreaterThan(0);
    expect(resolve(process.env)?.port, "시험이 붙을 DB 포트(test_db.ts 와 같은 resolve 값)가 확인된 DB 포트와 다릅니다").toBe(DB_PORT);
    mkdirSync(`${OUT}/shots`, { recursive: true });
    RQ = request; ME_CACHE = {};
    resetDb();
    const { owner, me } = await seedBase(request);
    let n: J | null = null;
    if (ds !== "empty") n = await seedNormal(request, owner, me);
    if (ds === "many" && n) seedMany(n);
    const wss = (me.workspaces as J[]).map((w) => w.id as string);
    WSL = Object.fromEntries(wss.map((w, i) => [w, `작업공간 ${String.fromCharCode(65 + i)}`]));
    HIDE = [...(me.workspaces as J[]).map((w, i) => [String(w.name ?? ""), `작업공간 ${String.fromCharCode(65 + i)}`] as [string, string]),
      ...(me.centers as J[]).map((x, i) => [String(x.name ?? ""), `센터${i + 1}`] as [string, string]),
      // 주소 앞마디(작업공간 주소 이름)도 가린다 — 닿지 못함의 주소·콘솔 글에 그대로 실리던 것(누름 점검 다시 돌리기 3abb43b)
      ...wss.flatMap((w) => [[`#/${w}/`, `#/${WSL[w]}/`], [`/${w}/`, `/${WSL[w]}/`], [`#/${w}`, `#/${WSL[w]}`]] as [string, string][])].filter(([a]) => a.length >= 2).sort((a, b) => b[0].length - a[0].length);
    const roles = [...(ds === DEEP ? [OWNER] : []), ...ROLES].filter((r) => !ONLY_ROLES.length || ONLY_ROLES.includes(r.key));
    // CLICK_AUDIT_WS=A(또는 B): 작업공간 하나만(이름 대신 차례 글자 — 실제 이름을 쓰지 않음)
    for (const ws of wss.filter((w) => !ONLY_WS.length || ONLY_WS.includes(WSL[w].slice(-1)))) for (const role of roles) {
      const deep = ds === DEEP && role.key === "관리";
      try { await crawl(browser, ds, me, ws, role, deep, ds === DEEP && (role.key === "관리" || role.key === "원장")); }
      // 도구가 도중에 멈추면 그 역할의 남은 화면이 통째로 안 재어진다 — 점검 실패(닿지 못함, 끝 코드 4)로 센다(#167 검수 9)
      catch (e) {
        const why = `도구가 도중에 멈춤 — ${hide(String(e)).split("\n")[0].slice(0, 160)}`;
        R.unreachable.push({ ds, ws: WSL[ws], role: role.key, what: "역할 하나 돌기", why, hard: true, shot: "", url: "", dom: null, logs: [] });
        progress(`멈춤 ${String(e).slice(0, 200)}`);
      }
      save();
    }
    // 서버 요청 원본을 모은다(크롤 중 Tracker 가 본 것)
    if (ds === SERVER_SET) await serverPhase(request, ds);
    save();
    expect(R.clicks.length).toBeGreaterThan(0);
  });
}
