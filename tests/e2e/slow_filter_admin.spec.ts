// 관리 메뉴를 답이 늦은 채 걷는다: 바뀐 내역의 조건을 잇달아 바꿈, 메뉴 켜기·끄기, 같은 학생 확인(한 건씩 · 여러 건 · 온라인 진단), AI 기능별 모델.
//   지금 고른 조건 · 지금 보는 건 · 친 글을 늦은 답이 바꾸지 않아야 한다. 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다(모델 이름만 저장).
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { type Held, holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const A = "weiz", B = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_filter_admin"), CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J, ws?: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); await rq.dispose();
  sql(`update core.workspace_areas set ready = true;
    insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 하나', jsonb_build_object('n', '가상하나' || g) from generate_series(1, 130) g;
    insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 둘', jsonb_build_object('n', '가상둘' || g) from generate_series(1, 3) g;
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중'), ('weiz', ${CA}, '누리중', '중'), ('weiz', ${CA}, '다솜고', '고');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', v.y, ${CA}, v.s, v.p, '수학', 'naesin.results:' || v.y || v.s || v.p from (values (2023, 1, '중간'), (2024, 1, '중간'), (2025, 1, '중간')) v(y, s, p);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (1, '가온', '20251중간', '중1', '가람중'), (2, '가온', '20251중간', '중2', '가람중'), (3, '나래', '20251중간', '중3', '가람중'), (4, '나래', '20251중간', '고1', '다솜고'),
                   (7, '라온', '20241중간', '중1', '가람중'), (8, '라온', '20251중간', '중1', '가람중'), (9, '사랑', '20231중간', '중2', '가람중'), (10, '사랑', '20241중간', '중2', '가람중')) v(i, n, e, g, sc)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.e join org.schools s on s.workspace_id = 'weiz' and s.name = v.sc;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r'
      from (values ('가온', 2025), ('가온', 2024), ('나래', 2023), ('나래', 2022), ('라온', 2024), ('라온', 2025), ('사랑', 2022), ('사랑', 2023)) v(n, g);
    with a as (insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', 2025) returning id) insert into bank.papers (workspace_id, assessment_id, name) select 'yonsei', id, '가상 진단 시험지' from a;
    insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
      select 'yonsei', v.n, 0, (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by sort, id limit 1), '가람중', 2025, 'test', 'test' from (values ('가온'), ('다온')) v(n);
    insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
      select p.assessment_id, v.n, '중1', '2025-05-01', 'submitted', 'legacy', 70, 100, '가상반', 'confirmed' from bank.papers p, (values ('가온'), ('다온')) v(n) where p.name = '가상 진단 시험지';
    insert into core.settings (key, value) values ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, ws = A) => apiCall(request, a, b, S.owner, ws); await page.setViewportSize({ width: 1707, height: 897 }); });

const enter = async (p: Page, path: string, ws = A) => { await openAs(p, OWNER, `/#/${ws}/admin/${path}`, 45_000); await listen(p); };
const to = async (p: Page, path: string, ws = A) => { await p.evaluate((u) => { location.hash = u; }, `#/${ws}/admin/${path}`); await p.waitForTimeout(300); };
const menu = (p: Page, n: string) => p.getByRole("link", { name: n, exact: true }).first(), toasts = (p: Page) => p.locator("#toasts"), pri = (p: Page, n: string | RegExp) => p.locator("dialog[open]").last().getByRole("button", { name: n }).last().click();
const logs = (p: Page) => p.locator(".log-card tbody tr"), slot = (p: Page) => p.locator(".mq-slot"), tab = (p: Page, n: RegExp) => p.getByRole("tab", { name: n }), side = (p: Page, n: string) => p.locator(".mq-list a").filter({ hasText: n });
const open = async (ws: string, src: string) => ((await call("mergeList", { source: src, done: false }, ws)).items as J[]).length;
const acts = (p: Page, n: RegExp) => p.locator(".mq-acts").getByRole("button", { name: n });

test("1 (321) 바뀐 내역: 받는 중에 종류 · 검색 · 작업공간을 잇달아 바꿈 · [이전 기록 더 보기]를 기다리며 바꿈 → 마지막 조건의 줄만", async ({ page }) => {
  await enter(page, "logs"); const kind = page.getByLabel("종류", { exact: true }), q = page.getByLabel("검색", { exact: true }); await expect(logs(page).first()).toBeVisible(LOAD);
  let h = await holdAnswers(page, ["logList"]); await kind.selectOption("가상 기록 하나"); await h.wait(1); await kind.selectOption("가상 기록 둘"); await h.wait(2); await q.pressSequentially("가상둘2"); await h.free(); await page.waitForTimeout(600); await expect.soft(q, "받는 동안 친 글").toHaveValue("가상둘2");
  await expect.soft(logs(page), "나중에 고른 종류의 줄만").toHaveCount(3); await q.press("Enter"); await expect.soft(logs(page)).toHaveCount(1, LOAD); await q.fill(""); await q.press("Enter");
  await kind.selectOption("가상 기록 하나"); await expect(page.getByTestId("log-more")).toBeEnabled(LOAD); h = await holdAnswers(page, ["logList"]); await page.getByTestId("log-more").click(); await h.wait(1); await kind.selectOption("가상 기록 둘"); await h.wait(2); await h.free(); await page.waitForTimeout(600); await expect.soft(logs(page), "앞 종류의 다음 장이 붙지 않음").toHaveCount(3); await expect.soft(page.getByTestId("log-more")).toHaveCount(0); await shot(page, "1_바뀐내역"); await quiet(page, "실패 글 없음");
});

test("1-2 (321) 바뀐 내역: 거른 목록을 받는 중에 메뉴를 다시 누름(조건 없는 주소) → 조건 칸은 '전체'이고 줄도 전체", async ({ page }) => {
  await enter(page, "logs"); const kind = page.getByLabel("종류", { exact: true }); await expect(logs(page).first()).toBeVisible(LOAD); const all = await page.getByTestId("log-count").innerText();
  const h = await holdAnswers(page, ["logList"]); await kind.selectOption("가상 기록 둘"); await h.wait(1); await menu(page, "바뀐 내역").click(); await page.waitForTimeout(500); await h.free(); await page.waitForTimeout(1500); await shot(page, "1_2_메뉴다시누름");
  console.log("1-2 주소", new URL(page.url()).hash, "· 종류 칸", JSON.stringify(await kind.inputValue()), "· 줄", await page.getByTestId("log-count").innerText(), "· 처음", all);
  const k = await kind.inputValue(); if (k) await expect.soft(logs(page)).toHaveCount(3); else await expect.soft(page.getByTestId("log-count"), "조건이 전체인데 거른 줄만 보이지 않음").toContainText("100건");
});

test("2 (326) 메뉴 켜기·끄기: 끄는 답이 늦은 사이 다른 관리 화면에 다녀옴 · 다른 줄은 잠김 → 누른 것만 꺼지고 위 띠도 맞음", async ({ page }) => {
  await enter(page, "areas"); const card = page.locator(".area-card").first(), row = (n: RegExp) => card.locator("tbody tr").filter({ has: page.locator("td", { hasText: n }) }).first(), sw = async (n: RegExp, b: string) => { await row(n).getByRole("button", { name: new RegExp(`${b}$`) }).click(); await page.locator("dialog[open]").getByRole("button", { name: b, exact: true }).click(); };
  await expect(row(/^모의고사/)).toContainText("켜짐", LOAD); const on = async () => ((await call("areaList")).areas as J[]).filter((x) => x.workspace_id === A && !x.ready).map((x) => x.area).sort();
  for (const [b, want, word] of [["이 메뉴 끄기", ["scores_mock"], "꺼짐"], ["이 메뉴 켜기", [], "켜짐"]] as [string, string[], string][]) {
    const h = await holdAnswers(page, ["areaReadySet"]); await sw(/^모의고사/, b); await h.wait(1); for (const x of (await card.getByRole("button").all()).slice(0, 3)) await expect.soft(x, "답을 기다리는 동안 잠김").toBeDisabled();
    await to(page, "users"); await to(page, "areas"); await h.free(); await expect.soft(row(/^모의고사/)).toContainText(word, LOAD); expect.soft(await on()).toEqual(want); await expect.soft(page.locator("header.top").getByRole("link", { name: "모의고사", exact: true })).toHaveCount(want.length ? 0 : 1, LOAD);
  }
  await quiet(page, "실패 글 없음"); await shot(page, "2_켠뒤");
});

test("3 (322) 같은 학생 확인 한 건씩: 정하는 답이 늦은 사이 다른 건 · [이미 정한 것] · 모의고사 탭으로 → 누른 건만 정해지고 간 곳에 그대로 · 되돌리기도", async ({ page }) => {
  await enter(page, "merge"); await expect(side(page, "사랑").first()).toBeVisible(LOAD); const before = await open(A, "naesin"), card = page.locator(".mq-card");
  await side(page, "사랑").first().click(); await expect(card.locator("h3")).toHaveText("사랑"); let h = await holdAnswers(page, ["mergeDecide"]); await acts(page, /^다른 학생으로 두기/).click(); await h.wait(1);
  await expect.soft(acts(page, /^다른 학생으로 두기/), "답을 기다리는 동안 잠김").toBeDisabled(); await side(page, "라온").last().click(); await expect(card.locator("h3")).toHaveText("라온"); const here = new URL(page.url()).hash; await h.free(); await expect(tab(page, /내신/)).toContainText(`아직 안 정한 것 ${before - 1}건`, LOAD); await page.waitForTimeout(500);
  await expect.soft(card.locator("h3"), "보던 건 그대로").toHaveText("라온"); expect.soft(new URL(page.url()).hash).toBe(here); expect.soft(await open(A, "naesin")).toBe(before - 1); await shot(page, "3_보던건");
  h = await holdAnswers(page, ["mergeDecide"]); await acts(page, /^다른 학생으로 두기/).click(); await h.wait(1); await page.getByRole("button", { name: /^이미 정한 것/ }).click(); await page.waitForTimeout(400); await h.free(); await expect(page.getByRole("button", { name: /^이미 정한 것/ })).toContainText("2건", LOAD); await expect.soft(page.getByRole("button", { name: /^이미 정한 것/ })).toHaveAttribute("aria-pressed", "true"); await expect.soft(page.locator(".mq-list a")).toHaveCount(2);
  h = await holdAnswers(page, ["mergeUndo"]); await side(page, "라온").first().click(); await card.getByRole("button", { name: /되돌리기/ }).first().click(); if (await page.locator("dialog[open]").count()) await pri(page, /되돌리기/); await h.wait(1); await tab(page, /모의고사/).click(); await page.waitForTimeout(400); await h.free(); await page.waitForTimeout(1200);
  expect.soft(new URL(page.url()).hash, "간 탭 그대로").toContain("s=mock"); expect.soft(await open(A, "naesin")).toBe(before - 1); await expect.soft(tab(page, /내신/)).toContainText(`아직 안 정한 것 ${before - 1}건`); await quiet(page, "실패 글 없음");
});

test("3-2 (322) 같은 학생 확인: 정하기 앞에 받기 시작한 목록이 늦게 옴 → 정한 건이 목록에 되살아나지 않음", async ({ page }) => {
  await enter(page, "merge"); await expect(side(page, "사랑").first()).toBeVisible(LOAD); const n = await open(A, "naesin");
  // 첫 목록 답을 붙든 채 탭을 오가 같은 갈래를 새로 받음 → 한 건을 정함 → 붙든 옛 목록이 옴
  let held: (() => void) | null = null, ok: () => void = () => {}, k = 0; const got = new Promise<void>((f) => { ok = f; }), gate = new Promise<void>((f) => { held = f; });
  await page.route("**/api", async (r) => { const b = r.request().postDataJSON?.() as J | null; if (b?.action !== "mergeList" || b.source !== "naesin" || b.done || k++) return r.fallback(); const x = await r.fetch(); ok(); await gate; await r.fulfill({ response: x }).catch(() => undefined); });
  await tab(page, /모의고사/).click(); await page.waitForTimeout(400); await tab(page, /내신/).click(); await got; await tab(page, /모의고사/).click(); await page.waitForTimeout(400); await tab(page, /내신/).click(); await page.waitForTimeout(600); await expect.soft(page.locator(".mq-list a"), "받는 중에는 옛 목록을 보이지 않음").toHaveCount(0); held!(); await expect(side(page, "사랑").first()).toBeVisible(LOAD); expect.soft(k, "같은 목록을 두 번 받지 않음").toBe(1);
  await side(page, "사랑").first().click(); await acts(page, /^다른 학생으로 두기/).click(); await expect(tab(page, /내신/)).toContainText(`아직 안 정한 것 ${n - 1}건`, LOAD); await page.waitForTimeout(1200); await shot(page, "3_2_옛목록이온뒤");
  await expect.soft(tab(page, /내신/), "옛 목록이 덮지 않음").toContainText(`아직 안 정한 것 ${n - 1}건`);
});

test("4 (323) 여러 건 한 번에 정하기 · 되돌리기: 답이 늦은 사이 다른 갈래 · 다른 관리 화면으로 → 고른 것만 정해지고 간 곳 그대로", async ({ page }) => {
  await enter(page, "merge"); const grp = page.getByTestId("mq-grp"), g = page.locator(".mq-list a").filter({ hasText: "같은 시험에 성적이 따로" }); await g.click(); await expect(grp).toBeVisible(LOAD); const n0 = await open(A, "naesin"), rows = await grp.locator("tbody tr").count(); await grp.locator("tbody tr").first().getByRole("checkbox").uncheck();
  let h: Held = await holdAnswers(page, ["mergeBulk"]); await grp.getByRole("button", { name: /건 정하기/ }).click(); await pri(page, "정하기"); await h.wait(1); for (const x of await grp.locator("tbody").getByRole("checkbox").all()) if (await x.isEnabled()) { console.log("4 답을 기다리는 동안 체크칸이 열려 있음"); break; }
  await to(page, "users"); await expect(page.locator(".main h1, main h1").first()).not.toHaveText("같은 학생 확인"); await h.free(); await page.waitForTimeout(1200); expect.soft(new URL(page.url()).hash, "간 화면 그대로").toContain("/admin/users"); expect.soft(await open(A, "naesin"), "체크를 푼 것은 남음").toBe(n0 - (rows - 1));
  await to(page, "merge"); await expect(tab(page, /내신/)).toContainText(`아직 안 정한 것 ${n0 - rows + 1}건`, LOAD); await expect.soft(slot(page), "방금 한 것을 되돌릴 수 있음").toContainText(`${rows - 1}건 정함`); await shot(page, "4_돌아온뒤");
  h = await holdAnswers(page, ["mergeBulkUndo"]); await slot(page).getByRole("button", { name: "되돌리기" }).click(); await pri(page, "되돌리기"); await h.wait(1); await side(page, "라온").or(side(page, "사랑")).first().click(); await h.free(); await expect(tab(page, /내신/)).toContainText(`아직 안 정한 것 ${n0}건`, LOAD); await expect.soft(page.locator(".mq-card h3")).toHaveText(/라온|사랑/); expect.soft(await open(A, "naesin")).toBe(n0); await quiet(page, "실패 글 없음");
});

test("5 (324) 온라인 진단 [같은 이름 검색] · 합치기: 답이 늦은 사이 다른 탭으로 → 간 곳 그대로 · 돌아오면 후보 · 고른 것만 이어짐", async ({ page }) => {
  await enter(page, "merge?s=diag", B); let h = await holdAnswers(page, ["mergeDiagFind"]); await page.getByRole("button", { name: "같은 이름 검색" }).dblclick(); await h.wait(1); expect.soft(h.hit.length).toBe(1); await tab(page, /내신/).click(); await page.waitForTimeout(400); await h.free(); await page.waitForTimeout(1000); expect.soft(new URL(page.url()).hash, "간 탭 그대로").not.toContain("s=diag");
  await expect.soft(tab(page, /온라인 진단/)).toContainText("아직 안 정한 것 2건"); await tab(page, /온라인 진단/).click(); const bulk = page.getByTestId("mq-bulk"); await expect(bulk.locator("tbody tr")).toHaveCount(2, LOAD); await bulk.locator("tbody tr").filter({ hasText: "다온" }).getByRole("checkbox").uncheck();
  h = await holdAnswers(page, ["mergeDiagLink"]); await bulk.getByRole("button", { name: "고른 1건 합치기" }).click(); await pri(page, "합치기"); await h.wait(1); await page.getByRole("button", { name: /^이미 정한 것/ }).click(); await page.waitForTimeout(400); await h.free(); await expect(page.locator(".mq-list a")).toHaveCount(1, LOAD); await expect.soft(page.locator(".mq-list a")).toContainText("가온"); await expect.soft(page.getByRole("button", { name: /^이미 정한 것/ })).toHaveAttribute("aria-pressed", "true"); expect.soft(await open(B, "diag")).toBe(1); await quiet(page, "실패 글 없음"); await shot(page, "5_이은뒤");
});

test("6 AI 기능별 모델: 저장 답이 늦은 사이 칸이 잠김 · 다른 화면으로 가려 하면 기다림 → 저장한 값 그대로 · 간 화면에서 물음 없음", async ({ page }) => {
  await enter(page, "settings"); const card = page.locator('[aria-label="AI 기능별 모델"]').first(), box = card.getByRole("textbox", { name: / 모델 차례$/ }); await expect(box.first()).toBeVisible(LOAD); const [n1, n2] = [(await box.nth(0).getAttribute("aria-label"))!, (await box.nth(1).getAttribute("aria-label"))!], b = (n: string) => card.getByRole("textbox", { name: n, exact: true });
  await b(n1).fill("fake-fast"); const h = await holdAnswers(page, ["aiModelsSave"]); await card.getByRole("button", { name: "저장", exact: true }).click(); await page.waitForTimeout(500); if (!h.hit.length) await pri(page, /저장/); await h.wait(1).catch(() => undefined); await expect.soft(b(n2), "답을 기다리는 동안 잠김").toBeDisabled();
  await to(page, "users"); await page.waitForTimeout(500); const ask = page.locator("dialog[open]"); console.log("6 옮길 때:", await ask.count() ? (await ask.last().innerText()).replace(/\s+/g, " ") : "물음 없음", "·", new URL(page.url()).hash); await shot(page, "6_옮기려할때");
  await h.free(); await page.waitForTimeout(1500); if (await ask.count()) { await expect.soft(ask.last(), "이미 저장된 것을 '없어집니다'라고 묻지 않음").not.toContainText("없어집니다"); await page.keyboard.press("Escape"); }
  await to(page, "settings"); await expect.soft(b(n1)).toHaveValue("fake-fast", LOAD); await b(n2).fill("fake-lite"); await card.getByRole("button", { name: "저장", exact: true }).click(); await page.waitForTimeout(800); if (await page.locator("dialog[open]").count()) await pri(page, /저장/); await expect(toasts(page)).toContainText("AI 모델을 저장했습니다", LOAD);
  const f = (await call("aiModels")).features as J[], of = (n: string) => f.find((x) => `${x.group} ${x.name} 모델 차례` === n)!.models; expect.soft([of(n1), of(n2)]).toEqual([["fake-fast"], ["fake-lite"]]);
});
