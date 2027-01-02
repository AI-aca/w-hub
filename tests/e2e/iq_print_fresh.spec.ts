// 입시 › 면접 › 예상질문의 [인쇄] · [PDF로 저장](목록 109번): 화면을 열어 둔 사이 학생이 답을 고치거나 다른 분이 질문을 새로 만든 뒤 누름.
//   종이에 지금 것이 나가는지, 새로 받지 못하면 옛 종이를 내보내지 않는지를 본다. '다른 분' · '학생'은 DB 에 바로 넣은 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("iq_print_fresh");
const A = "가상인쇄갑", B = "가상인쇄을", Q1 = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
const WS = { weiz: { name: "작업공간 A", s: "가상면과학고" }, yonsei: { name: "작업공간 B", s: "가상면외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) for (const n of [A, B]) {
    const call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
    const id = S[`${ws} ${n}`] = (await call("studentSave", { name: n, school_name: "가상중학교" })).id;
    await call("studentTrackSave", { student_id: id, school_year: 2028 });
    const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === id)!;
    S[`${ws} ${n} 등록`] = r.track_id;
    await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
  }
});
const qs = (w: string) => [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: `${w} 가상 질문`, intention: "가상 의도", tailQuestions: [`${w} 가상 꼬리 질문`], title: Q1 }];
test.beforeEach(async ({ page }) => {
  await db`delete from admission.interview_answers`; await db`delete from admission.interviews`;
  for (const ws of BOTH) for (const n of [A, B]) {
    const t = S[`${ws} ${n} 등록`];
    await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${t}, 'ps', ${db.json(qs(`${n} 처음`) as never)}, '자소서 최신버전', 'test-model', ${OWNER})`;
    await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${t}, 'ps', ${Q1}, ${`${n} 처음 답`})`;
  }
  // 인쇄 창은 열지 않고 부른 수와 종이 글만 적음. PDF 로 저장할 종이(.paper-shot)는 따로 가린 자리(shadow root)에 만들어졌다 없어지므로 그 자리를 지켜보다 글을 적음
  await page.addInitScript(() => {
    const w = window as unknown as { __out: string[]; __pdf: string };
    w.__out = []; w.__pdf = "";
    window.print = () => { w.__out.push(document.querySelector("#paper-print")?.textContent ?? ""); };
    const open = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = open.call(this, init);
      new MutationObserver(() => { const t = root.querySelector(".paper-shot")?.textContent ?? ""; if (t.length > w.__pdf.length) w.__pdf = t; }).observe(root, { childList: true, subtree: true, characterData: true });
      return root;
    };
  });
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const at = (ws: Ws, n: string) => `#/${ws}/interview/${S[`${ws} ${n}`]}/${S[`${ws} ${n} 등록`]}`;
const out = (p: Page) => p.evaluate(() => (window as unknown as { __out: string[] }).__out), btn = (p: Page, t: string) => p.locator(".head").getByRole("button", { name: t, exact: true });
const grid = (p: Page) => p.locator(".iq-grid");
/** 그 학생(등록 번호)의 자료를 달라는 요청인지 — 번호가 한 자리라 글자로 찾으면 다른 학생 요청도 걸린다 */
const asks = (body: string | null, action: string, tid: unknown) => { const b = JSON.parse(body || "{}") as J; return b.action === action && String(b.track_id) === String(tid); };
/** 화면을 연 뒤에 학생이 답을 고치고 다른 분이 질문을 새로 만듦(제목은 그대로라 답이 이어짐) */
const change = async (ws: Ws) => {
  const t = S[`${ws} ${A} 등록`];
  await db`update admission.interviews set questions_json = ${db.json(qs(`${A} 나중`) as never)}, created_at = now() where track_id = ${t}`;
  await db`update admission.interview_answers set answer = ${`${A} 나중 답`}, updated_at = now() where track_id = ${t}`;
};
const NEW = [`${A} 나중 가상 질문`, `${A} 나중 가상 꼬리 질문`, `${A} 나중 답`];

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} [인쇄]: 연 사이 바뀐 질문 · 학생 답이 종이에 나감`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(grid(p)).toContainText(`${A} 처음`); await change(ws);
    await btn(p, "인쇄").click(); await expect.poll(async () => (await out(p)).length).toBe(1);
    const t = (await out(p))[0]; for (const x of NEW) expect(t).toContain(x); expect(t).not.toContain("처음");
    await p.evaluate(() => dispatchEvent(new Event("afterprint"))); await expect(grid(p), "화면도 종이와 같음").toContainText(`${A} 나중`); await shot(p, `${ws}_1_인쇄뒤`);
  });

  test(`${W.name} [PDF로 저장]: 연 사이 바뀐 질문 · 학생 답이 파일에 나감`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(grid(p)).toContainText(`${A} 처음`); await change(ws);
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), btn(p, "PDF로 저장").click()]);
    expect(dl.suggestedFilename()).toContain(A);
    const t = await p.evaluate(() => (window as unknown as { __pdf: string }).__pdf); for (const x of NEW) expect(t).toContain(x); expect(t).not.toContain("처음");
  });

  test(`${W.name}: 새로 받지 못하면 내보내지 않고 까닭을 알림, [다시 시도] 뒤에는 지금 것으로`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(grid(p)).toContainText(`${A} 처음`); await change(ws);
    let down = true;
    await p.route("**/*", (r) => (down && r.request().postData()?.includes('"admIqGet"') ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"가상 오류"}' }) : r.fallback()));
    await btn(p, "인쇄").click(); await expect(p.getByRole("button", { name: "다시 시도" })).toBeVisible(); await p.waitForTimeout(1200); await shot(p, `${ws}_2_못받음`);
    expect(await out(p)).toEqual([]);
    down = false; await p.getByRole("button", { name: "다시 시도" }).click(); await expect(grid(p)).toContainText(`${A} 나중`);
    await btn(p, "인쇄").click(); await expect.poll(async () => (await out(p)).length).toBe(1); expect((await out(p))[0]).toContain(NEW[2]);
  });

  test(`${W.name}: 새로 받는 사이 다른 학생으로 옮기면 아무것도 나가지 않음`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(grid(p)).toContainText(`${A} 처음`);
    let free = () => {}; const held = new Promise<void>((r) => { free = r; }), mine = S[`${ws} ${A} 등록`]; let asked = 0;
    await p.route("**/*", async (r) => { if (asks(r.request().postData(), "admIqGet", mine)) { asked++; await held; } await r.fallback(); });
    await btn(p, "인쇄").click(); await expect.poll(() => asked, "누르면 새로 받음").toBe(1);
    await p.evaluate((h) => { location.hash = h; }, at(ws, B)); await expect(grid(p)).toContainText(`${B} 처음`); free(); await p.waitForTimeout(1500);
    expect(await out(p)).toEqual([]); await expect(grid(p)).toContainText(`${B} 처음`);
  });

  test(`${W.name}: 연 사이 다른 분이 질문을 지웠으면 빈 종이 대신 알림`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(grid(p)).toContainText(`${A} 처음`);
    await db`delete from admission.interview_answers where track_id = ${S[`${ws} ${A} 등록`]}`; await db`delete from admission.interviews where track_id = ${S[`${ws} ${A} 등록`]}`;
    await btn(p, "인쇄").click(); await expect(p.locator("#toasts")).toContainText("다른 분이 이 질문을 삭제"); await shot(p, `${ws}_3_없어짐`); await p.waitForTimeout(800);
    expect(await out(p)).toEqual([]); await expect(grid(p)).toHaveCount(0);
  });
}

// 공통과제 답(작업공간 B 만): 예상질문 화면의 접힌 카드 › [공통과제 답 PDF로 저장]
const ASG = "가상 공통과제 1", card = (p: Page) => p.getByLabel("공통과제 답", { exact: true }), pdf = (p: Page) => p.evaluate(() => (window as unknown as { __pdf: string }).__pdf);
const openAsg = async (p: Page) => {
  await db`delete from admission.assignment_answers`; await db`delete from admission.assignments`;
  await db`insert into admission.assignments (workspace_id, school_year, label, content) values ('yonsei', 2028, ${ASG}, '가상 처음 과제 글')`;
  for (const n of [A, B]) await db`insert into admission.assignment_answers (track_id, label, answer) values (${S[`yonsei ${n} 등록`]}, ${ASG}, ${`${n} 처음 과제 답`})`;
  await openAs(p, OWNER, `/${at("yonsei", A)}`, 60_000); await card(p).locator("summary").click(); await expect(card(p)).toContainText(`${A} 처음 과제 답`);
};
const asgBtn = (p: Page) => card(p).getByRole("button", { name: "공통과제 답 PDF로 저장" });

test("작업공간 B [공통과제 답 PDF로 저장]: 연 사이 학생이 고친 답 · 바뀐 과제 글이 파일에 나감", async ({ page: p }) => {
  await openAsg(p); await db`update admission.assignment_answers set answer = ${`${A} 나중 과제 답`}, ver = ver + 1, updated_at = now() where track_id = ${S[`yonsei ${A} 등록`]}`; await db`update admission.assignments set content = '가상 나중 과제 글', ver = ver + 1`;
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), asgBtn(p).click()]); expect(dl.suggestedFilename()).toContain(A);
  const t = await pdf(p); for (const x of [A, `${A} 나중 과제 답`, "가상 나중 과제 글"]) expect(t).toContain(x); expect(t).not.toContain("처음 과제");
  await expect(card(p), "화면도 파일과 같음").toContainText(`${A} 나중 과제 답`); await shot(p, "yonsei_4_공통과제_저장뒤");
});

test("작업공간 B [공통과제 답 PDF로 저장]: 새로 받지 못하면 내보내지 않고 까닭을 알림, [다시 시도] 뒤에는 지금 것으로", async ({ page: p }) => {
  await openAsg(p); await db`update admission.assignment_answers set answer = ${`${A} 나중 과제 답`} where track_id = ${S[`yonsei ${A} 등록`]}`; let down = true;
  await p.route("**/*", (r) => (down && r.request().postData()?.includes('"admAsgAnswers"') ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"가상 오류"}' }) : r.fallback()));
  await asgBtn(p).click(); await expect(p.getByRole("button", { name: "다시 시도" })).toBeVisible(); await p.waitForTimeout(1500); await shot(p, "yonsei_5_공통과제_못받음"); expect(await pdf(p)).toBe("");
  down = false; await p.getByRole("button", { name: "다시 시도" }).click(); await expect(card(p)).toContainText(`${A} 나중 과제 답`);
  await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), asgBtn(p).click()]); expect(await pdf(p)).toContain(`${A} 나중 과제 답`);
});

test("작업공간 B [공통과제 답 PDF로 저장]: 새로 받는 사이 다른 학생으로 옮기면 아무것도 나가지 않음", async ({ page: p }) => {
  await openAsg(p); let free = () => {}, asked = 0; const held = new Promise<void>((r) => { free = r; }), mine = S[`yonsei ${A} 등록`];
  await p.route("**/*", async (r) => { if (asks(r.request().postData(), "admAsgAnswers", mine)) { asked++; await held; } await r.fallback(); });
  await asgBtn(p).click(); await expect.poll(() => asked, "누르면 새로 받음").toBe(1);
  await p.evaluate((h) => { location.hash = h; }, at("yonsei", B)); await expect(grid(p)).toContainText(`${B} 처음`); free(); await p.waitForTimeout(1500); expect(await pdf(p)).toBe("");
  await card(p).locator("summary").click(); await expect(card(p), "옮긴 학생의 답 그대로").toContainText(`${B} 처음 과제 답`); await expect(card(p)).not.toContainText(A);
});

test("작업공간 B [공통과제 답 PDF로 저장]: 연 사이 다른 분이 공통과제를 지웠으면 빈 종이 대신 알림", async ({ page: p }) => {
  await openAsg(p); await db`delete from admission.assignments`; await asgBtn(p).click();
  await expect(p.locator("#toasts")).toContainText("공통과제를 삭제"); await p.waitForTimeout(800); expect(await pdf(p)).toBe(""); await expect(asgBtn(p)).toHaveCount(0);
});
