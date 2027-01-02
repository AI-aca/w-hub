// 쓰는 동안 다른 분이 같은 칸을 바꿨을 때(시연 준비 검수 '틀48'): 칸에 쓰기 시작 → 다른 분이 같은 칸을 저장 → 내 화면이 새 값을 받아 옴 → 칸을 벗어나 저장.
//   전에는 새로 받은 값이 '고치기 전 값(from)'이 되어 다른 분의 값을 말없이 덮었다. 지금은 쓰기 시작할 때 보이던 값을 붙잡아 두어(shared/ui/drafts.ts from)
//   서버가 충돌로 알리고, 쓰는 동안에는 칸 아래에 "다른 분이 …(으)로 바꿨습니다"가 뜬다(쓰던 글은 그대로).
// 선생님 둘이 따로 로그인한 브라우저 문맥 둘로 화면에서만 넣는다. 저절로 새로 받는 간격: 모의고사 · 내신 5초, 기출 분석 30초(시계를 당기지 않고 그대로 기다림),
//   주간 기록은 앞 칸 저장 뒤 표를 새로 받을 때. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { conflictLook } from "./conflict_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
const shot = async (page: Page, name: string) => { if (shots) { await maskWs(page); await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}.png` }); } };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 20_000 };
const year = calYear;
const WHO = [["tf-a@test.kr", "가상선생하나"], ["tf-b@test.kr", "가상선생두리"]] as const;

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 선생님 둘: 따로 로그인한 브라우저 문맥 둘 */
async function two(browser: Browser): Promise<{ me: Page; other: Page; close: () => Promise<void> }> {
  const ctxs = await Promise.all(WHO.map(() => browser.newContext({ baseURL: `${WEB}/`, viewport: { width: 1707, height: 897 }, locale: "ko-KR", timezoneId: "Asia/Seoul" })));
  const pages: Page[] = [];
  for (const [i, c] of ctxs.entries()) {
    const p = await c.newPage();
    p.setDefaultTimeout(20_000);
    await prepare(p);
    await p.goto("/", { timeout: 90_000 }); // 처음 여는 화면은 바쁜 PC 에서 늦다
    await loginAs(p, WHO[i][0], WHO[i][1]);
    pages.push(p);
  }
  return { me: pages[0], other: pages[1], close: async () => { for (const c of ctxs) await c.close(); } };
}
const dlgOf = (p: Page) => p.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
const tipOf = (p: Page) => p.locator(".celltip");

interface Clash {
  name: string; me: Page; other: Page; cell: (p: Page) => Locator;
  /** 처음 값 · 다른 분이 넣을 값 · 내가 쓰는 값 */
  old: string; theirs: string; mine: string;
  /** 서버에 저장된 값(글) */
  server: () => Promise<string>;
  /** 내 화면이 다른 분 값을 받아 올 때까지: 다른 분이 저장하기 전에 불러 두고(놓치지 않게), 돌려준 함수를 저장 뒤에 부른다 */
  arrive: () => () => Promise<void>;
  /** 새 값을 받은 뒤 칸에 더 머무는 시간(새로 받기가 여러 번 지나가게) */
  stay?: number;
  /** 머문 채 멈추면 저장하는 화면(내신 점수): 저장하지 않는 덜 친 글을 쳐 두고 머물다가, 떠나기 바로 앞에 mine 을 마저 친다(다 친 글이면 1.2초 뒤 바로 창이 뜬다 — naesin_idle_save.spec.ts) */
  half?: string;
  /** 저절로 새로 받지 않는 화면: 쓰는 동안에는 알 수 없어 칸 아래 알림이 없다(저장할 때 창) */
  noTip?: boolean;
  /** 충돌 창의 [그대로 두기] 글 */
  keep?: RegExp;
}
/** 쓰기 시작 → 다른 분이 저장 → 내 화면이 새 값을 받음 → 칸을 벗어남. 끝에 창에서 그대로 두기 · 한 번 더 해서 내 값으로 바꾸기 */
async function clash(c: Clash): Promise<void> {
  const { me, other } = c, cell = c.cell(me);
  await expect(cell).toHaveValue(c.old, LOAD);
  await expect(c.cell(other)).toHaveValue(c.old, LOAD);
  await cell.fill(c.half ?? c.mine); // 칸을 벗어나지 않음
  const came = c.arrive();
  await c.cell(other).fill(c.theirs); await c.cell(other).blur();
  await expect.poll(c.server, LOAD).toBe(c.theirs);
  await came();
  if (c.stay) await me.waitForTimeout(c.stay);
  if (!c.noTip) await expect(tipOf(me)).toContainText(`"${c.theirs}"`, LOAD);
  await expect(cell, "쓰던 글은 그대로").toHaveValue(c.half ?? c.mine);
  await expect(cell).toBeFocused();
  await shot(me, `${c.name}_1_쓰는중`);
  if (c.half) await cell.fill(c.mine);
  await cell.blur();
  await expect(dlgOf(me)).toContainText(`다른 분이 넣은 값: ${c.theirs}`, LOAD);
  await expect(dlgOf(me), "어느 화면이든 같은 글").toContainText(`내가 넣은 값: ${c.mine}`);
  await expect(me.locator(".hsave .savest"), "고르기 전에는 저장됨이 아님").toHaveText("저장 안 됨");
  await expect(me.locator("#toasts .toast:not(.out)", { hasText: "반영했습니다" }), "창과 같은 일의 알림 없음").toHaveCount(0);
  await expect(tipOf(me)).toBeHidden();
  await conflictLook(me, dlgOf(me), c.keep);
  await shot(me, `${c.name}_2_저장`);
  expect(await c.server(), "창이 뜬 동안 다른 분 값 그대로").toBe(c.theirs);
  await dlgOf(me).locator(".df button").last().click();
  await expect(cell).toHaveValue(c.theirs);
  expect(await c.server()).toBe(c.theirs);
  // 이어서 같은 칸을 고치면 묻지 않고 저장(방금 본 값을 고친 것)
  await cell.fill(c.mine); await cell.blur();
  await expect.poll(c.server, LOAD).toBe(c.mine);
  await expect(dlgOf(me)).toHaveCount(0);
  await expect(cell).toHaveValue(c.mine);
}

test("준비: 영역 켜기 · 선생님 둘 · 모의고사 · 내신 · 기출 문항 · 실전특강 반", async ({ request }) => {
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin', 'analysis', 'class', 'scores_weekly')`);
  S.owner = await token(request, "owner@test.kr");
  const center = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  S.center = center; S.cid = center.id;
  for (const [e] of WHO) {
    await token(request, e);
    await call(request, "userSave", { email: e, status: "approved", memberships: ["scores_mock", "scores_naesin", "analysis", "class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: null })) });
  }
  // 모의고사: 수학 두 문항 · 학생 둘
  const m = await call(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 겹침 모의고사" });
  S.mock = m.id;
  for (const no of ["1", "2"]) await call(request, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no, area: "대수", max: 10 }] });
  const st: string[] = [];
  for (const n of ["가상겹침", "가상나란"]) st.push((await call(request, "studentSave", { name: n, center_id: S.cid })).id);
  S.st = st;
  await call(request, "mockTakerAdd", { id: S.mock, student_ids: st });
  // 내신 · 기출 분석
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '겹침중', '중')`);
  S.school = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "겹침중")!.id;
  S.naesin = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const ns = (await call(request, "naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: S.school, grade_at: "중2", name: "가상내신" })).student.id;
  await call(request, "naesinRowAdd", { id: S.naesin, school_id: S.school, grade_at: "중2", student_id: ns, score: "88" });
  await call(request, "anaSave", { ...paper(), base: 0, comment: "처음 총평", questions: [{ no: "1", form: "객관식", content: "처음 문항" }] });
  // 실전특강: 반 하나 · 수업 하나
  await call(request, "classSetup", { kind: "course", name: "가상 겹침과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상겹침반" });
  const cm = await call(request, "classMeta");
  S.term = cm.terms[0].id; S.alg = cm.subjects.find((x: J) => x.name === "대수").id; S.A = cm.classes[0].id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" });
  const t = await call(request, "classTerm", { term_id: S.term });
  S.w1 = t.weeks.find((x: J) => x.label === "1주차").id; S.s1 = t.sessions[0].id;
  for (const id of st) {
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === id);
    await call(request, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.A });
  }
});
const paper = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
/** 다음 새로 받기(그 동작의 답)가 올 때까지 */
const next = (p: Page, action: string, timeout = 30_000) => {
  const got = p.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === action, { timeout }).then(() => p.waitForTimeout(300));
  got.catch(() => {}); // 앞에서 다른 까닭으로 멈추면 이 기다림이 그 까닭을 가리지 않게
  return () => got;
};

test("모의고사 성적 입력: 10초 넘겨 쓰는 동안 다른 분이 같은 점수를 넣음", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { me, other, close } = await two(browser);
  for (const p of [me, other]) await p.goto(`/#/weiz/mock/${S.mock}/input`);
  const g = async () => (await call(request, "mockGet", { id: S.mock })).takers.find((x: J) => x.name === "가상겹침").m[0];
  await clash({ name: "모의성적", me, other, cell: (p) => p.getByLabel(/가상겹침.*수학 1번$/), old: "", theirs: "7", mine: "3", server: async () => String((await g()) ?? ""), arrive: () => next(me, "mockChanged"), stay: 10_000 });
  // 이어서: 내 값으로 바꾸기 · 다른 분과 같은 값을 씀 · 처음 글로 되돌리고 나감
  const cell = (p: Page) => p.getByLabel(/가상겹침.*수학 1번$/), dlg = dlgOf(me);
  const during = async (mine: string, theirs: string) => {
    await expect(cell(other)).toHaveValue(String(await g()), LOAD);
    await cell(me).fill(mine);
    const came = next(me, "mockChanged")();
    await cell(other).fill(theirs); await cell(other).blur();
    await came;
  };
  await during("5", "6"); // 지금 3
  await cell(me).blur();
  await dlg.getByRole("button", { name: /^내 값/ }).click();
  await expect.poll(g, LOAD).toBe(5);
  await expect(cell(me)).toHaveValue("5");
  await during("9", "9");
  await expect(tipOf(me)).toBeHidden();
  await cell(me).blur();
  await me.waitForTimeout(1500);
  await expect(dlg, "같은 값이면 묻지 않음").toHaveCount(0);
  expect(await g()).toBe(9);
  await during("4", "8");
  await expect(tipOf(me)).toBeVisible();
  await cell(me).fill("9"); await cell(me).blur(); // 고치지 않은 셈
  await expect(cell(me), "고친 것이 없으면 다른 분 값이 보임").toHaveValue("8", LOAD);
  await expect(dlg).toHaveCount(0);
  expect(await g()).toBe(8);
  await close();
});

test("모의고사 설정: 5초 넘겨 쓰는 동안 다른 분이 같은 배점을 고침", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { me, other, close } = await two(browser);
  for (const p of [me, other]) await p.goto(`/#/weiz/mock/${S.mock}/settings`);
  const g = async () => (await call(request, "mockGet", { id: S.mock })).items.math[1].max;
  await clash({ name: "모의설정", me, other, cell: (p) => p.getByLabel("수학 2번 배점"), old: "10", theirs: "8", mine: "6", server: async () => String(await g()), arrive: () => next(me, "mockChanged") });
  await close();
});

test("내신 성적 입력: 10초 넘겨 쓰는 동안 다른 분이 같은 점수를 고침 · 학년 · 상태 고르기는 묻지 않고 저장", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { me, other, close } = await two(browser);
  for (const p of [me, other]) await p.goto(`/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  const g = async () => (await call(request, "naesinExamGet", { id: S.naesin })).rows[0].score;
  await clash({ name: "내신성적", me, other, cell: (p) => p.getByLabel("겹침중 중2 가상내신 점수"), old: "88", theirs: "70", half: "95.", mine: "95", server: async () => String(await g()), arrive: () => next(me, "naesinChanged"), stay: 10_000 });
  // 거절된 점수(100 넘음)가 칸에 남아 있을 때 바로 고쳐도 묻지 않고 저장(저장돼 있던 값을 고친 것)
  const cell = me.getByLabel("겹침중 중2 가상내신 점수");
  await cell.fill("105"); await cell.blur();
  await expect(cell).toHaveAttribute("aria-invalid", "true", LOAD);
  await cell.fill("90"); await cell.blur();
  await expect.poll(g, LOAD).toBe(90);
  await expect(dlgOf(me)).toHaveCount(0);
  // 고르기 칸: 학년은 숫자만 그리고 저장된 값은 '중2' — 혼자 고르면 묻지 않고 저장(전에 한 번 거짓 충돌이 났음), 다른 분이 바꾼 값이 실려 온 뒤 골라도 그대로 저장
  const row = async () => (await call(request, "naesinExamGet", { id: S.naesin })).rows[0] as J;
  const grade = (p: Page, now: string) => p.getByLabel(`겹침중 ${now} 가상내신 학년`);
  const pick = async (l: ReturnType<typeof grade>, v: string) => { await l.focus(); await l.selectOption(v); }; // 보기는 커서가 들어와야 모두 채워짐(naesin_select)
  await pick(grade(me, "중2"), "3");
  await expect.poll(async () => (await row()).grade_at, LOAD).toBe("중3");
  await expect(grade(other, "중3")).toHaveValue("3", LOAD);
  await pick(grade(other, "중3"), "2");
  await expect(grade(me, "중2")).toHaveValue("2", LOAD);
  await pick(grade(me, "중2"), "1");
  await expect.poll(async () => (await row()).grade_at, LOAD).toBe("중1");
  const st = me.getByLabel("겹침중 중1 가상내신 상태"), was = await st.inputValue();
  await st.focus();
  const to = (await st.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).find((v) => v !== was)!;
  await st.selectOption(to);
  await expect.poll(async () => (await row()).status || "정상", LOAD).toBe(to);
  await expect(dlgOf(me)).toHaveCount(0);
  await expect(me.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await close();
});

async function openPaper(p: Page) {
  await p.goto("/#/weiz/analysis/input");
  await p.getByLabel("센터", { exact: true }).selectOption({ label: S.center.name });
  await p.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = p.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "겹침중" }).getAttribute("value"))!);
  await p.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await p.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  await expect(p.locator(".main h1")).toHaveText("문항 입력");
}
test("기출 분석 문항 입력: 30초 넘겨 쓰는 동안 다른 분이 같은 문항 내용 · 총평을 고침", async ({ browser, request }) => {
  test.setTimeout(240_000);
  const { me, other, close } = await two(browser);
  for (const p of [me, other]) await openPaper(p);
  const g = () => call(request, "anaSheet", paper());
  await clash({ name: "문항입력", me, other, cell: (p) => p.locator(".main").getByLabel("1번째 줄 세부 내용"), old: "처음 문항", theirs: "다른 분 문항", mine: "내 문항", server: async () => (await g()).questions[0].content, arrive: () => next(me, "anaSheet", 60_000) });
  await clash({ name: "총평", me, other, cell: (p) => p.locator(".main").getByLabel("문항 분석 총평"), old: "처음 총평", theirs: "다른 분 총평", mine: "내 총평", server: async () => (await g()).paper.comment, arrive: () => next(me, "anaSheet", 60_000) });
  await close();
});

test("실전특강 주간 기록: 앞 칸 저장 뒤 표를 새로 받는 사이 다른 분이 쓰던 칸을 고침", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { me, other, close } = await two(browser);
  for (const p of [me, other]) await p.goto(`/#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${S.w1}`);
  let hold: Promise<void> | null = null, go = () => {};
  await me.route(API, async (r) => { if (hold && r.request().postDataJSON()?.action === "weekSheet") await hold; return r.fallback(); });
  const cell = (n: string) => (p: Page) => p.getByLabel(`${n} 태도 지적`, { exact: true });
  await expect(cell("가상나란")(me)).toBeVisible(LOAD);
  hold = new Promise<void>((ok) => { go = ok; });
  await cell("가상나란")(me).fill("1"); await cell("가상나란")(me).blur(); // 앞 칸 저장 → 표 새로 받기(늦게 옴)
  const g = async () => (await call(request, "weeklySheet", { session_id: S.s1, class_id: S.A })).records.find((x: J) => x.student_id === S.st[0])?.beh;
  await clash({ name: "주간기록", me, other, cell: cell("가상겹침"), old: "", theirs: "4", mine: "2", server: async () => String((await g()) ?? ""), keep: /그대로 두기$/,
    arrive: () => async () => { const n = next(me, "weekSheet"); hold = null; go(); await n(); } });
  // 테스트 칸(복습 테스트로 세는 학기에서는 저장 길이 다름)도 같음
  await me.waitForTimeout(1500);
  hold = new Promise<void>((ok) => { go = ok; });
  await cell("가상나란")(me).fill("3"); await cell("가상나란")(me).blur();
  const rev = async () => (await call(request, "weekSheet", { term_id: S.term, class_id: S.A, subject_id: S.alg, week_id: S.w1 })).rows.find((x: J) => x.student.id === S.st[0])?.test;
  await clash({ name: "테스트점수", me, other, cell: (p) => p.getByLabel("가상겹침 테스트", { exact: true }), old: "", theirs: "70", mine: "80", server: async () => String((await rev()) ?? ""),
    arrive: () => async () => { const n = next(me, "weekSheet"); hold = null; go(); await n(); } });
  await close();
});

test("실전특강 진도 · 수강생 메모: 저절로 새로 받지 않는 표 — 전처럼 창", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { me, other, close } = await two(browser);
  const still = () => () => me.waitForTimeout(6_000);
  for (const p of [me, other]) await p.goto(`/#/weiz/class/${S.term}/math`);
  const plan = async () => ((await call(request, "classTerm", { term_id: S.term })).curriculum as J[])[0]?.content ?? "";
  await clash({ name: "진도", me, other, cell: (p) => p.getByLabel("1주차 가상겹침반", { exact: true }), old: "", theirs: "다른 분 진도", mine: "내 진도", server: plan, arrive: still, noTip: true });
  for (const p of [me, other]) await p.goto(`/#/weiz/class/${S.term}/roster`);
  const note = async () => ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === S.st[0])!.note;
  await clash({ name: "수강생", me, other, cell: (p) => p.getByLabel("가상겹침 메모", { exact: true }), old: "", theirs: "다른 분 메모", mine: "내 메모", server: note, arrive: still, noTip: true });
  await close();
});
