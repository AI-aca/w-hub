// 작업공간 B 일일보고를 선생님이 쓰는 식으로 끝까지(전수조사): 저장이 끝나기 전에 삭제 · 옮기기 · 바꾸기 · 뒤로 가기 · 같은 이름 둘 · 명부 학생 바꿔 고르기 · 빈칸과 줄바꿈이 낀 붙여넣기 · 두 사람 · 홈의 줄 수.
//   넣기 · 고치기 · 마감 · 역할 · 내보내기 · 그림의 보통 길은 daily_day · daily_range · daily_setup · daily_walk_b · daily_image 가 본다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { digits, apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API, WEB } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const WS = "yonsei", ED = "duw-ed@test.kr", S: J = {}, LOAD = { timeout: 30_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("daily_use_walk");
let call: (a: string, b?: J, tk?: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext();
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, WS);
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ED, "가상입력");
  await c("userSave", { email: ED, name: "가상입력", status: "approved", memberships: [{ workspace_id: WS, area: "daily", role: "editor", center_ids: null }, { workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
  await c("dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
  const ct = (await c("me")).workspaces.find((w: J) => w.id === WS)?.centers?.[0]?.id ?? (await c("centerList").catch(() => ({}))).centers?.[0]?.id;
  for (const [k, sch] of [["k1", "가상갑중"], ["k2", "가상을중"]]) S[k] = (await c("studentSave", { name: "가상한쌍둥", school_name: sch, ...(ct ? { center_id: ct } : {}), force: true })).id;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, tk) => apiCall(request, a, b, tk ?? S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const url = (d: string, s = "day") => `/#/${WS}/daily/${s}?d=${d}`;
const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const type = async (p: Page, n: number, f: string, v: string) => { await cell(p, n, f).fill(v); await cell(p, n, f).press("Tab"); };
const add = (p: Page) => p.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
const saved = (p: Page) => expect(p.locator(".hsave .savest, .head .savest").first()).toHaveText("저장됨", LOAD);
const rows = async (d: string): Promise<J[]> => (await call("dailyDay", { day: d })).rows;
const put = async (d: string, v: J) => (await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, ...v } })).row;
const yes = (p: Page, name: string, btn: string) => p.getByRole("dialog", { name }).getByRole("button", { name: btn, exact: true }).click();
/** 그 동작의 답을 ms 만큼 늦춤(서버는 받은 대로 바로 처리) · cut = 보내지 못함 */
async function slow(p: Page, action: string, ms: number | "cut") {
  const hit: J[] = [];
  const h = async (r: import("@playwright/test").Route) => {
    const b = r.request().postDataJSON?.() as J | null;
    if (b?.action !== action) return r.fallback();
    hit.push(b);
    if (ms === "cut") return r.abort("internetdisconnected");
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: res });
  };
  await p.route(`${API}**`, h);
  return { hit, off: () => p.unroute(`${API}**`, h) };
}
/** 화면에 뜬 알림 글을 모은다 */
const said = (p: Page) => p.evaluate(() => { const w = window as unknown as { __t?: string[] }; if (w.__t) return; w.__t = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const t = (n.textContent ?? "").trim(); if (t && t.length < 300 && (n as Element).closest?.("[role=alert],[role=status],.toast,.toasts,.band")) w.__t!.push(t); } }).observe(document.body, { childList: true, subtree: true }); });
const heard = (p: Page) => p.evaluate(() => (window as unknown as { __t?: string[] }).__t ?? []);

test("1 이어 치기(답 1.2초 늦음): 세 줄을 잇달아 → 새로 고침 · 주별 · 월별 · 홈에 같은 값 → 고치기 → 삭제", async ({ page }) => {
  const today = (await call("dailyDay")).today as string;
  await openAs(page, ED, url(today), 45_000);
  const s = await slow(page, "dailyEntrySave", 1200);
  for (const [i, [n, c, a]] of ([["가상일하나", "regular", "300,000"], ["가상일두리", "special", "200000"], ["가상일세찬", "separate", "0"]] as const).entries()) {
    await add(page); await cell(page, i + 1, "유형").selectOption(c); await type(page, i + 1, "학생", n); await type(page, i + 1, "학교", "가상중"); await type(page, i + 1, "수강료", a); await type(page, i + 1, "기록", `가상 기록 ${i}`);
  }
  await saved(page); await s.off();
  await expect.poll(async () => (await rows(today)).map((r) => [r.student_name, r.course, r.school_name, r.amount, r.memo]), LOAD)
    .toEqual([["가상일하나", "regular", "가상중", 300000, "가상 기록 0"], ["가상일두리", "special", "가상중", 200000, "가상 기록 1"], ["가상일세찬", "separate", "가상중", 0, "가상 기록 2"]]);
  await page.reload(); await expect(cell(page, 3, "기록")).toHaveValue("가상 기록 2", LOAD);
  await shot(page, "1_일별");
  for (const x of ["week", "month"]) { await page.goto(url(today, x)); await expect(page.getByRole("table", { name: x === "week" ? "주 끝 학생수" : "당월 학생수" }).locator("tbody tr").last()).toContainText("118", LOAD); await shot(page, `1_${x}`); }
  await page.goto(`/#/${WS}`); await expect(page.locator("main")).toContainText("오늘 일일보고", LOAD);
  await expect.soft(page.locator("main").locator("a,.kpi,.card").filter({ hasText: "오늘 일일보고" }).first()).toContainText("3", LOAD);
  await shot(page, "1_홈");
  await page.goto(url(today)); await type(page, 1, "수강료", "310000"); await saved(page);
  await page.getByRole("button", { name: "3번째 줄 삭제" }).click(); await yes(page, "줄 삭제", "삭제");
  await expect.poll(async () => (await rows(today)).map((r) => r.amount), LOAD).toEqual([310000, 200000]);
});

test("2 새 줄의 답이 오기 전에 그 줄을 삭제: 지웠다고 하면 정말 없어야", async ({ page }) => {
  const D = "2026-03-03";
  await openAs(page, ED, url(D), 45_000); await said(page);
  const s = await slow(page, "dailyEntrySave", 3500);
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await type(page, 1, "학생", "가상지울하나");
  await page.getByRole("button", { name: "1번째 줄 삭제" }).click(); await yes(page, "줄 삭제", "삭제");
  await page.waitForTimeout(7000); await s.off(); await shot(page, "2_지운뒤");
  console.log("2 알림", JSON.stringify(await heard(page)), "DB", (await rows(D)).map((r) => r.student_name));
  expect.soft((await rows(D)).map((r) => r.student_name), "서버에 남지 않음").toEqual([]);
  await expect.soft(cell(page, 1, "학생"), "화면에 다시 나타나지 않음").toHaveCount(0);
});

test("3 끊겨 보관 중인 새 줄 · 비용 줄을 삭제: 이어진 뒤에도 들어가지 않아야", async ({ page }) => {
  const D = "2026-03-04";
  await openAs(page, ED, url(D), 45_000);
  const a = await slow(page, "dailyEntrySave", "cut"), b = await slow(page, "dailyExpenseSave", "cut");
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await type(page, 1, "학생", "가상끊긴하나");
  await page.getByRole("button", { name: "+ 지출 줄" }).click(); await page.getByLabel("비용 1번째 줄 금액").fill("5000"); await page.getByLabel("비용 1번째 줄 금액").press("Tab");
  await expect(page.locator(".daily-lock.held")).toBeVisible(LOAD);
  await page.getByRole("button", { name: "1번째 줄 삭제", exact: true }).first().click(); await yes(page, "줄 삭제", "삭제");
  await page.getByRole("button", { name: "비용 1번째 줄 삭제" }).click(); await yes(page, "비용 줄 삭제", "삭제");
  await shot(page, "3_지운직후");
  await expect.soft(page.locator(".daily-lock.held"), "지운 줄을 보관 중이라 하지 않음").toHaveCount(0);
  await a.off(); await b.off(); await page.waitForTimeout(8000);
  const d = await call("dailyDay", { day: D });
  console.log("3 DB", d.rows.map((r: J) => r.student_name), d.expenses.map((r: J) => r.amount));
  expect.soft([d.rows.length, d.expenses.length], "이어진 뒤 서버에 없음").toEqual([0, 0]);
});

test("4 칸을 고친 바로 뒤(답 오기 전) 그 줄을 삭제: 내가 고친 것을 다른 분이 바꿨다고 하지 않아야", async ({ page }) => {
  const D = "2026-03-05"; await put(D, { student_name: "가상고칠하나" });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상고칠하나", LOAD); await said(page);
  const s = await slow(page, "dailyEntrySave", 3500);
  await type(page, 1, "기록", "가상 까닭"); await page.getByRole("button", { name: "1번째 줄 삭제" }).click(); await yes(page, "줄 삭제", "삭제");
  await page.waitForTimeout(7000); await s.off(); await shot(page, "4_뒤");
  const h = (await heard(page)).join(" | "); console.log("4 알림", h, "DB", (await rows(D)).length);
  expect.soft(h).not.toContain("다른 분"); expect.soft(await rows(D), "지워짐").toEqual([]);
});

test("5 가등록 줄을 고친 바로 뒤 등록으로 바꾸기: 고친 값이 등록 줄에 · 되돌리기", async ({ page }) => {
  const D = "2026-03-06"; await put(D, { type: "pre", student_name: "가상가등하나", amount: null, school_name: "가상갑중" });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상가등하나", LOAD); await said(page);
  const s = await slow(page, "dailyEntrySave", 3500);
  await type(page, 1, "학교", "가상을중"); await page.getByRole("button", { name: "가상가등하나 등록으로 바꾸기" }).click();
  await page.waitForTimeout(7000); await s.off(); await shot(page, "5_뒤");
  const h = (await heard(page)).join(" | "), r = await rows(D); console.log("5 알림", h, "DB", r.map((x) => [x.type, x.school_name]));
  expect.soft(h).not.toContain("다른 분"); expect.soft(r.map((x) => [x.type, x.school_name])).toEqual([["pre", "가상을중"], ["new", "가상을중"]]);
});

test("6 월별에서 날짜로 들어가 고치고 답 오기 전에 뒤로 가기: 월별 · 주별 · 홈에 새 값", async ({ page }) => {
  const D = "2026-03-10"; await put(D, { student_name: "가상달하나", amount: 111000 });
  await openAs(page, ED, url(D, "month"), 45_000);
  const list = page.getByTestId("daily-month-rows");
  await list.locator("tbody tr", { hasText: "가상달하나" }).getByRole("link").click(); await expect(cell(page, 1, "수강료")).toHaveValue("111,000", LOAD);
  const slowSend = async (r: import("@playwright/test").Route) => { const b = r.request().postDataJSON() as J; if (b?.action !== "dailyEntrySave") return r.fallback(); await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); };
  await page.route(`${API}**`, slowSend); // 이번에는 서버에 늦게 닿음(느린 인터넷)
  await type(page, 1, "수강료", "222000"); await page.goBack();
  await expect(list).toBeVisible(LOAD); await page.waitForTimeout(6000); await page.unroute(`${API}**`, slowSend); await shot(page, "6_월별_뒤로");
  expect((await rows(D))[0].amount).toBe(222000);
  await expect.soft(list.locator("tbody tr", { hasText: "가상달하나" }), "저장된 새 값").toContainText("222,000");
});

test("7 전에 적은 같은 이름 둘: 후보가 갈리고, 이름만 쳤을 때 남의 학교 · 학년 · 학급을 채우지 않아야", async ({ page }) => {
  await put("2026-03-11", { student_name: "가상두얼굴", school_name: "가상갑중", grade: 2, class_name: "가상A반" });
  await put("2026-03-12", { student_name: "가상두얼굴", school_name: "가상을중", grade: 3, class_name: "가상B반" });
  const D = "2026-03-13"; await openAs(page, ED, url(D), 45_000);
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await cell(page, 1, "학생").pressSequentially("가상두얼굴");
  const opts = () => page.locator("#daily-stu option").evaluateAll((l) => l.map((x) => [(x as HTMLOptionElement).value, x.textContent]));
  await expect.poll(async () => (await opts()).filter((x) => x[0]!.startsWith("가상두얼굴")).length, LOAD).toBe(2);
  const o = await opts(); console.log("7 후보", JSON.stringify(o));
  expect.soft(new Set(o.map((x) => x[0])).size, "후보마다 고르는 글이 다름").toBe(o.length);
  await cell(page, 1, "학생").press("Tab"); await saved(page);
  const r = (await rows(D))[0]; console.log("7 채운 값", r.school_name, r.grade, r.class_name); await shot(page, "7_같은이름");
  expect.soft([r.school_name, r.grade, r.class_name], "누구인지 모르면 비워 둠").toEqual(["", null, ""]);
  // 후보로 고르면 그 학생 것이, 다른 후보로 바꿔 고르면 새 학생 것이 들어감 · 손으로 쓴 글은 그대로
  const pick = async (sch: string) => { await cell(page, 1, "학생").fill(""); await cell(page, 1, "학생").pressSequentially("가상두얼굴"); let label = ""; await expect.poll(async () => (label = (await opts()).find((x) => x[0]!.startsWith("가상두얼굴") && x[0]!.includes(sch))?.[0] ?? ""), LOAD).not.toBe(""); await type(page, 1, "학생", label); };
  const now = async () => { const x = (await rows(D))[0]; return [x.student_name, x.school_name, x.grade, x.class_name]; };
  await pick("갑중"); await expect.poll(now, LOAD).toEqual(["가상두얼굴", "가상갑중", 2, "가상A반"]);
  await pick("을중"); await expect.poll(now, LOAD).toEqual(["가상두얼굴", "가상을중", 3, "가상B반"]);
  await saved(page); await type(page, 1, "학급", "손으로 쓴 반"); await pick("갑중"); await expect.poll(now, LOAD).toEqual(["가상두얼굴", "가상갑중", 2, "손으로 쓴 반"]); await saved(page);
  // 지우던 글자의 답이 후보를 고른 뒤에 와도(목록이 갈려도) 고른 글 전체가 이름으로 저장되지 않아야
  const late = (await opts()).find((x) => x[0]!.includes("을중"))![0]!; let came = false;
  const slow = async (r: import("@playwright/test").Route) => { const b = r.request().postDataJSON() as J; if (b?.action !== "dailyHelp" || b.q !== "가상두얼") return r.fallback(); await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ json: { ok: true, students: [], past: [], classes: [], amounts: [] } }); came = true; };
  await page.route(`${API}**`, slow); await cell(page, 1, "학생").fill("가상두얼"); await cell(page, 1, "학생").fill(late);
  await expect.poll(() => came, LOAD).toBe(true); await page.waitForTimeout(300); await cell(page, 1, "학생").press("Tab");
  await expect.poll(now, LOAD).toEqual(["가상두얼굴", "가상을중", 3, "손으로 쓴 반"]); await page.unroute(`${API}**`, slow);
});

test("8 명부 학생을 잘못 고른 뒤 다른 학생으로 바꿔 고름: 학교도 새 학생 것", async ({ page }) => {
  const D = "2026-03-16"; await openAs(page, ED, url(D), 45_000);
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await cell(page, 1, "학생").pressSequentially("가상한쌍둥");
  const opts = () => page.locator("#daily-stu option").evaluateAll((l) => l.map((x) => (x as HTMLOptionElement).value).filter((v) => v.includes("명부")));
  await expect.poll(async () => (await opts()).length, LOAD).toBe(2);
  const o = await opts(); console.log("8 후보", JSON.stringify(o)); expect(new Set(o).size).toBe(2);
  const a = o.find((x) => x.includes("갑중"))!, b = o.find((x) => x.includes("을중"))!;
  await type(page, 1, "학생", a); await expect.poll(async () => (await rows(D))[0]?.school_name, LOAD).toBe("가상갑중"); await saved(page);
  expect((await rows(D))[0].student_id).toBe(S.k1);
  await cell(page, 1, "학생").fill(""); await cell(page, 1, "학생").pressSequentially("가상한쌍둥"); await expect.poll(async () => (await opts()).length, LOAD).toBe(2);
  await type(page, 1, "학생", b); await expect.poll(async () => (await rows(D))[0]?.student_id, LOAD).toBe(S.k2); await saved(page);
  const r = (await rows(D))[0]; console.log("8 바꾼 뒤", r.student_name, r.school_name); await shot(page, "8_바꿔고름"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "8_바꿔고름_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  expect.soft(r.school_name, "이은 학생의 학교").toBe("가상을중");
});

test("9 붙여넣기: 빈 줄 · 빈 칸 · 셀 안 줄바꿈 · 넘치는 칸 · 고칠 곳 줄 번호", async ({ page }) => {
  const D = "2026-03-17"; await openAs(page, ED, url(D), 45_000);
  const dlg = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }), box = dlg.getByLabel("붙여 넣을 줄");
  const open = async (t: string) => { await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click(); await box.fill(t); await dlg.getByRole("button", { name: "넣기", exact: true }).click(); await page.waitForTimeout(1500); };
  await open("신규\t정규\t가상붙임하나\t\t\t\t300,000\t\r\n\r\n퇴원\t특강\t가상붙임두리\t가상중\t2학년\t\t\t그만둠\r\n");
  await expect.poll(async () => (await rows(D)).map((r) => [r.student_name, r.school_name, r.grade, r.amount]), LOAD).toEqual([["가상붙임하나", "", null, 300000], ["가상붙임두리", "가상중", 2, null]]);
  await open("신규\t정규\t가상붙임세찬\t가상중\t1\t가상반\t1000\t\"첫 줄\n둘째 줄\"\n신규\t별도\t가상붙임네모\t\t\t\t0\t");
  console.log("9 셀 안 줄바꿈", await dlg.locator(".daily-errs").allInnerTexts(), (await rows(D)).map((r) => [r.student_name, r.memo])); await shot(page, "9_줄바꿈"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "9_줄바꿈_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  expect.soft((await rows(D)).length, "셀 안 줄바꿈이 있어도 들어감").toBe(4);
  const shut = async () => { if (!(await dlg.count())) return; await dlg.getByRole("button", { name: "취소" }).click(); const q = page.getByRole("dialog", { name: "닫을까요?" }); await expect(q.or(page.locator("body:not(:has(dialog[open]))"))).toBeVisible(); if (await q.count()) await q.locator("button.pri, button.bad").last().click(); await expect(dlg).toHaveCount(0); };
  await shut();
  await open("신규\t정규\t가상붙임다섯\t\t\t\t1000\t\n\n\n신규\t정규\t\t가상중\t\t\t1000\t");
  const why = (await dlg.locator(".daily-errs").allInnerTexts()).join(" "); console.log("9 줄 번호", why);
  expect.soft(why, "붙여 넣은 표에서 센 줄 번호").toContain("4번째 줄"); await shut();
  const n = (await rows(D)).length;
  await open("신규\t정규\t가상붙임여섯\t\t\t\t1000\t기록\t이 칸은 자리가 없음");
  console.log("9 넘치는 칸", await dlg.locator(".daily-errs").allInnerTexts(), (await rows(D)).length - n); await shot(page, "9_넘치는칸");
  expect.soft((await dlg.locator(".daily-errs").allInnerTexts()).join(" "), "넣을 자리가 없는 글을 알림").toContain("이 칸은 자리가 없음"); expect.soft((await rows(D)).length).toBe(n);
});

test("10 두 사람: 내가 기록을 쓰는 사이 다른 분이 그 줄을 삭제 — 쓴 글을 말없이 버리지 않아야", async ({ page }) => {
  const D = "2026-03-18"; const r0 = await put(D, { student_name: "가상둘이하나" });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상둘이하나", LOAD); await said(page);
  await cell(page, 1, "기록").fill("가상으로 길게 쓴 상담 기록입니다"); await call("dailyEntryDelete", { id: r0.id, ver: r0.ver });
  await cell(page, 1, "기록").press("Tab"); await page.waitForTimeout(4000); await shot(page, "10_지워진뒤"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "10_지워진뒤_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  const h = (await heard(page)).join(" | "), seen = await page.evaluate(() => document.body.innerText.includes("가상으로 길게 쓴 상담 기록입니다") || [...document.querySelectorAll("input,textarea")].some((x) => (x as HTMLInputElement).value.includes("가상으로 길게"))) ;
  console.log("10 알림", h, "글이 보이나", seen); expect.soft(seen || h.includes("가상으로 길게"), "쓴 글을 다시 볼 수 있음").toBe(true);
});

test("11 날짜 칸을 글자판으로 침 · 새로 고침 · 뒤로 가기", async ({ page }) => {
  await openAs(page, ED, url("2026-03-19"), 45_000);
  const keys = await digits(page, "2026", "0311"), d = page.getByLabel("날짜", { exact: true }).first(); await d.click({ position: { x: 12, y: 10 } });
  await page.keyboard.type(keys, { delay: 120 }); await page.keyboard.press("Enter"); await page.waitForTimeout(2500); // 날짜 칸이 떠나거나 Enter 를 누를 때만 보내도 같게
  console.log("11 친 날짜", await d.inputValue(), page.url().split("#")[1]); await shot(page, "11_날짜");
  await expect.soft(d).toHaveValue("2026-03-11"); await expect.soft(cell(page, 1, "학생")).toHaveValue("가상두얼굴", LOAD);
  await page.reload(); await expect.soft(page.getByLabel("날짜", { exact: true }).first()).toHaveValue("2026-03-11", LOAD);
});

test("12 구분을 바꾼 바로 뒤 이어 고침(신규 → 진단 → 신규)과 저장 전에 날짜 옮기기: 친 값이 친 날에만", async ({ page }) => {
  const D = "2026-03-20", E = "2026-03-21"; await put(D, { student_name: "가상갈아하나", amount: 50000 }); await put(E, { student_name: "가상옆날하나", amount: 70000 });
  await openAs(page, ED, url(D), 45_000); const s = await slow(page, "dailyEntrySave", 1500);
  await cell(page, 1, "구분").selectOption("diag"); await cell(page, 1, "진단비").fill("0"); await cell(page, 1, "진단비").press("Tab");
  await cell(page, 1, "구분").selectOption("re"); await cell(page, 1, "유형").selectOption("special"); await type(page, 1, "수강료", "88000");
  await page.locator(".head").getByRole("button", { name: "다음 날" }).click(); await expect(cell(page, 1, "학생")).toHaveValue("가상옆날하나", LOAD);
  await type(page, 1, "기록", "옆날 기록"); await page.waitForTimeout(7000); await s.off();
  const [a] = await rows(D), [b] = await rows(E); console.log("12", a.type, a.course, a.amount, a.memo, "/", b.amount, b.memo);
  expect.soft([a.type, a.course, a.amount, a.memo]).toEqual(["re", "special", 88000, ""]); expect.soft([b.type, b.amount, b.memo]).toEqual(["new", 70000, "옆날 기록"]);
});

test("13 쓰는 사이 그 달이 마감됨: 까닭과 함께 쓴 글을 알림에 남김 · 풀면 다시 넣을 수 있음", async ({ page }) => {
  const D = "2026-02-10"; await call("dailyBaselineSave", { day: "2026-02-01", regular: 1, special: 1, separate: 1, memo: "" }).catch(() => null); await put(D, { student_name: "가상마감하나" });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상마감하나", LOAD);
  await cell(page, 1, "기록").fill("가상 마감 사이에 쓴 글"); await call("dailyMonthClose", { month: "2026-02" });
  await cell(page, 1, "기록").press("Tab"); const t = page.locator("#toasts .toast").filter({ hasText: "마감한 달" });
  await expect.soft(t).toContainText("가상 마감 사이에 쓴 글", LOAD); await shot(page, "13_마감"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "13_마감_1280"); await page.setViewportSize({ width: 1707, height: 897 }); expect((await rows(D))[0].memo).toBe("");
  await call("dailyMonthOpen", { month: "2026-02" });
});

test("14 답만 잃은 새 줄(서버에는 들어감)을 삭제 · 끊긴 사이 고친 저장된 줄을 삭제: 둘 다 없어지고 도로 들어가지 않음", async ({ page }) => {
  const D = "2026-03-24"; await put(D, { student_name: "가상저장된하나" });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상저장된하나", LOAD);
  let lose = true; await page.route(`${API}**`, async (r) => { if (!lose || (r.request().postDataJSON() as J)?.action !== "dailyEntrySave") return r.fallback(); await r.fetch(); await r.abort("connectionreset"); });
  await add(page); await cell(page, 2, "유형").selectOption("regular"); await type(page, 2, "학생", "가상답잃음"); await expect(page.locator(".daily-lock.held")).toBeVisible(LOAD);
  expect((await rows(D)).map((r) => r.student_name)).toEqual(["가상저장된하나", "가상답잃음"]);
  await page.getByRole("button", { name: "2번째 줄 삭제", exact: true }).last().click(); await yes(page, "줄 삭제", "삭제");
  await expect.poll(async () => (await rows(D)).map((r) => r.student_name), LOAD).toEqual(["가상저장된하나"]);
  await type(page, 1, "기록", "끊긴 사이"); await expect(page.locator(".daily-lock.held")).toBeVisible(LOAD);
  lose = false; await page.waitForTimeout(6500); await expect(page.locator(".daily-lock.held")).toHaveCount(0, LOAD);
  await page.getByRole("button", { name: "1번째 줄 삭제", exact: true }).first().click(); await yes(page, "줄 삭제", "삭제");
  await expect.poll(async () => (await rows(D)).length, LOAD).toBe(0); await page.waitForTimeout(6000);
  expect(await rows(D), "도로 들어가지 않음").toEqual([]); await expect(page.locator("tr[data-row]")).toHaveCount(0);
});

test("15 오늘(해가 막 바뀐 때 포함): 처음 열면 오늘 · 이번 주는 월~일 · 이 달 · 지난달로 해를 넘어감 · 새 줄은 오늘 날짜로", async ({ page }) => {
  const t = (await call("dailyDay")).today as string, w = await call("dailyWeek"), m = await call("dailyMonth");
  const add1 = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
  expect(new Intl.DateTimeFormat("sv", { timeZone: "Asia/Seoul" }).format(new Date())).toBe(t);
  expect([w.to, w.from <= t && t <= w.to, new Date(`${w.from}T00:00:00Z`).getUTCDay(), m.month]).toEqual([add1(w.from, 6), true, 1, `${t.slice(0, 8)}01`]);
  await openAs(page, ED, `/#/${WS}/daily`, 45_000); const d = page.getByLabel("날짜", { exact: true }).first(); await expect(d).toHaveValue(t);
  const before = (await rows(t)).length; await add(page); const k = before + 1; await cell(page, k, "유형").selectOption("regular"); await type(page, k, "학생", "가상오늘하나"); await saved(page);
  await expect.poll(async () => (await rows(t)).at(-1)?.student_name, LOAD).toBe("가상오늘하나");
  await page.locator(".side").getByRole("link", { name: "주별 보고" }).click(); await expect(page.getByTestId("daily-period")).toContainText(`${w.from.slice(5)}`, LOAD); await expect(page.getByTestId("daily-period")).toContainText(w.to.slice(5)); await shot(page, "15_주별");
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click(); await expect(page.getByTestId("daily-period")).toContainText(`${t.slice(0, 4)}년 ${Number(t.slice(5, 7))}월`, LOAD); await shot(page, "15_월별");
  await expect(page.locator(".head, .condbar, main").getByRole("button", { name: "다음 달" }).first()).toBeDisabled();
  await page.getByRole("button", { name: "지난달" }).click(); const last = add1(`${t.slice(0, 8)}01`, -1);
  await expect(page.getByTestId("daily-period")).toContainText(`${last.slice(0, 4)}년 ${Number(last.slice(5, 7))}월`, LOAD); await shot(page, "15_지난달");
  await page.goto(`/#/${WS}`); await expect(page.locator("main")).toContainText(`${Number(t.slice(5, 7))}월 마감 전`, LOAD); await shot(page, "15_홈");
});

test("17 [오지 않음] 뒤 그 가등록 줄의 기록을 고치고 [되돌리기]: 내가 고친 것을 다른 분이 바꿨다고 막지 않아야 · 고친 기록도 남아야", async ({ page }) => {
  const D = "2026-03-07"; await put(D, { type: "pre", student_name: "가상가등둘", amount: null });
  await openAs(page, ED, url(D), 45_000); await expect(cell(page, 1, "학생")).toHaveValue("가상가등둘", LOAD); await said(page);
  await page.getByRole("button", { name: "가상가등둘 오지 않음" }).click(); await yes(page, "오지 않음", "오지 않음");
  const undo = page.locator(".daily-undo").getByRole("button", { name: "되돌리기" }); await expect(undo).toBeVisible(LOAD); await shot(page, "17_오지않음_뒤");
  await expect(cell(page, 1, "기록")).toBeEnabled(LOAD); await type(page, 1, "기록", "가상 전화함"); await saved(page); await undo.click();
  await expect(page.getByRole("button", { name: "가상가등둘 오지 않음" })).toBeVisible(LOAD);
  expect((await heard(page)).join(" | ")).not.toContain("다른 분"); expect((await rows(D)).map((x) => [x.type, x.memo])).toEqual([["pre", "가상 전화함"]]);
});

test("18 붙여넣기 답만 잃음(서버에는 들어감) → 글을 고쳐 다시 [넣기]: 말없이 두 번 들어가지 않아야", async ({ page }) => {
  const D = "2026-03-08"; await openAs(page, ED, url(D), 45_000);
  let lost = 0; const h = async (r: import("@playwright/test").Route) => { if ((r.request().postDataJSON?.() as J | null)?.action !== "dailyEntryPaste" || lost) return r.fallback(); lost++; await r.fetch(); await r.abort("internetdisconnected"); };
  await page.route(`${API}**`, h); await page.getByRole("button", { name: /붙여넣기/ }).first().click(); const d = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }), go = d.getByRole("button", { name: "넣기", exact: true });
  const line = (n: string, w: string) => ["신규", "정규", n, "", "2", "", w, ""].join("\t"), box = d.getByRole("textbox", { name: "붙여 넣을 줄" });
  await box.fill([line("가상붙임하나", "300000"), line("가상붙임둘", "310000")].join("\n")); await go.click(); await expect.poll(() => lost).toBe(1); await expect(go).toBeEnabled(LOAD);
  await box.fill([line("가상붙임하나", "300000"), line("가상붙임둘", "320000")].join("\n")); await go.click(); await page.waitForTimeout(3000); await shot(page, "18_다시_넣기");
  const r = (await rows(D)).map((x) => [x.student_name, x.amount]); console.log("18 DB", r); expect(r, "묻기 전에는 앞서 들어간 두 줄뿐").toEqual([["가상붙임하나", 300000], ["가상붙임둘", 310000]]);
  await expect(page.getByRole("dialog", { name: "앞서 보낸 줄" })).toBeVisible();
});

test("16 켜 둔 채 자정을 넘김: 화면이 오늘을 어제로 알지 않음 · 어제 장부에 이어 치기 전에 알림 · [오늘로 가기]", async ({ page }) => {
  const t = (await call("dailyDay")).today as string, y = new Date(Date.parse(`${t}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
  // 어제 저녁에 연 화면: PC 시계도, 서버가 준 오늘도 어제
  await page.clock.install({ time: new Date(`${y}T23:58:00+09:00`) });
  const old = async (r: import("@playwright/test").Route) => {
    if ((r.request().postDataJSON?.() as J | null)?.action !== "dailyDay") return r.fallback();
    const res = await r.fetch(), j = await res.json(); await r.fulfill({ response: res, json: { ...j, today: y } });
  };
  await page.route(`${API}**`, old);
  await openAs(page, ED, `/#/${WS}/daily`, 45_000); const d = page.getByLabel("날짜", { exact: true }).first(), cond = page.locator(".daily-date"), note = page.getByTestId("daily-rolled");
  await expect(d).toHaveValue(y); await expect(cond.getByRole("button", { name: "오늘", exact: true })).toBeDisabled(); await expect(note).toHaveCount(0);
  await page.clock.fastForward("05:00"); // 자정을 넘김(손대지 않음)
  await expect(note).toBeVisible(LOAD); await expect(note).toContainText("날짜가 바뀌었습니다"); await shot(page, "16_자정넘김");
  await expect(cond.getByRole("button", { name: "오늘", exact: true })).toBeEnabled(); await expect(cond.getByRole("button", { name: "다음 날" })).toBeEnabled(); await expect(d).toHaveAttribute("max", t);
  await page.unroute(`${API}**`, old);
  await note.getByRole("button", { name: "오늘로 가기" }).click(); await expect(d).toHaveValue(t); await expect(note).toHaveCount(0);
  const n = (await rows(y)).length; await add(page); const k = (await rows(t)).length + 1; await cell(page, k, "유형").selectOption("regular"); await type(page, k, "학생", "가상자정뒤"); await saved(page);
  await expect.poll(async () => (await rows(t)).at(-1)?.student_name, LOAD).toBe("가상자정뒤"); expect((await rows(y)).length, "어제 장부는 그대로").toBe(n);
  // 일부러 어제를 고치러 온 화면에는 알리지 않음
  await cond.getByRole("button", { name: "전날" }).click(); await expect(d).toHaveValue(y); await expect(page.getByTestId("daily-rows-card")).toBeVisible(LOAD); await expect(note).toHaveCount(0);
});
