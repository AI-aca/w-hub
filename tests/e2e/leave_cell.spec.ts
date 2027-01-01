// 칸에 글을 치던 채(칸을 떠나지 않고) 새로 고침 · 뒤로 가기를 할 때(총괄 01-01): 모의고사 성적 입력 · 실전특강 주간 기록 · 내신 성적 입력 · 온라인 진단 점수 직접 넣기.
//   ① 새로 고침: 친 글이 저장된 값과 다르면 브라우저가 묻는다. 들어가기만 했거나 같은 값이면 묻지 않는다
//   ② 같은 화면 안의 뒤로 가기(주소의 ? 뒤만 바뀜): 저장이 앞 시험의 것으로 나간다. 화면이 스스로 ? 뒤를 바꾸는 찾기 칸은 치는 도중 칸을 잃지 않는다
//   ③ 모의고사의 틀린 점수: 그 시험을 떠날 때 한 번만 묻고, 버린 뒤에는 다른 화면에서 다시 묻지 않는다
// 끊김 띠의 글은 one_notice.spec.ts(잃을 글이 있음) · net_state.spec.ts(없음)가 본다. 자료는 모두 가상.
import { expect as expect0, type Locator, type Page, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { diagAccounts, diagPaper } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { moveAsk } from "./leave_kit";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";
import { drafts, typing } from "../../web/src/shared/ui/drafts";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {}, Y = naesinYear - 1;
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });

/** 칸 하나인 척하는 것(브라우저 없이 drafts.ts 만 본다) */
const box = (value: string) => ({ value, isConnected: true }) as unknown as HTMLInputElement;
test("치던 글 가름(브라우저 없이): 들어가기만 · 같은 값 · 앞뒤 빈칸은 아님, 다른 값만 · 칸을 떠나거나 저장이 끝나면 아님", () => {
  const g = globalThis as unknown as { document?: unknown }, had = g.document, doc = { activeElement: null as unknown };
  g.document = doc;
  try {
    const d = drafts(), a = box("51"), put = (el: HTMLInputElement, k: string, v: string) => { el.value = v; d.input(k)({ target: el } as unknown as Event); };
    d.value("a", "51"); doc.activeElement = a;
    expect0(typing(), "들어가기만 한 칸").toBe(false);
    put(a, "a", "51 "); expect0(typing(), "저장된 값과 같은 글").toBe(false);
    put(a, "a", "64"); expect0(typing(), "다른 글").toBe(true);
    d.value("a", "51"); expect0(typing(), "다시 그려도 그대로").toBe(true);
    put(a, "a", "51"); expect0(typing(), "되돌려 침").toBe(false);
    put(a, "a", ""); expect0(typing(), "값을 지운 것도 고친 것").toBe(true);
    doc.activeElement = null; expect0(typing(), "칸을 떠남(저장은 칸 저장 줄이 묻는다)").toBe(false);
    doc.activeElement = a; put(a, "a", "64"); d.sending("a"); d.saved("a", "64"); d.value("a", "64");
    expect0(typing(), "저장이 끝남").toBe(false);
    const n = box("7"); doc.activeElement = n; put(n, "new", "7"); expect0(typing(), "저장된 값이 없는 새 칸").toBe(true);
    Object.assign(n, { isConnected: false }); expect0(typing(), "화면에서 사라진 칸").toBe(false);
  } finally { g.document = had; }
});

test.beforeAll(resetDb);
test("준비: 모의고사 · 실전특강 · 내신 두 시험 · 진단 시험지", async ({ request }) => {
  test.setTimeout(150_000);
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.ws = S.wsA; S.c = S.cA;
  S.mock = ((await call(request, owner, "mockList", {}, S.ws)).rows as J[]).sort((a, b) => b.school_year - a.school_year || b.round - a.round)[0].id;
  // 내신: 있는 시험(1학기 중간) 옆에 기말을 하나 더. 두 시험에 같은 학생들
  const one = `(select a.id from assess.assessments a where a.workspace_id = '${S.ws}' and a.kind = 'naesin' order by a.school_year desc limit 1)`;
  S.e2 = (await call(request, owner, "naesinExamEnsure", { center_id: S.c, school_year: Y, semester: 1, period: "기말", subject: "수학" }, S.ws)).id;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    select ${S.e2}, student_id, center_id, school_id, '중1', 51, '정상', '담당A', 'owner@test.kr' from assess.attempts where assessment_id = ${one} and student_id is not null and grade_at = '중2'`);
  S.pid = (await diagPaper(request, (await diagAccounts(request, "lc")).owner, "가상 떠나기 진단", 40)).pid;
});

const settle = async (p: Page) => { await expect(p.locator(".loading")).toHaveCount(0); };
const to = async (p: Page, h: string) => { await p.evaluate((x) => { location.hash = x; }, h); await settle(p); };
const start = async (p: Page) => { await prepare(p); await p.goto("/"); await loginAs(p, OWNER.email, OWNER.name); await settle(p); };
const nae = (e: string) => `#/${S.ws}/naesin/input?c=${S.c}&y=${Y}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent(e)}`;
const naeCell = (p: Page) => p.locator('.main input[aria-label$=" 점수"]:not([disabled], [aria-label^="새 줄"])').first(); // 새 줄(학생이 없는 빈 줄)은 이름까지 넣어야 저장한다
const mockCell = (p: Page) => p.locator(".main table.mki td.inp input:not([disabled])").first();
const saves = (p: Page) => { const a: string[] = []; p.on("request", (r) => { if (r.url() !== API) return; const x = (r.postDataJSON() as J | null)?.action ?? ""; if (/Save$|Cell$/.test(x)) a.push(x); }); return a; };
/** 칸에 v 를 치고 칸을 떠나지 않는다 */
const type = async (p: Page, c: Locator, v: string) => { await expect(c).toBeVisible(); await c.click(); await p.keyboard.press("Control+A"); await p.keyboard.type(v); await expect(c).toBeFocused(); };
/** 새로 고침. stay = 물으면 머무르기 → 뜬 물음 수 */
async function reload(p: Page, stay: boolean): Promise<number> {
  let n = 0;
  const on = (d: { accept(): Promise<void>; dismiss(): Promise<void> }) => { n++; void (stay ? d.dismiss() : d.accept()); };
  p.on("dialog", on);
  if (stay) { await p.evaluate(() => { setTimeout(() => location.reload(), 0); }); await expect.poll(() => n, "새로 고침 앞에서 물음").toBe(1); }
  else { await p.reload(); await settle(p); }
  p.off("dialog", on);
  return n;
}

test("새로 고침: 치던 글이 있으면 물음 · 머무르면 글이 그대로 · 들어가기만 한 칸과 같은 값은 안 물음(세 화면)", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page);
  const week = `#/${S.ws}/class/${S.term}/week/now`, beh = (p: Page) => p.locator('.main input[data-f="beh"]:not([disabled]), .main input[data-f="test"]:not([disabled])').first();
  for (const [why, h, cell, v] of [["모의고사", `#/${S.ws}/mock/${S.mock}/input`, mockCell, "3"], ["주간 기록", week, beh, "4"], ["내신", nae("1-기말"), naeCell, "62"]] as const) {
    await to(page, h);
    const c = cell(page);
    await expect(c, why).toBeVisible();
    const was = await c.inputValue();
    await c.click();
    expect(await reload(page, false), `${why}: 들어가기만 한 칸`).toBe(0);
    if (was) { await type(page, c, was); expect(await reload(page, false), `${why}: 저장된 값과 같은 값`).toBe(0); }
    await type(page, c, v);
    await reload(page, true);
    await expect(c, `${why}: 머무르면 친 글이 그대로`).toHaveValue(v);
    await c.blur();
    await expect(page.locator(".main .savest"), `${why}: 저장이 끝날 때까지(가는 중이면 묻는 것이 맞음)`).toHaveText("저장됨");
    expect(await reload(page, false), `${why}: 저장된 뒤`).toBe(0);
    await expect(c, `${why}: 칸을 떠나면 저장됨`).toHaveValue(v);
  }
  await to(page, `#/yonsei/diag/manual?p=${S.pid}`);
  await type(page, page.getByTestId("diag-man-name"), "가상새로");
  await reload(page, true);
  await expect(page.getByTestId("diag-man-name"), "진단 점수 직접 넣기는 전처럼 물음").toHaveValue("가상새로");
});

test("내신: 같은 화면의 앞 시험으로 뒤로 · 앞으로 가도 치던 점수가 그 시험에 저장됨", async ({ page }) => {
  await start(page);
  const got = saves(page);
  await to(page, nae("2-기말"));
  const mid = await naeCell(page).inputValue();
  expect(mid, "그 시험에 점수가 있는 학생이 있음").not.toBe("");
  await to(page, nae("1-기말"));
  await type(page, naeCell(page), "64");
  await page.goBack();
  await expect.poll(() => got.filter((x) => x === "naesinCell").length, "저장이 나감").toBe(1);
  await expect(page).toHaveURL(new RegExp(`e=${encodeURIComponent("2-기말")}`));
  await expect(naeCell(page), "옮겨 온 시험의 점수는 그대로").toHaveValue(mid);
  await type(page, naeCell(page), "71");
  await page.goForward();
  await expect(naeCell(page), "돌아와도 친 점수").toHaveValue("64");
  await expect.poll(() => got.filter((x) => x === "naesinCell").length, "앞으로 가기도 저장").toBe(2);
  await page.reload(); await settle(page);
  await expect(naeCell(page)).toHaveValue("64");
  await to(page, nae("2-기말"));
  await expect(naeCell(page)).toHaveValue("71");
});

test("내신: 뒤로 가기의 신호(hashchange)보다 다시 그리기가 먼저 와도 치던 점수가 저장됨", async ({ page }) => {
  await start(page);
  const got = saves(page);
  await to(page, nae("2-기말"));
  await to(page, nae("1-기말"));
  const was = await naeCell(page).inputValue(), v = was === "55" ? "56" : "55";
  await type(page, naeCell(page), v);
  // 늦게 온 답이 그 틈에 화면을 그린 것과 같게: 주소가 바뀌는 그때(popstate) 옆 칸의 input 처리로 다시 그리게 한다
  await page.evaluate(() => { const two = [...document.querySelectorAll<HTMLInputElement>('.main input[aria-label$=" 점수"]:not([disabled], [aria-label^="새 줄"])')][1]; addEventListener("popstate", () => two.dispatchEvent(new Event("input", { bubbles: true })), { once: true }); });
  await page.goBack();
  await expect.poll(() => got.filter((x) => x === "naesinCell").length, "저장이 나감").toBe(1);
  await to(page, nae("1-기말"));
  await expect(naeCell(page)).toHaveValue(v);
  await page.reload(); await settle(page);
  await expect(naeCell(page), "새로 고쳐도").toHaveValue(v);
});

test("화면이 스스로 주소를 바꾸는 찾기 칸: 치는 도중 칸을 잃지 않음(학생 목록 · 입시 목록)", async ({ page }) => {
  await start(page);
  for (const [h, name] of [[`#/${S.ws}/students`, "학생 검색"], [`#/${S.ws}/record`, "학생 검색"]] as const) {
    await to(page, h);
    const c = page.getByRole("searchbox", { name, exact: true }), was = page.url();
    await c.click();
    await c.pressSequentially("가상학생", { delay: 60 });
    await expect(c, h).toBeFocused();
    await expect(c, h).toHaveValue("가상학생");
    await expect.poll(() => page.url(), `${h}: 친 글이 주소에 적힘(스스로 바꾸는 화면)`).not.toBe(was);
    expect(await reload(page, false), "찾기 글은 저장할 글이 아니라 묻지 않음").toBe(0);
  }
});

test("모의고사 틀린 점수: 뒤로 가면 떠나기 전에 한 번 물음 · 머무르면 빨간 칸 · 버린 뒤 다른 화면에서 다시 안 물음", async ({ page }) => {
  await start(page);
  await to(page, `#/${S.ws}/mock/${S.mock}/input`);
  const c = mockCell(page), was = await c.inputValue();
  await type(page, c, "9999");
  await page.goBack();
  await expect(moveAsk(page)).toContainText("저장하지 않은 점수(빨간 칸)가 남아 있습니다");
  await expect(page.locator(".main table.mki"), "물음 뒤에는 그 시험 화면").toBeVisible();
  await prPhoto(page, 0, "mock-bad-back"); await prPhoto(page, 0, "mock-bad-back-1280", 1280);
  await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(new RegExp(`/mock/${S.mock}/input`));
  await expect(c).toHaveValue("9999");
  await expect(c).toHaveAttribute("aria-invalid", "true");
  await page.goBack();
  await moveAsk(page).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(new RegExp(`#/${S.ws}/home`));
  await page.locator("header.top").getByRole("link", { name: "학생", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/${S.ws}/students`));
  await expect(moveAsk(page), "다른 화면에서 다시 묻지 않음").toHaveCount(0);
  await to(page, `#/${S.ws}/mock/${S.mock}/input`);
  await expect(moveAsk(page)).toHaveCount(0);
  await expect(mockCell(page)).toHaveValue(was);
});

test("모의고사: 옮긴 뒤에 서버가 늦게 거절한 점수는 다른 화면에서 묻지 않고, 돌아오면 빨간 칸으로 남아 있음", async ({ page }) => {
  await start(page);
  await to(page, `#/${S.ws}/mock/${S.mock}/input`);
  const c = mockCell(page), v = (await c.inputValue()) === "2" ? "3" : "2";
  let answer!: () => void, asked = 0;
  const gate = new Promise<void>((ok) => { answer = ok; });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "mockCell") return r.fallback();
    asked++; await gate;
    await r.fulfill({ status: 400, json: { ok: false, code: "bad_score", error: "가상학생 1번: 만점 1점을 넘었습니다. 저장하지 않았습니다." } });
  });
  await type(page, c, v);
  await to(page, `#/${S.ws}/mock/${S.mock}/total`);
  await expect.poll(() => asked, "저장이 나감").toBe(1);
  answer();
  await expect(page.locator("header.top").getByRole("link", { name: "학생", exact: true })).toBeVisible();
  await page.waitForTimeout(500); // 거절이 화면에 닿을 틈
  await page.locator("header.top").getByRole("link", { name: "학생", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/${S.ws}/students`));
  await expect(moveAsk(page), "다른 화면에서 묻지 않음").toHaveCount(0);
  await to(page, `#/${S.ws}/mock/${S.mock}/input`);
  await expect(c, "거절된 점수가 그 칸에 남음").toHaveValue(v);
  await expect(c).toHaveAttribute("aria-invalid", "true");
});
