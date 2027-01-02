// 공통 틀 걷기(전수조사 표 1~10, 두 작업공간): 위 띠 메뉴 · 작업공간 바꾸기 · 로그인/로그아웃/승인 대기 · 내 권한 · 사용 안내 · 왼쪽 목록과 조건 줄 접기 ·
//   고치다가 닫기/뒤로 가기 · 연결 끊김 뒤 [다시 시도] · 휴대폰 너비 · 옛 주소/받은 주소/없는 주소. 화면에 보이는 것을 서버의 권한 · 자료와 견준다. 자료는 모두 가상.
import { expect, type Page, test } from "@playwright/test";
import { MENUS } from "../../web/src/shared/core/menu";
import { call, type J, OWNER, seedBase, seedNormal, token } from "./click_audit_seed";
import { openAs, shooter } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const S: J = {}, soft = expect.configure({ soft: true }), shot = shooter("frame_walk");
const ONE = "fw-one@test.kr", VIEW = "ca-viewer@test.kr", PEND = "fw-pend@test.kr";
/** 그 작업공간에서 하나만 맡은 선생님: A 는 실전특강 점수(입력) + 학생(열람, 첫 센터만), B 는 내신(입력) + 학생(열람) */
const PART: Record<string, [string, string, boolean][]> = { weiz: [["students", "viewer", true], ["scores_weekly", "editor", true]], yonsei: [["students", "viewer", false], ["scores_naesin", "editor", false]] };
const KO: Record<string, string> = { viewer: "열람", editor: "입력", admin: "관리" };
const links = (p: Page) => p.locator("header.top nav.menu a:visible");
const calm = async (p: Page) => { await expect(p.locator(".loading")).toHaveCount(0, { timeout: 30_000 }); await expect(p.locator("main .head h1, main .head h2").first()).toBeVisible({ timeout: 30_000 }); };
/** 위 메뉴를 누르고 주소가 자리 잡을 때까지 기다린다. 실전특강 · 모의고사는 들어간 뒤 학기 · 시험을 받아 주소를 한 번 더 바꿔 적는데, 그 전에 창을 열면 주소가 바뀌며 창이 닫힌다 */
const goMenu = async (p: Page, name: string) => {
  const a = links(p).filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first(), to = (await a.getAttribute("href"))!, at = () => p.evaluate(() => location.hash);
  await a.click(); await expect.poll(at, { message: `${name}: 메뉴 주소`, timeout: 30_000 }).toMatch(to.endsWith("/class") ? new RegExp(`^${to}/\\d+/`) : new RegExp(`^${to}`));
  await calm(p); let was = "";
  await expect.poll(async () => { const now = await at(), same = now === was; was = now; return same; }, { message: `${name}: 주소가 더 바뀌지 않음`, intervals: [500], timeout: 15_000 }).toBe(true);
};
/** 그 계정에 보여야 할 메뉴(서버 me 의 권한 · 켜진 영역으로 셈) */
const want = (me: J, ws: string): string[] => MENUS.filter((m) => !m.areas.length || m.areas.some((a) => (me.areas as J[]).some((x) => x.workspace_id === ws && x.area === a && x.ready) && (me.user.is_owner || me.access?.[ws]?.[a]))).map((m) => m.name)
  .concat(me.user.is_owner ? ["관리"] : []);

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000); resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner, me });
  await token(request, ONE, "가상한쪽샘");
  await call(request, owner, "userSave", { email: ONE, status: "approved", memberships: Object.entries(PART).flatMap(([ws, xs]) => xs.map(([area, role, c1]) => ({ workspace_id: ws, area, role, center_ids: c1 ? [S.cA] : null }))) });
});

for (const ws of ["weiz", "yonsei"] as const) {
  const T = ws === "weiz" ? "A" : "B";
  test(`${T} 1 메뉴: 보이는 메뉴 = 권한 · 하나씩 눌러 열림 · 숨은 메뉴는 주소로 들어와도 까닭과 [홈으로 가기]`, async ({ browser, request }) => {
    // 계정마다 새 창: 한 창에서 로그인 값을 지우고 다시 열면 아직 오가던 홈의 부름이 401 을 받아, 화면이 스스로 다시 불러오는 것과 다음 계정의 첫 열기가 부딪힌다(net::ERR_ABORTED)
    for (const email of [OWNER.email, ONE]) {
      const ctx = await browser.newContext({ viewport: { width: 1707, height: 897 } }), page = await ctx.newPage();
      const me = await call(request, await token(request, email), "me"), names = want(me, ws);
      await openAs(page, email, `/#/${ws}/home`); await calm(page);
      const seen = [...new Set((await links(page).allInnerTexts()).map((x) => x.trim()).filter(Boolean))];
      console.log(`[메뉴] ${ws} ${email}: ${seen.join(" · ")}`);
      soft([...seen].sort(), `${email} 메뉴`).toEqual([...names].sort());
      for (const n of seen) {
        await links(page).filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) }).first().click(); await calm(page);
        // 누른 직후에는 앞 메뉴에 표시가 남아 있을 수 있어(GitHub 처럼 느린 컴퓨터) 옮겨 갈 때까지 기다려 본다
        await expect.soft.poll(async () => (await page.locator("header.top nav.menu a.on, header.top nav.menu a[aria-current=page]").allInnerTexts()).map((x) => x.trim()), { message: `${email} ${n}: 고른 메뉴 표시`, timeout: 15_000 }).toContain(n);
        soft(await page.getByTestId("denied").count(), `${email} ${n}: 막히지 않음`).toBe(0);
        soft(await page.locator("#net .net-band").count(), `${email} ${n}: 붉은 줄 없음`).toBe(0);
      }
      for (const m of MENUS.filter((x) => !names.includes(x.name))) {
        await page.goto(`/#/${ws}/${m.key}`); const no = page.getByTestId("denied"); await expect(no).toBeVisible({ timeout: 15_000 });
        console.log(`[막힘] ${ws} ${email} ${m.name}: ${(await no.innerText()).replace(/\s+/g, " ").slice(0, 120)}`);
        await no.getByRole("link").first().click(); await expect(page).toHaveURL(new RegExp(`#/${ws}/home$`));
      }
      if (email === ONE) await shot(page, `${T}1_한쪽선생님_홈`);
      await ctx.close();
    }
  });

  test(`${T} 4 내 계정 › 내 권한: 영역 · 할 수 있는 일 · 센터 = 서버 권한 · 바깥을 누르면 닫힘`, async ({ page, request }) => {
    const me = await call(request, await token(request, ONE), "me");
    await openAs(page, ONE, `/#/${ws}/home`); await calm(page);
    await page.getByRole("button", { name: "내 계정" }).click();
    const li = page.locator(".top .me .pop .myperm li"), acc = me.access[ws] as J;
    soft((await li.evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.area))).sort()).toEqual(Object.keys(acc).filter((a) => (me.areas as J[]).some((x) => x.workspace_id === ws && x.area === a && x.ready)).sort());
    for (const [a, x] of Object.entries(acc)) {
      const row = page.locator(`.top .me .pop .myperm li[data-area="${a}"]`); if (!await row.count()) continue;
      soft(await row.innerText(), a).toContain(KO[(x as J).role]);
      const cs = ((x as J).center_ids as number[] | null)?.map((id) => (me.centers as J[]).find((c) => c.id === id)!.name as string);
      if ((me.areas as J[]).find((y) => y.workspace_id === ws && y.area === a)!.uses_centers) soft(await row.innerText(), `${a} 센터`).toContain(cs ? cs.join("·") : "전체 센터");
    }
    await shot(page, `${T}4_내권한`);
    await page.locator("main").click({ position: { x: 5, y: 300 } }); soft(await page.locator(".top .me .pop").count(), "바깥을 누르면 닫힘").toBe(0);
  });

  test(`${T} 5 사용 안내: 메뉴마다 열어 하려는 일을 모두 눌러 봄 — 단계 글과 그림이 다 나옴 · 규칙 갈래 · 닫힘`, async ({ page }) => {
    test.setTimeout(600_000);
    await openAs(page, OWNER.email, `/#/${ws}/home`); await calm(page);
    const names = [...new Set((await links(page).allInnerTexts()).map((x) => x.trim()))];
    for (const n of names) {
      await goMenu(page, n);
      await page.getByRole("button", { name: "사용 안내", exact: true }).click();
      const d = page.getByRole("dialog", { name: "사용 안내" }), mine = d.locator(".gd-grp").first(), btn = mine.locator("button.gd-task"), k = await btn.count(); let clips = 0;
      soft(await mine.innerText({ timeout: 15_000 }), `${n}: 이 메뉴의 이름`).toContain(`이 메뉴 · ${n}`);
      for (let i = 0; i < k; i++) {
        await btn.nth(i).click(); const st = d.locator(".gd-step"); await expect(st.first()).toBeVisible();
        const v = st.locator("video"), m = await v.count(); clips += m;
        for (let j = 0; j < m; j++) { await v.nth(j).scrollIntoViewIfNeeded(); await expect.soft.poll(() => v.nth(j).evaluate((e) => (e as HTMLVideoElement).readyState >= 2 && (e as HTMLVideoElement).videoWidth > 0), { message: `${n} › ${i + 1}번째 일 ${j + 1}번째 그림`, timeout: 10_000 }).toBe(true); }
        soft(await d.getByText("그림을 불러오지 못했습니다").count(), `${n} › ${i + 1}번째 일`).toBe(0);
      }
      await d.getByRole("tab", { name: "규칙 · 셈 설명" }).click(); const t = await d.locator(".gd-topic").count();
      console.log(`[안내] ${ws} ${n}: 일 ${k} · 그림 ${clips} · 규칙 ${t}`);
      soft(k, `${n}: 하려는 일이 있음`).toBeGreaterThan(0);
      await page.keyboard.press("Escape"); await expect(d).toHaveCount(0);
    }
  });

  test(`${T} 6 접기: 화면 목록 접기 · 펴기가 새로 고침 뒤에도 그대로 · 휴대폰의 조건 줄 [바꾸기] · [접기]`, async ({ page }) => {
    await openAs(page, OWNER.email, `/#/${ws}/naesin`); await calm(page);
    const side = page.locator("aside.side"), w = async () => (await side.boundingBox())!.width, w0 = await w();
    await page.getByRole("button", { name: "화면 목록 접기" }).click(); await expect(side).toHaveClass(/mini/); await expect.poll(w).toBeLessThan(w0 / 2); await shot(page, `${T}6_접음`);
    await page.reload(); await calm(page); await expect(side, "새로 고침 뒤에도 접힘").toHaveClass(/mini/);
    await page.getByRole("button", { name: "화면 목록 펼치기" }).click(); await expect(side).not.toHaveClass(/mini/); await page.reload(); await calm(page); await expect(side).not.toHaveClass(/mini/); await expect.poll(w).toBe(w0);
    await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await calm(page);
    const sum = page.locator(".cond-sum"), f = page.locator(".cond-f"); await expect(sum).toBeVisible(); await expect(f).toBeHidden();
    await sum.click(); await expect(f).toBeVisible(); await expect(sum).toContainText("접기"); await shot(page, `${T}6_조건_펼침_390`); await sum.click(); await expect(f).toBeHidden(); await expect(sum).toContainText("바꾸기");
    const lst = page.getByRole("button", { name: "화면 목록", exact: true }); await lst.click(); await expect(side).toBeVisible(); await page.locator(".side-scrim").click({ position: { x: 380, y: 500 } }); await expect(lst).toBeVisible();
    await page.setViewportSize({ width: 1707, height: 897 });
  });

  test(`${T} 7 창: 고치다가 닫기 · Esc · 뒤로 가기는 먼저 물음 — 머무르면 쓴 글 그대로, 버리면 저장 안 됨 · 안 고쳤으면 안 물음`, async ({ page, request }) => {
    const id = (ws === "weiz" ? S.ids : S.idsB)[0], memo = async () => (await call(request, S.owner, "studentGet", { id }, ws)).student.memo ?? "", before = await memo();
    await openAs(page, OWNER.email, `/#/${ws}/students`); await calm(page); await page.goto(`/#/${ws}/students/${id}`); await calm(page);
    const edit = page.locator("main .head").getByRole("button", { name: "정보 고치기" }), d = page.getByRole("dialog", { name: "학생 정보 고치기" }), q = page.locator("dialog[open]").last();
    await edit.click(); await expect(d).toBeVisible(); await d.getByRole("button", { name: "취소", exact: true }).click(); await expect(d, "안 고쳤으면 안 물음").toHaveCount(0);
    const how: [string, () => Promise<unknown>][] = [["[취소]", () => d.getByRole("button", { name: "취소", exact: true }).click()], ["✕", () => d.locator(".dh button").last().click()], ["Esc", () => page.keyboard.press("Escape")], ["뒤로 가기", () => page.goBack().catch(() => null)]];
    await edit.click(); await d.getByLabel("메모", { exact: true }).fill("가상 쓰다 만 글");
    for (const [n, go] of how) {
      await go(); await expect(page.locator("dialog[open]"), `${n}: 묻는 창`).toHaveCount(2); const t = (await q.innerText()).replace(/\s+/g, " "); console.log(`[닫기 물음] ${ws} ${n}: ${t.slice(0, 160)}`);
      if (n === "[취소]") await shot(page, `${T}7_닫기_묻기`);
      await q.locator(".df button").first().click(); await expect(page.locator("dialog[open]")).toHaveCount(1); await expect(d.getByLabel("메모", { exact: true }), `${n} 뒤 머무름`).toHaveValue("가상 쓰다 만 글"); await expect(page).toHaveURL(new RegExp(`students/${id}`));
    }
    await page.goBack().catch(() => null); await expect(page.locator("dialog[open]")).toHaveCount(2); await q.locator(".df button.pri").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0); await expect(page, "버리면 앞 화면으로").toHaveURL(new RegExp(`#/${ws}/students(\\?.*)?$`)); expect(await memo()).toBe(before);
  });

  test(`${T} 8 연결: 메뉴마다 읽기가 끊기면 까닭과 [다시 시도] · 이어지면 그 자리에서 다시 받음`, async ({ page }) => {
    test.setTimeout(300_000);
    let cut = ""; await openAs(page, OWNER.email, `/#/${ws}/home`); await calm(page);
    await page.route(API, async (r) => { const a = (r.request().postDataJSON() as J | null)?.action; if (!cut || a === "me") return r.fallback(); return cut === "500" ? r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류" } }) : r.abort("internetdisconnected"); });
    const keys = MENUS.filter((m) => m.key !== "home" && want(S.me, ws).includes(m.name)).map((m) => m.key);
    for (const [i, k] of keys.entries()) {
      cut = i % 2 ? "500" : "cut"; await page.goto(`/#/${ws}/home`); await page.reload().catch(() => null); // 받아 둔 자료 없이
      cut = ""; await page.reload(); await calm(page); cut = i % 2 ? "500" : "cut";
      await page.goto(`/#/${ws}/${k}`); const again = page.getByRole("button", { name: /다시 시도|다시 불러오기/ }).first(), ok = await again.waitFor({ state: "visible", timeout: 12_000 }).then(() => true, () => false);
      const say = (await page.locator("main, #net").allInnerTexts()).join(" | ").replace(/\s+/g, " ");
      console.log(`[끊김 ${cut}] ${ws} ${k}: ${ok ? "다시 시도 있음" : "다시 시도 없음"} — ${say.slice(0, 260)}`);
      soft(ok, `${k}(${cut}): [다시 시도]`).toBe(true);
      soft(/없습니다\.?($| )/.test(say) && !/못했습니다|오류|끊/.test(say), `${k}(${cut}): 못 받은 것을 '없음'으로 보이지 않음`).toBe(false);
      if (i < 2) await shot(page, `${T}8_${k}_${cut}`);
      cut = ""; if (!ok) continue; await again.click(); await calm(page);
      await expect.soft(page.getByRole("button", { name: /다시 시도|다시 불러오기/ }), `${k}: 이어진 뒤 까닭이 사라짐`).toHaveCount(0, { timeout: 15_000 });
    }
  });

  test(`${T} 9 휴대폰(390): 메뉴마다 옆으로 넘치지 않음 · 학생을 찾아 메모를 고치고 저장`, async ({ page, request }) => {
    test.setTimeout(300_000); await page.setViewportSize({ width: 390, height: 844 });
    await openAs(page, OWNER.email, `/#/${ws}/home`); await calm(page);
    for (const m of MENUS.filter((x) => want(S.me, ws).includes(x.name))) {
      await page.goto(`/#/${ws}/${m.key}`); await calm(page); const o = await page.evaluate(() => document.documentElement.scrollWidth); console.log(`[390] ${ws} ${m.name}: 폭 ${o}`); soft(o, `${m.name}: 옆으로 안 넘침`).toBeLessThanOrEqual(390);
      await shot(page, `${T}9_${m.key}_390`);
    }
    const id = (ws === "weiz" ? S.ids : S.idsB)[1], name = (await call(request, S.owner, "studentGet", { id }, ws)).student.name as string;
    await page.goto(`/#/${ws}/students`); await calm(page); await page.locator("main").getByRole("button", { name: /바꾸기$/ }).first().click(); await page.getByRole("searchbox").or(page.locator("main input[type=search], main input[placeholder*='검색']")).first().fill(name);
    await page.getByRole("link", { name, exact: true }).first().click(); await calm(page); await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
    const d = page.getByRole("dialog", { name: "학생 정보 고치기" }); await d.getByLabel("메모", { exact: true }).fill(`가상 휴대폰 메모 ${T}`); await shot(page, `${T}9_고치기창_390`); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0);
    expect((await call(request, S.owner, "studentGet", { id }, ws)).student.memo).toBe(`가상 휴대폰 메모 ${T}`);
  });

  test(`${T} 10 주소: 받은 주소로 들어와 로그인하면 바로 그 화면 · 새로 고침 그대로 · 없는 화면/학생/메뉴는 까닭 · 옛 주소는 새 자리`, async ({ browser }) => {
    const id = (ws === "weiz" ? S.ids : S.idsB)[0], ctx = await browser.newContext({ viewport: { width: 1707, height: 897 } }), page = await ctx.newPage(); await prepare(page);
    await page.goto(`/#/${ws}/students/${id}`); await loginAs(page, OWNER.email, OWNER.name); await calm(page); await expect(page).toHaveURL(new RegExp(`#/${ws}/students/${id}`)); await expect(page.locator("main .head")).toContainText("가상");
    await page.reload(); await calm(page); await expect(page).toHaveURL(new RegExp(`#/${ws}/students/${id}`));
    for (const x of ["nope", "naesin/nope", "students/00000000-0000-4000-8000-000000000000", ws === "weiz" ? "class/999999" : "class", ws === "weiz" ? "mock/999999" : "mock", "record/nope", ws === "weiz" ? "daily" : "daily/nope"]) {
      await page.goto(`/#/${ws}/${x}`); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 }); await page.waitForTimeout(500);
      const say = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 200); console.log(`[없는 주소] ${ws}/${x} → ${page.url().replace(/^[^#]*/, "")}: ${say}`);
      soft(say.length, `${x}: 빈 화면이 아님`).toBeGreaterThan(10);
      if (x === "nope") await shot(page, `${T}10_없는주소`);
    }
    for (const [from, to] of [["scores/naesin", "naesin"], ["analysis/stats", "naesin/qstats"], ["admission", "record"], ["admission/essays", "essay"], ["admission/interviews", "interview"], ["bank", "home"], ["calendar", "home"]]) {
      await page.goto(`/#/${ws}/home`); await calm(page); await page.goto(`/#/${ws}/${from}`); await expect.soft(page, `옛 주소 ${from}`).toHaveURL(new RegExp(`#/${ws}/${to}(\\?|$)`));
    }
    await ctx.close();
  });
}

test("2 작업공간 바꾸기: 다른 작업공간의 홈으로 · 메뉴와 학생이 그 작업공간 것 · 새로 고침 그대로 · 뒤로 가기면 앞 작업공간", async ({ page, request }) => {
  await openAs(page, OWNER.email, "/#/weiz/students"); await calm(page);
  const tabs = page.locator(".ws-switch [role=tab]"); await tabs.nth(1).click(); await expect(page).toHaveURL(/#\/yonsei\/home$/); await calm(page); await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true"); await shot(page, "2_바꾼뒤");
  await page.reload(); await calm(page); await expect(page).toHaveURL(/#\/yonsei\/home$/);
  await links(page).filter({ hasText: /^\s*학생\s*$/ }).click(); await calm(page);
  const want = ((await call(request, S.owner, "studentList", {}, "yonsei")).rows as J[]).map((r) => r.name as string).sort();
  await expect.poll(async () => (await page.locator("main table tbody tr td:first-child").allInnerTexts()).map((x) => x.trim()).sort()).toEqual(want);
  await page.goBack(); await page.goBack(); await expect(page).toHaveURL(/#\/weiz\/students/); await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
});

test("3 로그인: 처음 온 계정은 승인 대기 → 승인되면 들어감 · 로그아웃하면 자료가 안 보임 · 차단된 계정은 안내", async ({ page, request }) => {
  await prepare(page); await page.goto("/"); await loginAs(page, PEND, "가상새샘");
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible(); await expect(page.locator(".gatebox")).toContainText(PEND); await shot(page, "3_승인대기");
  await call(request, S.owner, "userSave", { email: PEND, status: "approved", memberships: [{ workspace_id: "yonsei", area: "students", role: "viewer", center_ids: null }] });
  await page.getByRole("button", { name: "다시 확인" }).click(); await expect(page.locator("header.top")).toBeVisible({ timeout: 20_000 }); await expect(page).toHaveURL(/#\/yonsei\/home/);
  await page.goto("/#/yonsei/students"); await calm(page); await page.getByRole("button", { name: "내 계정" }).click(); await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible({ timeout: 20_000 }); await expect(page.locator("body")).not.toContainText("가상B학생1");
  await page.goto("/#/yonsei/students"); await page.reload(); await expect(page.getByRole("heading", { name: "로그인", exact: true }), "로그아웃 뒤 주소로 들어와도 로그인부터").toBeVisible({ timeout: 20_000 });
  const u = ((await call(request, S.owner, "userList")).users as J[]).find((x) => x.email === PEND)!;
  await call(request, S.owner, "userSave", { email: PEND, status: "blocked", ver: u.ver, memberships: [] });
  await loginAs(page, PEND, "가상새샘"); await expect(page.getByRole("heading", { name: "사용할 수 없는 계정" })).toBeVisible(); await shot(page, "3_차단");
});
