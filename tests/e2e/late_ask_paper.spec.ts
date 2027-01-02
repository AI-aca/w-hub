// 기출 분석 · 내신 설정: 단추를 누르거나 붙여넣고 답을 기다리는 사이 다른 메뉴로 옮기면, 늦게 온 답이 옮겨 간 화면 위에 창을 띄우지 않는다(할 일 142번).
//   같은 화면에 있으면 전처럼 창이 뜬다. 하지 않았으면 서버 값도 그대로다. 엑셀로 넣기(고른 파일을 잃음)와 기록 가져오기(나눠 넣다 가운데서 멈춤)만은 옮긴 화면에서도 묻는다.
//   걸음마다 시험 하나(학년 · 학기 · 시험). 자료는 모두 지어낸 것.
import { type Locator, type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { homepageOn } from "./homepage_on";
import { naesinYear as year } from "./naesin_year";
import { call, expect, hash, held, hold, OWNER, S, setup, sql } from "./naesin_ways_kit";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const SCH = "가상길중", TOLD = /화면을 옮기셔서/;
const key = (g: number, e: string, y = year) => ({ school_id: S.sch[SCH], school_year: y, subject: "수학", grade: g, semester: Number(e[0]), period: e.slice(2) });
const url = (tab: string, g: number, e: string) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch[SCH]), g: String(g), e })}`;
/** 그 시험의 문항을 이 글들로(다른 분이 다른 길로 저장한 것도 이것으로) */
const put = (g: number, e: string, texts: string[], y = year) => call("anaSave", { ...key(g, e, y), base: 0, force: true, comment: "", questions: texts.map((content, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content })) });
const qs = async (g: number, e: string, y = year): Promise<J[]> => (await call("anaSheet", key(g, e, y))).questions as J[];
const texts = async (g: number, e: string, y = year): Promise<string[]> => (await qs(g, e, y)).map((x) => x.content);
const box = (page: Page, n: number) => page.getByRole("table", { name: "문항 입력 표" }).getByLabel(`${n}번째 줄 세부 내용`);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true }), said = (page: Page) => page.locator("#toasts");
const shut = (d: Locator, name: string) => d.getByRole("button", { name, exact: true }).last().click(); // [닫기]는 창 머리의 ✕ 도 같은 이름이라 아래 단추를
/** 학생 메뉴로 옮긴다. 저장하는 창이 열려 있으면 '옮길까요?'에 [옮기기] */
async function leave(page: Page): Promise<void> {
  await hash(page, "/#/weiz/students"); await page.waitForTimeout(400);
  const go = dlg(page, "화면을 옮길까요?").getByRole("button", { name: "옮기기", exact: true }); if (await go.count()) await go.click();
  await expect(page).toHaveURL(/#\/weiz\/students/); await expect(page.getByRole("group", { name: "시험", exact: true }), "누른 화면을 떠남").toHaveCount(0);
}
/** 답을 놓은 뒤 옮긴 화면에 아무 창도 뜨지 않는다 */
const none = async (page: Page) => { await page.waitForTimeout(1200); await expect(page.locator("dialog[open]")).toHaveCount(0); await expect(page).toHaveURL(/#\/weiz\/students/); };
/** "옮겨도 저장은 끝까지 됩니다"라고 알린 뒤 막힌 일: 시험 이름이 붙은 알림이 다른 화면으로 더 옮겨도 [닫기]까지 남고, 공용 알림 · 실패 띠가 같은 일을 또 알리지 않는다(총괄 01-02) */
async function kept(page: Page, g: number, e: string, what: string | RegExp): Promise<void> {
  const t = said(page).locator(".toast").filter({ hasText: `${SCH} ${g}학년 ${e.replace("-", "학기 ")} 수학` }); await expect(t).toHaveCount(1); await expect(t).toContainText(what); await expect(t).toContainText("그 시험으로 돌아가");
  if (g === 2) for (const w of [1707, 1280] as const) await prPhoto(page, 9016, `kept-${w}`, w);
  await page.waitForTimeout(3500); await hash(page, "/#/weiz/home"); await expect(page).toHaveURL(/#\/weiz\/home/); await page.waitForTimeout(500); await expect(t, "더 옮겨도 남음").toBeVisible();
  await expect(said(page)).not.toContainText("하려던 일은 하지 않았습니다"); await expect(page.locator(".net-band")).toHaveCount(0); await t.getByRole("button", { name: "알림 닫기" }).click(); await expect(t).toHaveCount(0);
}
/** 지어낸 답을 붙잡아 둔다 */
async function grip(page: Page, action: string, json: J, status = 200): Promise<{ n: number; go: () => void }> {
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== action || h.n) return r.fallback(); h.n++; await gate; return r.fulfill({ status, json: { ok: status === 200, ...json } }).catch(() => {}); });
  return h;
}
/** 5초마다의 확인이 다른 분의 고침을 먼저 알려 주지 않게 */
const still = (page: Page) => page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "anaStamp") return; return r.fallback(); });
const pasteAt = (at: Locator, t: string) => at.evaluate((el, x) => { const d = new DataTransfer(); d.setData("text/plain", x); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, t);
const DRAFT = { questions: [{ no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: "가상 초안", note: "" }], comment: "", author: "" };
/** 검수를 기다리는 분석 하나 */
const run = (g: number, e: string, mode = "full") => sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, mode, draft, draft_ver) values ('weiz', ${S.sch[SCH]}, ${year}, '수학', ${g}, ${e[0]}, '${e.slice(2)}', '{}'::jsonb, 'review', '${mode}', ${mode === "full" ? `'${JSON.stringify(DRAFT)}'::jsonb` : "null"}, 1)`);
/** 그 분석에 읽은 원문 한 쪽(문항 하나) */
function script(): void {
  const id = "(select id from exam_analysis.ai_runs)", transcript = JSON.stringify({ questions: [{ number: "1", points: "4", blocks: [{ type: "text", text: "가상 원문" }] }] });
  sql(`with f as (insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) values (${id}, 1, 'png', 'ana', '가상/늦은물음.png') returning id)
    insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status, transcript) select ${id}, f.id, 1, 'f1p1', '가상/t.jpg', '가상/i.jpg', 'read', '${transcript}'::jsonb from f`);
}

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  for (const [kind, name] of [["form", "객관식"], ["difficulty", "중"]]) await call("anaCodesSave", { kind, subject: "수학", level: "중", names: [name] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`); // 가짜 저장소는 DB 를 지워도 남아 있다
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${[["common", "가상 공통"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", "<<EX_READ>>{}<<END>>"], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]].map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c}', 'owner@test.kr')`).join(", ")}`);
});
test.beforeEach(() => sql("delete from exam_analysis.ai_runs"));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" })); // 남은 요청이 다음 시험의 실패로 잡히지 않게
test.afterAll(() => S.rq?.dispose());

for (const [why, title, first, go] of [["다른 분이 먼저 고쳤다", "다른 분이 먼저 고쳤습니다", "처음 문항", "그래도 넣기"], ["적어 둔 메모가 없어진다", "적어 둔 메모가 없어집니다", "처음 문항\n[메모] 적어 둔 것", "메모 없이 저장"]] as const) test(`엑셀로 넣기 [적용]: ${why}는 답이 늦은 사이 옮겨도 시험 이름과 함께 묻고, [${go}]면 그 시험에 들어간다(고른 파일이 말없이 버려지지 않음)`, async ({ page }) => {
  const memo = first.includes("[메모]"), now = memo ? [first] : ["다른 분 문항"]; await put(1, "1-중간", [first]); await openAs(page, OWNER, url("qinput", 1, "1-중간"), 30_000); await expect(box(page, 1)).toHaveValue(/^처음 문항/); await still(page);
  const head = ["학교", "학기", "중간/기말", "학년", "번호", "문항 내용", "형태", "유형", "단원", "난이도"], buffer = Buffer.from(xlsxBytes([{ name: "문항", rows: [head, [SCH, `${year}학년도 1학기`, "중간", "1", "1", "엑셀 문항", "객관식", "", "", "중"]] }]));
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
  await fc.setFiles({ name: "가상.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  const ok = dlg(page, "엑셀로 넣기").getByRole("button", { name: "적용" }), ask = dlg(page, title); await expect(ok).toBeEnabled(); if (!memo) await put(1, "1-중간", now);
  const a = await hold(page, "anaUpload"); await ok.click(); await held(a); a.go(); await expect(ask, "같은 화면이면 물음").toBeVisible(); await shut(ask, "취소"); await expect(ask).toHaveCount(0);
  const b = await hold(page, "anaUpload"); await ok.click(); await held(b); await leave(page); b.go(); await expect(ask, "옮긴 화면에서도 물음").toContainText(`${SCH} 1학년 1학기 중간 수학`); expect(await texts(1, "1-중간")).toEqual(now);
  for (const w of [1707, 1280] as const) await prPhoto(page, 9016, `excel-${memo ? "memo" : "other"}-${w}`, w);
  await shut(ask, go); await expect.poll(() => texts(1, "1-중간")).toEqual(["엑셀 문항"]); await expect(said(page)).not.toContainText(TOLD); await expect(page).toHaveURL(/#\/weiz\/students/);
});

test("문항 리포트 [홈페이지로 보내기]: 나갈 표를 받는 사이 옮기면 보내는 창이 뜨지 않는다", async ({ page }) => {
  await put(1, "1-기말", ["보낼 문항"]); await homepageOn(page); await openAs(page, OWNER, url("qreport", 1, "1-기말"), 30_000);
  const btn = page.getByRole("button", { name: "홈페이지로 보내기" }), d = dlg(page, "홈페이지로 보내기"); await expect(btn).toBeEnabled();
  const a = await hold(page, "anaPushPreview"); await btn.click(); await held(a); a.go(); await expect(d).toContainText("1문항"); await shut(d, "취소"); await expect(d).toHaveCount(0);
  const b = await hold(page, "anaPushPreview"); await btn.click(); await held(b); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD);
  await hash(page, url("qreport", 1, "1-기말")); await expect(btn, "돌아오면 다시 누를 수 있음").toBeEnabled();
});

for (const [what, tab, action] of [["문항 리포트", "qreport", "anaGet"], ["출제 통계", "qstats", "anaStats"]] as const) test(`${what} [보기·인쇄]: 종이를 만드는 사이 옮기면 옮긴 화면 위에 종이 창이 열리지 않는다`, async ({ page }) => {
  await put(1, "1-기말", ["종이에 나갈 문항"]); await openAs(page, OWNER, url(tab, 1, "1-기말"), 30_000); const btn = page.getByRole("button", { name: "보기·인쇄", exact: true }), d = page.locator("dialog.pv"); await expect(btn).toBeEnabled();
  const a = await hold(page, action); await btn.click(); await held(a); a.go(); await expect(d, "같은 화면이면 열림").toBeVisible({ timeout: 20_000 }); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0); await expect(btn).toBeEnabled();
  const b = await hold(page, action); await btn.click(); await held(b); await leave(page); b.go(); await page.waitForTimeout(3000); await none(page);
  await hash(page, url(tab, 1, "1-기말")); await expect(btn, "돌아오면 다시 누를 수 있음").toBeEnabled();
});

test("검수 중 [원문 보기·고치기]: 원문을 받는 사이 옮기면 원문 창이 뜨지 않는다", async ({ page }) => {
  run(1, "2-중간"); script();
  await openAs(page, OWNER, url("qinput", 1, "2-중간"), 30_000); const btn = page.getByRole("button", { name: "원문 보기·고치기" }), d = dlg(page, "시험지 원문 보기·고치기"), full = (b: J) => b.with_text === true;
  const a = await hold(page, "anaAiGet", full); await btn.click(); await held(a); a.go(); await expect(d.getByLabel("1번 문항 1번째 글")).toHaveValue("가상 원문"); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0);
  const b = await hold(page, "anaAiGet", full); await btn.click(); await held(b); await leave(page); b.go(); await none(page);
});

const win = (page: Page) => dlg(page, "시험지 사진·PDF 올려 분석"), send = (page: Page) => win(page).getByRole("button", { name: "맞습니다, 올리기" });
/** 올리기 바로 앞까지: 그 시험의 창을 열고 흰 그림 한 장을 고른다 */
async function toSend(page: Page, g: number, e: string): Promise<void> {
  await openAs(page, OWNER, url("qinput", g, e), 30_000); await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  for (const [lab, v] of [["학년도", String(year)], ["학기", e[0]], ["시험", e.slice(2)]]) await win(page).getByLabel(lab, { exact: true }).selectOption(v);
  const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 60; c.height = 40; const x = c.getContext("2d")!; x.fillStyle = "white"; x.fillRect(0, 0, 60, 40); return c.toDataURL("image/png").split(",")[1]; });
  await win(page).getByLabel("시험지 그림 파일").setInputFiles({ name: "가상.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(win(page).getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(1); await win(page).getByRole("button", { name: "다음" }).click(); await expect(send(page)).toBeEnabled();
}
for (const [g, e, title, no] of [[1, "2-기말", "이미 분석 중인 시험입니다", "닫기"], [2, "1-중간", "이미 등록된 시험입니다", "취소"]] as const) test(`시험지 올리기: '${title}' 물음이 옮긴 화면에 뜨지 않고, 어느 시험을 올리지 않았는지 [닫기]까지 남긴다`, async ({ page }) => {
  if (g === 2) await put(g, e, ["먼저 있던 문항"]);
  await toSend(page, g, e); if (g === 1) run(g, e); const d = dlg(page, title); let sent = 0; await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "anaAiStart") sent++; return r.fallback(); });
  const a = await hold(page, "anaAiCheck"); await send(page).click(); await held(a); a.go(); await expect(d, "같은 화면이면 물음").toBeVisible(); await shut(d, no); await expect(send(page)).toBeEnabled();
  const b = await hold(page, "anaAiCheck"); await send(page).click(); await held(b); await leave(page); b.go(); await none(page); await kept(page, g, e, "시험지를 올리지 않았습니다"); expect(sent, "올리기를 시작하지 않음").toBe(0);
});

test("시험지 올리기: 물을 것이 없으면 옮겨도 전처럼 끝까지 올라가고 분석이 시작된다", async ({ page }) => {
  await toSend(page, 2, "1-기말"); const h = await hold(page, "anaAiCheck"); await send(page).click(); await held(h); await leave(page); h.go();
  await expect(said(page)).toContainText("시험지를 올렸습니다", { timeout: 30_000 }); await expect(said(page)).not.toContainText(TOLD);
  const r = (await call("anaAiCheck", key(2, "1-기말"))).open_run; expect(r, "분석이 생김").toBeTruthy(); expect((await call("anaAiGet", { run_id: r.id })).run.status).not.toBe("uploading");
});

const META = (g: number) => { const f = (v: string, sheet = v) => ({ cur: v, sheet, text: sheet, state: v === sheet ? "match" : "mismatch" }); return JSON.stringify({ fields: { school: f(SCH), year: f(String(year)), grade: f(String(g)), semester: f("1", "2"), period: f("중간"), subject: f("수학") }, mismatch: true, blocked: false, unknown: [] }); };
for (const [where, to] of [["그대로 있으면", ""], ["다른 메뉴로 옮기면", "/#/weiz/students"], ["같은 내신의 문항 리포트로 옮기면", "qreport"]] as const) test(`AI 분석의 진행 확인: 글자 읽기가 끝나 시험 정보가 다를 때 ${where} ${to ? "그 화면 위에 창이 저절로 뜨지 않고, 돌아오면 뜬다" : "창이 뜬다"}`, async ({ page }) => {
  const g = 2, e = "1-중간", d = dlg(page, "시험 정보가 다릅니다"), card = page.locator(".ai-card"), on = to === "qreport" ? url("qreport", g, e) : to; await put(g, e, ["먼저 있던 문항"]);
  run(g, e); sql("update exam_analysis.ai_runs set status = 'reading', draft = null"); await openAs(page, OWNER, url("qinput", g, e), 30_000); await expect(card).toBeVisible(); await expect(d).toHaveCount(0);
  if (on) { await hash(page, on); await expect(card, "누른 화면을 떠남").toHaveCount(0); await page.waitForTimeout(500); }
  let seen = 0; await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaAiGet") return r.fallback(); const res = await r.fetch(); if ((await res.json()).run?.status === "meta") seen++; return r.fulfill({ response: res }).catch(() => {}); });
  sql(`update exam_analysis.ai_runs set status = 'meta', meta_check = '${META(g)}'::jsonb`);
  if (on) { await expect.poll(() => seen, { message: "떠난 뒤에도 진행 확인이 그 답을 받음", timeout: 15_000 }).toBeGreaterThan(0); await page.waitForTimeout(1200); await expect(page.locator("dialog[open]")).toHaveCount(0); await hash(page, url("qinput", g, e)); }
  await expect(d).toBeVisible({ timeout: 15_000 }); await shut(d, "닫기"); await page.waitForTimeout(3500); await expect(d, "닫은 창은 다시 뜨지 않음").toHaveCount(0); await expect(card.getByRole("button", { name: "시험 정보 확인" })).toBeVisible();
});

test("시험 정보가 다릅니다 [시험지 정보로 바꾸기]: 그 시험이 이미 있다는 답이 늦은 사이 옮기면 묻지 않고, 어느 시험의 정보를 바꾸지 않았는지 [닫기]까지 남긴다", async ({ page }) => {
  const g = 3, e = "1-중간";
  run(g, e); sql(`update exam_analysis.ai_runs set status = 'meta', draft = null, meta_check = '${META(g)}'::jsonb`);
  await openAs(page, OWNER, url("qinput", g, e), 30_000); const d = dlg(page, "시험 정보가 다릅니다"), ok = d.getByRole("button", { name: "시험지 정보로 바꾸기" }), ask = dlg(page, "이미 등록된 시험입니다"), no = { error: "가상 시험에는 이미 분석 자료가 있습니다(문항 2개).", code: "duplicate" }; await expect(ok).toBeEnabled();
  const a = await grip(page, "anaAiMeta", no, 409); await ok.click(); await held(a); a.go(); await expect(ask, "같은 화면이면 물음").toBeVisible(); await shut(ask, "취소"); await expect(ok).toBeEnabled();
  const b = await grip(page, "anaAiMeta", no, 409); await ok.click(); await held(b); await leave(page); b.go(); await none(page); await kept(page, g, e, "시험 정보를 바꾸지 않았습니다");
});

test("[존칭·오타 검사]: 검사할 수 있는지 묻는 답이 늦은 사이 옮기면 검사 창이 뜨지 않고, 돌아오면 문항 입력이 잠겨 있지 않다", async ({ page }) => {
  await put(2, "2-중간", ["검사할 문항이였다"]); await openAs(page, OWNER, url("qinput", 2, "2-중간"), 30_000); await expect(box(page, 1)).toHaveValue("검사할 문항이였다"); let checks = 0;
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "anaSpell" || !b.items?.length) return r.fallback(); checks++; return r.fulfill({ json: { ok: true, fixes: [{ id: b.items[0].id, wrong: "이였다", right: "이었다", reason: "맞춤법" }] } }); });
  const btn = page.getByRole("button", { name: "존칭·오타 검사" }), d = dlg(page, "존칭·오타 검사"), empty = (b: J) => !b.items?.length;
  const a = await hold(page, "anaSpell", empty); await btn.click(); await held(a); a.go(); await expect(d).toContainText("고칠 곳이 1곳"); await shut(d, "닫기"); await expect(btn).toBeEnabled(); expect(checks).toBe(1);
  const b = await hold(page, "anaSpell", empty); await btn.click(); await held(b); await leave(page); b.go(); await none(page); expect(checks, "AI 검사를 보내지 않음").toBe(1);
  await hash(page, url("qinput", 2, "2-중간")); await expect(btn, "잠금이 풀림").toBeEnabled(); await box(page, 1).fill("이어 고친 문항"); await box(page, 1).blur(); await expect.poll(() => texts(2, "2-중간")).toEqual(["이어 고친 문항"]);
});

test("[존칭·오타 검사]: 답이 늦은 사이 같은 화면에서 다른 시험을 고르면 앞 시험의 창이 뜨지 않고, 고른 시험은 잠겨 있지 않다", async ({ page }) => {
  await put(2, "2-중간", ["검사할 문항이였다"]); await put(2, "2-기말", ["옮긴 시험의 문항"]); await openAs(page, OWNER, url("qinput", 2, "2-중간"), 30_000); await expect(box(page, 1)).toHaveValue("검사할 문항이였다"); let checks = 0;
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "anaSpell" || !b.items?.length) return r.fallback(); checks++; return r.fulfill({ json: { ok: true, fixes: [] } }); });
  const btn = page.getByRole("button", { name: "존칭·오타 검사" }), h = await hold(page, "anaSpell", (b) => !b.items?.length); await btn.click(); await held(h); await hash(page, url("qinput", 2, "2-기말")); await expect(box(page, 1)).toHaveValue("옮긴 시험의 문항"); h.go();
  await expect(said(page)).toContainText(`[${SCH} 2학년 2학기 중간 수학] 다른 시험을 고르셔서 존칭·오타 검사를 하지 않았습니다.`); await page.waitForTimeout(1200); await expect(page.locator("dialog[open]")).toHaveCount(0); expect(checks, "AI 검사를 보내지 않음").toBe(0); await expect(btn).toBeEnabled();
});

for (const [what, act, json] of [
  ["확정한 시험의 문항", "anaAiFigures", { run: true, old: true }],
  ["한글 변환 전용 분석", "anaAiHwpx", { run: true, total: 1, lost: { nolink: 1, bad: 0, changed: 0, same: 0, pdfno: 0 }, figs: [], docs: [], numbers: [{ row_id: 1, no: "1" }] }],
] as const) test(`[한글 내려받기](${what}): 알릴 것이 있는 파일을 만드는 사이 옮기면 묻는 창이 뜨지 않고 내려받지 않는다`, async ({ page }) => {
  const hx = act === "anaAiHwpx", e = hx ? "1-중간" : "2-기말", g = hx ? 3 : 2; if (hx) { run(g, e, "hwpx"); script(); } else await put(g, e, ["내려받을 문항"]);
  let files = 0; page.on("download", () => { files++; }); await openAs(page, OWNER, url("qinput", g, e), 30_000);
  const btn = (hx ? page.locator(".ai-card") : page).getByRole("button", { name: "한글 내려받기", exact: true }), d = dlg(page, "한글 파일 확인"); await expect(btn).toBeEnabled();
  const a = await grip(page, act, json); await btn.click(); await held(a); a.go(); await expect(d, "같은 화면이면 물음").toBeVisible({ timeout: 30_000 }); await expect(d, "어느 시험의 파일인지").toContainText(`${SCH} ${g}학년 ${e.replace("-", "학기 ")} 수학`); await shut(d, "돌아가기"); await expect(btn).toBeEnabled();
  const b = await grip(page, act, json); await btn.click(); await held(b); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD); expect(files).toBe(0);
});

for (const moved of [false, true]) test(`AI 분석 [확정 저장]: 못 보낸 초안을 다시 보내는 사이 ${moved ? "옮기면, 다른 분이 먼저 저장했다는 물음이 뜨지 않고 확정하지 않는다" : "그대로 있으면 전처럼 묻는다"}`, async ({ page }) => {
  const g = 3, e = "1-기말"; await call("anaDelete", { ...key(g, e), force: true }).catch(() => {}); run(g, e); await openAs(page, OWNER, url("qinput", g, e), 30_000);
  const card = page.locator(".ai-card"), ok = card.getByRole("button", { name: "확정 저장" }), cell = card.getByLabel("1번째 줄 세부 내용"), d = dlg(page, "다른 분이 먼저 저장했습니다"); await expect(cell).toHaveValue("가상 초안");
  let n = 0, free = () => {}; const gate = new Promise<void>((done) => { free = done; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaAiDraft") return r.fallback(); if (++n === 1) return r.fulfill({ json: { ok: false, error: "가상 실패" } }); const res = await r.fetch(); await gate; return r.fulfill({ response: res }).catch(() => {}); });
  await cell.fill("고친 초안"); await cell.blur(); await expect(said(page)).toContainText("초안을 저장하지 못했습니다"); await put(g, e, ["다른 길로 저장한 문항"]);
  await expect(async () => { for (const c of await card.getByRole("checkbox", { name: /^확인함/ }).all()) if (!(await c.isChecked())) await c.check(); await expect(ok).toBeEnabled({ timeout: 1000 }); }).toPass({ timeout: 15_000 });
  await ok.click(); await expect.poll(() => n, "초안을 다시 보냄").toBe(2); if (moved) await leave(page); free();
  if (moved) { await none(page); await expect(said(page)).toContainText(TOLD); } else { await expect(d).toBeVisible(); await shut(d, "취소"); }
  expect(await texts(g, e)).toEqual(["다른 길로 저장한 문항"]);
});

test("붙여넣기: 내 칸 저장을 기다리는 사이 옮기면 '목록에 없는 값' 물음이 뜨지 않고 아무것도 넣지 않는다", async ({ page }) => {
  await put(3, "2-중간", ["문항 하나", "문항 둘"]); await openAs(page, OWNER, url("qinput", 3, "2-중간"), 30_000); await expect(box(page, 2)).toHaveValue("문항 둘"); const d = dlg(page, "목록에 없는 값이 있습니다");
  const no = page.locator('input[data-gr="0"][data-f="no"]'), cols = Number(await page.locator('select[data-gr="0"][aria-label*="난이도"]').getAttribute("data-gc")) - Number(await no.getAttribute("data-gc")), t = "\t".repeat(cols), rows = `1${t}없는값\n2${t}없는값`;
  const press = async (v: string) => { const h = await hold(page, "anaCell"); await box(page, 2).fill(v); await box(page, 2).blur(); await held(h); await no.focus(); await pasteAt(no, rows); await page.waitForTimeout(600); await expect(d, "저장이 도는 동안은 묻지 않고 기다림").toHaveCount(0); return h; };
  const levels = async () => (await qs(3, "2-중간")).map((x) => x.difficulty);
  const a = await press("고친 둘"); a.go(); await expect(d, "같은 화면이면 물음").toBeVisible(); await shut(d, "취소"); expect(await levels()).toEqual(["중", "중"]);
  const b = await press("또 고친 둘"); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD); expect([await levels(), await texts(3, "2-중간")]).toEqual([["중", "중"], ["문항 하나", "또 고친 둘"]]);
});

test("붙여넣기: 메모가 없어진다는 답이 늦은 사이 옮기면 묻는 창이 뜨지 않고, 글과 메모가 그대로다", async ({ page }) => {
  const was = ["문항 하나\n[메모] 적어 둔 것", "문항 둘"]; await put(3, "2-기말", was); await openAs(page, OWNER, url("qinput", 3, "2-기말"), 30_000); await expect(box(page, 2)).toHaveValue("문항 둘");
  const d = dlg(page, "적어 둔 메모가 없어집니다"), press = async () => { const h = await hold(page, "anaCells"); await box(page, 1).focus(); await pasteAt(box(page, 1), "새 글 하나\n새 글 둘"); await held(h); return h; };
  const a = await press(); a.go(); await expect(d, "같은 화면이면 물음").toBeVisible(); await expect(d, "어느 시험에 넣는지").toContainText(`${SCH} 3학년 2학기 기말 수학`); await shut(d, "취소"); expect(await texts(3, "2-기말")).toEqual(was);
  const b = await press(); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD); await expect(said(page), "메모를 남기려고 그만둔 것이 아님").not.toContainText("메모를 남기려고"); expect(await texts(3, "2-기말")).toEqual(was);
});

test("기록 가져오기: 둘째 묶음의 메모 물음은 옮긴 화면에서도 뜨고, 답하면 끝까지 들어간다(앞 묶음만 들어간 채 말없이 멈추지 않음)", async ({ page }) => {
  const all = [1, 2, 3].flatMap((back) => [1, 2, 3].flatMap((g) => ["1-중간", "1-기말", "2-중간", "2-기말"].map((e) => ({ y: year - back, g, e })))).slice(0, 31), end = all[30];
  await put(end.g, end.e, ["옛 글\n[메모] 적어 둔 것"], end.y); await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) }), ok = card.getByRole("button", { name: "가져오기 실행" }), csv = ["학교,학기,중간/기말,학년,번호,문항 내용", ...all.map((x, i) => `${SCH},${x.y}학년도 ${x.e[0]}학기,${x.e.slice(2)},${x.g},1,가져온 문항 ${i + 1}`)].join("\n");
  await card.locator("input[type=file]").setInputFiles({ name: "가상 수학 기록.csv", mimeType: "text/csv", buffer: Buffer.from(`\ufeff${csv}`) }); await card.getByRole("button", { name: "미리 보기" }).click(); await expect(ok).toBeEnabled();
  const h = await hold(page, "anaImport", (b) => b.groups.length === 1); await ok.click(); await dlg(page, "가져오기 실행").getByRole("button", { name: "가져오기", exact: true }).click(); await held(h);
  expect(await texts(all[0].g, all[0].e, all[0].y), "첫 묶음은 이미 들어감").toEqual(["가져온 문항 1"]); await leave(page); h.go();
  const d = dlg(page, "적어 둔 메모가 없어집니다"); await expect(d).toBeVisible(); await shut(d, "메모 없이 저장"); await expect.poll(() => texts(end.g, end.e, end.y)).toEqual(["가져온 문항 31"]); await expect(said(page)).not.toContainText(TOLD);
});
