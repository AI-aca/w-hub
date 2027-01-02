// 입시에서 밖으로 나가는 셋(틀394): 화면을 열어 둔 사이 다른 분이 학생의 이름 · 학교 · 센터를 고친 뒤 누름.
//   ① 생기부 진단 결과표 [인쇄] · [PDF로 저장](학생 화면 · 목록 위 큰 창) ② 작업공간 B 공통과제 답 PDF ③ 지원·합격 [문자] 복사
//   지금 것이 나가는지, 새로 받지 못하면 내보내지 않고 알리는지, 기다리는 사이 옮기면 나가지 않는지를 본다. '다른 분'은 DB 에 바로 넣은 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";
import { gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), snap = shooter("adm_out_fresh", false);
/** 사진은 두 너비로(1280 을 찍고 처음 너비로 돌아옴) */
const shot = async (p: Page, n: string) => { for (const [w, h] of [[1280, 720], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await snap(p, `${n}_${w}`); } };
const A = "가상옛갑", B = "가상옛을", NEW = "가상새갑", OLD_SCH = "가상옛중학교", NEW_SCH = "가상새중학교", C1 = "가상옛센터", C2 = "가상새센터", ASG = "가상 공통과제 1";
const WS = { weiz: { name: "작업공간 A", s: "가상밖과학고" }, yonsei: { name: "작업공간 B", s: "가상밖외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

const EX = { allGrades: ["2-1", "2-2", "3-1"].flatMap((term) => ["수학", "과학", "국어"].map((subject) => ({ term, subject, grade: "A" }))),
  mathGrades: ["2-1 수학 A", "2-2 수학 A", "3-1 수학 A"], sciGrades: ["2-1 과학 A", "2-2 과학 A", "3-1 과학 A"] };
const sid = (ws: Ws, n: string) => S[`${ws} ${n}`] as string, tid = (ws: Ws, n: string) => S[`${ws} ${n} 등록`] as number;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  // 작업공간 A 에 가상 센터 둘(문자 글 머리말과 결과표에 센터가 찍힘)
  for (const n of [C1, C2]) S[n] = (await db`insert into org.centers (workspace_id, name) values ('weiz', ${n}) returning id::int as id`)[0].id;
  await db`insert into admission.assignments (workspace_id, school_year, label, content) values ('yonsei', 2028, ${ASG}, '가상 과제 글')`;
  for (const ws of BOTH) for (const n of [A, B]) {
    const call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
    const id = S[`${ws} ${n}`] = (await call("studentSave", { name: n, school_name: OLD_SCH, ...(ws === "weiz" ? { center_id: S[C1] } : {}) })).id;
    await call("studentTrackSave", { student_id: id, school_year: 2028 });
    const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n} 등록`] = r.track_id;
    await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    if (ws === "yonsei") { await db`insert into admission.assignment_answers (track_id, label, answer) values (${r.track_id}, ${ASG}, ${`${n} 과제 답`})`; continue; }
    const sc = scoreByStage(EX, "B"), gate = gateByStage(EX, "B");
    S[`${n} 진단`] = (await db`insert into admission.diagnoses (student_id, engine, stage, total, gate_status, extracted_json, scores_json, report_md)
      values (${id}, 'record', 'B', ${sc.currentTotal}, ${gate.status}, ${db.json(EX as never)}, ${db.json({ ...sc, gate } as never)}, '가상 총평입니다.') returning id::int as id`)[0].id;
  }
});
test.beforeEach(async ({ page }) => {
  for (const ws of BOTH) await db`update people.students set name = ${A}, school_name = ${OLD_SCH}, center_id = ${ws === "weiz" ? S[C1] : null} where id = ${sid(ws, A)}`;
  // 인쇄 창은 열지 않고 부른 때의 문서 제목 · 종이 글 · 쪽 꼬리(쪽 여백 칸)만 적음. 결과표 PDF 는 가린 상자(.dg-pdf), 공통과제 PDF 는 shadow root 안의 종이(.paper-shot)에서 글을 읽음
  await page.addInitScript(() => {
    const w = window as unknown as { __out: string[]; __pdf: string; __c: string[] };
    w.__out = []; w.__pdf = ""; w.__c = [];
    window.print = () => { w.__out.push([document.title, document.querySelector(".dg")?.textContent ?? "", ...[...document.querySelectorAll("head style")].map((x) => x.textContent ?? "").filter((x) => x.includes("@page dg{@bottom-left"))].join("\n")); };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } });
    new MutationObserver((l) => { for (const m of l) for (const x of m.addedNodes) if (x instanceof HTMLElement && x.matches(".dg-pdf")) w.__pdf += x.textContent ?? ""; }).observe(document, { childList: true, subtree: true });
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

/** 화면을 연 뒤에 다른 분이 학생 메뉴에서 이름 · 학교 · 센터를 고침 */
const change = (ws: Ws) => db`update people.students set name = ${NEW}, school_name = ${NEW_SCH}, center_id = ${ws === "weiz" ? S[C2] : null}, ver = ver + 1, updated_at = now() where id = ${sid(ws, A)}`;
const got = (p: Page) => p.evaluate(() => { const w = window as unknown as { __out: string[]; __pdf: string; __c: string[] }; return { out: w.__out, pdf: w.__pdf, copied: w.__c }; });
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts");
/** action 의 답을 막음. fail = 오류로 답함(켜고 끔) · hold = 놓아줄 때까지 붙잡음 */
async function block(p: Page, action: string, how: "fail" | "hold") {
  let on = true, n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || !on) return r.fallback();
    n++; if (how === "fail") return r.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false,"error":"가상 오류"}' });
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { off: () => { on = false; free(); }, n: () => n };
}

// ── ① 진단 결과표 ──
const PLACES = { "학생 화면": (n: string) => `#/weiz/record/${sid("weiz", n)}/report/${S[`${n} 진단`]}/parent`, "목록 위 큰 창": (n: string) => `#/weiz/record?v=r.${sid("weiz", n)}.${S[`${n} 진단`]}.parent` } as const;
const paper = (p: Page) => p.locator(".dg .dg-page").first(), btn = (p: Page, t: string) => p.locator(".dg-bar, .bv-h").getByRole("button", { name: t, exact: true });
/** 새 이름 · 학교 · 센터만 있음(종이의 학교는 '중학교'를 '중'으로 줄여 적음) */
const fresh = (t: string) => { for (const x of [NEW, "가상새중", C2]) expect(t).toContain(x); for (const x of [A, "가상옛중", C1]) expect(t).not.toContain(x); };

for (const [where, at] of Object.entries(PLACES)) {
  const k = where === "학생 화면" ? "학생화면" : "큰창";

  test(`진단 결과표(${where}) [인쇄]: 연 사이 바뀐 이름 · 학교 · 센터가 종이 · 쪽 꼬리 · 파일 이름에 나감`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(A)}`, 60_000); await expect(paper(p)).toContainText(A); await change("weiz");
    await btn(p, "인쇄").click(); await expect.poll(async () => (await got(p)).out.length).toBe(1);
    const t = (await got(p)).out[0]; fresh(t); expect(t.split("\n")[0]).toBe(`[진단 결과표] ${NEW} 가상새중 2학년 1학기까지`); expect(t, "쪽 꼬리").toContain(`생기부 진단 · ${NEW}`);
    await p.evaluate(() => dispatchEvent(new Event("afterprint"))); await expect(paper(p), "화면도 종이와 같음").toContainText(NEW); await shot(p, `1_결과표_${k}_인쇄뒤`);
  });

  test(`진단 결과표(${where}) [PDF로 저장]: 연 사이 바뀐 이름 · 학교 · 센터가 파일과 파일 이름에 나감`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(A)}`, 60_000); await expect(paper(p)).toContainText(A); await change("weiz");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), btn(p, "PDF로 저장").click()]);
    expect(dl.suggestedFilename()).toBe(`[진단 결과표] ${NEW} 가상새중 2학년 1학기까지.pdf`); fresh((await got(p)).pdf);
    await expect(btn(p, "PDF로 저장"), "단추가 처음으로 돌아옴").toBeEnabled();
  });

  test(`진단 결과표(${where}): 새로 받지 못하면 내보내지 않고 까닭을 알림, [다시 시도] 뒤에는 지금 것으로`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(A)}`, 60_000); await expect(paper(p)).toContainText(A); await change("weiz"); const b = await block(p, "admReport", "fail");
    await btn(p, "인쇄").click(); const again = p.locator("main, dialog.bv").getByRole("button", { name: "다시 시도" }).last();
    await expect(again).toBeVisible(); await p.waitForTimeout(1200); await shot(p, `2_결과표_${k}_못받음`); expect((await got(p)).out).toEqual([]);
    b.off(); await again.click(); await expect(paper(p)).toContainText(NEW); await btn(p, "인쇄").click(); await expect.poll(async () => (await got(p)).out.length).toBe(1); fresh((await got(p)).out[0]);
  });

  for (const [what, to] of [["다른 학생으로 옮기면", () => at(B)], ["목록으로 나가면", () => "#/weiz/record"]] as const) test(`진단 결과표(${where}): 새로 받는 사이 ${what} 아무것도 나가지 않음`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(A)}`, 60_000); await expect(paper(p)).toContainText(A);
    let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }), mine = S[`${A} 진단`];
    await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action === "admReport" && b.diagnosis_id === mine) { n++; await gate; } await r.fallback(); });
    await btn(p, "인쇄").click(); await expect.poll(() => n, "누르면 새로 받음").toBe(1);
    await go(p, to()); if (what.startsWith("다른")) await expect(paper(p)).toContainText(B); else await expect(paper(p)).toHaveCount(0);
    free(); await p.waitForTimeout(1500); expect((await got(p)).out).toEqual([]); if (what.startsWith("다른")) await expect(paper(p)).toContainText(B);
  });
}

// ── ② 공통과제 답 PDF(작업공간 B) ──
const asgAt = (n: string) => `#/yonsei/interview/${sid("yonsei", n)}/${tid("yonsei", n)}`, card = (p: Page) => p.getByLabel("공통과제 답", { exact: true }), asgBtn = (p: Page) => card(p).getByRole("button", { name: "공통과제 답 PDF로 저장" });
const openAsg = async (p: Page) => { await openAs(p, OWNER, `/${asgAt(A)}`, 60_000); await card(p).locator("summary").click(); await expect(card(p)).toContainText(`${A} 과제 답`); };

test("작업공간 B [공통과제 답 PDF로 저장]: 연 사이 바뀐 이름 · 학교가 파일과 파일 이름에 나감", async ({ page: p }) => {
  await openAsg(p); await change("yonsei");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), asgBtn(p).click()]); expect(dl.suggestedFilename()).toContain(`[공통과제] ${NEW}`);
  const t = (await got(p)).pdf; expect(t).toContain(NEW); expect(t).toContain("가상새중"); expect(t).not.toContain("가상옛중"); expect(t, "답은 그대로").toContain(`${A} 과제 답`);
  await expect(p.locator(".head h1, .head h2").first(), "화면도 파일과 같음").toContainText(NEW); await shot(p, "3_공통과제_저장뒤");
});

test("작업공간 B [공통과제 답 PDF로 저장]: 학생 정보를 새로 받지 못하면 내보내지 않고 까닭을 알림, [다시 시도] 뒤에는 지금 것으로", async ({ page: p }) => {
  await openAsg(p); await change("yonsei"); const b = await block(p, "admIqGet", "fail");
  await asgBtn(p).click(); const again = p.getByRole("button", { name: "다시 시도" }).first(); await expect(again).toBeVisible(); await p.waitForTimeout(1200); await shot(p, "4_공통과제_못받음"); expect((await got(p)).pdf).toBe("");
  b.off(); await again.click(); await expect(p.locator(".head h1, .head h2").first()).toContainText(NEW);
  if (!await asgBtn(p).isVisible()) await card(p).locator("summary").click();
  await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), asgBtn(p).click()]); expect((await got(p)).pdf).toContain(NEW);
});

// ── ③ 지원·합격 [문자] 복사 ──
const sms = (p: Page) => p.locator("tbody tr").filter({ hasText: A }).getByRole("button", { name: /문자에 붙일 글 복사/ });
for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 지원·합격 [문자]: 연 사이 바뀐 이름${ws === "weiz" ? " · 센터" : ""}가 복사한 글에 나가고 목록 줄도 새 이름`, async ({ page: p }) => {
    await openAs(p, OWNER, `/#/${ws}/apply`, 60_000); await expect(sms(p)).toBeVisible(); await change(ws);
    await sms(p).click(); await expect.poll(async () => (await got(p)).copied.length).toBe(1);
    const t = (await got(p)).copied[0]; expect(t).toContain(`${NEW} 학생의 링크`); expect(t).not.toContain(A); expect(t).toContain("?student=");
    if (ws === "weiz") { expect(t.split("\n")[0]).toContain(C2); expect(t).not.toContain(C1); }
    await expect(toasts(p)).toContainText(`${NEW} 학생의 문자 글과 링크를 복사했습니다`);
    await expect(p.locator("tbody tr").filter({ hasText: NEW }), "목록 줄도 복사한 글과 같은 이름").toHaveCount(1); await shot(p, `5_문자_${ws}`);
  });

  test(`${W.name} 지원·합격 [문자]: 새로 받지 못하면 복사하지 않고 까닭을 알림, 다시 누르면 지금 것으로`, async ({ page: p }) => {
    await openAs(p, OWNER, `/#/${ws}/apply`, 60_000); await expect(sms(p)).toBeVisible(); await change(ws); const b = await block(p, "admLink", "fail");
    await sms(p).click(); await expect(toasts(p)).toContainText("가상 오류"); expect((await got(p)).copied).toEqual([]);
    b.off(); await sms(p).click(); await expect.poll(async () => (await got(p)).copied.length).toBe(1); expect((await got(p)).copied[0]).toContain(`${NEW} 학생의 링크`);
  });
}
