// 홈을 나머지 길로 걷는다: ② 센터를 고른 채 할 일 · 판을 눌러 감 ③ 홈을 열어 둔 사이 다른 분이 그 일을 끝냄 · 그 학생을 명단에서 뺌 · 그 메뉴를 끔 ④ 다른 메뉴에서 값을 친 직후 홈으로 옴.
//   홈에는 고치는 칸도 내보내기도 없다 → ④ 는 '친 직후 내보내기' 대신 '친 직후 홈의 수 · 이어서 하기'를 본다. 첫 길(답이 오기 전에 다음 일)은 slow_filter_home.
//   견주는 값은 서버 homeData 그대로. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { call as raw, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, NEW = ["sfh8@test.kr", "sfh9@test.kr"], shot = shooter("slow_home_two");
let call: (a: string, b?: J, ws?: string) => Promise<J>;
const day = (n: number) => { const t = new Date(Date.now() + n * 864e5); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000); resetDb();
  const rq = await playwright.request.newContext(), { owner, me } = await seedBase(rq), c = (a: string, b: J = {}) => raw(rq, owner, a, b, S.A);
  S.owner = owner; [S.A, S.B] = (me.workspaces as J[]).map((w) => w.id as string); await seedNormal(rq, owner, me);
  const cs = (me.centers as J[]).filter((x) => x.workspace_id === S.A).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)); [S.a1, S.a2] = cs;
  // 아무도 쓰지 않은 지난 수업 넷(두 날 × 두 반) → '주간 기록 안 쓴 수업' 네 줄
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { course: (m.courses as J[])[0].id, term: id("terms", "가상 학기"), K: [id("classes", "가1반"), id("classes", "가2반")], alg: id("subjects", "대수"), T: id("staff", "가상수학") });
  for (const [k, d] of [-5, -4].entries()) await c("sessionSave", { term_id: S.term, on_date: day(d), start_t: k ? "09:00" : "08:00", end_t: "10:00", week_label: "3주", cells: (S.K as number[]).map((x) => ({ class_id: x, subject_id: S.alg, staff_id: S.T })) });
  // 점수를 안 넣은 내신 줄 둘(첫 센터)
  const sc = ((await c("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상중")!.id, ex = (await c("naesinExamEnsure", { center_id: S.a1.id, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of ["가상빈갑", "가상빈을"]) { const st = (await c("naesinStudentAdd", { center_id: S.a1.id, school_year: year, school_id: sc, grade_at: "중2", name: n })).student.id; await c("naesinRowAdd", { id: ex, school_id: sc, grade_at: "중2", student_id: st, score: null }); }
  for (const [i, e] of NEW.entries()) await token(rq, e, `가상새신청${i + 1}`);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, ws = S.A) => raw(request, S.owner, a, b, ws); await page.setViewportSize({ width: 1707, height: 897 }); });

const roster = (p: Page) => p.locator(".roster .pg-v b"), pick = (p: Page) => p.getByRole("combobox", { name: "센터", exact: true }), menu = (p: Page, n: string) => p.locator("header.top").getByRole("link", { name: n, exact: true });
const enter = async (p: Page, at = "home", ws = S.A) => { await openAs(p, OWNER.email, `/#/${ws}/${at}`, 60_000); if (at === "home") await expect(roster(p)).toBeVisible(LOAD); await listen(p); };
const grp = (p: Page, k: string) => p.locator(`.ht-g[data-key=${k}]`), naesin = (p: Page) => p.locator(".hm-prog [data-key=naesin]"), first = (p: Page) => p.locator(".hr-list>li").first();
/** 화면의 기록 학생 · 내신 판 · 할 일 묶음(열쇠: 수) · 이어서 하기 첫 줄 = 서버 값 */
const seen = async (p: Page) => ({ n: await roster(p).innerText(), naesin: await naesin(p).locator(".pg-v b").innerText().catch(() => ""), todo: (await p.locator(".ht-g").evaluateAll((L) => L.map((x) => `${(x as HTMLElement).dataset.key}:${x.querySelector(".ht-n b")?.textContent}`))).sort(), first: await first(p).locator("b").first().innerText().catch(() => "") });
const want = async (center = 0, ws = S.A) => { const d = await call("homeData", center ? { center } : {}, ws), n = (d.progress as J[]).find((x) => x.key === "naesin"); return { n: d.roster ? d.roster.n.toLocaleString() : "", naesin: n ? n.done.toLocaleString() : "", todo: (d.todos as J[]).map((t) => `${t.key}:${t.total.toLocaleString()}`).sort(), first: d.recent[0]?.head ?? d.recent[0]?.what ?? "" }; };
const same = async (p: Page, why: string, center = 0, ws = S.A) => { const w = await want(center, ws); await expect.soft.poll(() => seen(p), { message: why, timeout: 15_000 }).toEqual(w); };
const miss = async () => ((await call("homeData")).todos as J[]).find((t) => t.key === "weekly_missing")?.total ?? 0;
const at = (p: Page) => decodeURIComponent(new URL(p.url()).hash);
/** 반 k 학생 모두의 테스트 점수를 다른 창에서 넣음(그 수업의 첫 안 쓴 줄) */
const fillLine = async (href: string, v: number) => { const [, s, k] = /input\/(\d+)\/(\d+)/.exec(href)!; const ids = ((await call("rosterList", { course_id: S.course })).rows as J[]).filter((r) => r.class_id === Number(k)).map((r) => r.student_id); await call("recordsPaste", { session_id: Number(s), class_id: Number(k), field: "test", rows: ids.map((x) => ({ student_id: x, value: v })) }); };

test("4 센터를 고른 채 내신 판 · 할 일 [모두 보기]를 눌러 감 → 간 목록도 그 센터 → 뒤로 · 메뉴로 돌아온 홈도 고른 센터의 수", async ({ page }) => {
  await enter(page); await pick(page).selectOption(String(S.a1.id)); await same(page, "첫 센터의 수", S.a1.id);
  await naesin(page).click(); await expect(page.getByTestId("naesin-blank")).toContainText("이 시험 2명", LOAD); expect.soft(at(page)).toContain(`c=${S.a1.id}`); await shot(page, "4_내신판");
  await page.goBack(); await expect(roster(page)).toBeVisible(LOAD); await expect.soft(pick(page), "뒤로 와도 고른 센터").toHaveValue(String(S.a1.id)); await same(page, "뒤로 온 홈", S.a1.id);
  // 할 일 묶음마다 '모두 보기'가 가는 목록: 센터 칸이 있으면 고른 센터
  const go = await page.locator(".ht-g").evaluateAll((L) => L.map((x) => [(x as HTMLElement).dataset.key!, (x as HTMLElement).dataset.more!])) as [string, string][];
  for (const [k, to] of go.filter(([x]) => /^adm|^admission/.test(x))) {
    await page.evaluate((u) => { location.hash = u.replace(/^#/, ""); }, to); await expect(page.locator(".loading")).toHaveCount(0, LOAD); const c = page.locator(".cond").getByLabel("센터", { exact: true });
    if (await c.count()) await expect.soft(c.first(), `${k} 목록의 센터`).toHaveValue(String(S.a1.id)); else console.log("4 센터 칸 없음:", k, to);
  }
  await menu(page, "홈").click(); await expect(roster(page)).toBeVisible(LOAD); await expect.soft(pick(page)).toHaveValue(String(S.a1.id)); await same(page, "메뉴로 돌아온 홈", S.a1.id);
  await pick(page).selectOption(String(S.a2.id)); await same(page, "둘째 센터", S.a2.id); await expect.soft(naesin(page), "빈 줄이 없는 센터의 판은 누르는 것이 아님").not.toHaveAttribute("href", /b=/); await quiet(page, "실패 글 없음");
});

test("5 홈을 열어 둔 사이 다른 창에서 그 수업 기록을 다 넣음 → 줄을 누르면 넣은 값이 보이고, 돌아온 홈은 줄이 빠짐", async ({ page }) => {
  await enter(page); const line = grp(page, "weekly_missing").locator(".ht-list a").first(), to = decodeURIComponent((await line.getAttribute("href"))!), n0 = await miss(); expect(n0).toBeGreaterThanOrEqual(4);
  await fillLine(to, 77); await line.click(); const k = Number(/input\/\d+\/(\d+)/.exec(to)![1]), who = k === S.K[0] ? "가상학생11" : "가상학생21"; await expect(page.getByLabel(`${who} 테스트`, { exact: true })).toHaveValue("77", LOAD); await shot(page, "5_넣은값");
  await menu(page, "홈").click(); await expect(grp(page, "weekly_missing").locator(".ht-n b")).toHaveText(String(n0 - 1), LOAD); await same(page, "줄이 빠진 홈"); expect.soft((await grp(page, "weekly_missing").locator(".ht-list a").evaluateAll((L) => L.map((x) => decodeURIComponent(x.getAttribute("href")!)))).includes(to), "끝낸 수업의 줄이 남지 않음").toBe(false); await quiet(page, "실패 글 없음");
});

test("5-2 홈을 열어 둔 사이 다른 원장이 그 신청을 승인함 → 줄을 누르면 '이미 처리된 신청' · 다른 신청의 창은 그대로 열림", async ({ page }) => {
  await enter(page); const g = grp(page, "pending"); await expect(g.locator(".ht-list a")).toHaveCount(2, LOAD); await call("userSave", { email: NEW[0], name: "가상새신청1", status: "approved", memberships: [] });
  await g.locator(".ht-list a").filter({ hasText: "가상새신청1" }).click(); await expect(page.locator("#toasts")).toContainText("이미 처리된 신청입니다", LOAD); await expect.soft(page.locator("dialog[open]")).toHaveCount(0); await expect.soft(page.getByRole("row", { name: /가상새신청1/ })).toContainText("승인"); await shot(page, "5_2_이미처리");
  await menu(page, "홈").click(); await expect(grp(page, "pending").locator(".ht-list a")).toHaveCount(1, LOAD); await grp(page, "pending").locator(".ht-list a").first().click(); const d = page.getByRole("dialog", { name: "계정 고치기" }); await expect(d.getByLabel("이름 (60자까지)")).toHaveValue("가상새신청2", LOAD);
  // 승인 창을 연 사이 다른 원장이 먼저 승인 → 덮지 않고 알림 → 다시 불러오면 지금 값
  await call("userSave", { email: NEW[1], name: "가상먼저승인", status: "approved", memberships: [{ workspace_id: S.A, area: "students", role: "viewer", center_ids: null }] }); await d.getByRole("button", { name: "승인하고 저장" }).click(); await expect(d.getByTestId("user-changed")).toBeVisible(LOAD); await d.getByTestId("user-changed").getByRole("button", { name: "다시 불러오기" }).click();
  await expect.soft(page.getByRole("dialog", { name: "계정 고치기" }).getByLabel("이름 (60자까지)")).toHaveValue("가상먼저승인", LOAD); await page.keyboard.press("Escape"); await menu(page, "홈").click(); await expect.soft(grp(page, "pending")).toHaveCount(0, LOAD); await same(page, "승인이 끝난 홈");
});

test("5-3 이어서 하기의 학생을 그사이 명단에서 뺌 → 누르면 그 학생 화면에서 뺀 것을 알 수 있음 · 돌아온 홈의 수와 첫 줄이 맞음", async ({ page }) => {
  const s = (await call("studentSave", { name: "가상곧뺄학생", center_id: S.a1.id, school_name: "가상중" })).id; await enter(page); await expect(first(page)).toContainText("가상곧뺄학생", LOAD); await call("studentArchive", { id: s, archived: true });
  await first(page).locator("a").click(); await expect(page).toHaveURL(new RegExp(s), LOAD); await expect(page.locator(".loading")).toHaveCount(0, LOAD); await shot(page, "5_3_뺀학생"); console.log("5-3 화면 글:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260));
  await expect.soft(page.locator("main"), "뺀 학생임을 알림").toContainText(/명단에서 뺀|뺀 학생|보관/); await menu(page, "홈").click(); await expect(roster(page)).toBeVisible(LOAD); await same(page, "뺀 뒤의 홈");
});

test("5-4 홈을 열어 둔 사이 원장이 실전특강 메뉴를 끔 → 줄을 누르면 꺼진 메뉴라고 알림(빈 화면 아님) · 돌아온 홈에는 그 묶음이 없음 → 켜면 돌아옴", async ({ page }) => {
  await enter(page); const line = grp(page, "weekly_missing").locator(".ht-list a").first(); await expect(line).toBeVisible(LOAD); const off = (x: boolean) => sql(`update core.workspace_areas set ready = ${x} where workspace_id = '${S.A}' and area in ('class', 'scores_weekly')`);
  off(false); try {
    await line.click(); await page.waitForTimeout(2500); await shot(page, "5_4_꺼진메뉴"); console.log("5-4 화면 글:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260), "· 알림:", (await page.locator("#toasts").innerText()).replace(/\s+/g, " "));
    await expect.soft(page.locator(".loading"), "불러오는 중에 멈추지 않음").toHaveCount(0, LOAD); expect.soft((await page.locator("body").innerText()).replace(/\s+/g, " "), "왜 안 열리는지 알림").toMatch(/켜지 않|꺼|권한|열려 있지|준비/);
    await menu(page, "홈").click(); await expect(roster(page)).toBeVisible(LOAD); await expect.soft(grp(page, "weekly_missing")).toHaveCount(0); await same(page, "끈 뒤의 홈");
  } finally { off(true); }
  await menu(page, "홈").click(); await expect.soft(grp(page, "weekly_missing")).toHaveCount(1, LOAD); await same(page, "켠 뒤의 홈");
});

test("6 주간 기록에 값을 친 직후 [홈] → 저장이 끝나기 전의 앞 수가 남지 않고 저장된 수로 · 이어서 하기 맨 위도 그 수업", async ({ page }) => {
  await enter(page); const n0 = await miss(), line = grp(page, "weekly_missing").locator(".ht-list a").first(), to = decodeURIComponent((await line.getAttribute("href"))!), k = Number(/input\/\d+\/(\d+)/.exec(to)![1]), who = k === S.K[0] ? "가상학생11" : "가상학생21"; await line.click();
  const x = page.getByLabel(`${who} 테스트`, { exact: true }); await expect(x).toHaveValue("", LOAD); const h = await holdAnswers(page, ["recordSave"], true); await x.fill("64"); await menu(page, "홈").click(); await h.wait(1); await expect(roster(page)).toBeVisible(LOAD); await expect(grp(page, "weekly_missing").locator(".ht-n b")).toHaveText(String(n0), LOAD); await shot(page, "6_저장앞"); await h.free();
  await expect.poll(miss, LOAD).toBe(n0 - 1); await expect.soft(grp(page, "weekly_missing").locator(".ht-n b"), "저장이 끝나면 누르지 않아도 새 수").toHaveText(String(n0 - 1), LOAD); await same(page, "저장이 끝난 홈"); await expect.soft(first(page)).toContainText("주간 기록 입력"); await shot(page, "6_저장뒤"); await quiet(page, "실패 글 없음");
  await first(page).locator("a").click(); await expect.soft(page.getByLabel(`${who} 테스트`, { exact: true }), "이어서 하기로 돌아간 칸에 친 값").toHaveValue("64", LOAD);
});

test("6-2 내신 빈 점수를 친 직후 [홈] · 센터를 바로 고름 → 넣은 수가 하나 늘고 고른 센터의 수", async ({ page }) => {
  await enter(page); const d0 = Number((await want()).naesin); await naesin(page).click(); const x = page.getByLabel("가상중 중2 가상빈갑 점수", { exact: true }); await expect(x).toHaveValue("", LOAD);
  let sent: () => void = () => {}; const gate = new Promise<void>((f) => { sent = f; }), hit: string[] = []; await page.route("**/api", async (r) => { const a = (r.request().postDataJSON?.() as J | null)?.action as string; if (a !== "naesinCell") return r.fallback(); hit.push(a); await gate; await r.continue().catch(() => undefined); });
  await x.fill("88"); await menu(page, "홈").click(); await expect.poll(() => hit.length, { message: "점수 저장을 붙듦", timeout: 15_000 }).toBeGreaterThan(0); await expect(roster(page)).toBeVisible(LOAD); await pick(page).selectOption(String(S.a1.id)); await page.waitForTimeout(500); sent();
  await expect.poll(async () => Number((await want()).naesin), LOAD).toBe(d0 + 1); await same(page, "고른 센터의 새 수", S.a1.id); await pick(page).selectOption(""); await same(page, "전체 센터의 새 수"); await shot(page, "6_2_내신"); await quiet(page, "실패 글 없음");
});

test("6-3 작업공간 B: 일별 보고에 줄을 친 직후 [홈] → '오늘 일일보고' 수가 늘고, 판을 누르면 그 줄이 보임", async ({ page }) => {
  await enter(page, "daily/day", S.B); const n = async () => ((await call("homeData", {}, S.B)).cards as J[]).find((c) => c.key === "daily")!.value as number, n0 = await n(), x = page.getByLabel("1번째 줄 학생", { exact: true }); await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click(); await expect(x).toBeVisible(LOAD); await page.getByLabel("1번째 줄 구분", { exact: true }).selectOption("new"); await page.getByLabel("1번째 줄 유형", { exact: true }).selectOption("regular");
  const h = await holdAnswers(page, ["dailyEntrySave"], true); await x.fill("가상방금친학생"); await menu(page, "홈").click(); await page.waitForTimeout(800); const ask = page.locator("dialog[open]"); if (await ask.count()) { console.log("6-3 옮길 때:", (await ask.last().innerText()).replace(/\s+/g, " ")); await shot(page, "6_3_물음"); } console.log("6-3 붙든 저장:", h.hit.map((b) => b.action)); await h.free();
  await expect.poll(n, LOAD).toBe(n0 + 1); if (await ask.count()) await page.keyboard.press("Escape"); if (!/\/home/.test(at(page))) await menu(page, "홈").click(); const c = page.locator(".hm-prog [data-key=daily]"); await expect.soft(c.locator(".pg-v b"), "저장이 끝나면 새 수").toHaveText(String(n0 + 1), LOAD); await shot(page, "6_3_홈");
  await c.locator("a[data-go=main]").click(); await expect.soft(page.getByLabel("1번째 줄 학생", { exact: true })).toHaveValue("가상방금친학생", LOAD); await quiet(page, "실패 글 없음");
});
