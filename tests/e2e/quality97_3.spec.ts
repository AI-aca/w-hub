// PR #80 고침 확인 검수(Q8rN3vK5xW2mT9p) 되살리기 시험(가짜 자료, 실제 학생 아님):
//   F-1 출결·과제 고르기 칸: 충돌 뒤 [내 값으로 바꾸기]를 고르면 화면 칸도 내 값
//   F-2 서버 오류 3번으로 멈춘 뒤 손으로 다시 보내기가 또 실패하면 5초 저절로 다시 보내기가 다시 돈다
//   F-3 다른 칸이 아직 저장 안 됐는데 충돌 창을 닫아도 저장 안 된 칸 안내가 남는다
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
async function shot2(page: Page, name: string) {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 }); await shot(page, `${name}_1440`);
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, `${name}_390`);
  if (vp) await page.setViewportSize(vp);
}
type J = Record<string, any>;
const S: J = {};
const isAction = (name: string) => (body: string | null) => { try { return (JSON.parse(body ?? "{}") as J).action === name; } catch { return false; } };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function as(page: Page, email: string, name = "") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
}
// 칸 이름은 한국어(학생명 항목명, 4회차 PR 4-B) — 시험은 짧은 열쇠로 부른다
// 옛 성적 입력 = 주간 기록 › 주간 입력. 점수 칸 = 그 수업 날 본 복습 1차(reviewSave), 고르기 칸(과제 · 출결) = recordSave
const KO: Record<string, string> = { test: "복습 1차" };
const cell = (page: Page, who: string, label: string) => page.locator("table.wk tbody tr", { hasText: who }).getByLabel(KO[label] ?? label);
// 저장 상태 = 머리 오른쪽 공용 저장 표시(보이는 말 + 마우스를 올리면 보이는 자세한 말)
const status = async (page: Page) => { const el = page.locator(".hsave .savest"); return (await el.count()) ? `${await el.textContent()} ${await el.getAttribute("title") ?? ""}` : ""; };
const retryBtn = (page: Page) => page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" });
/** [지금 다시 보내기] — 5초 저절로 다시 보내기가 먼저 보냈으면 단추가 없어질 수 있어 못 눌러도 넘어간다(어느 쪽이든 같은 길로 보냄) */
const retry = (page: Page) => retryBtn(page).click({ timeout: 3000 }).catch(() => {});
/** 다른 분(다른 창)이 이 칸을 바꿔 저장(고치기 전 값 확인 없이) — 복습 1차 점수 */
const other = (rq: APIRequestContext, _cls: number, who: string, value: number) =>
  call(rq, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: S.stu[who], no: 1, score: value, session_id: S.sess });
const sheetOf = (rq: APIRequestContext, cls: number) => call(rq, "weekSheet", { term_id: S.term, class_id: cls, subject_id: S.sub, week_id: S.wk });
const dbTest = async (rq: APIRequestContext, cls: number, who: string) =>
  (await sheetOf(rq, cls)).review.find((x: J) => x.no === 1)?.rows.find((x: J) => x.student_id === S.stu[who])?.score ?? null;
const isSave = (b: string | null) => isAction("recordSave")(b) || isAction("reviewSave")(b);
/** 칸 저장(recordSave · reviewSave)만 끊기·500 으로 바꾼다(표 받기 등은 그대로) */
async function gate(page: Page) {
  const g = { mode: "pass" as "pass" | "down" | "500", sent: [] as J[] };
  await page.route((u) => u.href === API, (route: Route) => {
    const b = route.request().postData();
    if (!isSave(b)) return route.fallback();
    g.sent.push({ mode: g.mode, ...(JSON.parse(b!) as J) });
    if (g.mode === "down") return route.abort("failed");
    if (g.mode === "500") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "서버 오류가 발생했습니다." }) });
    return route.fallback();
  });
  return g;
}
const conflictBox = (page: Page) => page.getByTestId("weekly-conflict");

/** 과제(hw) 칸 값을 서버에 바로 저장(다른 분) */
const otherF = (rq: APIRequestContext, who: string, field: string, value: unknown) =>
  call(rq, "recordSave", { session_id: S.sess, class_id: S.a, student_id: S.stu[who], field, value });
const dbF = async (rq: APIRequestContext, who: string, field: string) =>
  (await sheetOf(rq, S.a)).rows.find((r: J) => r.student.id === S.stu[who])?.[field] ?? null;

test("준비: 과정·학기·반·회차·수강생 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "검수F 시험과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] F" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.sub = m.subjects[0].id; S.a = m.classes[0].id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.a, subject_id: S.sub }] });
  S.sess = (await call(request, "classTerm", { term_id: S.term })).sessions[0].id;
  // 주간 기록의 주(수학 주차 이름 = 회차 week_label)
  S.wk = (await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" })).weeks.find((x: J) => x.label === "1주차").id;
  S.stu = {};
  for (const name of ["가상하나", "가상두리"]) {
    const st = await call(request, "studentSave", { name });
    S.stu[name] = st.id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.a });
    await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: st.id, no: 1, score: 30, session_id: S.sess }); // 이 수업 날 본 복습 1차(점수 칸이 표에 생김)
  }
});

for (const [field, label, mine, theirs, start] of [["hw", "과제", "B", "C", "A"], ["att", "출결", "지각", "결석", ""]] as const) {
  test(`F-1 ${label}: 충돌 뒤 [내 값으로 바꾸기]를 고르면 DB 와 화면 칸이 모두 내 값`, async ({ page, request }) => {
    await otherF(request, "가상하나", field, start || null);
    await as(page, "owner@test.kr", "원장");
    const g = await gate(page);
    await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
    const sel = cell(page, "가상하나", label);
    await expect(sel).toHaveValue(start);
    g.mode = "down";
    await sel.selectOption(mine);
    await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
    await otherF(request, "가상하나", field, theirs);
    g.mode = "pass";
    await retry(page);
    const box = conflictBox(page);
    await expect(box).toContainText(`다른 분이 넣은 값: ${theirs}`);
    await expect(sel).toHaveValue(theirs); // 고르기 전에는 지금 서버 값
    await page.getByRole("button", { name: `내 값(${mine})으로 바꾸기` }).click();
    await expect(box).toHaveCount(0);
    await expect.poll(() => dbF(request, "가상하나", field)).toBe(mine);
    await expect.poll(() => status(page)).toContain("저장됨");
    await expect(sel).toHaveValue(mine); // 화면도 내 값(예전엔 남의 값이 남음)
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

test("F-2: 서버 오류 3번으로 멈춘 뒤 [지금 다시 보내기]가 연결 끊김으로 또 실패하면, 5초 저절로 다시 보내기가 다시 돌아 연결되면 저장된다", async ({ page, request }) => {
  await other(request, S.a, "가상하나", 50);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상하나", "test")).toHaveValue("50");
  g.mode = "500";
  await cell(page, "가상하나", "test").fill("61"); await cell(page, "가상하나", "test").blur();
  await expect.poll(() => status(page), { timeout: 20_000 }).toContain("저장 못 한 칸 1개 · 서버 오류");
  g.mode = "down";
  await retryBtn(page).click();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  const n = g.sent.length;
  g.mode = "pass";
  // 손대지 않아도 5초 안팎에 다시 보냄
  await expect.poll(() => dbTest(request, S.a, "가상하나"), { timeout: 12_000 }).toBe(61);
  expect(g.sent.length).toBeGreaterThan(n);
  await expect.poll(() => status(page)).toContain("저장됨");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("F-3: 다른 칸이 아직 저장 안 됐는데 충돌 창에서 [다른 분 값 그대로 두기]를 눌러도 저장 안 된 칸 안내가 남는다", async ({ page, request }) => {
  await other(request, S.a, "가상하나", 50);
  await other(request, S.a, "가상두리", 40);
  await as(page, "owner@test.kr", "원장");
  // 가상두리 칸 저장만 계속 끊김, 나머지는 통과
  let downAll = false;
  await page.route((u) => u.href === API, (route: Route) => {
    const b = route.request().postData();
    if (!isSave(b)) return route.fallback();
    const st = (JSON.parse(b!) as J).student_id;
    if (downAll || st === S.stu["가상두리"]) return route.abort("failed");
    return route.fallback();
  });
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상두리", "test")).toHaveValue("40");
  downAll = true;
  await cell(page, "가상하나", "test").fill("72"); await cell(page, "가상하나", "test").blur();
  await cell(page, "가상두리", "test").fill("62"); await cell(page, "가상두리", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 2개");
  await other(request, S.a, "가상하나", 92);
  downAll = false;
  await retry(page);
  const box = conflictBox(page);
  await expect(box).toContainText("다른 분이 넣은 값: 92");
  await page.getByRole("button", { name: "다른 분 값(92) 그대로 두기" }).click();
  // 바로 읽는다: 5초 다시 보내기가 돌면 안내를 다시 그려 가려지므로(멈춘 칸만 남으면 그 타이머도 없어 안내가 아주 사라짐)
  const now = await status(page);
  expect(now).toContain("저장 안 된 칸 1개");
  expect(now).not.toContain("그대로 두었습니다");
  await expect(box).toHaveCount(0);
  await expect(retryBtn(page)).toBeVisible();
  expect(await dbTest(request, S.a, "가상두리")).toBe(40);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("G-1: 두 칸이 모두 서버 오류 3번으로 멈춘 뒤 끊긴 채 [지금 다시 보내기]를 누르면 두 칸 모두 풀려, 연결되면 둘 다 저절로 저장된다", async ({ page, request }) => {
  test.setTimeout(90_000);
  await other(request, S.a, "가상하나", 55);
  await other(request, S.a, "가상두리", 45);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상두리", "test")).toHaveValue("45");
  g.mode = "500";
  await cell(page, "가상하나", "test").fill("66"); await cell(page, "가상하나", "test").blur();
  await cell(page, "가상두리", "test").fill("56"); await cell(page, "가상두리", "test").blur();
  await expect.poll(() => status(page), { timeout: 40_000 }).toContain("저장 못 한 칸 2개 · 서버 오류");
  // 한 칸이 먼저 멈춰도 '저장 못 한 칸 2개'가 보인다 — 다른 칸의 3번째 보내기는 다음 5초 다시 보내기에 나간다
  await expect.poll(() => g.sent.length, { timeout: 15_000 }).toBe(6);
  g.mode = "down";
  await retryBtn(page).click();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 2개"); // 둘 다 멈춤이 풀림(예전엔 첫 칸만)
  g.mode = "pass";
  await expect.poll(() => dbTest(request, S.a, "가상하나"), { timeout: 15_000 }).toBe(66);
  await expect.poll(() => dbTest(request, S.a, "가상두리"), { timeout: 15_000 }).toBe(56);
  await expect.poll(() => status(page)).toContain("저장됨");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
