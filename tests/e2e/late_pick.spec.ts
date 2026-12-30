// 저장이 끝나기 전에(느리거나 끊겼을 때) 고르기를 바꾸면: 글이 고칠 때의 자리에 저장되고, 옮겨 간 자리에는 아무것도 섞이지 않는다(실전특강 틀110 과 같은 꼴을 그 밖에서).
//   기출 문항 입력(새 시험 총평 · 여러 칸 붙여넣기 · AI 검수 확정과 초안) · 내신 설정(선택 목록 · 표시 이름) · 내신 성적(붙여넣기 · 쓰다 만 새 줄) · 모의고사 설정(넘친 문항).
//   요청이나 답을 붙잡아 둔 채 고르기를 바꾸고 놓는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 late_pick/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { okIfAsked } from "./ask_ok";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API, WEB } from "./urls";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("late_pick");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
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
const exam = (page: Page, name: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name }).click();
const paperKey = (grade: number, semester: number, period: string) => ({ school_id: S.school, school_year: year, subject: "수학", grade, semester, period });
const paperUrl = (grade: number, e: string) => `/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=${grade}&e=${encodeURIComponent(e)}`;
const comment = async (grade: number, sem: number, p: string): Promise<string> => (await call("anaSheet", paperKey(grade, sem, p))).paper?.comment ?? "";
const total = (page: Page) => page.getByLabel("문항 분석 총평");

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin','scores_mock','daily','admission')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상늦음중', '중')`);
  S.cidB = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "yonsei")!.id;
  if (!((await call("naesinPick", { area: "analysis" }, "yonsei")).subjects as J[] ?? []).some((x) => x.name === "영어")) await call("naesinSubjectSave", { center_id: S.cidB, name: "영어", layout: "basic", sort: 10 }, "yonsei").catch(() => {});
  for (const [ws, c] of [["weiz", S.cid], ["yonsei", S.cidB]]) sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c}, '가상차례중', '중')`);
  for (const ws of ["weiz", "yonsei"]) S[`two_${ws}`] = ((await call("naesinPick", { area: "analysis" }, ws)).schools as J[]).find((x) => x.name === "가상차례중")!.id;
  S.school = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상늦음중")!.id;
});
test.afterAll(() => S.rq?.dispose());

test("기출 문항 입력: 새 시험의 총평을 쓰고 곧바로 다른 새 시험으로 옮겨 총평을 써도 저마다 제 시험에", async ({ page }) => {
  await openAs(page, OWNER, paperUrl(1, "1-중간"), 60_000);
  await expect(total(page)).toBeVisible();
  const h = await hold(page, "anaEnsure");
  await write(total(page), "첫째 시험 총평"); await held(h);
  await exam(page, "1학기 기말");
  await expect(total(page), "옮긴 시험에 앞 시험 글이 보이지 않음").toHaveValue("", { timeout: 4_000 }).catch((e) => { expect.soft(null, String(e).slice(0, 200)).toBeTruthy(); });
  await shot(page, "1_기출총평_옮긴직후");
  h.go(); await after(page);
  await shot(page, "1_기출총평_답온뒤");
  await write(total(page), "둘째 시험 총평"); await after(page);
  expect.soft(await comment(1, 1, "중간"), "첫째 시험").toBe("첫째 시험 총평");
  expect.soft(await comment(1, 1, "기말"), "둘째 시험").toBe("둘째 시험 총평");
});

for (const [ws, ko, subject] of [["weiz", "작업공간 A", "수학"], ["yonsei", "작업공간 B", "영어"]] as const) {
  const cid = () => (ws === "weiz" ? S.cid : S.cidB) as number;
  test(`기출 문항 입력(${ko}): 만드는 답이 2.5초 늦어도 중간 총평은 중간에, 기말 총평은 기말에`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/naesin/qinput?c=${cid()}&y=${year}&s=${encodeURIComponent(subject)}&l=${encodeURIComponent("중")}&sc=${S[`two_${ws}`]}&g=1&e=${encodeURIComponent("1-중간")}`, 60_000);
    await expect(total(page)).toBeVisible();
    await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaEnsure") return r.fallback(); const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, 2500)); await r.fulfill({ response: x }); });
    await write(total(page), "중간 총평");
    await exam(page, "1학기 기말"); await expect(total(page), "기말 화면이 뜸").toHaveValue("");
    await write(total(page), "기말 총평");
    await page.waitForTimeout(3000); await after(page);
    await shot(page, `13_차례대로_${ko.at(-1)}`);
    const got = async (p: string) => (await call("anaSheet", { ...paperKey(1, 1, p), subject, school_id: S[`two_${ws}`] }, ws)).paper?.comment ?? "";
    expect.soft(await got("중간"), "중간").toBe("중간 총평");
    expect.soft(await got("기말"), "기말").toBe("기말 총평");
  });

  test(`내신 성적 입력(${ko}): 명부에 없는 이름과 점수를 쓴 새 줄은 다른 시험에 다녀와도 남고, 옮길 때 알린다`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/naesin?c=${cid()}&y=${year}&s=${encodeURIComponent(subject)}&e=${encodeURIComponent("2-중간")}`, 60_000);
    // 빈 시험은 새 줄 5개로 열린다 — 첫 줄에 쓴다
    await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상차례중" }); await page.getByLabel("새 줄 학년").first().selectOption("2");
    const name = page.getByLabel("새 줄 이름").first(), score = page.getByLabel("새 줄 점수").first(), who = `가상없는${ko.at(-1) === "A" ? "가" : "나"}`;
    await name.fill(who); await expect(page.getByText(`명부에 '${who}' 학생이 없습니다`)).toBeVisible();
    await score.fill("77"); await score.blur();
    await exam(page, "2학기 기말"); await expect(page.locator(".loading")).toHaveCount(0); await page.waitForTimeout(800);
    await shot(page, `14_새줄_옮긴뒤_${ko.at(-1)}`);
    expect.soft(await page.locator("#toasts").innerText(), "무엇이 저장되지 않았는지 알림").toMatch(new RegExp(`2학기 중간 ${subject}.*저장되지 않은 새 줄이 1개.*${who} 77점`));
    expect.soft(await page.getByLabel(/^새 줄 (이름|점수)$/).evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value).join("")), "옮긴 시험에는 그 줄이 없음").toBe("");
    await exam(page, "2학기 중간"); await expect(page.locator(".loading")).toHaveCount(0); await page.waitForTimeout(800);
    await shot(page, `14_새줄_돌아온뒤_${ko.at(-1)}`);
    await expect(name, "쓴 이름이 그대로").toHaveValue(who); await expect(score).toHaveValue("77");
    await expect(page.getByText("목록에서 골라 주세요")).toBeVisible();
    await expect(page.locator("#toasts"), "돌아오면 알림은 접힘").not.toContainText("저장되지 않은 새 줄이");
    await name.click(); await page.getByRole("option", { name: /새 학생으로 만들기/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "만들고 고르기" }).click();
    await expect(page.getByLabel(`가상차례중 중2 ${who} 점수`), "고르면 쓴 점수와 함께 저장").toHaveValue("77");
    expect((await call("naesinExamGet", { center_id: cid(), school_year: year, semester: 2, period: "중간", subject }, ws)).rows).toHaveLength(1);
  });
}

test("기출 문항 입력: 새 시험 만들기가 옮긴 뒤에 끊겨도 [저장 안 됨]이 앞 시험의 총평을 지금 시험에 넣지 않음", async ({ page }) => {
  await openAs(page, OWNER, paperUrl(3, "1-중간"), 60_000);
  await expect(total(page)).toBeVisible();
  const h = await hold(page, "anaEnsure", true);
  await write(total(page), "끊긴 시험 총평"); await held(h);
  await exam(page, "1학기 기말"); await page.waitForTimeout(800);
  h.go(); await after(page);
  await shot(page, "2_기출총평_끊긴뒤");
  const b = page.locator("button.savest").filter({ hasText: "저장 안 됨" });
  if (await b.count()) { await b.first().click(); await expect(page.getByText("저장 중…")).toHaveCount(0, { timeout: 40_000 }); await after(page); }
  await shot(page, "2_기출총평_다시보낸뒤");
  expect.soft(await comment(3, 1, "기말"), "지금 시험에 앞 시험 글이 들어가지 않음").toBe("");
  expect.soft(await comment(3, 1, "중간"), "앞 시험에 들어감").toBe("끊긴 시험 총평");
});

test("기출 문항 입력: 여러 칸을 붙여넣고 곧바로 옮겨도 옮긴 시험의 문항 · 저장 자리가 그대로", async ({ page }) => {
  for (const [p, n] of [["중간", "중간고사"], ["기말", "기말고사"]]) {
    const id = (await call("anaEnsure", paperKey(2, 1, p))).id;
    for (const i of [1, 2]) await call("anaRowAdd", { id, values: { no: String(i), content: `가상 ${n} 문항 ${i}` }, client_key: `late-${p}-${i}` });
  }
  await openAs(page, OWNER, paperUrl(2, "1-중간"), 60_000);
  const c = (i: number) => page.getByLabel(`${i}번째 줄 세부 내용`);
  await expect(c(1)).toHaveValue("가상 중간고사 문항 1");
  const h = await hold(page, "anaCells");
  await pasteAt(page, c(1), "붙인 글 1\n붙인 글 2"); await held(h);
  await exam(page, "1학기 기말");
  await expect(c(1)).toHaveValue("가상 기말고사 문항 1");
  h.go(); await after(page);
  await shot(page, "3_기출붙여넣기_답온뒤");
  expect.soft(await c(1).inputValue(), "옮긴 시험의 문항").toBe("가상 기말고사 문항 1");
  await write(total(page), "기말고사 총평"); await after(page);
  expect.soft(await comment(2, 1, "기말"), "총평은 옮긴 시험에").toBe("기말고사 총평");
  expect.soft(await comment(2, 1, "중간"), "앞 시험에는 없음").toBe("");
});

test("내신 설정 선택 목록: 저장이 끊긴 뒤 과목을 바꾸고 [저장 안 됨]을 눌러도 바꾼 과목의 목록은 그대로", async ({ page }) => {
  const names = async (s: string) => ((await call("anaCodes")).codes as J[]).filter((c) => c.subject === s && c.level === "중" && c.kind === "difficulty").map((c) => c.name);
  for (const s of ["수학", "과학"]) await call("anaCodesSave", { kind: "difficulty", subject: s, level: "중", names: [`${s}난이도`] });
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 60_000);
  const card = page.locator(".card").filter({ has: page.getByLabel("선택 목록", { exact: true }) }), box = card.getByLabel("선택 목록", { exact: true }), pick = (n: string) => card.locator("label", { hasText: new RegExp(`^${n}`) }).locator("select");
  await pick("과목").selectOption("수학"); await pick("종류").selectOption({ value: "difficulty" });
  await expect(box).toHaveValue("수학난이도");
  const h = await hold(page, "anaCodesSave", true);
  await write(box, "수학난이도\n수학새난이도"); await held(h); h.go();
  const b = page.locator("button.savest").filter({ hasText: "저장 안 됨" });
  await expect(b).toBeVisible();
  await pick("과목").selectOption("과학");
  await page.getByRole("dialog", { name: "다른 목록으로 옮길까요?" }).getByRole("button", { name: "머무르기" }).click(); // 저장되지 않은 글이 있으면 먼저 묻는다(틀119)
  await shot(page, "4_선택목록_과목바꿈");
  if (await b.count()) { await b.first().click(); await expect(page.getByText("저장 중…")).toHaveCount(0, { timeout: 30_000 }); await after(page); }
  await shot(page, "4_선택목록_다시보낸뒤");
  expect.soft(await names("과학"), "바꾼 과목은 그대로").toEqual(["과학난이도"]);
  expect.soft(await names("수학"), "고친 과목에").toEqual(["수학난이도", "수학새난이도"]);
});

test("내신 설정 학원 표시 이름: 저장이 센터를 바꾼 뒤에 끊겨도 [저장 안 됨]이 바꾼 센터의 이름을 고치지 않음", async ({ page }) => {
  const two = ((await call("naesinPick", { area: "analysis" })).centers as J[]).filter((c) => c.id !== S.cid)[0];
  const name = async (id: number) => ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id === id)!.display_name ?? "";
  const was = await name(two.id);
  await openAs(page, OWNER, `/#/weiz/naesin/qsettings?c=${S.cid}`, 60_000);
  const box = page.getByLabel("학원 표시 이름"), h = await hold(page, "anaCenterSave", true);
  await write(box, "가상 표시 이름"); await held(h);
  await page.locator(".head select").first().selectOption(String(two.id)); await page.waitForTimeout(600);
  h.go(); await after(page);
  await shot(page, "12_표시이름_센터바꿈");
  const b = page.locator("button.savest").filter({ hasText: "저장 안 됨" });
  if (await b.count()) { await b.first().click(); await after(page); }
  expect.soft(await name(two.id), "바꾼 센터는 그대로").toBe(was);
  expect.soft(await name(S.cid), "고친 센터에").toBe("가상 표시 이름");
});

test("내신 성적 입력: 붙여넣고 곧바로 다른 시험으로 옮겨도 옮긴 시험의 점수가 그대로 보임", async ({ page }) => {
  const st: string[] = [];
  for (const n of ["늦음가", "늦음나"]) st.push((await call("naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: S.school, grade_at: "중2", name: n })).student.id);
  for (const [p, v] of [["중간", "88"], ["기말", "50"]]) {
    const id = (await call("naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: p, subject: "수학" })).id;
    for (const s of st) await call("naesinRowAdd", { id, school_id: S.school, grade_at: "중2", student_id: s, score: v });
  }
  await openAs(page, OWNER, `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 60_000);
  const c = (n: string) => page.getByLabel(`가상늦음중 중2 ${n} 점수`);
  await expect(c("늦음가")).toHaveValue("88");
  const h = await hold(page, "naesinPaste");
  await pasteAt(page, c("늦음가"), "61\n62"); await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 4000); await held(h);
  await exam(page, "1학기 기말");
  await expect(c("늦음가")).toHaveValue("50");
  h.go(); await after(page);
  await shot(page, "5_내신붙여넣기_답온뒤");
  expect.soft([await c("늦음가").inputValue(), await c("늦음나").inputValue()], "옮긴 시험의 점수").toEqual(["50", "50"]);
});

test.describe("모의고사", () => {
  test.beforeAll(async () => {
    for (const [i, n] of [[1, "늦음모하나"], [2, "늦음모두리"]] as const) {
      const sid = (await call("studentSave", { name: n, center_id: S.cid })).id, id = S[`m${i}`] = (await call("mockCreate", { school_year: 2028, round: i, title: `가상 늦음 ${i}차` })).id;
      const g = await call("mockGet", { id }), it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
      await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: i, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
        items: { math: it([["1", "대수", 10], ["2", "기하", 10]]), sci: it([["1", "물리", 10]]) }, cutoffs: [] });
      await call("mockTakerAdd", { id, student_ids: [sid] });
    }
  });
  test("설정: 표 밖으로 넘치게 붙여넣고 곧바로 옮겨도 넘친 문항이 다른 시험에 들어가지 않음", async ({ page }) => {
    await openAs(page, OWNER, `/#/weiz/mock/${S.m1}/settings`, 60_000);
    const c = page.getByLabel("수학 2번 배점", { exact: true });
    await expect(c).toBeVisible();
    const h = await hold(page, "mockSetupPaste");
    await pasteAt(page, page.locator("tr", { has: c }).locator("input").first(), "2\t기하\t9\n3\t대수\t8\n4\t대수\t7"); await held(h);
    await hash(page, `/weiz/mock/${S.m2}/settings`);
    await expect(page.locator(".main")).toContainText("설정"); await page.waitForTimeout(800);
    h.go(); await after(page); await after(page);
    await page.getByLabel("수학 2번 배점", { exact: true }).scrollIntoViewIfNeeded(); await page.locator(".content").first().evaluate((x) => { x.scrollTop += 260; });
    await shot(page, "7_모의설정붙여넣기_답온뒤");
    const nos = async (id: number) => ((await call("mockGet", { id })).items.math as J[]).map((x) => x.no);
    expect.soft(await nos(S.m2), "옮긴 시험은 그대로").toEqual(["1", "2"]);
    expect.soft(await nos(S.m1), "붙여넣은 시험에 새 문항").toEqual(["1", "2", "3", "4"]);
  });
});

/** AI 검수 두 시험(가짜 답). fail = 첫 초안 저장은 실패, 붙잡는 것은 그다음 저장 */
async function aiRuns(page: Page, fail: boolean): Promise<{ conf: number[]; drafts: string[]; free: () => void; card: Locator }> {
  const q = (i: number, t: string) => ({ no: String(i), form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: t, note: "" });
  const run = (id: number) => ({ id, status: "review", mode: "full", school_id: S.school, school_year: year, subject: "수학", grade: 1, semester: 2, period: id === 901 ? "중간" : "기말", school: "가상늦음중", level: "중", center_id: S.cid,
    meta_check: null, meta_choice: "", draft: { questions: [q(1, `가상 초안 ${id}`), q(2, "가상 초안 둘")], comment: "", author: "" }, draft_ver: 1, paper_id: null, error: "", created_by: OWNER, created_at: "2026-12-28T00:00:00Z" });
  const conf: number[] = [], drafts: string[] = [], hold = fail ? 2 : 1; let n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "anaAiCheck") return r.fulfill({ json: { ok: true, open_run: { id: b.period === "중간" ? 901 : 902 }, paper: null, block: null } });
    if (b.action === "anaAiGet") return r.fulfill({ json: { ok: true, run: run(b.run_id), ai: null, pages: [], job: null, checks: null } });
    if (b.action === "anaAiDraft") {
      drafts.push(`${b.run_id}:${b.questions[0].content}/${b.questions[1].content}`); n++;
      if (fail && n === 1) return r.fulfill({ json: { ok: false, error: "가상 실패" } });
      if (n === hold) await gate;
      return r.fulfill({ json: { ok: true, draft_ver: b.draft_ver + 1 } });
    }
    if (b.action === "anaAiConfirm") { conf.push(b.run_id); return r.fulfill({ json: { ok: true, need_ack: true, todo: [] } }); }
    return r.fallback();
  });
  await openAs(page, OWNER, paperUrl(1, "2-중간"), 60_000);
  const card = page.locator(".ai-card").first();
  await expect(card.getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 초안 901");
  return { conf, drafts, free: () => free(), card };
}

test("AI 검수: 두 칸을 잇달아 고치고 첫 저장이 끝나기 전에 다른 시험으로 옮겨도 둘째 칸까지 저장", async ({ page }) => {
  const g = await aiRuns(page, false);
  await write(g.card.getByLabel("1번째 줄 세부 내용"), "고친 첫째"); await expect.poll(() => g.drafts.length).toBe(1);
  await write(g.card.getByLabel("2번째 줄 세부 내용"), "고친 둘째");
  await exam(page, "2학기 기말"); await expect(g.card.getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 초안 902");
  g.free(); await after(page); await after(page);
  await shot(page, "10_AI검수_옮긴뒤");
  expect(g.drafts.at(-1), "둘째로 고친 글도 앞 시험 초안으로").toBe("901:고친 첫째/고친 둘째");
});

test("AI 검수: 못 보낸 초안이 있는 채 다른 시험을 누르면 물음 → 머무르면 그대로 · 버리고 옮기면 옮겨짐", async ({ page }) => {
  const g = await aiRuns(page, true), c = g.card.getByLabel("1번째 줄 세부 내용"), ask = page.getByRole("dialog", { name: "화면을 옮길까요?" });
  await write(c, "고친 첫째"); await expect(g.card.getByText("저장 안 됨")).toBeVisible();
  await exam(page, "2학기 기말"); await expect(ask).toContainText("AI 분석 검수 초안");
  await ask.getByRole("button", { name: "머무르기" }).click(); await expect(c).toHaveValue("고친 첫째"); await expect(g.card.getByText("저장 안 됨")).toBeVisible();
  await exam(page, "2학기 기말"); await ask.getByRole("button", { name: "버리고 옮기기" }).click(); await expect(c).toHaveValue("가상 초안 902");
  g.free();
});

test("AI 검수: 못 보낸 초안을 다시 보내며 확정하는 사이 다른 시험으로 옮겨도 그 시험을 확정하지 않음", async ({ page }) => {
  const g = await aiRuns(page, true);
  await write(g.card.getByLabel("1번째 줄 세부 내용"), "고친 첫째"); await expect(g.card.getByText("저장 안 됨")).toBeVisible();
  await g.card.getByRole("button", { name: "확정 저장" }).click(); await expect.poll(() => g.drafts.length).toBe(2);
  await exam(page, "2학기 기말"); await expect(g.card.getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 초안 902");
  g.free(); await after(page); await after(page);
  await shot(page, "11_AI검수확정_옮긴뒤");
  expect(g.conf, "옮긴 시험을 확정하지 않음").not.toContain(902);
});
