// 세부 점수표(항목 171) 사용자 편의 재기 — 그려진 화면을 브라우저로 실제로 눌러 잰다(SCORE_UX_OUT 이 있을 때만).
//   U.E1a~d 찾기: 사용 안내 일(web/src/shell/guide/content.ts)을 사용 안내 시험(guide.spec)과 같은 동작(guide_steps.ts TASKS — 단계 글의 [ ] 이름을 글에서 꺼내 누름)으로
//     처음부터 끝까지 따라가며 일마다 잰다. 단계는 사용 안내에 적힌 것만(이 파일은 단계를 만들지 않음). 동작이 없는 단계(그림 이름 없음)가 있는 일 = 잴 수단 없음.
//     a 처음 화면: 그 일의 메뉴 첫 화면(따로 연 창 — 따라가기 자료를 건드리지 않음)에 첫 단계의 첫 [이름]이 보이는가
//     b 누른 횟수: 단계를 따라가는 동안 사람 손으로 난 누름(click · 고르기 change) 수 — 문서 안에서 isTrusted 인 것만 셈
//     c 막힌 곳: 단계 동작이 실패한 단계(다음 누를 것을 못 찾음 등)와 그 까닭 첫 줄
//     d 끝낸 뒤 결과: 마지막 단계 뒤 화면 뼈대(guide_steps skeleton)가 사용 안내 그림을 찍을 때의 뼈대(clips/prints.json 의 그 단계)와 같은가 — 일꾼 제안
//   U.E4a 조건 칸 / U.E5a·b 창: 세 화면(SCORE_UX_SCREENS)에서
//     E4a: 같은 메뉴의 다른 화면에만 있는 조건 칸(이 화면에는 안 보임)을 그 화면에서 바꾼 뒤 이 화면으로 돌아와도 목록(첫 표 줄 글)이 처음과 같은가
//          · 이 화면 조건 줄 안의 숨은 칸(보이지 않는 select·input)을 바꿔도 같은가
//     E5a: 본문 단추를 하나씩 눌러 창이 열리면, 창의 첫 글 칸에 글을 넣고 Esc → 묻는가(확인 창 · 브라우저 확인). 글 칸이 없는 창 = 고칠 칸 없음(대상 아님)
//     E5b: 그 창이 열린 채 앱의 알림 함수(web/src/shared/ui/ui.ts toast)로 알림 하나를 띄워 보이는가 · 그 가운데를 누르면 알림 안이 눌리는가(덮이지 않음)
//   결과: SCORE_UX_OUT/ux.jsonl(한 줄 = 잰 건 하나, 잰 값·때). 자료는 사용 안내 시험의 가상 자료(seed), 실서버에 아무것도 보내지 않음.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { OWNER, TASKS, USERS, WS, seed, seedAdm, setPace, skeleton } from "./guide_steps";
import { sql } from "./click_audit_seed";
import { BY_MENU, clipTasks, GENERAL_BASE, GENERAL_BY_MENU, uiNames } from "../../web/src/shell/guide/content";

const OUT = process.env.SCORE_UX_OUT ?? "";
test.skip(!OUT, "SCORE_UX_OUT 이 있을 때만");
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
test.afterAll(resetDb);
const PRINTS = JSON.parse(readFileSync(`${import.meta.dirname}/../../web/src/shell/guide/clips/prints.json`, "utf8")) as Record<string, string[]>;
/** 잴 화면(작업공간 다음 주소) — 총괄 msg_1681d23c79aa: 세 장(홈 · 생기부 진단 · 내신 성적 입력) 먼저 */
const SCREENS = (process.env.SCORE_UX_SCREENS ?? "home,record,naesin/input").split(",");
const ONLY_SCOPE = process.env.SCORE_UX_ALL !== "1"; // 1 이면 일 전부를 기록(기본은 세 화면에 걸리는 일만)
// deno-lint-ignore no-explicit-any
type J = any;
const rec = (x: J) => appendFileSync(`${OUT}/ux.jsonl`, JSON.stringify({ ...x, uxw: UXW, at: new Date().toISOString() }) + "\n");

/** 일 → 메뉴 · 단계 · 그 일이 걸린 화면(단계의 [그 화면으로 가기] 주소) */
const cur = { ws: WS, menu: "home", parts: [] as string[], q: "" };
const META = new Map<string, { menu: string; title: string; owner: boolean; steps: { text: string; clip?: string }[]; screens: string[] }>();
for (const [menu, ts] of [["(공통)", GENERAL_BASE], ...Object.entries(GENERAL_BY_MENU).map(([k, v]) => [`공통:${k}`, v]), ...Object.entries(BY_MENU).map(([k, m]) => [k, m.tasks])] as [string, J[]][]) {
  for (const t of ts) {
    const screens = t.steps.map((s: J) => { try { return s.go ? String(s.go(cur).href).replace(/^#\/[^/]+\//, "").split("?")[0] : ""; } catch { return ""; } }).filter(Boolean);
    META.set(t.id, { menu, title: t.title, owner: !!t.owner, steps: t.steps.map((s: J) => ({ text: s.text, clip: s.clip })), screens: [...new Set(screens)] as string[] });
  }
}
const inScope = (id: string) => !ONLY_SCOPE || (META.get(id)?.screens ?? []).some((s) => SCREENS.includes(s));
/** 사람 손 누름 세기(문서 안 — 창 안 누름도 셈) */
//   누른 차례(무엇을 눌렀는지)는 화면을 새로 불러와도 남게 시험 쪽 함수(__uxPush, exposeFunction)로 보냄 — 세는 법(__uxClicks)은 그대로(총괄 msg_d5425add749f: 세는 법을 바꾸지 않음)
const COUNTER = `(() => { window.__uxClicks = 0;
  const say = (el) => { const x = el.closest("button,a,[role=button],[role=tab],[role=option],input,select,textarea,label,summary") || el;
    const t = (x.getAttribute("aria-label") || x.innerText || x.value || x.getAttribute("title") || "").trim().replace(/\\s+/g, " ").slice(0, 40);
    return x.tagName.toLowerCase() + (x.getAttribute("role") ? "[" + x.getAttribute("role") + "]" : "") + ' "' + t + '"'; };
  const on = (e) => { if (e.isTrusted) { window.__uxClicks++; try { window.__uxPush && window.__uxPush("누름 " + say(e.target)); } catch {} } };
  document.addEventListener("click", on, true);
  document.addEventListener("change", (e) => { if (e.isTrusted && e.target && e.target.tagName === "SELECT") { window.__uxClicks++; try { const o = e.target.selectedOptions[0]; window.__uxPush && window.__uxPush("고름 " + say(e.target) + " → " + (o ? o.text.trim() : "")); } catch {} } }, true); })();`;
/** E1 폭(총괄 msg_d5425add749f: 점수표 폭 1707 · 390 — 1280 은 참고) */
const UXW = Number(process.env.SCORE_UX_W || 1707);
const UXH: Record<number, number> = { 1707: 960, 390: 844, 1280: 800 };
const clicks = (p: Page) => Promise.race([p.evaluate(() => (window as unknown as { __uxClicks?: number }).__uxClicks ?? 0).catch(() => -1), new Promise<number>((ok) => setTimeout(() => ok(-1), 3000))]);
/** 단계 하나가 멈춰 있지 않게(90초 넘으면 막힘으로 적음) */
const within = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what}: ${ms / 1000}초 안에 끝나지 않음`)), ms))]);

/** 그 이름이 화면(위 띠·왼쪽·본문)에 보이는가 — 'N' 은 수 자리 */
async function nameVisible(p: Page, name: string): Promise<{ seen: boolean; how: string }> {
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\bN\b|N(?=명)/, "\\d+")}\\s*$`);
  for (const role of ["link", "button", "tab", "heading", "combobox", "textbox", "region", "group"] as const) {
    const l = p.getByRole(role, { name: re });
    const n = await l.count();
    for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return { seen: true, how: `${role} "${name}"` };
  }
  const t = p.getByText(re);
  for (let i = 0; i < await t.count(); i++) if (await t.nth(i).isVisible()) return { seen: true, how: `글자 "${name}"` };
  const lab = p.getByLabel(re);
  for (let i = 0; i < await lab.count(); i++) if (await lab.nth(i).isVisible()) return { seen: true, how: `이름표 "${name}"` };
  return { seen: false, how: `보이는 요소 가운데 이름이 "${name}" 인 것 없음` };
}

test("준비: 사용 안내 시험의 가상 자료", async ({ request }) => {
  test.setTimeout(180_000);
  mkdirSync(`${OUT}/shots`, { recursive: true });
  await seed(request);
  // 찾기 시험은 선생님 계정이 기본(총괄 msg_f553881130bd 나): 사용 안내 시험의 편집 계정(USERS.editor)에 입시 영역 편집 권한을 더함 — 원장 일(owner)만 원장 계정
  sql(`insert into core.memberships (email, workspace_id, area, role) values ('${USERS.editor}', '${WS}', 'admission', 'editor') on conflict (email, workspace_id, area) do update set role = 'editor'`);
});
/** 일을 따라갈 계정: 원장 일(content.ts owner)만 원장, 나머지는 선생님(편집) 계정 */
const EDITOR = { email: USERS.editor, name: USERS.editor };
async function relogIn(p: Page, who: { email: string; name: string }): Promise<void> {
  await p.evaluate(() => localStorage.clear()).catch(() => {});
  await p.goto("/"); await p.reload();
  await loginAs(p, who.email, who.name);
}

test("U.E1 찾기: 사용 안내 일을 따라가며 잼", async ({ page, browser }) => {
  test.setTimeout(60 * 60_000);
  await page.setViewportSize({ width: UXW, height: UXH[UXW] ?? 900 });
  await prepare(page);
  const seq: string[] = [];
  await page.exposeFunction("__uxPush", (x: string) => { seq.push(x); });
  await page.addInitScript(COUNTER);
  setPace(0);
  await page.goto("/");
  await loginAs(page, EDITOR.email, EDITOR.name);
  let curWho = EDITOR.email, curWho2 = EDITOR.email;
  // 동작(TASKS)이 없는 일, 단계 가운데 그림(동작) 이름이 없는 단계가 있는 일 = 잴 수단 없음
  const withAct = new Set(TASKS.map((t) => t.id));
  for (const [id, m] of META) {
    if (!inScope(id)) continue;
    const noAct = !withAct.has(id) ? "이 일의 동작(guide_steps TASKS)이 없음" : m.steps.some((s) => !s.clip) ? "그림(동작) 이름이 없는 단계가 있음" : "";
    if (noAct) for (const k of ["a", "b", "c", "d"]) rec({ kind: `U.E1${k}`, task: id, menu: m.menu, measured: false, why: `잴 수단 없음: ${noAct}` });
  }
  // 따로 연 창: 메뉴 첫 화면에서 첫 단계 이름 찾기(a) — 따라가기 창의 기억(고른 조건 등)을 건드리지 않게
  const ctx2 = await browser.newContext({ viewport: { width: UXW, height: UXH[UXW] ?? 900 } });
  const p2 = await ctx2.newPage();
  await prepare(p2);
  await p2.goto("/");
  await loginAs(p2, EDITOR.email, EDITOR.name);
  // 범위 안 마지막 일까지만 따라감(그 뒤 일은 잴 것이 없음)
  const lastIdx = Math.max(...TASKS.map((t, i) => (META.get(t.id) && inScope(t.id) ? i : -1)));
  for (const [ti, t] of TASKS.entries()) {
    if (ti > lastIdx) break;
    const m = META.get(t.id);
    const scope = m ? inScope(t.id) : false;
    console.log(`[ux] ${ti + 1}/${lastIdx + 1} ${t.id}${scope ? " (잼)" : ""} ${new Date().toISOString()}`);
    // b·c·d 따라가기(범위 밖 일도 따라가야 뒤 일의 자료·상태가 사용 안내 시험과 같아짐 — 기록은 범위 안만)
    let blocked: { clip: string; why: string } | null = null;
    const who = m?.owner ? { email: OWNER.email, name: OWNER.name } : EDITOR;
    if (curWho !== who.email) { try { await relogIn(page, who); curWho = who.email; } catch (e) { blocked = { clip: "(계정 바꾸기)", why: String((e as Error).message).split("\n")[0] }; } }
    if (String(t.prep).includes("relog")) curWho = ""; // 시작 화면이 스스로 다른 계정으로 다시 로그인함(h-view 등) — 다음 일에서 다시 맞춤
    try { await within(t.prep(page), 90_000, "시작 화면"); if (t.id === "r-up") admOn = true; } catch (e) { blocked = { clip: "(시작 화면)", why: String((e as Error).message).split("\n")[0] }; }
    // a 처음 화면 — 이 일의 시작 자료(prep)가 들어간 뒤, 따로 연 창에서 그 메뉴 첫 화면
    if (scope && m && m.steps.every((s) => s.clip)) {
      const first = uiNames(m.steps[0].text)[0];
      const menu = m.menu.replace(/^공통:/, "");
      const start = menu === "(공통)" ? "home" : menu;
      try {
        const who2 = /USERS\.viewer/.test(String(t.prep)) ? { email: USERS.viewer, name: USERS.viewer } : who; // 시작 화면이 열람 계정으로 다시 로그인하는 일(h-view)은 첫 화면도 그 계정으로
        if (curWho2 !== who2.email) { await relogIn(p2, who2); curWho2 = who2.email; }
        await p2.goto("about:blank"); await p2.goto(`/#/${WS}/${start}`); // 새로 불러옴(앞 일의 prep 이 켠 영역·설정을 다시 읽게)
        await expect(p2.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
        await p2.waitForTimeout(500);
        const v = first ? await nameVisible(p2, first) : { seen: false, how: "첫 단계 글에 [ ] 이름이 없음" };
        const shot = `${OUT}/shots/E1a-${t.id}-${UXW}.png`;
        await p2.screenshot({ path: shot });
        rec({ kind: "U.E1a", task: t.id, menu: m.menu, measured: !!first, ok: v.seen, value: { start: `#/${WS}/${start}`, name: first ?? null, how: v.how, acct: who2.email }, url: p2.url(), shot });
      } catch (e) { rec({ kind: "U.E1a", task: t.id, menu: m.menu, measured: false, why: `잴 수 없음: ${String((e as Error).message).split("\n")[0]}` }); }
    }
    await page.evaluate(() => { (window as unknown as { __uxClicks: number }).__uxClicks = 0; }).catch(() => {});
    seq.length = 0;
    let n0 = 0, n = 0, last = "";
    const steps = Object.entries(t.steps);
    for (const [clip, act] of steps) {
      if (blocked) break;
      const before = await clicks(page);
      try { await within(act(page), 90_000, clip); } catch (e) { blocked = { clip, why: String((e as Error).message).split("\n")[0].slice(0, 300) }; }
      const after = await clicks(page);
      // 화면을 새로 불러오면 셈이 0 으로 돌아감 — 그 단계에서 난 만큼만 더함
      n += after >= before ? after - before : after;
      n0++; last = clip;
    }
    if (!scope || !m || !m.steps.every((s) => s.clip)) continue;
    const endShot = `${OUT}/shots/E1-${t.id}-${UXW}-끝.png`;
    await page.screenshot({ path: endShot }).catch(() => {});
    // 누른 횟수 = 시험 쪽에 남은 누름 · 고름 줄 수(화면을 새로 불러와도 남음 — 총괄 msg_f553881130bd 나 11: 화면 안 셈은 새로 불러오면 0 으로 돌아가 빠짐). 화면 안 셈(n)은 참고로 적음
    await page.waitForTimeout(300);
    const nSeq = seq.filter((x) => /^(누름|고름) /.test(x)).length;
    rec({ kind: "U.E1b", task: t.id, menu: m.menu, measured: !blocked, ok: !blocked && nSeq <= 3, value: { clicks: nSeq, pageCount: n, steps: n0, of: steps.length, w: UXW, acct: curWho || "(시작 화면이 바꾼 계정)", seq: [...seq] }, why: blocked ? "막혀서 끝까지 못 셈" : "" });
    rec({ kind: "U.E1c", task: t.id, menu: m.menu, measured: true, ok: !blocked, value: blocked ?? { blocked: null }, shot: endShot });
    if (blocked) rec({ kind: "U.E1d", task: t.id, menu: m.menu, measured: false, why: "막혀서 끝내지 못함" });
    else {
      const now = await skeleton(page), want = PRINTS[last];
      const same = !!want && JSON.stringify(now) === JSON.stringify(want);
      rec({ kind: "U.E1d", task: t.id, menu: m.menu, measured: !!want, ok: same, shot: endShot, value: { clip: last, same, diff: want ? { onlyNow: now.filter((x) => !want.includes(x)).slice(0, 8), onlyWant: want.filter((x) => !now.includes(x)).slice(0, 8) } : null }, why: want ? "" : "그 단계 그림 뼈대가 prints.json 에 없음" });
    }
  }
  await ctx2.close();
  expect(clipTasks().length).toBeGreaterThan(0);
});

/** 입시 영역(생기부 화면)이 켜졌는가 — 사용 안내 일 r-up 의 시작(seedAdm)이 켬. E4·E5 만 돌릴 때(-g)는 거기서 켬 */
let admOn = false;
/** 목록 = 본문의 모든 표의 줄 · 표가 아닌 목록(li · role=row · role=listitem)의 글(줄 수 + 줄마다 글을 통째로 견줌 — 총괄 msg_68dc15daa130 4 · msg_f553881130bd 나 12) */
const listOf = (p: Page) => p.locator("main.main :is(table tbody tr, ul > li, ol > li, [role=row], [role=listitem])").allInnerTexts().catch(() => [] as string[]);
async function settle(p: Page): Promise<void> {
  await expect(p.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
  await p.waitForTimeout(600);
}
/** 조건 줄 칸(보이는 것): 이름표 글 → 칸 */
async function condFields(p: Page): Promise<{ label: string; visible: boolean; tag: string; idx: number }[]> {
  return p.locator(":is(.head .cond, main .cond) :is(select, input)").evaluateAll((els) => els.map((e, idx) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    const lab = (e.closest("label")?.textContent ?? e.getAttribute("aria-label") ?? (e as HTMLInputElement).name ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
    return { label: lab, visible: r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none", tag: e.tagName.toLowerCase(), idx };
  }));
}

test("U.E4a 조건 칸 · U.E5a·b 창: 세 화면", async ({ page }) => {
  test.setTimeout(60 * 60_000);
  await page.setViewportSize({ width: UXW, height: UXH[UXW] ?? 900 }); // 폭 1707 · 390 (총괄 msg_fe7f8339d953 가 4: E4 · E5 도 두 폭)
  page.setDefaultTimeout(15_000); // 누름·고름이 끝없이 기다리지 않게(ux2 에서 내신 입력 화면 E4a 가 멈춤)
  page.setDefaultNavigationTimeout(60_000); // 화면 불러오기는 더 길게(ux3: PC 에 브라우저가 여럿 떠 있을 때 15초 넘음)
  await prepare(page);
  await page.goto("/");
  await loginAs(page, EDITOR.email, EDITOR.name); // 선생님(편집) 계정(총괄 msg_f553881130bd 나)
  if (!admOn && SCREENS.some((x) => x.startsWith("record"))) { await seedAdm(page); admOn = true; rec({ kind: "U.E4a.prep", why: "E1 을 돌리지 않아 입시 영역을 여기서 켬(guide_steps seedAdm — r-up 시작과 같은 자료)" }); }
  for (const scr of SCREENS) {
    console.log(`[ux] E4·E5 ${scr} ${new Date().toISOString()}`);
    const url = `/#/${WS}/${scr}`;
    // ── E4a
    await page.goto("about:blank"); await page.goto(url); await settle(page);
    const L0 = await listOf(page);
    const here = await condFields(page);
    // 숨은 칸(조건 줄 안에 있으나 보이지 않음)
    const hidden = here.filter((f) => !f.visible);
    for (const [i, f] of hidden.entries()) {
      const setHidden = (to: string | null) => page.locator(":is(.head .cond, main .cond) :is(select, input)").evaluateAll((els, [i, to]) => {
        const hid = els.filter((e) => { const r = e.getBoundingClientRect(); return !(r.width > 0 && r.height > 0); });
        const e = hid[i as number] as HTMLSelectElement | HTMLInputElement | undefined;
        if (!e) return { ok: false, was: "", now: "" };
        const was = e.value;
        if (to !== null) e.value = to as string;
        else if (e instanceof HTMLSelectElement) { const o = [...e.options].find((x) => x.value !== e.value); if (!o) return { ok: false, was, now: was }; e.value = o.value; } else e.value = `${e.value}9`;
        e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
        return { ok: e.value !== was || to !== null, was, now: e.value };
      }, [i, to] as [number, string | null]);
      const hv = await setHidden(null);
      const changed = hv.ok; // 바꾸기 실패(값이 그대로)는 '그대로 = 합격'이 아니라 못 잼(총괄 msg_e4f117a06902 나 9)
      await settle(page);
      const L1 = await listOf(page);
      const empty = L0.length === 0 && L1.length === 0;
      rec({ kind: "U.E4a", screen: scr, field: `숨은 칸 ${f.label || f.tag}`, measured: changed && !empty, ok: changed && !empty ? JSON.stringify(L1) === JSON.stringify(L0) : null, value: { before: L0.length, after: L1.length }, why: !changed ? "바꿀 다른 값이 없음" : empty ? "잴 수 없음: 앞뒤 목록이 모두 비어 거르는지 볼 수 없음" : "" });
      await page.goto("about:blank"); await page.goto(url); await settle(page);
      if (changed) { // 되돌림 — 바꾼 값이 앱에 남으면(예: 학년도) 뒤 측정이 바뀌므로, 되돌리기 실패면 이 판을 버림
        const rv = await setHidden(hv.was); await settle(page);
        await page.goto("about:blank"); await page.goto(url); await settle(page);
        const now = await page.locator(":is(.head .cond, main .cond) :is(select, input)").evaluateAll((els, i) => { const hid = els.filter((e) => { const r = e.getBoundingClientRect(); return !(r.width > 0 && r.height > 0); }); return (hid[i] as HTMLInputElement | undefined)?.value ?? null; }, i);
        if (!rv.ok || now !== hv.was) throw new Error(`되돌리기 실패 — 이 판을 버림: 숨은 칸 ${f.label || f.tag} 처음 ${hv.was} · 지금 ${now}`);
      }
    }
    // 같은 메뉴의 다른 화면(왼쪽 목록)에만 있는 조건 칸
    const hereLabels = new Set(here.filter((f) => f.visible).map((f) => f.label));
    const sides = (await page.locator("aside.side a[href]").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))).filter((h) => h.startsWith("#/") && !h.split("?")[0].endsWith(`/${scr}`)); // 같은 화면(뒤 물음표 값만 다름)은 뺌
    let others = 0;
    for (const s of sides) {
      await page.goto("about:blank"); await page.goto(`/${s}`); await settle(page);
      const fs = (await condFields(page)).filter((f) => f.visible && (f.tag === "select" || f.tag === "input") && f.label && !hereLabels.has(f.label)); // 찾기 글 칸(input)도(총괄 msg_f553881130bd 나 13)
      console.log(`[ux]   옆 화면 ${s} 조건 칸 ${fs.length}`);
      for (const f of fs) {
        others++;
        console.log(`[ux]     칸 "${f.label}"`);
        const sel = page.locator(":is(.head .cond, main .cond) :is(select, input)").nth(f.idx); // 라벨 글이 아니라 조건 칸 차례로(aria-label 만 있는 칸도 — 앞 판은 <label> 로만 찾아 못 찾으면 '바꿀 값 없음'으로 잘못 적힘)
        const opts = f.tag === "select" ? await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value)).catch(() => [] as string[]) : [];
        const curV = await sel.inputValue().catch(() => "");
        const to = f.tag === "select" ? opts.find((v) => v !== curV) : `${curV}가상`;
        if (to === undefined) { rec({ kind: "U.E4a", screen: scr, field: `${s} 의 "${f.label}"`, measured: false, why: "바꿀 다른 값이 없음" }); continue; }
        const setErr = await (f.tag === "select" ? sel.selectOption(to).then(() => "") : sel.fill(to).then(() => sel.press("Enter")).then(() => "")).catch((e: Error) => e.message.split("\n")[0]);
        await settle(page);
        const gotV = await sel.inputValue().catch(() => null);
        if (setErr || gotV !== to) { rec({ kind: "U.E4a", screen: scr, field: `${s} 의 "${f.label}"`, measured: false, why: `바꾸기 실패(${setErr || `값 ${gotV}`}) — 못 잼(총괄 msg_e4f117a06902 나 9)` }); }
        if (!(setErr || gotV !== to)) {
        // 이 화면으로 돌아감: 왼쪽 목록에서 누름(주소를 직접 넣으면 앱이 기억을 다시 읽지 않을 수 있어 사람처럼)
        const links = page.locator("aside.side a[href]");
        const bi = (await links.evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))).findIndex((h) => h.split("?")[0].endsWith(`/${scr}`));
        if (bi >= 0) await links.nth(bi).click(); else await page.goto(url);
        await settle(page);
        const L1 = await listOf(page);
        const empty = L0.length === 0 && L1.length === 0;
        rec({ kind: "U.E4a", screen: scr, field: `${s} 의 "${f.label}"`, measured: !empty, ok: empty ? null : JSON.stringify(L1) === JSON.stringify(L0), value: { set: to, tag: f.tag, before: L0.length, after: L1.length, url: page.url() }, why: empty ? "잴 수 없음: 앞뒤 목록이 모두 비어 거르는지 볼 수 없음" : "" });
        } // 바꾸기에 실패했어도 값이 조금이라도 바뀌었을 수 있으니 아래 되돌림은 늘 함
        await page.goto("about:blank"); await page.goto(`/${s}`); await settle(page);
        const back = page.locator(":is(.head .cond, main .cond) :is(select, input)").nth(f.idx); // 되돌림(같은 화면을 다시 열어 같은 차례의 칸)
        const backErr = await (f.tag === "select" ? back.selectOption(curV).then(() => "") : back.fill(curV).then(() => back.press("Enter")).then(() => "")).catch((e: Error) => e.message.split("\n")[0]);
        await settle(page);
        const backV = await back.inputValue().catch(() => null);
        if (backErr || backV !== curV) throw new Error(`되돌리기 실패 — 이 판을 버림: ${s} 의 "${f.label}" 처음 ${curV} · 지금 ${backV} ${backErr}`);
      }
    }
    rec({ kind: "U.E4a.count", screen: scr, value: { hidden: hidden.length, otherScreenFields: others, sides: sides.length } });
    // ── E5a·b: 본문 단추를 하나씩 눌러 창 찾기(지우는·보내는 단추는 누르지 않음 — 가상 자료여도 뒤 측정이 바뀜)
    await page.goto("about:blank"); await page.goto(url); await settle(page);
    const SKIP = /삭제|지우기|없애기|보관|저장|보내기|승인|되돌리기|로그아웃|인쇄|내려받기|AI|분석 시작|진단 시작|올리기/;
    const btnAll = (await page.locator("main.main button:visible").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    // 생기부 올리기 = 파일을 고르는 창을 여는 단추(누르기만으로 올라가지 않음) — 시험 DB 가상 자료에서만 누름(총괄 msg_d5425add749f 4)
    const ALLOW = /^생기부 올리기$/;
    const btns = btnAll.filter((x) => x && (!SKIP.test(x) || ALLOW.test(x)));
    const notPressed = { skip: btnAll.filter((x) => x && SKIP.test(x) && !ALLOW.test(x)), noText: btnAll.filter((x) => !x).length, over40: [...new Set(btns)].slice(40) };
    const seenTitles = new Set<string>();
    for (const name of [...new Set(btns)].slice(0, 40)) {
      try { await page.goto("about:blank"); await page.goto(url); await settle(page); } catch (e) { rec({ kind: "U.E5.skip", screen: scr, opener: name, why: `잴 수 없음: 화면을 다시 불러오지 못함 — ${String((e as Error).message).split("\n")[0]}` }); continue; }
      // 글자로 다시 찾음(보이는 글자 innerText 를 빈칸 하나로 줄여 견줌 — hasText 는 textContent 라 '전체 2'(칩 안 따로 된 수)를 못 찾음)
      const all = page.locator("main.main button:visible");
      const bi = (await all.allInnerTexts()).findIndex((x) => x.replace(/\s+/g, " ").trim() === name);
      const b = all.nth(Math.max(bi, 0));
      if (bi < 0) { rec({ kind: "U.E5.skip", screen: scr, opener: name, why: "새로 불러온 화면에서 그 글의 단추를 못 찾음", value: { now: (await all.allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()) } }); continue; }
      console.log(`[ux]   단추 "${name}"`);
      await within(b.click(), 15_000, name).catch(() => {});
      await page.waitForTimeout(600);
      const d = page.locator("dialog[open]").last();
      if (!(await d.count())) continue;
      const title = (await d.locator("h1,h2,h3,.dh,.dt").first().innerText().catch(() => name)).trim().split("\n")[0].slice(0, 40);
      if (seenTitles.has(title)) { await page.keyboard.press("Escape"); continue; }
      seenTitles.add(title);
      // E5b 먼저(고치기 전): 창이 열린 채 알림
      const tb = await page.evaluate(`(async () => {
        const m = await import("/src/shared/ui/ui.ts");
        m.toast("점수표 시험 알림");
        await new Promise((r) => setTimeout(r, 400));
        const el = [...document.querySelectorAll("#toasts *")].find((x) => (x.textContent || "").includes("점수표 시험 알림"));
        if (!el) return { shown: false, hit: false, where: "" };
        const r = el.getBoundingClientRect();
        const vis = r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { shown: vis, hit: !!at && (el === at || el.contains(at) || at.contains(el)), where: el.closest("dialog") ? "창 안" : "창 밖" };
      })()`).then((x) => x as { shown: boolean; hit: boolean; where: string }).catch((e) => ({ shown: false, hit: false, where: `잴 수 없음: ${String(e).slice(0, 120)}` }));
      rec({ kind: "U.E5b", screen: scr, dialog: title, opener: name, measured: !String(tb.where).startsWith("잴 수 없음"), ok: tb.shown && tb.hit, value: tb });
      // E5a: 첫 글 칸에 글 → Esc → 묻는가
      // 고칠 칸 = 글 칸 · 글 상자 · 고르기 · 체크(총괄 msg_f553881130bd 나 14 — 글 칸만 보던 것을 넓힘)
      const ok = ":visible:not([readonly]):not([disabled])";
      const field = d.locator(`input[type=text]${ok}, input:not([type])${ok}, textarea${ok}`).first();
      const pick = d.locator(`select${ok}`).first(), box = d.locator(`input[type=checkbox]${ok}, input[type=radio]${ok}`).first();
      const kindOf = (await field.count()) ? "글" : (await pick.count()) ? "고르기" : (await box.count()) ? "체크" : "";
      if (!kindOf) { rec({ kind: "U.E5a", screen: scr, dialog: title, opener: name, measured: true, ok: null, why: "고칠 칸(글 · 고르기 · 체크)이 없는 창(대상 아님)" }); await page.keyboard.press("Escape"); continue; }
      let how = "";
      const onDlg = (x: { dismiss: () => Promise<void> }) => { how = "브라우저 확인"; void x.dismiss(); };
      page.once("dialog", onDlg);
      if (kindOf === "글") await field.fill("점수표 시험 글");
      else if (kindOf === "고르기") { const vs = await pick.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value)); const cv = await pick.inputValue(); const to = vs.find((v) => v !== cv); if (to !== undefined) await pick.selectOption(to); }
      else await box.click();
      const n0 = await page.locator("dialog[open]").count();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      const n1 = await page.locator("dialog[open]").count();
      const asked = how || (n1 > n0 ? "확인 창" : n1 === n0 && (await page.locator("dialog[open]").last().innerText().catch(() => "")).match(/닫을까요|버릴까요|저장하지 않|사라집니다/) ? "창 안 물음" : "");
      page.off("dialog", onDlg);
      rec({ kind: "U.E5a", screen: scr, dialog: title, opener: name, measured: true, ok: !!asked, value: { field: kindOf, asked: asked || null, open_before: n0, open_after: n1 } });
      for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
    }
    rec({ kind: "U.E5.count", screen: scr, value: { buttons: btns.length, dialogs: seenTitles.size, skippedPattern: String(SKIP), notPressed } });
  }
});
