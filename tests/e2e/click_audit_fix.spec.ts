// 누름 점검(click_audit)이 찾은 흠을 하나씩 다시 일으켜 보는 시험(항목 117, 가지 fix/click-audit-117).
// 자료는 누름 점검과 같은 가상 자료(click_audit_seed.ts): 빈 자료(학생 0명, 모든 영역 켬) → 보통 자료.
// 늦은 응답은 route 로 만든다: 앞 요청은 서버 응답을 받은 뒤 몇 초 늦게 돌려주고(r.fetch → 늦춤 → fulfill), 나중 요청은 바로 — 앞 응답이 뒤에 닿는다.
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { API } from "./urls";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
const ADMIN = ROLES[0];
const S: J = {};

/** 누름 점검과 같은 늦춤: 지금부터 until() 이 참인 동안 나간 요청은 모두(무엇이든) ms 늦게 돌려준다 — 앞 누름이 부른 것 전부가 뒤에 닿는다 */
async function lateWindow(page: Page, ms: number): Promise<{ close: () => void; log: string[] }> {
  let open = true;
  const log: string[] = [];
  await page.route((u) => u.href === API, async (r: Route) => {
    let b: J = {};
    try { b = JSON.parse(r.request().postData() ?? "{}"); } catch { /* 본문 없음 */ }
    if (!open) { log.push(`바로 ${b.action}`); return r.fallback(); }
    log.push(`늦춤 ${b.action}`);
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fulfill({ response: res }).catch(() => {});
  });
  return { close: () => { open = false; }, log };
}
/** 서버 응답 기록(4xx·5xx) */
function badLog(page: Page): string[] {
  const bad: string[] = [];
  page.on("response", async (r) => {
    if (r.url() !== API || r.status() < 400) return;
    let a = "";
    try { a = JSON.parse(r.request().postData() ?? "{}").action; } catch { /* 없음 */ }
    bad.push(`${a} ${r.status()}`);
  });
  return bad;
}

test("2. 빈 자료(과목 없음): 내신 성적 다섯 화면이 서버에 '과목 없음' 요청(400)을 보내지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  resetDb();
  const { me } = await seedBase(page.request);
  S.wss = (me.workspaces as J[]).map((w) => w.id as string);
  await prepare(page);
  const bad = badLog(page), err: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") err.push(m.text()); });
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  for (const ws of S.wss as string[]) for (const scr of ["school", "student", "stats", "honor", "input"]) {
    await page.goto(`/#/${ws}/naesin/${scr}`);
    await expect(page.locator("main")).toContainText("과목이 없습니다");
  }
  await page.waitForTimeout(500);
  expect(bad, "서버 오류 응답").toEqual([]);
  expect(err.filter((t) => /400|Bad Request/.test(t)), "콘솔 오류").toEqual([]);
});

test("준비: 보통 자료", async ({ request }) => {
  test.setTimeout(300_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  await seedNormal(request, owner, me);
  S.wss = (me.workspaces as J[]).map((w) => w.id as string);
  const adm = (await call(request, owner, "admList", {}, S.wss[0])).rows as J[];
  S.stu = adm.map((r) => ({ id: r.student_id as string, name: r.name as string }));
});

test("4. 입시 생기부 한 명: 옆 건 명단을 빠르게 두 번 — 앞 학생 응답이 늦게 와도 끝 화면 = 나중 학생", async ({ page }) => {
  test.setTimeout(120_000);
  const [x, a, b] = S.stu as { id: string; name: string }[];
  expect(b, "입시 학생 3명").toBeTruthy();
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  await page.goto(`/#/${S.wss[0]}/record/${x.id}`);
  await expect(page.locator("main h1")).toContainText(x.name);
  const w = await lateWindow(page, 3000);
  await page.locator(`aside a[href*="${a.id}"]`).first().click();
  await page.waitForTimeout(300);
  w.close();
  await page.locator(`aside a[href*="${b.id}"]`).first().click();
  await page.waitForTimeout(4500);
  console.log("[4] 요청", JSON.stringify(w.log));
  expect(w.log.filter((x) => x.startsWith("늦춤")).length, "앞 누름의 요청이 늦춰짐").toBeGreaterThan(0);
  expect(page.url()).toContain(b.id);
  await expect(page.locator("main h1")).toContainText(b.name);
  await expect(page.locator("main .loading")).toHaveCount(0);
});

test("4-2. 입시 생기부 한 명: 누름 점검 도구와 같은 차례(B 먼저 열기 → 처음 화면 → A → 0.3초 뒤 B) — A 늦음·A 실패·B 늦음 모두 끝 화면 = B 만 연 화면(불러오는 중 안 남음)", async ({ page }) => {
  test.setTimeout(180_000);
  const [x] = S.stu as { id: string; name: string }[];
  const ws = S.wss[0];
  // 앞 누름(A) 동안: 보내기 전 3초 늦춤(도구와 같음) 또는 실패(연결 끊김). 뒤 누름(B) 동안: 보내기 전 3초 늦춤
  let mode: "" | "late" | "fail" = "";
  await page.route((u) => u.href === API, async (r: Route) => {
    const m = mode;
    if (m === "fail") return r.abort("connectionreset");
    if (m === "late") await new Promise((ok) => setTimeout(ok, 3000));
    try { await r.continue(); } catch { /* 닫힘 */ }
  });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  const from = `#/${ws}/record/${x.id}`;
  await page.goto(`/${from}`);
  await expect(page.locator("main h1")).toContainText(x.name);
  const quiet = async () => { await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 20_000 }); await page.waitForTimeout(800); };
  await quiet();
  const hrefs = await page.locator("aside a[href^='#/']").evaluateAll((els) => els.map((e) => ({ h: e.getAttribute("href") ?? "", on: e.classList.contains("on") || e.getAttribute("aria-current") === "page" })));
  const i = hrefs.findIndex((r) => r.on), rest = hrefs.slice(i + 1).filter((r) => r.h.includes("/record/"));
  expect(rest.length, "옆 건 둘").toBeGreaterThanOrEqual(2);
  const [a, b] = [rest[0].h, rest[1].h];
  const main = () => page.evaluate(() => document.querySelector("main")?.innerText ?? "");
  const go = (h: string) => page.evaluate((x) => { location.hash = x; }, h);
  await go(b); await quiet();
  const want = await main();
  for (const [first, second] of [["late", ""], ["fail", ""], ["", "late"]] as const) {
    await go(from); await quiet();
    mode = first;
    await page.locator(`aside a[href="${a}"]`).first().click();
    await page.waitForTimeout(300);
    mode = second;
    await page.locator(`aside a[href="${b}"]`).first().click();
    if (second) { await page.waitForTimeout(300); mode = ""; }
    await page.waitForTimeout(3500 + 4000);
    const got = await main();
    expect.soft(page.url(), `A ${first || "보통"} · B ${second || "보통"}: 주소`).toContain(b);
    expect.soft(/불러오는 중/.test(got), `A ${first || "보통"} · B ${second || "보통"}: 불러오는 중이 남지 않음`).toBe(false);
    expect.soft(got, `A ${first || "보통"} · B ${second || "보통"}: 끝 화면 = B 만 연 화면`).toBe(want);
    mode = "";
  }
});

test("같은 꼴 3. 입시 생기부 한 명: 숨긴 것 보기를 연 채 다른 학생으로 — 늦게 온 앞 학생의 숨긴 목록이 지금 학생 칸을 덮지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  const [x, a] = S.stu as { id: string; name: string }[];
  const ws = S.wss[0];
  for (const [p, n] of [[x, "X"], [a, "A"]] as const) sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, status, uploaded_by)
    values ('${p.id}', 'A', 'test/hidden-${n}.pdf', '가상숨김${n}.pdf', 'archived', 'owner@test.kr')`);
  try {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, ADMIN.email, ADMIN.name);
    await page.goto(`/#/${ws}/record/${x.id}`);
    const open = page.getByRole("button", { name: /^숨긴 것 보기/ });
    await expect(open).toBeVisible({ timeout: 20_000 });
    const w = await lateWindow(page, 3000);
    await open.click();
    await page.waitForTimeout(200);
    w.close();
    await page.evaluate((h) => { location.hash = h; }, `#/${ws}/record/${a.id}`);
    await expect(page.locator("main h1")).toContainText(a.name, { timeout: 20_000 });
    await open.click();
    await expect(page.locator("main")).toContainText("가상숨김A.pdf");
    await page.waitForTimeout(4000);
    console.log("[같은 꼴 3] 요청", JSON.stringify(w.log));
    await expect(page.locator("main"), "지금 학생(A)의 숨긴 파일").toContainText("가상숨김A.pdf");
    await expect(page.locator("main"), "앞 학생(X)의 숨긴 파일이 덮지 않음").not.toContainText("가상숨김X.pdf");
  } finally {
    sql(`delete from admission.record_files where storage_path in ('test/hidden-X.pdf', 'test/hidden-A.pdf')`);
  }
});

test("3. 기출 시험 목록: 조건 줄 학년도를 빠르게 두 번 — 늦은 앞 응답이 주소·화면을 되돌리지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  await page.goto(`/#/${S.wss[0]}/naesin/qlist`);
  const yearSel = page.getByLabel("학년도", { exact: true });
  await expect(yearSel).toBeVisible();
  const opts = await yearSel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const cur = await yearSel.inputValue();
  const [y1, y2] = opts.filter((v) => v !== cur);
  const before = new URL(page.url()).hash;
  const w = await lateWindow(page, 3000);
  await yearSel.selectOption(y1);
  await page.waitForTimeout(300);
  w.close();
  await yearSel.selectOption(y2);
  await page.waitForTimeout(4500);
  const after = new URL(page.url()).hash;
  console.log("[3] 요청", JSON.stringify(w.log), "앞", before, "뒤", after);
  expect(w.log.filter((x) => x.startsWith("늦춤")).length, "앞 고름의 요청이 늦춰짐").toBeGreaterThan(0);
  const q = (h: string) => new URLSearchParams(h.split("?")[1] ?? "");
  expect(q(after).get("y")).toBe(y2);
  expect(q(after).get("sc"), `학교 값은 그대로(앞 ${before} · 뒤 ${after})`).toBe(q(before).get("sc"));
  await expect(yearSel).toHaveValue(y2);
  await expect(page.locator("main .loading"), "끝내 불러오는 중에 머물지 않음").toHaveCount(0, { timeout: 10_000 });
  const got = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  // 같은 주소를 새로 열었을 때와 같은 화면
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(yearSel).toHaveValue(y2, { timeout: 20_000 }); // 새로 고침 뒤 첫 화면(이 PC 는 10초쯤 멈출 때가 있음)
  await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(500);
  expect((await page.locator("main").innerText()).replace(/\s+/g, " ")).toBe(got);
});

test("1. 모의고사 성적 추이: 새로 연 뒤 탭 [반]·[센터]는 서버를 다시 부르지 않고 바로 바뀐다(늦춤·실패가 걸릴 요청이 없음)", async ({ page, request }) => {
  test.setTimeout(120_000);
  const id = ((await call(request, await token(request, ADMIN.email, ADMIN.name), "mockList", {}, S.wss[0])).rows as J[])[0].id;
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  await page.goto(`/#/${S.wss[0]}/mock/${id}/trend`);
  await page.reload();
  await expect(page.locator(".mtrend table").first()).toBeVisible();
  const w = await lateWindow(page, 3000);
  for (const [i, name] of [[1, "반 평균 추이"], [2, "센터 평균 추이"]] as [number, string][]) {
    await page.locator("main [role=tab]").nth(i).click();
    await expect(page.getByRole("table", { name }).or(page.locator(".mtrend .empty")).first()).toBeVisible({ timeout: 1000 });
  }
  w.close();
  // 탭을 누른 동안 나간 요청은 10초마다 도는 배경 확인(mockList·mockRev)뿐 — 누른 것이 부른 요청이 아님
  console.log("[1] 요청", JSON.stringify(w.log));
  expect(w.log.filter((x) => !/^늦춤 (mockList|mockRev)$/.test(x))).toEqual([]);
});

/** 실전특강: 관리 계정으로 지금 학기 화면 열기 */
async function classOpen(page: Page, screen: string): Promise<string> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  const term = ((await call(page.request, await token(page.request, ADMIN.email, ADMIN.name), "classMeta", {}, S.wss[0])).terms as J[]).find((t) => t.name === "가상 학기").id;
  await page.goto(`/#/${S.wss[0]}/class/${term}/${screen}`);
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page.locator("main .loading")).toHaveCount(0);
  return String(term);
}
const mainText = async (page: Page) => (await page.locator("main").innerText()).replace(/\s+/g, " ");

test("6. 실전특강 주간 기록: 옆 건 명단(다음 두 줄)을 빠르게 두 번 — 끝 주소·화면 = 나중 것", async ({ page }) => {
  test.setTimeout(120_000);
  await classOpen(page, "week");
  const from = new URL(page.url()).hash;
  // 왼쪽 줄은 이름으로 누른다: 화면을 옮기면 같은 줄의 주소가 바뀐다(평가 대시보드 = 입력 화면에서는 …/dash, 입력 현황에서는 …/dash/<반>) —
  // 누름 점검은 앞 화면의 주소로 둘째 줄을 찾다가 못 찾아 둘째 누름이 빠졌다(그래서 끝 화면 = 입력 현황, 도구 헛짚음)
  const items = await page.locator("aside a[href^='#/']").evaluateAll((els) => els.map((e) => ({ h: e.getAttribute("href") ?? "", t: (e.textContent ?? "").trim(), on: e.classList.contains("on") || e.getAttribute("aria-current") === "page" })));
  const i = items.findIndex((x) => x.on);
  const [ia, ib] = items.filter((x, j) => j > i && !x.on);
  const ha = ia.h, hb = ib.h;
  console.log("[6] 앞", from, "누름", ia.t, ha, ib.t, hb);
  // 기대 = 나중 것만 연 화면
  await page.goto("/" + hb); await expect(page.locator("main .loading")).toHaveCount(0); await page.waitForTimeout(1500);
  const want = { hash: new URL(page.url()).hash, h1: await page.locator("main h1").innerText() };
  await page.goto("/" + from); await expect(page.locator("main .loading")).toHaveCount(0);
  const w = await lateWindow(page, 3000);
  await page.locator("aside a").filter({ hasText: ia.t }).first().click(); // 주소는 보기마다 바뀌므로 이름으로
  await page.waitForTimeout(300);
  w.close();
  await page.locator("aside a").filter({ hasText: ib.t }).first().click();
  await page.waitForTimeout(4500);
  console.log("[6] 요청", JSON.stringify(w.log), "끝", new URL(page.url()).hash);
  const scr = (h: string) => h.split("?")[0].split("/").slice(0, 5).join("/"); // 화면까지(반 번호는 왼쪽 줄이 기억한 반이라 다를 수 있음)
  expect(scr(new URL(page.url()).hash)).toBe(scr(want.hash));
  await expect(page.locator("main h1")).toHaveText(want.h1);
  await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 10_000 });
});

test("7. 실전특강 주간 기록: 조건 줄 주를 빠르게 두 번 — 끝 화면 = 나중 주", async ({ page }) => {
  test.setTimeout(120_000);
  // 주간 기록의 주 = 수학 주차 이름(보통 자료 회차 이름 1주~5주와 같은 이름 — 그 회차가 주에 붙음)
  const tk = await token(page.request, ADMIN.email, ADMIN.name);
  const term = ((await call(page.request, tk, "classMeta", {}, S.wss[0])).terms as J[]).find((t) => t.name === "가상 학기").id;
  for (let w = 1; w <= 5; w++) await call(page.request, tk, "weekSave", { term_id: term, category: "수학", label: `${w}주` }, S.wss[0]);
  await classOpen(page, "week");
  const sel = page.locator(".head .cond").getByLabel("주", { exact: true });
  const opts = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const cur = await sel.inputValue();
  const [r1, r2] = opts.filter((v) => v !== cur);
  const w = await lateWindow(page, 3000);
  await sel.selectOption(r1);
  await page.waitForTimeout(300);
  w.close();
  await sel.selectOption(r2);
  await page.waitForTimeout(4500);
  await expect(page.locator("main .loading"), "끝내 불러오는 중에 머물지 않음").toHaveCount(0, { timeout: 10_000 });
  const got = { hash: new URL(page.url()).hash, txt: await mainText(page), sel: await sel.inputValue() };
  console.log("[7] 요청", JSON.stringify(w.log), "끝", got.hash);
  expect(got.hash.split("?")[0].split("/").at(-1), "주소의 주").toBe(r2);
  expect(got.sel).toBe(r2);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(sel).toHaveValue(r2, { timeout: 20_000 });
  await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(await mainText(page), "새로 연 같은 주소와 같은 화면").toBe(got.txt);
});

test("5. 실전특강 평가 › 관리 대상: 조건 줄 리포트 기간을 빠르게 두 번 — 끝 화면 = 나중 차수", async ({ page }) => {
  test.setTimeout(120_000);
  // 리포트 단추(차수)는 학기 모의고사 3회마다 하나 — 보통 자료(모의 3회)에 6회를 더해 단추 3개(1·2·3차)
  const tk = await token(page.request, ADMIN.email, ADMIN.name), c = (action: string, b: J = {}) => call(page.request, tk, action, b, S.wss[0]);
  const m = await c("classMeta"), term = (m.terms as J[]).find((t) => t.name === "가상 학기");
  const sub = (x: string) => (m.subjects as J[]).find((v) => v.name === x).id, stf = (x: string) => (m.staff as J[]).find((v) => v.name === x).id;
  const cells = ((m.classes as J[]).filter((k) => k.course_id === term.course_id)).map((k, i) => ({ class_id: k.id, subject_id: sub(["대수", "기하"][i]), staff_id: stf("가상수학") }));
  const ymd = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const sat = (n: number) => { const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() + 1) % 7) + n * 7); return t; };
  for (let w = 2; w <= 7; w++) {
    await c("sessionSave", { term_id: term.id, on_date: ymd(sat(w)), start_t: "18:30", end_t: "21:30", week_label: `가상${w + 4}주`, mock: true, cells });
    // 리포트 기간은 학기에 이은 모의고사 3회마다(실전특강 시험 = 모의고사, 총괄 결정 12-19) — 같은 날 가상 모의고사도 잇는다(점수 없음)
    await seedTermMock(c, { term_id: term.id, school_year: 2094, round: w, date: ymd(sat(w)), mathMax: 100, sciMax: 120, rows: [] });
  }
  await classOpen(page, "care");
  const sel = page.locator(".head .cond").getByLabel("리포트 기간", { exact: true });
  await expect(sel.locator("option")).toHaveCount(3, { timeout: 20_000 });
  const opts = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const cur = await sel.inputValue();
  const [v1, v2] = opts.filter((v) => v !== cur);
  const w = await lateWindow(page, 3000);
  await sel.selectOption(v1);
  await page.waitForTimeout(300);
  w.close();
  await page.locator(".head .cond").getByLabel("리포트 기간", { exact: true }).selectOption(v2);
  await page.waitForTimeout(4500);
  console.log("[5] 요청", JSON.stringify(w.log));
  await expect(sel).toHaveValue(v2);
  await expect(page).toHaveURL(new RegExp(`[?&]k=${v2}(&|$)`));
  await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 10_000 });
  const got = await mainText(page);
  // 같은 차수를 늦춤 없이 고른 화면과 같다
  await sel.selectOption(v1); await page.waitForTimeout(1500);
  await sel.selectOption(v2); await page.waitForTimeout(1500);
  expect(await mainText(page)).toBe(got);
});

test("같은 꼴 1. 입시 공통면접질문 설정: 학년도를 빠르게 두 번 — 늦게 온 앞 학년도 질문이 지금 학년도 칸을 덮지 않는다(덮이면 그 질문이 이 학년도로 저장될 수 있음)", async ({ page }) => {
  test.setTimeout(120_000);
  const wsB = S.wss[1];
  const tk = await token(page.request, ADMIN.email, ADMIN.name), c = (action: string, b: J = {}) => call(page.request, tk, action, b, wsB);
  // 학년도 둘(등록 줄 학년도 + 하나 더)에 서로 다른 '전체' 공통 질문
  const ys = ((await c("admList")).rows as J[]).map((r) => Number(r.school_year));
  const y0 = Math.max(...ys), y1 = y0 + 1;
  sql(`insert into people.student_tracks (student_id, track, school_year, status) select student_id, 'foreign', ${y1}, 'active' from people.student_tracks where track = 'foreign' and school_year = ${y0} limit 1`);
  for (const y of [y0, y1]) {
    const g = ((await c("admCiqGet", { school_year: y })).groups as J[]).find((x) => x.school_name === "전체");
    await c("admCiqSave", { school_year: y, school_name: "전체", questions: [`가상 ${y} 공통 질문`], exclude_common: false, sig: g?.sig ?? "|0" });
  }
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  await page.goto(`/#/${wsB}/interview/settings`);
  await page.getByRole("tablist", { name: "면접 설정 갈래" }).getByRole("tab", { name: "공통면접질문" }).click();
  const ciq = page.getByLabel("공통면접질문", { exact: true });
  const sel = ciq.getByLabel("공통면접질문 학년도");
  await expect(sel).toBeVisible();
  const first = await sel.inputValue(), other = first === String(y1) ? String(y0) : String(y1);
  await expect(ciq.getByLabel("1번째 질문", { exact: true })).toHaveValue(`가상 ${first} 공통 질문`);
  const w = await lateWindow(page, 3000);
  await sel.selectOption(other);
  await page.waitForTimeout(300);
  w.close();
  await sel.selectOption(first);
  await page.waitForTimeout(4500);
  console.log("[같은 꼴 1] 요청", JSON.stringify(w.log));
  await expect(sel).toHaveValue(first);
  await expect(ciq.getByLabel("1번째 질문", { exact: true }), "칸 = 고른 학년도의 질문").toHaveValue(`가상 ${first} 공통 질문`);
});

/** 홈 할 일 묶음 하나(항목 117 공용 틀 — 옛 숫자 카드 대신): 머리의 수 · 묶음 전체 목록 주소(data-more = '모두 보기'가 가는 곳) */
async function homeCard(page: Page, ws: string, key: string): Promise<{ n: number; href: string }> {
  await page.goto(`/#/${ws}/home`);
  const g = page.locator(`.ht-g[data-key="${key}"]`);
  await expect(g).toBeVisible({ timeout: 20_000 });
  return { n: Number((await g.locator(".ht-n b").innerText()).replace(/[^0-9]/g, "")), href: String(await g.getAttribute("data-more")) };
}
/** 평가 › 관리 대상(옛 과목 경보 · 집중관리를 한 표로)에서 그 종류의 처리할 줄 수. 표가 그려질 때까지 기다린다(줄이 없으면 빈 칸 글) */
async function careShown(page: Page, kinds: string[]): Promise<number> {
  await expect(page.locator("main table.fu").or(page.locator("main .empty")).first(), "관리 대상 표").toBeVisible({ timeout: 20_000 });
  const sel = kinds.map((k) => `main table.fu > tbody > tr[data-kind="${k}"]:is([data-st="over"],[data-st="wait"],[data-st="pend"])`).join(",");
  return page.locator(sel).count();
}

test("10. 홈 '처리할 과목 경보' 카드: 선생님 연결 없는 관리자·원장은 전체 현황, 연결된 사람은 그 교사 — 카드 수 = 열린 화면의 처리할 경보 수", async ({ browser }) => {
  test.setTimeout(180_000);
  const ws = S.wss[0];
  // 보통 자료의 실전특강 기록(모의·테스트 점수)으로는 경보가 0 → '가상수학' 강사 칸의 지난 수업마다 반의 첫 학생을 결석으로(결석 최근 3회 중 2회 = 경보). '가상과학'은 경보 0 — 교사를 바꿔 고르면 수가 달라지게
  sql(`insert into class.records (session_id, class_id, student_id, att, updated_by)
    select session_id, class_id, student_id, case when k = 1 then '결석' else '출석' end, 'owner@test.kr' from (
      select sc.session_id, sc.class_id, e.student_id, row_number() over (partition by sc.session_id, sc.class_id order by e.student_id) as k
      from class.session_cells sc join class.sessions s on s.id = sc.session_id join class.enrollments e on e.class_id = sc.class_id and e.status = 'active'
      where s.on_date <= current_date and sc.staff_id = (select id from org.staff where name = '가상수학' and workspace_id = '${ws}')) x on conflict (session_id, class_id, student_id) do update set att = excluded.att`);
  /** 새 창(계정마다 따로)에서 로그인 → 홈 카드 수 → 카드 누름 → 경보 화면 수 */
  const run = async (who: { key: string; email: string; name: string }, view: string) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await prepare(page);
      await page.goto("/");
      await loginAs(page, who.email, who.name);
      const c = await homeCard(page, ws, "weekly_alerts");
      expect(c.n, `${who.key}: 가상 자료에 처리할 경보가 있어야 시험이 뜻이 있다`).toBeGreaterThan(0);
      const more = page.locator('.ht-g[data-key="weekly_alerts"] a.ht-more');
      if (await more.count()) { await expect(more, "'모두 보기'도 같은 곳").toHaveAttribute("href", c.href); await more.click(); }
      else await page.goto(`/${c.href}`);
      expect(await careShown(page, ["alert"]), `${who.key} → ${view}`).toBe(c.n);
      expect(page.url()).toMatch(new RegExp(`/care/${view}(\\?|$)`));
    } finally { await ctx.close(); }
  };
  await run(ADMIN, "teacher/all");
  await run(OWNER, "teacher/all");
  await run(ROLES[2], "teacher/all"); // 선생님 연결 없는 열람 계정도 전체 현황(총괄 결정 — 읽기만, 조치 단추 없음)
  // 관리자를 강사 '가상수학'과 연결 → 카드·화면 모두 그 교사 것만
  sql(`update org.staff set email = '${ADMIN.email}' where name = '가상수학' and workspace_id = '${ws}'`);
  try { await run(ADMIN, "teacher/(?!all)[^/?]+"); }
  finally { sql(`update org.staff set email = null where name = '가상수학' and workspace_id = '${ws}'`); }
});

test("10-2. 홈에서 연 길은 그 창의 기억(다른 교사·상태 거름·리포트 교사·모든 칸)보다 앞선다 — 다른 것을 고른 뒤 홈 카드를 눌러도 카드 수 = 열린 화면 수", async ({ browser }) => {
  test.setTimeout(240_000);
  const ws = S.wss[0], EDITOR = ROLES[1];
  sql(`update org.staff set email = '${EDITOR.email}' where name = '가상수학' and workspace_id = '${ws}'`);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, EDITOR.email, EDITOR.name);
    const cond = page.locator(".head .cond");
    const pickT = () => cond.getByLabel("선생님", { exact: true });
    const pickedName = async () => (await pickT().locator("option:checked").innerText()).trim();
    // ① 처리할 과목 경보: 홈 → 평가 › 관리 대상 강사별(가상수학). 그 뒤 강사를 '가상과학'으로, 상태를 [전체]로 바꾸고 → 다시 홈 카드
    const a = await homeCard(page, ws, "weekly_alerts");
    expect(a.n).toBeGreaterThan(0);
    await page.goto(`/${a.href}`);
    expect(await careShown(page, ["alert"]), "처음").toBe(a.n);
    expect(await pickedName()).toBe("가상수학");
    await pickT().selectOption({ label: "가상과학" });
    await expect.poll(pickedName).toBe("가상과학");
    await cond.getByLabel("상태", { exact: true }).selectOption("all");
    await expect(page).toHaveURL(/[?&]f=all(&|$)/);
    expect(await careShown(page, ["alert"]), "가상과학을 고름(경보 0)").toBe(0);
    const a2 = await homeCard(page, ws, "weekly_alerts");
    await page.goto(`/${a2.href}`); // 홈 묶음의 전체 목록 주소(data-more)
    expect(await careShown(page, ["alert"]), "다른 교사·[전체]를 고른 뒤 홈 카드").toBe(a2.n);
    expect(await pickedName(), "다시 내 교사").toBe("가상수학");
    await expect(cond.getByLabel("상태", { exact: true }), "상태 = 처리할 것").toHaveValue("open");
    // ② 집중관리 미조치: 홈 → 관리 대상 강사별(가상수학) 과목 하위 3. '가상과학'을 고른 뒤 다시 홈 카드
    const f1 = await homeCard(page, ws, "weekly_focus");
    await page.goto(`/${f1.href}`);
    expect(await careShown(page, ["low3"])).toBe(f1.n);
    expect(await pickedName()).toBe("가상수학");
    await pickT().selectOption({ label: "가상과학" });
    await expect.poll(pickedName).toBe("가상과학");
    const f2 = await homeCard(page, ws, "weekly_focus");
    await page.goto(`/${f2.href}`); // 홈 묶음의 전체 목록 주소(data-more)
    await expect.poll(pickedName, { message: "다른 교사를 고른 뒤 홈 카드 → 다시 내 교사", timeout: 20_000 }).toBe("가상수학");
    expect(await careShown(page, ["low3"])).toBe(f2.n);
    // ③ 입력 현황: 홈 → 내 칸만. [모든 칸]으로 바꾼 뒤 다시 홈 묶음.
    //    이 선생님의 지난 수업 한 칸을 비워 어느 날 돌려도 미입력이 하나는 있게(전에는 토요일에만 이 단계가 돌았다)
    sql(`delete from class.records r using (select sc.session_id, sc.class_id from class.session_cells sc join class.sessions s on s.id = sc.session_id
      where s.on_date < (now() at time zone 'Asia/Seoul')::date and sc.staff_id = (select id from org.staff where name = '가상수학' and workspace_id = '${ws}') order by s.on_date desc, sc.class_id limit 1) x
      where r.session_id = x.session_id and r.class_id = x.class_id`);
    const m = await homeCard(page, ws, "weekly_missing");
    expect(m.n).toBeGreaterThan(0);
    await page.goto(`/${m.href}`); // 홈 묶음의 전체 목록 주소(data-more)
    const which = page.getByLabel("보는 칸", { exact: true });
    await expect(which).toHaveValue("mine", { timeout: 20_000 });
    await which.selectOption("all");
    await expect(page).toHaveURL(/\/all$/);
    const m2 = await homeCard(page, ws, "weekly_missing");
    expect(m2.n).toBe(m.n);
    await page.goto(`/${m2.href}`);
    await expect(which, "[모든 칸]을 고른 뒤 홈 묶음 → 다시 내 칸만").toHaveValue("mine", { timeout: 20_000 });
    await expect(page.getByRole("table", { name: "주간 기록 입력 현황" }).locator("a[aria-label*=' 0/'][aria-label$='명 입력']").first(), "비운 칸이 표에도").toBeVisible();
  } finally {
    await ctx.close();
    sql(`update org.staff set email = null where name = '가상수학' and workspace_id = '${ws}'`);
  }
});

test("같은 꼴 2. 홈 '집중관리 학생' 카드: 강사로 연결된 담당 선생님(편집)는 교사별(내 과목 하위 3명), 그 밖은 반별 — 카드 수 = 열린 화면의 대상 줄 수", async ({ browser }) => {
  test.setTimeout(180_000);
  const ws = S.wss[0], EDITOR = ROLES[1];
  const run = async (who: { key: string; email: string; name: string }, view: string) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await prepare(page);
      await page.goto("/");
      await loginAs(page, who.email, who.name);
      const c = await homeCard(page, ws, "weekly_focus");
      expect(c.n, `${who.key}: 집중관리 대상이 있어야 시험이 뜻이 있다`).toBeGreaterThan(0);
      await page.goto(`/${c.href}`); // 홈 묶음의 전체 목록 주소(data-more) — 옛 집중관리 주소는 평가 › 관리 대상으로 바뀐다
      // 반별 = 반 하위 5(담임) · 교사별 = 맡은 과목 하위 3. 관리 대상 표는 경보 줄도 같이 보이므로 종류로 센다
      expect.soft(await careShown(page, [view === "teacher" ? "low3" : "low5"]), `${who.key} → ${view}: 대상 줄 수`).toBe(c.n);
      expect.soft(page.url(), `${who.key} 주소`).toMatch(new RegExp(`/care/${view}/`));
      if (view === "teacher") await expect.soft(page.locator(".head .cond").getByLabel("선생님", { exact: true }).locator("option:checked"), `${who.key} 교사별(내 과목)`).toHaveText("가상수학");
    } finally { await ctx.close(); }
  };
  await run(ADMIN, "class");
  sql(`update org.staff set email = '${EDITOR.email}' where name = '가상수학' and workspace_id = '${ws}'`);
  try { await run(EDITOR, "teacher"); }
  finally { sql(`update org.staff set email = null where name = '가상수학' and workspace_id = '${ws}'`); }
});

/** 학생 링크 예상질문 연습(자소서 기반) 창을 연다 — 보통 자료에서 자소서 기반 예상질문이 있는 등록 줄 */
async function stuIqOpen(page: Page): Promise<{ tid: number }> {
  const ws = S.wss[0];
  const own = await token(page.request, OWNER.email, OWNER.name);
  let link = "", tid = 0;
  for (const r of (await call(page.request, own, "admList", {}, ws)).rows as J[]) {
    const l = (await call(page.request, own, "admLink", { track_id: r.track_id }, ws)).token as string;
    const h = await (await page.request.post(API, { data: { action: "stuHome", link: l } })).json();
    if ((h.interviews?.ps ?? 0) > 0) { link = l; tid = Number(r.track_id); break; }
  }
  expect(link, "자소서 기반 예상질문이 있는 가상 학생").toBeTruthy();
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "예상질문 연습", exact: true }).click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  await expect(page.getByLabel("내 답")).toBeVisible({ timeout: 20_000 });
  return { tid };
}
async function stuIqSave(page: Page, text: string): Promise<void> {
  await page.getByLabel("내 답").fill(text);
  await page.getByRole("button", { name: "답변 저장" }).click();
  await page.getByRole("dialog", { name: "답변 저장" }).getByRole("button", { name: "저장" }).click();
}

test("저장 응답 1. 학생 링크 답 저장: 200 인데 본문이 HTML(JSON 아님)이면 성공으로 넘기지 않고 실패 안내 · 쓴 답은 남음", async ({ page }) => {
  test.setTimeout(120_000);
  await stuIqOpen(page);
  await page.route((u) => u.href === API, async (r: Route) => {
    let b: J = {};
    try { b = JSON.parse(r.request().postData() ?? "{}"); } catch { /* 없음 */ }
    if (b.action !== "stuIqSave") return r.fallback();
    await r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body>가상 중간 장치 안내</body></html>" });
  });
  const TXT = "가상 답: 응답을 못 읽어도 남아야 하는 글";
  await stuIqSave(page, TXT);
  await expect(page.locator("#toasts"), "실패 안내").toContainText("서버 응답을 읽지 못했습니다", { timeout: 10_000 });
  await expect(page.getByText("작성하신 모든 답변 내용을 저장했습니다."), "성공 알림 없음").toHaveCount(0);
  await expect(page.getByLabel("내 답"), "쓴 답은 칸에 그대로").toHaveValue(TXT);
});

test("저장 응답 2. 학생 링크 답 저장: 그사이 질문이 바뀌면 '먼저 저장' 충돌이 아니라 질문이 바뀌었다는 안내 · 쓴 답은 남음", async ({ page }) => {
  test.setTimeout(120_000);
  const { tid } = await stuIqOpen(page);
  // 화면을 연 뒤 선생님이 예상질문을 다시 만든 것처럼(제목이 바뀜) — 시험 DB 의 가상 자료만
  sql(`update admission.interviews set questions_json = jsonb_set(questions_json, '{0,subTitle}', '"가상 바뀐 소제목"') where track_id = ${tid} and kind = 'ps'`);
  const TXT = "가상 답: 질문이 바뀌어도 남아야 하는 글";
  await stuIqSave(page, TXT);
  await expect(page.getByRole("alert", { name: "질문이 바뀜" })).toContainText("질문이 바뀌었습니다", { timeout: 10_000 });
  await expect(page.getByRole("alert", { name: "저장 충돌" }), "'다른 창이나 선생님이 먼저 저장' 안내가 아님").toHaveCount(0);
  await expect(page.getByLabel("내 답"), "쓴 답은 칸에 그대로").toHaveValue(TXT);
});

test("저장 응답 3. 학생 링크 답 저장: 머리 200 뒤 몸을 받는 중 연결이 끊기면 성공으로 넘기지 않고 실패 안내 · 쓴 답은 남음", async ({ page }) => {
  test.setTimeout(120_000);
  await stuIqOpen(page);
  // 브라우저의 fetch 를 감싸 stuIqSave 응답만 '머리 200 + 몸 일부 뒤 끊김'으로 바꾼다(서버에는 보내지 않음).
  // page.route 의 fulfill 은 몸을 통째로만 주므로, 몸 흐름이 중간에 오류 나는 응답을 화면 안에서 만든다.
  await page.evaluate(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      let action = "";
      try { action = String(JSON.parse(String(init?.body ?? "{}")).action ?? ""); } catch { /* 없음 */ }
      if (action !== "stuIqSave") return real(input, init);
      const body = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(new TextEncoder().encode('{"ok":tr')); c.error(new TypeError("network error")); },
      });
      return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
    };
  });
  const TXT = "가상 답: 몸이 끊겨도 남아야 하는 글";
  await stuIqSave(page, TXT);
  await expect(page.locator("#toasts"), "실패 안내").toContainText("서버 응답을 끝까지 받지 못했습니다", { timeout: 10_000 });
  await expect(page.getByText("작성하신 모든 답변 내용을 저장했습니다."), "성공 알림 없음").toHaveCount(0);
  await expect(page.getByLabel("내 답"), "쓴 답은 칸에 그대로").toHaveValue(TXT);
});

test("저장 응답 4. 실패 응답(401)인데 몸을 받는 중 끊기면 '저장됐을 수 있음'이 아니라 로그인 만료 길(PR #195 검수 3)", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, ADMIN.email, ADMIN.name);
  // 로그인 뒤 모든 요청(login·me 빼고)을 '401 + 몸 일부 뒤 끊김'으로(서버에는 보내지 않음). 페이지를 다시 불러오면 감싼 것은 사라진다
  await page.evaluate(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      let action = "";
      try { action = String(JSON.parse(String(init?.body ?? "{}")).action ?? ""); } catch { /* 없음 */ }
      if (!action || action === "login" || action === "me") return real(input, init);
      const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{"ok":fal')); c.error(new TypeError("network error")); } });
      return new Response(body, { status: 401, headers: { "Content-Type": "application/json" } });
    };
  });
  await page.evaluate(() => { location.hash = "#/weiz/students"; });
  await expect(page.locator("#toasts"), "로그인 만료 안내").toContainText("로그인이 만료되었습니다", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "로그인", exact: true }), "로그인 화면으로").toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#toasts"), "'저장됐을 수 있음' 안내가 아님").not.toContainText("서버 응답을 끝까지 받지 못했습니다");
});

test.afterAll(() => { sql(`update core.workspace_areas set ready = false`); });
