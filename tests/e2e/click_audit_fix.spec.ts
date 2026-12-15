// 누름 점검(click_audit)이 찾은 흠을 하나씩 다시 일으켜 보는 시험(항목 117, 가지 fix/click-audit-117).
// 자료는 누름 점검과 같은 가상 자료(click_audit_seed.ts): 빈 자료(학생 0명, 모든 영역 켬) → 보통 자료.
// 늦은 응답은 route 로 만든다: 앞 요청은 서버 응답을 받은 뒤 몇 초 늦게 돌려주고(r.fetch → 늦춤 → fulfill), 나중 요청은 바로 — 앞 응답이 뒤에 닿는다.
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { API } from "./urls";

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
  const got = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  // 같은 주소를 새로 열었을 때와 같은 화면
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(yearSel).toHaveValue(y2);
  await page.waitForTimeout(1500);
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

test.afterAll(() => { sql(`update core.workspace_areas set ready = false`); });
