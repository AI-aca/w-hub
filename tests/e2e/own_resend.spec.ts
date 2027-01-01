// 저장은 됐는데 답만 잃은 뒤 값을 고침(2027-01-01, 공용 shared/ui/cell_queue.ts): 앞에는 혼자 쓰는데도 '다른 분이 먼저 바꿨습니다'가 떴고, 큰 단추 [그대로 두기]를 누르면 고친 값이 버려졌다.
//   칸마다 ① 80 을 보내고 답을 잃음 → 85 로 고침 → 묻지 않고 85 가 들어감 ② 답을 잃은 뒤 다른 분이 같은 칸을 정말 바꿈 → 전처럼 창이 뜨고, [그대로 두기]면 그분 값.
//   모의고사 점수 · 배점 · 내신 점수 · 기출 문항 내용 · 주간 기록 · 복습 점수 · 수강생 메모 · 일일보고. 그 뒤 = 새 시험 만들기 · 엑셀 가져오기 · 표 붙여넣기의 답을 잃음(틀191 · 틀193). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

const PR = 990, LOAD = { timeout: 30_000 }, S: J = {}, ME = "or-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 120_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 다른 분(원장)의 저장 */
const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => apiCall(rq, action, body, S.owner, ws);
const paper = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });

test.beforeAll(async ({ request: rq }) => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('scores_mock', 'scores_naesin', 'analysis', 'class', 'scores_weekly', 'daily')");
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [
    ...["scores_mock", "scores_naesin", "analysis", "class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: null })), { workspace_id: "yonsei", area: "daily", role: "editor", center_ids: null }] });
  S.center = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  S.st = [];
  for (const n of ["가상하나", "가상둘"]) S.st.push((await call(rq, "studentSave", { name: n, center_id: S.center.id })).id);
  S.mock = (await call(rq, "mockCreate", { school_year: 2041, round: 1, title: "가상 되보내기" })).id;
  await call(rq, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area: "대수", max: 100 }, { no: "2", area: "대수", max: 100 }] });
  await call(rq, "mockTakerAdd", { id: S.mock, student_ids: S.st });
  await call(rq, "naesinSubjectSave", { center_id: S.center.id, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.center.id}, '되보내중', '중')`);
  S.school = ((await call(rq, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "되보내중")!.id;
  S.naesin = (await call(rq, "naesinExamEnsure", { center_id: S.center.id, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const ns = (await call(rq, "naesinStudentAdd", { center_id: S.center.id, school_year: year, school_id: S.school, grade_at: "중2", name: "가상내신" })).student.id;
  await call(rq, "naesinRowAdd", { id: S.naesin, school_id: S.school, grade_at: "중2", student_id: ns, score: "50" });
  await call(rq, "anaSave", { ...paper(), base: 0, comment: "처음 총평", questions: [{ no: "1", form: "객관식", content: "처음 문항" }] });
  await call(rq, "classSetup", { kind: "course", name: "가상 되보내기 과정" });
  S.course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "rulesSave", { course_id: S.course, ...SHEET_RULES });
  await call(rq, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(rq, "classSetup", { kind: "class", course_id: S.course, name: "가상반" });
  const m = await call(rq, "classMeta");
  S.term = m.terms[0].id; S.alg = m.subjects[0].id; S.cls = m.classes[0].id;
  await call(rq, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.alg }] });
  await call(rq, "weekSave", { term_id: S.term, category: "수학", label: "1주차" });
  const t = await call(rq, "classTerm", { term_id: S.term });
  S.week = (t.weeks as J[]).find((x) => x.label === "1주차")!.id; S.ses = t.sessions[0].id;
  for (const id of S.st as string[]) {
    await call(rq, "rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id)!;
    await call(rq, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.cls });
  }
  await call(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, "yonsei");
  await call(rq, "dailyEntrySave", { day: "2026-03-10", values: { type: "new", course: "regular", student_name: "가상등록", amount: 300000, memo: "처음 기록" } }, "yonsei");
});

/** 이 동작의 답을 잃게 한다: 서버까지 가서 저장된 뒤 끊김. stop() 뒤로는 그대로 보낸다 */
async function lose(page: Page, action: string, times = Infinity): Promise<{ n: number; stop: () => void }> {
  const s = { n: 0, on: true, stop: () => { s.on = false; } };
  await page.route((u) => u.href === API, async (r) => {
    if (!s.on || s.n >= times || (r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    await r.fetch(); s.n++;
    await r.abort("internetdisconnected");
  });
  return s;
}
interface Cell {
  name: string; action: string; at: (p: Page) => Locator;
  /** 답을 잃은 값 · 고친 값 · 다른 분 값 */
  v: [string, string, string];
  server: () => Promise<unknown>;
  /** 다른 분이 from 값을 to 로 바꿈 */
  other: (from: string, to: string) => Promise<unknown>;
  /** 겹치면 창 대신 알림으로 말하는 표(복습 테스트 표 — week_state.ts conflict): 그 알림의 글 */
  told?: string;
}
const box = (p: Page) => p.getByRole("dialog", { name: /다른 분이 먼저 바꿨습니다/ });
async function both(p: Page, c: Cell): Promise<void> {
  const el = c.at(p), now = async () => String((await c.server()) ?? ""), [lost, mine, theirs] = c.v;
  await expect(el, c.name).toBeVisible(LOAD);
  // ① 혼자: 답을 잃은 뒤 고치면 묻지 않고 들어간다
  let s = await lose(p, c.action);
  await el.fill(lost); await el.press("Tab");
  await expect.poll(() => s.n, LOAD).toBeGreaterThan(0);
  expect(await now(), `${c.name}: 답만 잃음 — 서버에는 들어감`).toBe(lost);
  await el.fill(mine); s.stop(); await el.press("Tab");
  await expect.poll(now, { ...LOAD, message: `${c.name}: 고친 값이 들어감` }).toBe(mine);
  await expect(p.locator(".hsave .savest")).toHaveText(/^저장됨/, LOAD);
  await expect(box(p), `${c.name}: 혼자인데 묻지 않음`).toHaveCount(0);
  await expect(el).toHaveValue(mine);
  // ② 답을 잃은 뒤 다른 분이 정말 바꿈: 전처럼 묻고, 그대로 두면 그분 값
  s = await lose(p, c.action);
  await el.fill(lost); await el.press("Tab");
  await expect.poll(() => s.n, LOAD).toBeGreaterThan(0);
  await c.other(lost, theirs);
  expect(await now()).toBe(theirs);
  await el.fill(mine); s.stop(); await el.press("Tab");
  if (c.told) await expect(p.locator("#toasts"), `${c.name}: 다른 분이 바꾼 것은 알린다`).toContainText(c.told, LOAD);
  else { await expect(box(p), `${c.name}: 다른 분이 바꾼 것은 묻는다`).toBeVisible(LOAD); await expect(box(p)).toContainText(theirs); await expect(box(p)).toContainText(mine); }
  expect(await now(), `${c.name}: 창이 뜬 동안 덮지 않음`).toBe(theirs);
  if (c.name === "모의고사 점수") { await prPhoto(p, PR, "ask-other"); await prPhoto(p, PR, "ask-other-1280", 1280); }
  if (!c.told) await box(p).getByRole("button", { name: /그대로 두기$/ }).click();
  await expect(el).toHaveValue(theirs, LOAD);
  expect(await now()).toBe(theirs);
  // ③ 창을 닫은 뒤 이어서 고치면 묻지 않고 들어간다(답을 잃은 값의 기억이 남아 있지 않음)
  await el.fill(mine); await el.press("Tab");
  await expect.poll(now, LOAD).toBe(mine);
  await expect(box(p)).toHaveCount(0);
  await p.unrouteAll({ behavior: "ignoreErrors" });
}

test("모의고사 점수 · 배점", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/input`, 45_000);
  const g = async () => await call(rq, "mockGet", { id: S.mock }), kid = async () => ((await g()).takers as J[]).find((x) => x.name === "가상하나")!, it = async () => (await g()).items.math;
  await both(p, { name: "모의고사 점수", action: "mockCell", at: (x) => x.getByLabel(/가상하나.*수학 1번$/), v: ["80", "85", "90"], server: async () => (await kid()).m[0],
    other: async (from, to) => call(rq, "mockCell", { id: S.mock, attempt_id: (await kid()).id, item_id: (await it())[0].id, value: to, from }) });
  await p.goto(`/#/weiz/mock/${S.mock}/settings`);
  await both(p, { name: "모의고사 배점", action: "mockItemCell", at: (x) => x.getByLabel("수학 2번 배점"), v: ["40", "45", "60"], server: async () => (await it())[1].max,
    other: async (from, to) => call(rq, "mockItemCell", { id: S.mock, item_id: (await it())[1].id, field: "max", value: Number(to), from: Number(from), cap: [] }) });
});

test("내신 점수 · 기출 문항 내용", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/naesin?c=${S.center.id}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 45_000);
  const row = async () => (await call(rq, "naesinExamGet", { id: S.naesin })).rows[0] as J;
  await both(p, { name: "내신 점수", action: "naesinCell", at: (x) => x.getByLabel("되보내중 중2 가상내신 점수"), v: ["80", "85", "90"], server: async () => (await row()).score,
    other: async (from, to) => call(rq, "naesinCell", { id: S.naesin, attempt_id: (await row()).id, field: "score", value: to, from }) });
  await p.goto("/#/weiz/analysis/input");
  await p.getByLabel("센터", { exact: true }).selectOption({ label: S.center.name });
  await p.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = p.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "되보내중" }).getAttribute("value"))!);
  await p.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await p.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const sheet = async () => await call(rq, "anaSheet", paper());
  await both(p, { name: "기출 문항 내용", action: "anaCell", at: (x) => x.locator(".main").getByLabel("1번째 줄 세부 내용"), v: ["앞 문항", "고친 문항", "다른 분 문항"], server: async () => (await sheet()).questions[0].content,
    other: async (from, to) => { const s = await sheet(); return call(rq, "anaCell", { id: s.paper.id, q_id: s.questions[0].id, field: "content", value: to, from }); } });
});

test("주간 기록 · 복습 점수 · 수강생 메모", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/class/${S.term}/week/now/${S.cls}/${S.alg}/${S.week}`, 45_000);
  const st = S.st[0], rec = async () => ((await call(rq, "weeklySheet", { session_id: S.ses, class_id: S.cls })).records as J[]).find((x) => x.student_id === st)?.beh;
  await both(p, { name: "주간 기록", action: "recordSave", at: (x) => x.getByLabel("가상하나 태도 지적", { exact: true }), v: ["2", "3", "4"], server: rec,
    other: (from, to) => call(rq, "recordSave", { session_id: S.ses, class_id: S.cls, student_id: st, field: "beh", value: Number(to), from: Number(from) }) });
  // 날짜가 붙지 않은 복습 점수는 한 항목씩 쓰기 › 복습 테스트에서 넣는다(날짜가 붙은 점수는 주간 입력의 테스트 칸 — recordSave)
  await p.goto(`/#/weiz/class/${S.term}/week/item/${S.cls}/${S.alg}/review`);
  const rev = async () => ((await call(rq, "reviewScores", { term_id: S.term, subject_id: S.alg, class_id: S.cls })).rows as J[]).find((x) => x.student.student_id === st)?.scores[0].score;
  await both(p, { name: "복습 점수", action: "reviewSave", at: (x) => x.getByLabel("가상하나 복습 1회 점수", { exact: true }), v: ["70", "75", "95"], server: rev, told: "다른 분이 먼저 바꿔 내 값(75)을 저장하지 않았습니다",
    other: (from, to) => call(rq, "reviewSave", { term_id: S.term, subject_id: S.alg, student_id: st, no: 1, score: Number(to), from: { score: Number(from), state: "응시" } }) });
  await p.goto(`/#/weiz/class/${S.term}/roster`);
  const note = async () => ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === st)!.note;
  await both(p, { name: "수강생 메모", action: "rosterSave", at: (x) => x.getByLabel("가상하나 메모", { exact: true }), v: ["앞 메모", "고친 메모", "다른 분 메모"], server: note,
    other: (from, to) => call(rq, "rosterSave", { course_id: S.course, term_id: S.term, student_id: st, field: "note", value: to, from }) });
});

test("일일보고 한 줄", async ({ page: p, request: rq }) => {
  await openAs(p, ME, "/#/yonsei/daily/day?d=2026-03-10", 45_000);
  const row = async () => ((await call(rq, "dailyDay", { day: "2026-03-10" }, "yonsei")).rows as J[]).find((x) => x.student_name === "가상등록")!;
  await both(p, { name: "일일보고", action: "dailyEntrySave", at: (x) => x.getByLabel("1번째 줄 기록", { exact: true }), v: ["앞 기록", "고친 기록", "다른 분 기록"], server: async () => (await row()).memo,
    other: async (_f, to) => { const r = await row(); return call(rq, "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: to } }, "yonsei"); } });
});

test("새 시험 만들기: 답을 잃고 차수를 고쳐 다시 눌러도 시험은 하나", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/manage`, 45_000);
  const list = async () => ((await call(rq, "mockList")).rows as J[]).filter((x) => x.school_year === 2042).map((x) => `${x.round}차 ${x.title}`);
  await p.getByRole("button", { name: /새 시험 만들기/ }).first().click(LOAD);
  const d = p.getByRole("dialog", { name: "새 시험 만들기" }), go = d.getByRole("button", { name: "만들기", exact: true });
  await d.getByLabel("학년도").fill("2042"); await d.getByLabel("차수").fill("2"); await d.getByLabel("시험 이름").fill("가상 새 시험");
  const s = await lose(p, "mockCreate");
  await go.click(); await expect.poll(() => s.n, LOAD).toBe(1);
  await expect(go).toBeEnabled(LOAD); expect(await list(), "답만 잃음").toEqual(["2차 가상 새 시험"]);
  const band = p.locator("#net .net-band"), body = d.locator(".db");
  await expect(band).toContainText("저장됐는지 알 수 없습니다", LOAD); await expect(body, "같은 뜻의 붉은 글은 하나만").not.toContainText("서버에 연결하지 못했습니다");
  await prPhoto(p, PR, "new-exam-lost"); await prPhoto(p, PR, "new-exam-lost-1280", 1280);
  await d.getByLabel("차수").fill("3"); s.stop(); await go.click();
  await expect(d).toHaveCount(0, LOAD); await expect(p).toHaveURL(/\/settings/);
  expect(await list()).toEqual(["3차 가상 새 시험"]); await expect(band).toHaveCount(0);
});

test("엑셀 가져오기: 답만 잃으면 들어간 대로 말하고, 정말 안 들어갔으면 안 들어갔다고 말함", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/manage`, 45_000);
  const file = (round: number) => ({ name: `가상 ${round}차.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(xlsxBytes(toolSheets({ year: 2043, round, title: `가상 ${round}차`,
    items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [], rows: ["가상하나", "가상둘"].map((name, i) => ({ name, center: S.center.name, m: [7 + i], s: [5] })), avg: { m: [7.5], s: [5] } }))) });
  const list = async () => ((await call(rq, "mockList")).rows as J[]).filter((x) => x.school_year === 2043).map((x) => `${x.round}차 응시 ${x.takers}`);
  const box = p.locator(".mk-imp"), run = async () => { await p.getByRole("button", { name: "가져오기 실행" }).click(); await p.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click(); };
  await p.locator("input[type=file]").setInputFiles(file(1));
  await expect(box).toContainText("넣을 점수 4 /", LOAD);
  const s = await lose(p, "mockImport", 1), band = p.locator("#net .net-band"); await run();
  await expect(box, "들어간 것을 다시 확인해 말함").toContainText("넣음: 바뀐 칸 4개(답이 끊겨 다시 확인함)", LOAD); expect(await list()).toEqual(["1차 응시 2"]);
  await p.waitForTimeout(1000); await expect(band, "들어간 것을 알린 뒤에는 '저장됐는지 알 수 없습니다'가 남지 않음").toHaveCount(0, LOAD); expect(await list(), "다시 물어도 더 넣지 않음").toEqual(["1차 응시 2"]);
  await prPhoto(p, PR, "import-lost"); await prPhoto(p, PR, "import-lost-1280", 1280);
  s.stop();
  // 서버에 닿지도 못함
  await p.locator("input[type=file]").setInputFiles(file(2));
  await expect(box.getByText("새로 추가")).toBeVisible(LOAD);
  await p.getByTestId("mock-sent").getByRole("radio", { name: /^앞 것은 그대로 두고/ }).check(LOAD); // 앞 파일의 답을 잃은 뒤라 새 파일이 그것을 고친 것인지 묻는다(틀191)
  let cut = true;
  await p.route((u) => u.href === API, (r) => (cut && (r.request().postDataJSON() as J | null)?.action === "mockImport" ? r.abort("internetdisconnected") : r.fallback()));
  await run();
  await expect(p.locator("#toasts")).toContainText("그 파일은 아직 들어간 것이 없습니다", LOAD); expect(await list()).toEqual(["1차 응시 2"]);
  await expect(p.locator("#toasts"), "하나도 못 넣은 때는 끊긴 말부터").not.toContainText("0개 파일"); await expect(p.locator("#toasts").getByText(/^답을 받지 못해 다시 확인했더니/)).toBeVisible();
  await prPhoto(p, PR, "import-none"); await prPhoto(p, PR, "import-none-1280", 1280);
  await expect(band, "확인한 것을 서버에 알리지 못하면 붉은 줄이 남음(뒤늦게 들어갈 수 있다)").toContainText("저장됐는지 알 수 없습니다", LOAD);
  cut = false; await run();
  await expect(p.locator("#toasts")).toContainText("1개 파일을 가져왔습니다", LOAD); expect((await list()).sort()).toEqual(["1차 응시 2", "2차 응시 2"]);
  await expect(band, "같은 것을 다시 보내 들어갔으면 내려감").toHaveCount(0, LOAD);
  // 보내는 길 하나만 끊김: 안 들어간 것을 확인하면 그 가져오기를 닫고 붉은 줄도 내린다. 끊긴 요청이 뒤늦게 도착해도 넣지 않는다
  await p.locator("input[type=file]").setInputFiles(file(3));
  await expect(box.getByText("새로 추가")).toBeVisible(LOAD);
  const keep = p.getByTestId("mock-sent").getByRole("radio", { name: /^앞 것은 그대로 두고/ }); if (await keep.count()) await keep.check();
  const sent: J[] = [];
  await p.route((u) => u.href === API, (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== "mockImport") return r.fallback(); sent.push(b); return sent.length === 1 ? r.abort("connectionreset") : r.fallback(); });
  await run();
  await expect.poll(() => sent.map((b) => b.close === true), LOAD).toEqual([false, true, false]);
  await expect(p.locator("#toasts")).toContainText("그 파일은 아직 들어간 것이 없습니다", LOAD); await expect(band, "안 들어간 것을 확인했으면 '저장됐는지 알 수 없습니다'가 남지 않음").toHaveCount(0, LOAD);
  expect((await list()).sort(), "뒤늦게 도착한 것은 넣지 않음").toEqual(["1차 응시 2", "2차 응시 2"]);
  await prPhoto(p, PR, "import-shut"); await prPhoto(p, PR, "import-shut-1280", 1280);
  await run();
  await expect.poll(async () => (await list()).sort(), LOAD).toEqual(["1차 응시 2", "2차 응시 2", "3차 응시 2"]); expect(sent[3]!.client_key, "다시 실행은 새 열쇠").not.toBe(sent[0]!.client_key); await expect(band).toHaveCount(0);
});

/** 표에 붙여넣기. 값이 든 칸을 바꾼다고 물으면 [계속] */
async function pasteAt(p: Page, at: Locator, text: string, sure = true): Promise<void> {
  await at.focus();
  await at.evaluate((el, t) => { const d = new DataTransfer(); d.setData("text/plain", t); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);
  if (sure) await p.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click(LOAD);
}
test("점수 표 · 설정 표 붙여넣기(틀193): 답만 잃은 뒤 고친 표를 다시 붙이면 들어가고, 다른 분이 바꾼 칸이면 전처럼 하나도 안 넣음", async ({ page: p, request: rq }) => {
  const id = (await call(rq, "mockCreate", { school_year: 2044, round: 1, title: "가상 붙임" })).id;
  await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 100 }, { no: "2", area: "대수", max: 100 }] });
  await call(rq, "mockTakerAdd", { id, student_ids: S.st });
  const g = async () => await call(rq, "mockGet", { id }), kid = async () => ((await g()).takers as J[]).find((x) => x.name === "가상하나")!, m = async () => (await kid()).m as number[];
  await openAs(p, ME, `/#/weiz/mock/${id}/input`, 45_000);
  const one = p.getByLabel(/가상하나.*수학 1번$/), two = p.getByLabel(/가상하나.*수학 2번$/), toasts = p.locator("#toasts");
  await expect(one).toBeVisible(LOAD);
  let s = await lose(p, "mockPaste");
  await pasteAt(p, one, "30\t31.25", false); await expect.poll(() => s.n, LOAD).toBe(1);
  expect(await m(), "답만 잃음 — 서버에는 들어감").toEqual([30, 31.3]);
  s.stop(); await pasteAt(p, one, "30\t35", false);
  await expect(two).toHaveValue("35", LOAD); expect(await m()).toEqual([30, 35]);
  await expect(toasts, "혼자인데 다른 분이라 하지 않음").not.toContainText("다른 분");
  // 답을 잃은 뒤 다른 분이 한 칸을 정말 바꿈
  s = await lose(p, "mockPaste");
  await pasteAt(p, one, "40\t41"); await expect.poll(() => s.n, LOAD).toBe(1);
  await call(rq, "mockCell", { id, attempt_id: (await kid()).id, item_id: (await g()).items.math[1].id, value: "50", from: 41 });
  s.stop(); await pasteAt(p, one, "42\t43");
  await expect(toasts).toContainText("다른 분이 바꾼 칸이 1개", LOAD); expect(await m(), "하나도 안 넣음").toEqual([40, 50]);
  await expect(two).toHaveValue("50", LOAD);
  await pasteAt(p, one, "42\t43"); await expect.poll(m, LOAD).toEqual([42, 43]); // 새로 받은 값을 보고 다시 붙이면 들어감
  await p.unrouteAll({ behavior: "ignoreErrors" });
  // 설정 표: 답을 잃은 뒤 다시 받는 것이 늦어 화면이 아직 옛 값일 때 고쳐 다시 붙임
  const max = async () => ((await g()).items.math as J[]).map((x) => x.max);
  await p.goto(`/#/weiz/mock/${id}/settings`);
  const top = p.getByLabel("수학 1번 배점"); await expect(top).toBeVisible(LOAD);
  s = await lose(p, "mockSetupPaste"); let open = (): void => {}, slow = 0; const gate = new Promise<void>((ok) => { open = ok; });
  await p.route((u) => u.href === API, async (r) => { if (["mockGet", "mockChanged", "mockRev"].includes((r.request().postDataJSON() as J | null)?.action)) { slow++; await gate; } await r.fallback(); });
  await pasteAt(p, top, "80\n81", false); await expect.poll(() => s.n, LOAD).toBe(1); await expect.poll(() => slow, LOAD).toBeGreaterThan(0);
  await expect(top, "화면은 옛 값인 채").toHaveValue("100");
  expect(await max()).toEqual([80, 81]);
  s.stop(); await pasteAt(p, top, "80\n85", false);
  await expect.poll(max, { ...LOAD, message: "고친 설정 표가 들어감" }).toEqual([80, 85]);
  open(); await expect(p.getByLabel("수학 2번 배점")).toHaveValue("85", LOAD); await expect(toasts).not.toContainText("다른 분");
});

test("엑셀 가져오기(틀191): 답을 잃은 뒤 고친 엑셀을 올리면 앞 것이 들어갔다고 알리고 고르게 함 — 바꾸면 지운 점수도 앞 시험도 남지 않음", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/manage`, 45_000);
  const file = (round: number, rows: [string, (number | null)[]][]) => ({ name: `가상 되올림 ${round}차 ${rows.length}줄.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(xlsxBytes(toolSheets({ year: 2045, round, title: `가상 되올림 ${round}차`,
    items: { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [] }, cutoffs: [], rows: rows.map(([name, m]) => ({ name, center: S.center.name, m, s: [] })), avg: { m: [5, 5], s: [] } }))) });
  const list = async () => ((await call(rq, "mockList")).rows as J[]).filter((x) => x.school_year === 2045).map((x) => `${x.round}차 응시 ${x.takers}`).sort();
  const scores = async (round: number) => { const e = ((await call(rq, "mockList")).rows as J[]).find((x) => x.school_year === 2045 && x.round === round)!; return ((await call(rq, "mockGet", { id: e.id })).takers as J[]).map((t) => [t.name, ...t.m]); };
  const box = p.locator(".mk-imp"), sent = p.getByTestId("mock-sent"), pick = p.locator("input[type=file]"), go = p.getByRole("button", { name: "가져오기 실행" });
  const run = async () => { await go.click(); await p.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click(); };
  // 답도, 다시 확인하는 답도 잃음 → 들어갔는지 모름
  await pick.setInputFiles(file(1, [["가상하나", [7, 8]], ["가상둘", [6, 5]]]));
  await expect(box).toContainText("넣을 점수 4 /", LOAD);
  const a = await lose(p, "mockImport"), b = await lose(p, "mockImportCheck");
  await run(); await expect.poll(() => a.n, LOAD).toBe(1);
  await expect(p.locator("#toasts")).toContainText("들어갔는지 확인하지 못했습니다", LOAD); await expect(p.locator("#toasts")).not.toContainText("0개 파일"); expect(await list()).toEqual(["1차 응시 2"]);
  await expect(p.locator("#net .net-band"), "모르면 그대로 남음").toContainText("저장됐는지 알 수 없습니다", LOAD);
  a.stop(); b.stop();
  // 점수 하나를 지우고 차수를 고쳐 다시 올림
  await pick.setInputFiles(file(2, [["가상하나", [7, null]], ["가상둘", [6, 5]]]));
  await expect(sent).toContainText("앞서 올린 파일이 이미 들어가 있습니다", LOAD); await expect(sent).toContainText("2045학년도 1차");
  await expect(go, "고르기 전에는 실행할 것이 없음").toBeDisabled();
  await prPhoto(p, PR, "import-choose"); await prPhoto(p, PR, "import-choose-1280", 1280);
  await sent.getByRole("radio", { name: /^앞 것을 이 파일로 바꾸기/ }).check();
  await expect(go).toBeEnabled(LOAD); await run();
  await expect(p.locator("#toasts")).toContainText("1개 파일을 가져왔습니다", LOAD);
  expect(await list(), "시험은 하나").toEqual(["2차 응시 2"]); expect((await scores(2)).sort()).toEqual([["가상둘", 6, 5], ["가상하나", 7, null]]);
  // 다음에 올리는 파일에는 묻지 않음 · 그대로 두기를 고르면 둘 다
  await pick.setInputFiles(file(3, [["가상하나", [1, 2]]]));
  await expect(box).toContainText("넣을 점수 2 /", LOAD); await expect(sent).toHaveCount(0);
  const c = await lose(p, "mockImport"), d = await lose(p, "mockImportCheck");
  await run(); await expect.poll(() => c.n, LOAD).toBe(1); await expect.poll(() => d.n, LOAD).toBeGreaterThan(0);
  await expect(p.locator("#toasts")).toContainText("들어갔는지 확인하지 못했습니다", LOAD); c.stop(); d.stop();
  await pick.setInputFiles(file(4, [["가상둘", [3, 4]]]));
  await sent.getByRole("radio", { name: /^앞 것은 그대로 두고/ }).check(LOAD);
  await expect(go).toBeEnabled(LOAD); await run();
  await expect.poll(list, LOAD).toEqual(["2차 응시 2", "3차 응시 1", "4차 응시 1"]);
});
