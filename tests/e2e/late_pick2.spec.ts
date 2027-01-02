// 저장이 끝나기 전에 다른 시험 · 다른 작업공간으로 옮기면(틀116): 줄 서 있던 저장과 뽑기가 누른 때의 자리로 끝까지 가고, 옮긴 자리의 표를 덮지 않는다.
//   모의고사 성적 붙여넣기 · 응시자 넣기, 일일보고 설정(둘째 칸 · 충돌 · 끊김), 합격 사례 뽑기. 앞 묶음(틀112~115)은 late_pick.spec.ts.
//   요청이나 답을 붙잡아 둔 채 옮기고 놓는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 late_pick2/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { addPromptsSql } from "./ai_prompts";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";
import { calYear } from "./naesin_year";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("late_pick2");
const year = calYear;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);

/** 이 동작의 첫 요청을 붙잡아 둔다. go() 뒤에 답을 준다(cut = 놓을 때 끊음). n = 붙잡은 수 */
async function hold(page: Page, action: string, cut = false): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J)?.action !== action || h.n) return r.fallback();
    h.n++;
    if (cut) { await gate; return r.abort("internetdisconnected"); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "요청을 붙잡음").toBe(1);
/** 놓은 뒤 답이 화면에 다 닿게 */
const after = async (page: Page) => { await page.waitForTimeout(1500); await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0, { timeout: 40_000 }); await page.waitForTimeout(300); };
async function write(c: Locator, v: string): Promise<void> { await c.fill(v); await c.blur(); }
async function pasteAt(page: Page, c: Locator, text: string): Promise<void> {
  await c.focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
}
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('scores_mock','daily','admission')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [i, n] of [[1, "늦음모하나"], [2, "늦음모두리"]] as const) {
    const sid = (await call("studentSave", { name: n, center_id: S.cid })).id, id = S[`m${i}`] = (await call("mockCreate", { school_year: 2028, round: i, title: `가상 늦음 ${i}차` })).id;
    const g = await call("mockGet", { id }), it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
    await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: i, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: it([["1", "대수", 10], ["2", "기하", 10]]), sci: it([["1", "물리", 10]]) }, cutoffs: [] });
    await call("mockTakerAdd", { id, student_ids: [sid] });
  }
  S.extra = (await call("studentSave", { name: "늦음모더하기", center_id: S.cid })).id;
});
test.afterAll(() => S.rq?.dispose());

test("모의고사 성적 입력: 붙여넣고 곧바로 다른 시험으로 옮겨도 옮긴 시험의 응시자가 보임", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.m1}/input`, 60_000);
  await expect(page.locator(".main")).toContainText("늦음모하나");
  const h = await hold(page, "mockPaste");
  await pasteAt(page, page.getByLabel(/늦음모하나.*수학 1번/).first(), "7\t8"); await held(h);
  await hash(page, `/weiz/mock/${S.m2}/input`);
  await expect(page.locator(".main")).toContainText("늦음모두리", { timeout: 40_000 });
  h.go(); await after(page);
  await shot(page, "6_모의붙여넣기_답온뒤");
  expect.soft(await page.locator(".main").innerText(), "옮긴 시험의 응시자").toContain("늦음모두리");
  expect.soft(await page.locator(".main").innerText(), "앞 시험의 응시자는 없음").not.toContain("늦음모하나");
});

test("모의고사 칸: 옮긴 뒤 '다른 분이 바꿔 저장하지 않았습니다'는 답이 오면 붉은 알림, 돌아와 그 칸을 다시 저장하면 걷힘(옆 칸을 저장한 것으로는 남음) — 점수 · 학년 · 설정", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.m1}/input`, 60_000);
  const main = page.locator(".main"), red = page.locator("#toasts .toast.bad", { hasText: "그사이 다른 분이 이 칸을 바꿔 저장하지 않았습니다." });
  const to = async (n: 1 | 2, tab = "input") => { await hash(page, `/weiz/mock/${S[`m${n}`]}/${tab}`); await expect(main).toContainText(tab === "input" ? (n === 1 ? "늦음모하나" : "늦음모두리") : "시행일", { timeout: 40_000 }); await page.waitForTimeout(800); };
  const g = await call("mockGet", { id: S.m1 }), t = g.takers[0], item = g.items.math[0];
  const m1 = page.getByLabel(/늦음모하나.*수학 1번/).first(), m2 = page.getByLabel(/늦음모하나.*수학 2번/).first(), gr = page.getByLabel(/늦음모하나.*학년/).first();
  const title = page.getByLabel("시험 이름", { exact: true }).first(), day = page.getByLabel(/시행일/).first();
  const go = async (action: string, other: () => Promise<unknown>, mine: () => Promise<void>, back: () => Promise<void>, near: () => Promise<void>, again: () => Promise<void>) => {
    await other(); // 다른 분이 그사이 바꿈(화면은 아직 옛 값)
    const h = await hold(page, action); await mine(); await held(h);
    await to(2); h.go(); await expect(red, `${action}: 붉은 알림`).toHaveCount(1); await page.unrouteAll({ behavior: "ignoreErrors" });
    await back(); await near(); await after(page); await expect(red, `${action}: 옆 칸 저장으로는 남음`).toHaveCount(1);
    await again(); await after(page); await expect(red, `${action}: 그 칸이 저장되면 걷힘`).toHaveCount(0);
  };
  await go("mockCell", () => call("mockCell", { id: S.m1, attempt_id: t.id, item_id: item.id, value: "3", from: t.m[0], soft: true }), () => write(m1, "5"), () => to(1), () => write(m2, "4"), () => write(m1, "6"));
  const now = (await call("mockGet", { id: S.m1 })).takers[0];
  await go("mockTakerSave", () => call("mockTakerSave", { id: S.m1, attempt_id: now.id, ver: now.ver, grade: "초6" }), async () => { await gr.selectOption("중3"); }, () => to(1), () => write(m2, "6"), async () => { await gr.selectOption("중1"); });
  await to(1, "settings"); const was = await title.inputValue();
  await go("mockExamCell", () => call("mockExamCell", { id: S.m1, field: "title", value: "가상 남이 바꾼 이름", from: was }), () => write(title, "가상 내 이름"), () => to(1, "settings"), () => write(day, "2026-11-08"), () => write(title, "가상 다시 쓴 이름"));
  const end = await call("mockGet", { id: S.m1 }); expect([end.takers[0].m[0], end.takers[0].grade, end.exam.title]).toEqual([6, "중1", "가상 다시 쓴 이름"]);
});

test("모의고사 응시자 넣기: 넣는 답이 오기 전에 다른 시험으로 옮겨도 옮긴 시험의 표가 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.m1}/input`, 60_000);
  await page.getByRole("button", { name: /학생 넣기/ }).first().click();
  const d = page.getByRole("dialog", { name: "학생 넣기" });
  await d.getByLabel("이름 검색").fill("늦음모더하기"); await d.getByRole("button", { name: "검색", exact: true }).click();
  await d.locator("label.item", { hasText: "늦음모더하기" }).locator("input").check();
  const h = await hold(page, "mockTakerAdd");
  await d.getByRole("button", { name: "1명 넣기" }).click(); await held(h);
  await hash(page, `/weiz/mock/${S.m2}/input`);
  // 보내는 중이라 묻는다 → [옮기기]를 눌러 정말 옮긴다(전에는 물음에 답하지 않아 옮기지 않은 채 통과했다)
  await page.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "옮기기", exact: true }).click(); await expect(page.locator(".main")).toContainText("늦음모두리", { timeout: 40_000 });
  h.go(); await after(page);
  await shot(page, "2_응시자넣기_답온뒤");
  const names = await page.locator(".main").innerText(); await expect(page).toHaveURL(new RegExp(`/mock/${S.m2}/`));
  expect.soft(names).toContain("늦음모두리"); expect.soft(names).not.toContain("늦음모더하기"); // 옮긴 시험의 응시자만
  expect([((await call("mockGet", { id: S.m1 })).takers as J[]).length, ((await call("mockGet", { id: S.m2 })).takers as J[]).length], "앞 시험에만 넣음").toEqual([2, 1]);
});

test("일일보고 설정: 두 칸을 잇달아 고치고 곧바로 다른 작업공간으로 옮겨도 둘 다 고친 작업공간에 저장", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/daily/settings", 60_000);
  const help = page.getByLabel("유형 안내 글"), fee = page.getByLabel("진단비 기본 금액");
  const sent: string[] = [];
  page.on("request", (q) => { if (q.url().startsWith(API) && q.method() === "POST") { const b = q.postDataJSON() as J; if (b?.action === "dailySettingsSave") sent.push(b.ws); } });
  const h = await hold(page, "dailySettingsSave");
  await write(help, "가상 안내 글 B"); await held(h);
  await write(fee, "77000");
  await hash(page, "/weiz/home"); await page.waitForTimeout(800);
  h.go(); await after(page); await after(page);
  await shot(page, "8_일일설정_작업공간바꿈");
  const b = (await call("dailySettingsGet", {}, "yonsei")).settings as J;
  expect.soft(sent, "두 저장 모두 고친 작업공간으로").toEqual(["yonsei", "yonsei"]);
  expect.soft([b.type_help, b.diag_fee], "고친 작업공간에").toEqual(["가상 안내 글 B", 77000]);
});

test("일일보고 설정: 옮긴 뒤에 저장이 끊기면 어느 작업공간의 무엇이 저장되지 않았는지 알림", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/daily/settings", 60_000);
  const h = await hold(page, "dailySettingsSave", true);
  await write(page.getByLabel("진단비 기본 금액"), "88000"); await held(h);
  await hash(page, "/weiz/home"); await page.waitForTimeout(1500);
  h.go(); await after(page);
  await shot(page, "4_일일설정_끊긴뒤");
  await expect(page.locator("#toasts")).toContainText(/일일보고 설정\] 진단비 기본 금액을 저장하지 못했습니다/);
  await page.unrouteAll({ behavior: "wait" }); await hash(page, "/yonsei/daily/settings");
  await expect(page.getByLabel("진단비 기본 금액"), "돌아오면 쓴 값이 남아 있음").toHaveValue(/88,?000/, { timeout: 40_000 });
  await page.locator("button.savest").filter({ hasText: "저장 안 됨" }).first().click(); await after(page);
  expect(((await call("dailySettingsGet", {}, "yonsei")).settings as J).diag_fee).toBe(88000);
});

test("문장 모으기: 뽑는 사이 다른 작업공간으로 옮겨도 남은 파일까지 연 작업공간으로", async ({ page }) => {
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`); // 문장 모으기 잠금을 푸는 가짜 값
  sql(addPromptsSql("weiz", ["pdf", "common", "area1", "area2", "area3"]));
  sql(`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by)
    select 'weiz', 'gifted_doc', n, '가상중', 'exemplars', '170000000000' || i || '_cccccccccccc.pdf', 1000, 'done', repeat('가상 생기부 글자 ', 40), '${OWNER}' from unnest(array['가상갑','가상을','가상병']) with ordinality as t(n, i)`);
  const sent: string[] = []; let n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J, a = b.action as string;
    if (["admExExtractStart", "admExJobGet"].includes(a)) sent.push(`${a}:${b.ws}`);
    if (a === "admExExtractStart") { n++; await gate; return r.fulfill({ json: { ok: true, job_id: `00000000-0000-4000-8000-00000000000${n}` } }); }
    if (a === "admExJobGet") return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "ex_extract", status: "done", step: 2, steps: 2, message: "", error: null, result: { added: 0, skipped: 0 } } } });
    return r.fallback();
  });
  await openAs(page, OWNER, "/#/weiz/record/exemplars", 60_000);
  const card = page.getByLabel("문장 모을 파일 고르기");
  await expect(card.getByRole("checkbox", { name: / 고르기$/ }), "목록을 받음").toHaveCount(3, { timeout: 40_000 });
  await card.getByRole("button", { name: "전체 고르기" }).click(); await card.getByRole("button", { name: "고른 3명 문장 모으기" }).click();
  await page.getByRole("dialog", { name: "문장 모으기" }).getByRole("button", { name: "확인" }).click();
  await expect.poll(() => n, { message: "두 파일을 문장 모으는 중", timeout: 40_000 }).toBe(2);
  await hash(page, "/yonsei/home"); await page.waitForTimeout(1000);
  free();
  await expect.poll(() => sent.filter((x) => x.startsWith("admExExtractStart")).length, { timeout: 30_000 }).toBe(3);
  await after(page); await shot(page, "5_합격사례_옮긴뒤");
  expect(sent.filter((x) => !x.endsWith(":weiz")), "모두 연 작업공간으로").toEqual([]);
});
