// 품질 D1 — 두 브라우저(선생님 둘)가 같은 시험의 같은 칸을 거의 동시에 고쳐 저장할 때:
//   한쪽에만 "다른 분이 먼저 바꿨습니다" 창이 뜨고, [그대로 두기]면 먼저 저장한 값, [내 값으로 바꾸기]면 늦은 쪽 값으로 서버·두 화면이 같아진다(어긋남 0).
//   ① 내신 성적 입력 점수 칸 ② 기출 분석 문항 입력 칸 ③ 내신 설정 선택 목록 ④ 내신 설정 학원 표시 이름.
// 두 화면은 따로 로그인한 브라우저 문맥 둘. 칸에 값을 넣은 뒤 두 화면에서 같이 칸을 벗어나(blur) 저장 요청이 겹치게 한다.
// 내신 성적 입력의 5초 새로 받기는 겹치는 동안만 막는다(새로 받기가 사이에 끼면 '먼저 받은 뒤 고친' 경우가 되어 충돌이 아니다 — naesin_input 충돌 시험과 같음).
// 서버 쪽 동시 실행(요청 여러 개를 한꺼번에)은 서버 시험(tests/server)에서 따로 본다. 여기서는 화면 둘만.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const key = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
const WHO = [["tb-a@test.kr", "동시선생A"], ["tb-b@test.kr", "동시선생B"]] as const;

/** 선생님 둘: 따로 로그인한 브라우저 문맥 둘. quiet 이면 내신 5초 새로 받기(naesinRev·naesinChanged)를 막는다 */
async function twoPages(browser: Browser): Promise<{ pages: [Page, Page]; quiet: { on: boolean }; close: () => Promise<void> }> {
  const quiet = { on: false };
  const ctxs = await Promise.all(WHO.map(() => browser.newContext({ baseURL: `${WEB}/`, viewport: { width: 1360, height: 860 }, locale: "ko-KR" })));
  const pages = await Promise.all(ctxs.map((c) => c.newPage())) as [Page, Page];
  for (const [i, p] of pages.entries()) {
    await prepare(p);
    await p.route((u) => u.href === API, (r) => {
      const a = (r.request().postDataJSON() as J | null)?.action;
      return quiet.on && (a === "naesinRev" || a === "naesinChanged") ? r.abort("failed") : r.fallback();
    });
    await p.goto("/");
    await loginAs(p, WHO[i][0], WHO[i][1]);
  }
  return { pages, quiet, close: async () => { for (const c of ctxs) await c.close(); } };
}

const conflictDlg = (p: Page) => p.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
/** 두 화면의 같은 칸에 서로 다른 값을 넣고 거의 동시에 칸을 벗어남 → 충돌 창이 정확히 한 화면에만 뜬다. 진 쪽·이긴 쪽을 돌려준다 */
async function race(pages: [Page, Page], cell: (p: Page) => Locator, vals: [string, string]) {
  for (const [i, p] of pages.entries()) await cell(p).fill(vals[i]);
  await Promise.all(pages.map((p) => cell(p).blur()));
  const n = async () => (await conflictDlg(pages[0]).count()) + (await conflictDlg(pages[1]).count());
  await expect.poll(n, { timeout: 15_000, message: "충돌 창 수(두 화면 합)" }).toBe(1);
  const li = (await conflictDlg(pages[0]).count()) ? 0 : 1;
  return { loser: pages[li], winner: pages[1 - li], mine: vals[li], theirs: vals[1 - li], dlg: conflictDlg(pages[li]) };
}

test("준비: 내신·기출 분석 켜기 · 관리 선생님 둘 · 학교 · 학생 둘 · 내신 시험 줄 · 기출 문항 · 선택 목록", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis')`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.center = centers.find((c) => c.workspace_id === "weiz")!; // 센터 1 = 작업공간 A 의 첫째(이름은 적지 않음)
  S.cid = S.center.id;
  for (const [e] of WHO) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [
      { workspace_id: "weiz", area: "scores_naesin", role: "admin", center_ids: null }, { workspace_id: "weiz", area: "analysis", role: "admin", center_ids: null }] });
  }
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '동시중', '중')`);
  S.school = ((await call(request, S.owner, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "동시중")!.id;
  S.exam = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of ["동시가", "동시나"]) {
    const st = (await call(request, S.owner, "naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: S.school, grade_at: "중2", name: n })).student.id;
    await call(request, S.owner, "naesinRowAdd", { id: S.exam, school_id: S.school, grade_at: "중2", student_id: st, score: "88" });
  }
  await call(request, S.owner, "anaSave", { ...key(), base: 0, comment: "동시 총평", questions: [{ no: "1", form: "객관식", content: "처음 문항" }] });
  await call(request, S.owner, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서술형"] });
});

const scoreOf = async (rq: APIRequestContext, name: string) => ((await call(rq, S.owner, "naesinExamGet", { id: S.exam })).rows as J[]).find((r) => r.name === name)!.score;

test("① 내신 성적 입력: 같은 학생 점수를 두 화면에서 동시에 → 한쪽만 충돌 창, 그대로 두기·내 값으로 바꾸기 모두 서버·두 화면 같음", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { pages, quiet, close } = await twoPages(browser);
  const cell = (p: Page) => p.getByLabel("동시중 중2 동시가 점수");
  for (const p of pages) {
    await p.goto(`/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
    await expect(p.locator(".main h1")).toHaveText("성적 입력");
    await expect(cell(p)).toHaveValue("88");
  }
  // 1회: 진 쪽이 [그대로 두기] → 먼저 저장된 값으로 모두 같음
  quiet.on = true;
  const a = await race(pages, cell, ["70", "75"]);
  await expect(a.dlg).toContainText(`다른 분이 넣은 값: ${a.theirs}`);
  await shot(a.loser, "D1_내신점수_두화면_충돌창");
  await a.dlg.getByRole("button", { name: /그대로 두기$/ }).click();
  await expect(cell(a.loser)).toHaveValue(a.theirs);
  await expect(cell(a.winner)).toHaveValue(a.theirs);
  expect(String(await scoreOf(request, "동시가"))).toBe(a.theirs);
  // 2회: 진 쪽이 [내 값으로 바꾸기] → 늦은 쪽 값이 서버에, 이긴 쪽 화면도 새로 받기로 그 값이 됨
  const b = await race(pages, cell, ["61", "62"]);
  await b.dlg.getByRole("button", { name: /^내 값/ }).click();
  await expect.poll(async () => String(await scoreOf(request, "동시가"))).toBe(b.mine);
  await expect(cell(b.loser)).toHaveValue(b.mine);
  quiet.on = false;
  await expect(cell(b.winner)).toHaveValue(b.mine, { timeout: 15_000 });
  // 다른 학생 줄은 그대로(엉뚱한 줄에 쓰지 않음)
  expect(String(await scoreOf(request, "동시나"))).toBe("88");
  for (const p of pages) await expect(p.getByLabel("동시중 중2 동시나 점수")).toHaveValue("88");
  await close();
});

/** 기출 분석 문항 입력: 센터 1 · 학년도 · 동시중 · 2학년 · 1학기 중간 */
async function openPaper(p: Page) {
  await p.goto("/#/weiz/analysis/input");
  await p.getByLabel("센터", { exact: true }).selectOption({ label: S.center.name });
  await p.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = p.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "동시중" }).getAttribute("value"))!);
  await p.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await p.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  await expect(p.locator(".main h1")).toHaveText("문항 입력");
}
const qContent = async (rq: APIRequestContext) => ((await call(rq, S.owner, "anaSheet", key())).questions as J[])[0].content;

test("② 기출 분석 문항 입력: 같은 문항 내용을 두 화면에서 동시에 → 한쪽만 충돌 창, 서버·다시 연 화면 같음", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { pages, close } = await twoPages(browser);
  const cell = (p: Page) => p.locator(".main").getByLabel("1번째 줄 세부 내용");
  for (const p of pages) { await openPaper(p); await expect(cell(p)).toHaveValue("처음 문항"); }
  const a = await race(pages, cell, ["A 가 고친 문항", "B 가 고친 문항"]);
  await expect(a.dlg).toContainText(`다른 분이 넣은 값: ${a.theirs}`);
  await shot(a.loser, "D1_문항입력_두화면_충돌창");
  await a.dlg.getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(a.loser)).toHaveValue(a.theirs);
  await expect(cell(a.winner)).toHaveValue(a.theirs);
  expect(await qContent(request)).toBe(a.theirs);
  const b = await race(pages, cell, ["A 가 또 고침", "B 가 또 고침"]);
  await b.dlg.getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await expect.poll(() => qContent(request)).toBe(b.mine);
  await expect(cell(b.loser)).toHaveValue(b.mine);
  // 문항 입력은 5초 새로 받기가 없다(설계) — 이긴 쪽 화면은 옛 값을 보이고 있으나, 그 옛 값을 바탕으로 고치면 덮어쓰지 않고 충돌 창이 뜬다
  await expect(cell(b.winner)).toHaveValue(b.theirs);
  await cell(b.winner).fill("옛 화면에서 고침");
  await cell(b.winner).blur();
  await expect(conflictDlg(b.winner)).toContainText(`다른 분이 넣은 값: ${b.mine}`);
  await conflictDlg(b.winner).getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(b.winner)).toHaveValue(b.mine);
  expect(await qContent(request)).toBe(b.mine);
  // 새로 고쳐 열어도 서버 값
  await b.winner.reload();
  await openPaper(b.winner);
  await expect(cell(b.winner)).toHaveValue(b.mine);
  await close();
});

const formCodes = async (rq: APIRequestContext) => ((await call(rq, S.owner, "anaCodes")).codes as J[])
  .filter((c) => c.kind === "form" && c.subject === "수학" && c.level === "중").sort((x, y) => x.sort - y.sort).map((c) => c.name).join("\n");
const displayName = async (rq: APIRequestContext) => ((await call(rq, S.owner, "naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id === S.cid)!.display_name ?? "";

test("③④ 내신 설정: 선택 목록·학원 표시 이름을 두 화면에서 동시에 → 한쪽만 충돌 창, 서버 값 = 고른 쪽", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { pages, close } = await twoPages(browser);
  for (const p of pages) {
    await openPaper(p);
    await p.goto("/#/weiz/naesin/qsettings");
    await expect(p.locator(".main").getByLabel("선택 목록")).toHaveValue("객관식\n서술형");
  }
  const codes = (p: Page) => p.locator(".main").getByLabel("선택 목록");
  const a = await race(pages, codes, ["객관식\n서술형\n단답형A", "객관식\n서술형\n단답형B"]);
  await shot(a.loser, "D1_내신설정_선택목록_두화면_충돌창");
  await a.dlg.getByRole("button", { name: "그대로 두기" }).click();
  expect(await formCodes(request)).toBe(a.theirs);
  await expect(codes(a.loser)).toHaveValue(a.theirs);
  const b = await race(pages, codes, ["객관식\n단답형A", "객관식\n단답형B"]);
  await b.dlg.getByRole("button", { name: "내 목록으로 바꾸기" }).click();
  await expect.poll(() => formCodes(request)).toBe(b.mine);
  await expect(codes(b.loser)).toHaveValue(b.mine);

  const nm = (p: Page) => p.locator(".main").getByLabel("학원 표시 이름");
  const c = await race(pages, nm, ["동시 학원 A", "동시 학원 B"]);
  await expect(c.dlg).toContainText(`다른 분이 넣은 값: ${c.theirs}`);
  await c.dlg.getByRole("button", { name: "그대로 두기" }).click();
  expect(await displayName(request)).toBe(c.theirs);
  await expect(nm(c.loser)).toHaveValue(c.theirs);
  const d = await race(pages, nm, ["동시 학원 C", "동시 학원 D"]);
  await d.dlg.getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await expect.poll(() => displayName(request)).toBe(d.mine);
  await expect(nm(d.loser)).toHaveValue(d.mine);
  await close();
});

test("끝: 시험 DB 두 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis')`);
});
