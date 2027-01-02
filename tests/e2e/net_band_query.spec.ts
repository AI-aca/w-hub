// 저장이 안 된 띠(맨 위 한 줄)와 주소 바뀜(할 일 152번): 화면이 조건(?y=all …)이나 첫 학기 · 시험을 스스로 바꿔 적은 것은 사람이 옮긴 것이 아니므로 저장의 띠는 뜨고 남는다.
//   앞말 "앞서 보낸 저장입니다."는 보낸 화면을 떠난 뒤에 뜬 띠와, 뜬 뒤 주소가 바뀌고 남은 띠에 붙는다.
//   불러오기의 띠는 전처럼 거둔다(? 로 시험 · 탭을 바꾸는 화면에 앞 것의 실패가 남지 않게). 사람이 다른 메뉴로 옮기면 저장의 띠도 거둔다. 자료는 모두 지어낸 가상 자료.
import { expect as base, type Page, test } from "@playwright/test";
import { type Base, type Call, caller, day, OWNER, seedCourse, WS } from "./class_walk_kit";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), snap = shooter("net_band_query", false), WHY = "가상으로 거절함", FAIL = `서버가 처리하지 못했습니다: ${WHY}`, LATE = "앞서 보낸 저장입니다. ";
let call: Call, S: Base;
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); await resetDb(); call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 띠과정", term: [day(-30), day(30)], classes: ["가상가반"], subjects: [["가상기하", "수학"]] });
  await call("areaReadySet", { workspace_id: WS, area: "scores_mock", ready: true, from: false }); await call("mockCreate", { school_year: 2046, round: 1, title: "가상 띠시험" });
});
type Win = { turn: (q: string) => void; act?: () => void };
/** 화면의 알림을 그려지는 대로 지워 '화면이 알리지 않은 실패'(띠가 뜨는 때)를 만든다. then = 그 바로 뒤(0.1초 — 띠를 정하는 0.3초 안) 할 일: query ? 뒤만 바꿈 · body 지우는 대신 본문 글로 보였다가 뒤로 감 · toast 알림을 그대로 둔 채 뒤로 감 */
const hide = (p: Page, then: "" | "query" | "body" | "toast" = "") => p.addInitScript(([why, act]) => {
  const w = window as unknown as Win; let once = false;
  w.turn = (q) => { const oldURL = location.href; history.replaceState(history.state, "", location.hash.split("?")[0] + q); dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href })); }; // route.ts replaceHash 와 같은 꼴
  new MutationObserver(() => { for (const el of document.querySelectorAll("#toasts > .toast")) if (el.textContent?.includes(why)) {
    if (act !== "toast") el.remove(); if (once || !act) continue; once = true;
    const note = document.createElement("p"); if (act === "body") { note.textContent = why; document.querySelector("main")!.append(note); addEventListener("hashchange", () => setTimeout(() => note.remove()), { once: true }); }
    setTimeout(() => act === "query" ? w.turn("?y=all") : history.back(), 100);
  } }).observe(document, { childList: true, subtree: true });
}, [WHY, then] as const);
const turn = (p: Page, q: string) => p.evaluate((x) => (window as unknown as Win).turn(x), q), go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const band = (p: Page) => p.locator("#net .net-band"), words = (p: Page) => band(p).locator("span").first();
/** action 을 gate 가 열린 뒤 거절함(cut = 답이 끊김) */
const refuse = (p: Page, action: string, gate: Promise<void> | null = null, cut = false) => p.route(API, async (r) => { if ((r.request().postDataJSON() as { action?: string } | null)?.action !== action) return r.fallback(); await gate;
  return cut ? r.abort("internetdisconnected") : r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: WHY }) }); });
/** action 의 답을 free 까지 모두 붙잡음(저장이 막힌 뒤 화면이 같은 목록을 한 번 더 부르므로 하나만 붙잡으면 샌다) */
async function stall(p: Page, action: string): Promise<{ held: () => boolean; free: () => void }> {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as { action?: string } | null)?.action !== action) return r.fallback(); n++; await gate; return r.continue(); });
  return { held: () => n > 0, free: () => free() };
}
/** 메뉴 켜기·끄기에서 [이 메뉴 끄기](쓰던 글이 없는 저장이라 옮길 때 묻지 않음) */
async function press(p: Page): Promise<void> {
  await p.locator(".area-card").first().getByRole("button", { name: / 학생 이 메뉴 끄기$/ }).click();
  await p.getByRole("dialog", { name: "이 메뉴를 끌까요?" }).getByRole("button", { name: "이 메뉴 끄기", exact: true }).click();
}
const shots = async (p: Page, n: string) => { for (const w of [1280, 1707]) { await p.setViewportSize({ width: w, height: 897 }); await snap(p, `${n}_${w}`); } };

test("저장이 거절된 바로 뒤(0.3초 안) 주소의 ? 뒤만 바뀌어도 띠가 뜸", async ({ page: p }) => {
  await hide(p, "query"); await openAs(p, OWNER, `/#/${WS}/admin/areas`, 45_000); await refuse(p, "areaReadySet"); await press(p);
  await expect(p).toHaveURL(/areas\?y=all$/); await expect(words(p), "보낸 화면 그대로라 앞말 없음").toHaveText(FAIL); await shots(p, "1_띠");
});
test("이미 뜬 저장의 띠는 ? 뒤만 바뀌면 남고(앞서 보낸 것이라고 적음), 다른 메뉴로 옮기면 거둬짐", async ({ page: p }) => {
  await hide(p); await openAs(p, OWNER, `/#/${WS}/admin/areas`, 45_000); await refuse(p, "areaReadySet"); await press(p); await expect(words(p), "주소가 그대로면 글도 그대로").toHaveText(FAIL);
  await turn(p, "?y=all"); await expect(p).toHaveURL(/areas\?y=all$/); await p.waitForTimeout(800); await expect(words(p), "? 뒤만 바뀜").toHaveText(LATE + FAIL); await turn(p, "?y=2"); await expect(words(p), "한 번만 붙음").toHaveText(LATE + FAIL);
  await go(p, `#/${WS}/students`); await expect(p).toHaveURL(/#\/weiz\/students/); await expect(band(p), "옮김").toHaveCount(0);
});
test("저장됐는지 모르는 띠(답이 끊김)도 ? 뒤만 바뀌면 남고, 다른 메뉴로 옮기면 거둬짐", async ({ page: p }) => {
  await hide(p); await openAs(p, OWNER, `/#/${WS}/admin/areas`, 45_000); await refuse(p, "areaReadySet", null, true); await press(p); await expect(words(p)).toHaveText(/^저장됐는지 알 수 없습니다/);
  await turn(p, "?y=all"); await p.waitForTimeout(800); await expect(words(p)).toHaveText(/^앞서 보낸 저장입니다\. 저장됐는지 알 수 없습니다/); await expect(band(p).getByRole("button", { name: "다시 불러오기" })).toBeVisible(); await shots(p, "2_모름");
  await go(p, `#/${WS}/students`); await expect(p).toHaveURL(/#\/weiz\/students/); await expect(band(p), "옮김").toHaveCount(0);
});
// 저장을 보내고 옮긴 화면이 첫 자료를 받은 뒤 주소를 스스로 바꿔 적음: 학생 목록은 ? 뒤만, 모의고사 · 실전특강은 ? 앞(시험 · 학기 번호)까지
for (const [ko, menu, list, url] of [["학생 목록", "students", "studentList", /students\?./], ["모의고사", "mock", "mockList", /mock\/\d+/], ["실전특강", "class", "classMeta", /class\/\d+/]] as const)
  for (const late of [false, true]) test(`저장을 보내고 ${ko}(으)로 옮긴 뒤 거절됨, ${late ? "띠가 뜬 뒤에" : "바로 뒤(0.3초 안)에"} 그 화면이 주소를 바꿔 적음: 띠가 보임`, async ({ page: p }) => {
    await hide(p); await openAs(p, OWNER, `/#/${WS}/admin/areas`, 45_000); let free = () => {}; await refuse(p, "areaReadySet", new Promise<void>((ok) => { free = ok; })); await press(p);
    const h = await stall(p, list); await go(p, `#/${WS}/${menu}`); await expect.poll(h.held).toBe(true); free();
    if (late) await expect(words(p), "보낸 화면을 떠난 뒤에 뜸").toHaveText(LATE + FAIL); else await p.waitForTimeout(100);
    h.free(); await expect(p).toHaveURL(url); await p.waitForTimeout(800); await expect(words(p), "앞말은 한 번만").toHaveText(LATE + FAIL); if (late) await shots(p, `3_${ko.replace(" ", "")}`);
  });
test("저장을 보내고 다른 메뉴로 옮긴 뒤 답이 끊김: 모른다는 띠에도 앞말이 붙음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/admin/areas`, 45_000); let free = () => {}; await refuse(p, "areaReadySet", new Promise<void>((ok) => { free = ok; }), true); await press(p);
  await go(p, `#/${WS}/students`); await expect(p).toHaveURL(/students\?./); free(); await expect(words(p)).toHaveText(/^앞서 보낸 저장입니다\. 저장됐는지 알 수 없습니다/); await shots(p, "4_모름_옮긴뒤");
});
for (const [how, ko] of [["toast", "알림"], ["body", "본문 글"]] as const) test(`거절이 ${ko}(으)로 보인 바로 뒤(0.3초 안) 뒤로 가기: 본 것이므로 띠가 또 뜨지 않음`, async ({ page: p }) => {
  await hide(p, how); await openAs(p, OWNER, `/#/${WS}/students`, 45_000); await expect(p).toHaveURL(/students\?./); await go(p, `#/${WS}/admin/areas`); await refuse(p, "areaReadySet"); await press(p);
  await expect(p).toHaveURL(/#\/weiz\/students/); await p.waitForTimeout(1000); await expect(band(p)).toHaveCount(0);
});
test("불러오기의 띠는 ? 뒤만 바뀌어도 전처럼 거둬짐", async ({ page: p }) => {
  await hide(p); await openAs(p, OWNER, `/#/${WS}/admin/users`, 45_000); await expect(p.getByRole("row", { name: /owner@test.kr/ })).toBeVisible(); await refuse(p, "userList");
  for (const to of ["students", "admin/users"]) { await go(p, `#/${WS}/${to}`); await expect(p).toHaveURL(new RegExp(`/${to}`)); await p.waitForTimeout(600); }
  await expect(words(p)).toContainText(WHY); await turn(p, "?y=all"); await expect(p).toHaveURL(/users\?y=all$/); await expect(band(p)).toHaveCount(0);
});
