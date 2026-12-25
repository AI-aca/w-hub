// 저장 걷기(영역마다 save_walk_<영역>.spec.ts)가 같이 쓰는 도구. 자료는 모두 지어낸 가상 자료.
//   한 저장 동작마다 세 가지를 본다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 것을 고침(늦은 쪽이 말없이 덮지 않음) ·
//   서버 오류(500)·끊김(요청 끊음)을 넣었을 때 거짓 '저장됨'이 없고 쓴 것이 남음.
import { execFileSync } from "node:child_process";
import { expect, type Browser, type Page, type Request } from "@playwright/test";
import { openAs } from "./daily_kit";
import { API } from "./urls";

export type Fail = "500" | "cut";

/** 이름이 actions 중 하나인 서버 동작에 오류를 넣는다. 돌려줌: 막은 동작 이름 목록 · off() = 그만 막기.
 *  hit 은 화면이 그 실패를 받은 뒤에(요청 끝남·끊김 이벤트) 센다 — 막는 순간 세면 화면이 아직 '보내는 중'(누름 막힘)인데 다음 단계로 넘어가
 *  CI 처럼 빠른 곳에서 다음 [저장] 누름이 먹히지 않았다(save_walk_diag 코멘트, CI 3/3) */
export async function failAction(page: Page, actions: string | string[], how: Fail = "500"): Promise<{ hit: string[]; off: () => void }> {
  const want = new Set(Array.isArray(actions) ? actions : [actions]), hit: string[] = [], mine = new Set<Request>();
  let on = true;
  await watchSaved(page);
  const ended = (q: Request) => { if (mine.delete(q)) hit.push(/"action":"(\w+)"/.exec(q.postData() ?? "")?.[1] ?? ""); };
  page.on("requestfailed", ended);
  page.on("requestfinished", ended);
  await page.route(API, async (r) => {
    const a = /"action":"(\w+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (!on || !want.has(a)) return r.fallback();
    mine.add(r.request());
    if (how === "cut") return r.abort("internetdisconnected");
    return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server" }) });
  });
  return { hit, off: () => { on = false; void page.evaluate(() => { (window as unknown as { zzSaved?: { stop: () => void } }).zzSaved?.stop(); }).catch(() => {}); page.off("requestfailed", ended); page.off("requestfinished", ended); } };
}

/** 서버는 받아서 저장했는데 답이 오다 끊김(화면은 '연결하지 못함'). 한 번만 — 그 뒤 같은 동작은 그대로 간다.
 *  다시 누르면 두 번 들어가지 않는지 보는 데 쓴다. 돌려줌: 끊은 횟수(답을 받은 뒤 세므로 0 보다 크면 서버는 이미 처리함) */
export async function lostReply(page: Page, action: string): Promise<{ n: number }> {
  const s = { n: 0 };
  await watchSaved(page);
  await page.route(API, async (r) => {
    const a = /"action":"(\w+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (a !== action || s.n) return r.fallback();
    await r.fetch(); // 서버까지 가서 끝남(저장됨)
    s.n++;
    await r.abort("internetdisconnected");
  });
  return s;
}

/** 이 동작을 화면이 보낸 횟수(지금부터) */
export function countSent(page: Page, action: string): { n: number } {
  const s = { n: 0 };
  page.on("request", (q) => { if (q.url() === API && (q.postData() ?? "").includes(`"action":"${action}"`)) s.n++; });
  return s;
}

/** 같은 사람(또는 다른 사람)의 두 번째 창 — 새 브라우저 문맥(따로 로그인) */
export async function secondWindow(browser: Browser, email: string, path: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 897 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const p = await ctx.newPage();
  await openAs(p, email, path);
  return p;
}

/** 이 동작의 응답을 기다리며 누른다 */
export async function sent(page: Page, action: string, click: () => Promise<void>): Promise<void> {
  await watchSaved(page);
  await Promise.all([page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes(`"action":"${action}"`)), click()]);
}

/** 마지막 알림 글 */
export const lastToast = (page: Page) => page.locator("#toasts .toast").last();

type Saw = { n: number; stop: () => void };
/** 지금부터 머리 저장 표시에 '저장됨'이 새로 뜨는 것을 센다(잠깐 떴다 사라져도 남음). 실패를 넣는 도구(failAction · lostReply · between)와 sent 가 누르기 전에 부른다.
 *  다시 부르면 0 부터 — 그 앞의 진짜 저장이 남긴 '저장됨'은 세지 않는다. 화면이 새로 열리면 없어지고, 그때는 noFalseSaved 가 부른 때부터 센다 */
export async function watchSaved(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { zzSaved?: Saw };
    w.zzSaved?.stop();
    const on = () => [...document.querySelectorAll(".hsave .savest")].some((e) => e.textContent?.trim() === "저장됨");
    let was = on();
    const saw: Saw = { n: 0, stop: () => { mo.disconnect(); w.zzSaved = undefined; } };
    const mo = new MutationObserver(() => { const now = on(); if (now && !was) saw.n++; was = now; });
    mo.observe(document, { childList: true, characterData: true, subtree: true });
    w.zzSaved = saw;
  });
}

/** 거짓 '저장됨'이 없는지: 성공 알림(ok)이 새로 뜨지 않았고, 머리 저장 표시에 '저장됨'이 한 번도 새로 뜨지 않았고(watchSaved), 마지막에도 '저장됨'이 아닌지.
 *  표시가 있는지 센 뒤에 글을 따로 읽지 않는다 — 그 사이 표시가 사라지면 '찾을 수 없음'으로 실패했다(568 CI). 한 번에 읽고, 표시가 없는 것은 통과.
 *  '저장 중…'이 끝나고 0.4초 동안 그대로일 때까지 기다린 뒤에 본다(늦게 뜨는 거짓 '저장됨'을 놓치지 않게). 앞 저장의 '저장됨'이 남아 있으면 5초까지 사라지기를 기다린다 */
export async function noFalseSaved(page: Page, okText: RegExp): Promise<void> {
  await expect(page.locator("#toasts .toast.ok").filter({ hasText: okText }), "실패했는데 성공 알림이 뜸").toHaveCount(0);
  if (!await page.evaluate(() => !!(window as unknown as { zzSaved?: Saw }).zzSaved)) await watchSaved(page);
  const r = await page.evaluate(async () => {
    const text = () => [...document.querySelectorAll(".hsave .savest")].map((e) => e.textContent?.trim() ?? "").join(" ");
    const saw = (window as unknown as { zzSaved?: Saw }).zzSaved, t0 = performance.now();
    let last = text(), since = t0;
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 25));
      const now = performance.now(), t = text();
      if (t !== last) { last = t; since = now; }
      if (saw?.n || now - t0 > 5_000 || (now - since >= 400 && !/저장됨|저장 중/.test(t))) {
        const flashed = saw?.n ?? 0;
        saw?.stop(); // 다음에 볼 때는 새로 센다
        return { flashed, last: t };
      }
    }
  });
  expect(r.flashed, "실패했는데 머리에 '저장됨'이 떴음(잠깐이라도)").toBe(0);
  expect(r.last, "실패했는데 머리 표시가 '저장됨'").not.toContain("저장됨");
}

/** 머리의 [저장 안 됨] 단추: 글자가 빨간 테두리 안에 들어감(안쪽 여백 0 이면 둥근 테두리가 첫·끝 글자를 가로질러 잘려 보였다) · 화면 오른쪽 밖으로 나가지 않음 */
export async function retryFits(page: Page): Promise<void> {
  const b = page.locator(".hsave button.savest.bad");
  await expect(b).toBeVisible();
  const m = await b.evaluate((el) => {
    const r = el.getBoundingClientRect(), t = document.createRange();
    t.selectNodeContents(el);
    const g = t.getBoundingClientRect();
    return { left: g.left - r.left, right: r.right - g.right, over: el.scrollWidth - el.clientWidth, edge: document.documentElement.clientWidth - r.right };
  });
  expect(m.left, "글자 왼쪽 여백").toBeGreaterThanOrEqual(6);
  expect(m.right, "글자 오른쪽 여백").toBeGreaterThanOrEqual(6);
  expect(m.over, "글자가 단추 밖으로 넘침").toBeLessThanOrEqual(0);
  expect(m.edge, "화면 오른쪽 밖").toBeGreaterThanOrEqual(0);
}

/** 화면이 새로 받은 뒤 이 저장이 서버에 닿기 직전에 다른 창이 고치는 틈(화면만으로는 못 막음): 그 저장이 나가면 other 를 한 번 먼저 부르고 보낸다 */
export async function between(page: Page, action: string, other: () => Promise<unknown>): Promise<void> {
  let once = false;
  await watchSaved(page);
  await page.route((u) => u.href.endsWith("/api"), async (r) => {
    if (!once && (r.request().postData() ?? "").includes(`"action":"${action}"`)) { once = true; await other(); }
    await r.fallback();
  });
}

/** 409 안내는 창 안 상자 하나: 알림(toast) · 창 안 빨간 줄 · 맨 위 실패 띠(실패 0.3초 뒤에 뜸 — net.ts)가 같은 일을 또 알리지 않음(총괄 12-24) */
export async function oneNotice(page: Page, box: string): Promise<void> {
  await expect(page.getByTestId(box)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);
  await expect(page.getByTestId(box), "안내 상자 하나").toHaveCount(1);
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "알림이 겹치지 않음").toHaveCount(0);
  await expect(page.locator("dialog[open] .dlg-err:visible, .net-band:visible"), "빨간 띠가 겹치지 않음").toHaveCount(0);
}

/** SHOTS_DIR 이 있을 때만: 사진에 나올 작업공간·센터 이름을 가명으로(시험 DB 만) · 1707×897(원장님 노트북 크롬의 보이는 넓이) 으로 찍기 */
export function shotNames(): void {
  if (!process.env.SHOTS_DIR) return;
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspaces set name = case when id = 'weiz' then '작업공간 A' else '작업공간 B' end; update org.centers set name = '센터 ' || id"], { stdio: "inherit" });
}
export async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.SHOTS_DIR) return;
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.waitForTimeout(500); // 창이 나타나는 움직임이 끝난 뒤(비쳐 보이는 사진이 되지 않게)
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
}
