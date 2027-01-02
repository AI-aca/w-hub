// 홈 낱말 묶음(총괄 결정 2026-12-29): 판 · 할 일 · 보기만 묶음 · 이어서 하기의 글. 서버 답은 실제 것을 쓰고, 보기만 묶음만 가상 답을 더한다. 자료는 모두 가상
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  // '생기부 · 진단할 학생' 묶음에 뜰 가상 학생: 생기부 파일은 있고 진단은 없음
  for (const [ws, c] of [[S.wsA, S.cA], [S.wsB, S.cB]]) {
    const id = (await call(request, owner, "studentSave", { name: "가상대기", center_id: c, school_name: "가상대기중학교" }, ws)).id;
    await call(request, owner, "studentTrackSave", { student_id: id, school_year: 2028 }, ws);
    sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
      values ('${id}', 'C', '${id}/1_C_wait.pdf', '[생기부] 가상.pdf', 1000, '가상 생기부 글자', now(), '${OWNER.email}', now())`);
  }
});
test.beforeEach(async ({ page }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(45_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
});
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/home_words/${n}.png` }); };
const home = async (page: Page, ws = S.wsA) => {
  await page.goto(`/#/${ws}/home`);
  await expect(page.locator(".home-todo")).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};

test("판 · 할 일: 무엇을 센 수인지, 줄 끝은 모두 '가기', 앞 말은 셋, 머리는 '모두 n건'", async ({ page }) => {
  await home(page);
  await shot(page, "1_홈");
  await prPhoto(page, 841, "home");
  await prPhoto(page, 841, "home-1280", 1280);
  const main = page.locator(".main");
  await expect(main).not.toContainText(/전 센터|남은 \d|묶음 ·|차례대로|실전특강 성적 미입력|실패한 AI 작업|최근 모의고사 응시|이번 주 입력/);
  await expect(page.locator('.hm-prog .pg[data-key="weekly"] .pg-k')).toHaveText("이번 주 주간 기록 쓴 수업");
  await expect(page.locator(".ht-sum")).toHaveText(/^모두 [\d,]+건$/);
  const g = page.locator(".home-todo .ht-g");
  expect(await g.count(), "할 일 묶음이 있어야 뜻이 있다").toBeGreaterThan(0);
  for (const w of await g.locator(".ht-u").allInnerTexts()) expect(["급함", "이번 주", "밀린 입력", "천천히"]).toContain(w);
  for (const w of await g.locator(".ht-go").allInnerTexts()) expect(w).toBe("가기");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "2_홈_1280");
});

test("보기만 묶음: '다른 분이 할 일(보기만)', AI 줄의 앞 말은 '이번 주'", async ({ page }) => {
  const go = { menu: "class", screen: "status", params: { term_id: 1 } };
  const todo = (key: string, title: string, view?: true) => ({ key, title, total: 1, items: [{ text: "가상줄", sub: "가상", go }], more: go, ...(view ? { view } : {}) });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "homeData") return r.fallback();
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ws: S.wsA, today: "2026-12-16", cards: [], recent: [], todos: [todo("ai_fail", "AI가 못 끝낸 일"), todo("weekly_missing", "주간 기록 안 쓴 수업", true)] }) });
  });
  await page.goto(`/#/${S.wsA}/students`);
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생");
  await page.reload(); // 로그인하며 받아 둔 홈 자료 대신 가상 답을 받게
  await home(page);
  await expect(page.locator(".ht-view h3")).toHaveText("다른 분이 할 일(보기만)");
  await expect(page.locator('.ht-g[data-key="ai_fail"] .ht-u')).toHaveText("이번 주");
  await expect(page.locator('.ht-g[data-key="weekly_missing"] .ht-n')).toHaveText("1개");
  await shot(page, "3_보기만");
});

// 할 일 줄: 묶음 제목과 겹치는 말은 줄에 없고, 실제 자료의 줄은 폭 1707 · 1280 에서 끝까지 보인다. 넓은 글꼴(CI)은 글자 사이를 벌려 흉내
test("할 일 줄: 끝이 잘리지 않고 제목의 말을 되풀이하지 않음 · 경보는 며칠이 먼저", async ({ page }) => {
  await home(page);
  const row = (k: string) => page.locator(`.home-todo .ht-g[data-key="${k}"] .ht-list li:not([hidden]) .ht-tx>span`);
  for (const k of ["weekly_alerts", "weekly_focus", "admission", "adm_pass"]) await expect(row(k).first(), `${k} 줄이 있어야 뜻이 있다`).toBeVisible();
  for (const x of await row("weekly_alerts").allInnerTexts()) expect(x).toMatch(/^(\d+일 (지남|남음)|오늘까지) · \S/);
  for (const k of ["admission", "adm_pass"]) for (const x of await row(k).allInnerTexts()) expect(x).toMatch(/^\d{4}학년도$/);
  await expect(page.locator(".home-todo .ht-list")).not.toContainText([/조치 전|진단 전|안 넣은/]);
  await expect(page.locator('.ht-g[data-key="admission"] h4')).toHaveText("생기부 · 진단할 학생");
  for (const wide of [false, true]) {
    if (wide) await page.addStyleTag({ content: "*{letter-spacing:.08em}" });
    for (const w of [1707, 1280]) {
      await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
      await page.waitForTimeout(400);
      const cut = await page.locator(".home-todo .ht-list li:not([hidden]) .ht-tx>:is(b,span)").evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.textContent} ${e.clientWidth}<${e.scrollWidth}`));
      expect(cut, `폭 ${w}${wide ? " 넓은 글꼴" : ""}: 잘린 줄`).toEqual([]);
      if (!wide) await prPhoto(page, 965, w === 1707 ? "home-rows" : "home-rows-1280", w as 1707 | 1280);
    }
  }
});

test("할 일 줄: 이름 · 반 이름이 길면 다음 줄로 넘어가고 잘리지 않음(1280)", async ({ page }) => {
  const go = { menu: "class", screen: "alerts", params: { term_id: 1 } };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "homeData") return r.fallback();
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ws: S.wsA, today: "2026-12-16", cards: [], recent: [],
      todos: ["weekly_alerts", "weekly_focus", "weekly_missing"].map((key) => ({ key, title: key, total: 1, more: go, items: [{ text: "가상긴이름학생 (가상다른중학교) · 통합과학", sub: "105일 지남 · 가상 심화 과정 특별 1반", go }] })) }) });
  });
  await page.goto(`/#/${S.wsA}/students`);
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생");
  await page.reload();
  await home(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  // 이름도 덧글도 끝까지 보이고(말줄임 없음), '가기'는 글 옆에 그대로
  const row = page.locator('.ht-g[data-key="weekly_alerts"] .ht-list a');
  await expect(row).toContainText("105일 지남 · 가상 심화 과정 특별 1반");
  const m = await row.evaluate((e) => { const r = (q: string) => e.querySelector(q)!.getBoundingClientRect(), x = e.getBoundingClientRect(), t = r(".ht-tx"), g = r(".ht-go");
    return { cut: [...e.querySelectorAll(".ht-tx>*")].filter((q) => q.scrollWidth > q.clientWidth + 1 || getComputedStyle(q).textOverflow === "ellipsis").length, out: Math.max(0, Math.round(g.right - x.right)), side: g.left >= t.right - 1 && g.top < t.bottom }; });
  expect(m).toEqual({ cut: 0, out: 0, side: true });
  await shot(page, "4_긴이름_1280");
});

test("작업공간 B 홈: 할 일 묶음의 앞 말 · '가기' · 머리 '모두 n건' · 줄이 잘리지 않음 · 그 작업공간에 없는 메뉴(실전특강 · 모의고사)는 없음", async ({ page }) => {
  await home(page, S.wsB);
  const g = page.locator(".home-todo .ht-g"), row = page.locator('.ht-g[data-key="admission"] .ht-list li:not([hidden]) .ht-tx>span');
  await expect(page.locator(".ht-sum")).toHaveText(/^모두 [\d,]+건$/);
  await expect(page.locator('.ht-g[data-key="admission"] h4')).toHaveText("생기부 · 진단할 학생");
  for (const x of await row.allInnerTexts()) expect(x).toMatch(/^\d{4}학년도$/);
  for (const w of await g.locator(".ht-u").allInnerTexts()) expect(["급함", "이번 주", "밀린 입력", "천천히"]).toContain(w);
  for (const w of await g.locator(".ht-go").allInnerTexts()) expect(w).toBe("가기");
  await expect(page.locator(".main")).not.toContainText(/실전특강|모의고사|주간 기록/);
  for (const w of [1707, 1280] as const) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await page.waitForTimeout(400);
    const cut = await page.locator(".home-todo .ht-list li:not([hidden]) .ht-tx>:is(b,span)").evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.textContent} ${e.clientWidth}<${e.scrollWidth}`));
    expect(cut, `폭 ${w}: 잘린 줄`).toEqual([]);
    await prPhoto(page, 0, `home-b-${w}`, w);
  }
});
