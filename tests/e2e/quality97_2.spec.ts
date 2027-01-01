// PR #80 검수(고친 뒤 넣기) 되살리기 시험(가짜 자료, 실제 학생 아님):
//   R-1 수업 성적 보관 칸을 다시 보낼 때 그사이 다른 분이 바꾼 값을 덮지 않음 — 검수가 직접 되살린 세 길
//       ① 다른 반으로 옮긴 뒤 다시 보냄 ② 다른 반에 갔다 돌아와 표를 새로 받은 뒤 다시 보냄 ③ 한 표의 두 칸 중 한 칸이 먼저 충돌
//   R-3 서버 오류 3번이어도 '저장됨'으로 보이지 않고 값은 화면에 남음 · R-5 늦게 실패한 옛 값이 새 값을 덮지 않음 · R-8 반을 옮겨도 안내 유지
//   R-2 관리 편집 창의 거절 까닭을 창 안 그 칸 아래에 · R-10 이모지 이름 · R-6·R-13 다른 창이 바꾸거나 지운 계정
//   R-11 없는 화면 안내 · R-16 관리의 없는 하위 주소
// 파일마다 DB 를 비우고(resetDb) 스스로 과정·학생·계정을 만든다.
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
// 칸 이름은 한국어(학생명 항목명, 4회차 PR 4-B) — 시험은 짧은 열쇠로 부른다. 옛 성적 입력 = 주간 기록 › 주간 입력, 점수 칸 = 테스트(그 수업 날짜가 붙은 복습 점수도 여기서 고친다 — recordSave)
const KO: Record<string, string> = { test: "테스트" };
const cell = (page: Page, who: string, label: string) => page.locator("table.wk tbody tr", { hasText: who }).getByLabel(KO[label] ?? label);
// 저장 상태 = 머리 오른쪽 공용 저장 표시(보이는 말 + 마우스를 올리면 보이는 자세한 말)
const status = async (page: Page) => { const el = page.locator(".hsave .savest"); return (await el.count()) ? `${await el.textContent()} ${await el.getAttribute("title") ?? ""}` : ""; };
const retryBtn = (page: Page) => page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" });
/** [지금 다시 보내기] — 5초 저절로 다시 보내기가 먼저 보냈으면 단추가 없어질 수 있어 못 눌러도 넘어간다(어느 쪽이든 같은 길로 보냄) */
const retry = (page: Page) => retryBtn(page).click({ timeout: 3000 }).catch(() => {});
/** 다른 분(다른 창)이 이 칸을 바꿔 저장(고치기 전 값 확인 없이) — 복습 1차 점수(차수 단위라 반은 상관없음) */
const other = (rq: APIRequestContext, _cls: number, who: string, value: number) =>
  call(rq, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: S.stu[who], no: 1, score: value, session_id: S.sess });
const dbTest = async (rq: APIRequestContext, cls: number, who: string) =>
  (await call(rq, "weekSheet", { term_id: S.term, class_id: cls, subject_id: S.sub, week_id: S.wk })).review.find((x: J) => x.no === 1)?.rows.find((x: J) => x.student_id === S.stu[who])?.score ?? null;
/** 점수 저장(recordSave)만 끊기·500 으로 바꾼다(표 받기 등은 그대로) */
async function gate(page: Page) {
  const g = { mode: "pass" as "pass" | "down" | "500", sent: [] as J[] };
  await page.route((u) => u.href === API, (route: Route) => {
    const b = route.request().postData();
    if (!isAction("recordSave")(b)) return route.fallback();
    g.sent.push({ mode: g.mode, ...(JSON.parse(b!) as J) });
    if (g.mode === "down") return route.abort("failed");
    if (g.mode === "500") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "서버 오류가 발생했습니다." }) });
    return route.fallback();
  });
  return g;
}
const conflictBox = (page: Page) => page.getByTestId("weekly-conflict");

test("준비: 과정·학기·한 회차에 반 둘(가상가반·가상나반)·수강생 셋, 지울 계정", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "검수R 시험과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] R" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const n of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.sub = m.subjects[0].id;
  S.a = m.classes.find((c: J) => c.name === "가상가반").id; S.b = m.classes.find((c: J) => c.name === "가상나반").id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차",
    cells: [{ class_id: S.a, subject_id: S.sub }, { class_id: S.b, subject_id: S.sub }] });
  S.sess = (await call(request, "classTerm", { term_id: S.term })).sessions[0].id;
  // 주간 기록의 주(수학 주차 이름 = 회차 week_label)
  S.wk = (await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" })).weeks.find((x: J) => x.label === "1주차").id;
  S.stu = {};
  for (const [name, cls] of [["가상하나", S.a], ["가상두리", S.a], ["가상세찌", S.b]] as const) {
    const st = await call(request, "studentSave", { name });
    S.stu[name] = st.id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls });
    await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: st.id, no: 1, score: 30, session_id: S.sess }); // 이 수업 날 본 복습 1차(테스트 칸에 보임)
  }
  await call(request, "userSave", { email: "del97@test.kr", name: "가상지움", status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "viewer" }] });
});

test("R-1 ①·R-8: 보관한 뒤 다른 반으로 옮기고, 그사이 다른 분이 바꿨으면 다시 보낼 때 덮지 않고 두 값을 보여 고르게 한다", async ({ page, request }) => {
  await other(request, S.a, "가상하나", 50);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상하나", "test")).toHaveValue("50");
  g.mode = "down";
  await cell(page, "가상하나", "test").fill("70"); await cell(page, "가상하나", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  // 다른 반으로 옮겨도 저장 안 된 칸 안내와 [지금 다시 보내기]가 남는다(R-8)
  await page.locator(".cond").getByLabel("반", { exact: true }).selectOption(String(S.b));
  await expect(cell(page, "가상세찌", "test")).toBeVisible();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  await expect(retryBtn(page)).toBeVisible();
  // 그사이 다른 분이 90 으로 저장
  await other(request, S.a, "가상하나", 90);
  g.mode = "pass";
  await retry(page);
  const box = conflictBox(page);
  await expect(box).toContainText("다른 분이 넣은 값: 90");
  await expect(box).toContainText("내가 넣은 값: 70");
  expect(await dbTest(request, S.a, "가상하나")).toBe(90); // 덮지 않음
  // 처음 본 값(50)을 '고치기 전 값'으로 보내고, 겹치면 답을 잃은 내 값(70)으로 한 번 더 물어본다(cell_queue.ts was). 다른 분 값(90)을 '고치기 전 값'으로 보내 덮는 일은 없음
  const from = g.sent.filter((x) => x.mode === "pass").map((x) => x.from); expect(from[0]).toBe(50); expect(from.filter((x) => x !== 50 && x !== 70)).toEqual([]);
  await shot2(page, "R-1_1_다른반_충돌창");
  await page.getByRole("button", { name: "다른 분 값(90) 그대로 두기" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.locator("#toasts")).toContainText("다른 분 값을 그대로 두었습니다"); // 내 값은 저장되지 않았으므로 저장 표시는 '저장됨'이 아님
  await expect.poll(() => status(page)).not.toContain("저장됨");
  expect(await dbTest(request, S.a, "가상하나")).toBe(90);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R-1 ②: 보관한 뒤 다른 반에 갔다 돌아와 표를 새로 받아도, 다시 보낼 때 다른 분 값을 덮지 않음 → [내 값으로 바꾸기]를 고르면 그때 바꾼다", async ({ page, request }) => {
  await other(request, S.a, "가상두리", 51);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상두리", "test")).toHaveValue("51");
  g.mode = "down";
  await cell(page, "가상두리", "test").fill("71"); await cell(page, "가상두리", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  await other(request, S.a, "가상두리", 91);
  await page.locator(".cond").getByLabel("반", { exact: true }).selectOption(String(S.b));
  await expect(cell(page, "가상세찌", "test")).toBeVisible();
  await page.locator(".cond").getByLabel("반", { exact: true }).selectOption(String(S.a)); // 표를 새로 받음(서버 값 91)
  await expect(cell(page, "가상두리", "test")).toHaveValue("71"); // 보관 값이 보임
  g.mode = "pass";
  await retry(page);
  const box = conflictBox(page);
  await expect(box).toContainText("다른 분이 넣은 값: 91");
  await expect(box).toContainText("내가 넣은 값: 71");
  expect(await dbTest(request, S.a, "가상두리")).toBe(91);
  await expect(cell(page, "가상두리", "test")).toHaveValue("91"); // 화면은 지금 서버 값
  await page.getByRole("button", { name: "내 값(71)으로 바꾸기" }).click();
  await expect(box).toHaveCount(0);
  await expect.poll(() => dbTest(request, S.a, "가상두리")).toBe(71);
  await expect.poll(() => status(page)).toContain("저장됨");
  await expect(cell(page, "가상두리", "test")).toHaveValue("71");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R-1 ③: 한 표의 두 칸을 보관했는데 둘 다 다른 분이 바꿨으면, 첫 칸 충돌 뒤 표를 새로 받아도 둘째 칸을 덮지 않음", async ({ page, request }) => {
  await other(request, S.a, "가상하나", 50);
  await other(request, S.a, "가상두리", 40);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상두리", "test")).toHaveValue("40");
  g.mode = "down";
  await cell(page, "가상하나", "test").fill("72"); await cell(page, "가상하나", "test").blur();
  await cell(page, "가상두리", "test").fill("62"); await cell(page, "가상두리", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 2개");
  await other(request, S.a, "가상하나", 92);
  await other(request, S.a, "가상두리", 82);
  g.mode = "pass";
  await retry(page);
  const box = conflictBox(page);
  await expect(box).toContainText("가상하나 테스트");
  await expect(box).toContainText("다른 분이 넣은 값: 92");
  await page.getByRole("button", { name: "다른 분 값(92) 그대로 두기" }).click();
  // 둘째 칸도 덮지 않고 따로 묻는다
  await expect(box).toContainText("가상두리 테스트");
  await expect(box).toContainText("다른 분이 넣은 값: 82");
  await expect(box).toContainText("내가 넣은 값: 62");
  expect([await dbTest(request, S.a, "가상하나"), await dbTest(request, S.a, "가상두리")]).toEqual([92, 82]);
  await page.getByRole("button", { name: "다른 분 값(82) 그대로 두기" }).click();
  await expect(box).toHaveCount(0);
  await expect(cell(page, "가상하나", "test")).toHaveValue("92");
  await expect(cell(page, "가상두리", "test")).toHaveValue("82");
  await expect.poll(() => status(page)).not.toContain("저장됨");
  expect([await dbTest(request, S.a, "가상하나"), await dbTest(request, S.a, "가상두리")]).toEqual([92, 82]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R-3: 서버 오류가 3번 이어져도 값을 버리거나 '저장됨'으로 보이지 않고, 화면에 남긴 채 [지금 다시 보내기]를 알린다", async ({ page, request }) => {
  await other(request, S.a, "가상하나", 92);
  await as(page, "owner@test.kr", "원장");
  const g = await gate(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상하나", "test")).toHaveValue("92");
  g.mode = "500";
  await cell(page, "가상하나", "test").fill("83"); await cell(page, "가상하나", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  // 5초마다 저절로 두 번 더 → 3번째 실패에서 멈춤
  await expect.poll(() => status(page), { timeout: 20_000 }).toContain("저장 못 한 칸 1개 · 서버 오류");
  expect(g.sent.filter((x) => x.mode === "500").length).toBe(3);
  await expect(page.locator(".toast").filter({ hasText: "서버 오류로 3번 실패해 아직 저장하지 못했습니다" })).toBeVisible();
  await expect(cell(page, "가상하나", "test")).toHaveValue("83"); // 되돌리지 않음
  await expect(cell(page, "가상하나", "test")).toHaveAttribute("aria-invalid", "true");
  await expect.poll(() => status(page)).not.toContain("저장됨");
  await expect(retryBtn(page)).toBeVisible();
  await shot2(page, "R-3_500_3번_멈춤");
  // 멈춘 칸은 저절로 보내지 않는다(서버를 계속 두드리지 않음)
  await page.waitForTimeout(6000);
  expect(g.sent.length).toBe(3);
  expect(await dbTest(request, S.a, "가상하나")).toBe(92);
  g.mode = "pass";
  await retryBtn(page).click();
  await expect.poll(() => g.sent.length, { message: "[지금 다시 보내기]가 다시 보냄" }).toBe(4);
  await expect.poll(() => dbTest(request, S.a, "가상하나")).toBe(83);
  await expect.poll(() => status(page), { timeout: 10_000 }).toContain("저장됨");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R-5: 다시 보내는 옛 값(77)이 늦게 실패해도, 그사이 저장한 새 값(88)을 덮지 않는다", async ({ page, request }) => {
  await other(request, S.a, "가상두리", 40);
  await as(page, "owner@test.kr", "원장");
  let mode: "down" | "hold" | "pass" = "pass", holding = false;
  let release!: () => void;
  const gateP = new Promise<void>((ok) => { release = ok; });
  const sent: string[] = [];
  await page.route((u) => u.href === API, async (route: Route) => {
    const b = route.request().postData();
    if (!isAction("recordSave")(b)) return route.fallback();
    sent.push(String((JSON.parse(b!) as J).value));
    if (mode === "down") return route.abort("failed");
    if (mode === "hold") { mode = "pass"; holding = true; await gateP; return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "서버 오류가 발생했습니다." }) }); }
    return route.fallback();
  });
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.a}`);
  await expect(cell(page, "가상두리", "test")).toHaveValue("40");
  mode = "down";
  await cell(page, "가상두리", "test").fill("77"); await cell(page, "가상두리", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  mode = "hold";
  await retry(page);
  await expect.poll(() => holding).toBe(true); // 77 을 다시 보내는 중(응답이 늦음)
  await cell(page, "가상두리", "test").fill("88"); await cell(page, "가상두리", "test").blur();
  // 88 이 77 보다 먼저 끝날 수 있는 코드면 끝나도록 잠시 둔다(검수가 되살린 차례: 88 저장 성공 → 늦게 77 실패).
  // 고친 코드는 같은 칸을 차례로 보내므로 88 은 77 이 끝날 때까지 기다린다.
  await page.waitForTimeout(1500);
  release(); // 늦게 온 77 의 응답은 서버 오류
  await expect.poll(() => status(page)).toContain("저장됨");
  await expect.poll(() => dbTest(request, S.a, "가상두리")).toBe(88);
  await page.waitForTimeout(6000); // 5초 다시 보내기가 옛 77 을 되살려 보내지 않는지
  // 늦게 실패한 77 이 다시 보관되지 않음(보관되면 다음 [다시 보내기]나 5초 보내기 때 88 을 77 로 덮는다 — 검수가 되살린 길)
  await expect(retryBtn(page)).toHaveCount(0);
  await expect.poll(() => status(page)).not.toContain("저장 안 된");
  expect(await dbTest(request, S.a, "가상두리")).toBe(88);
  expect(sent.slice(sent.indexOf("88"))).toEqual(["88"]);
  await expect(cell(page, "가상두리", "test")).toHaveValue("88");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R-2·R-10·R-14: 센터·선생님 편집 창 — 한도를 미리 보이고, 거절되면 창 안 그 칸 아래에 까닭 · 이모지 이름은 눈에 보이는 글자 수로", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/org");
  const card = (h: string) => page.locator(".card").filter({ has: page.getByRole("heading", { name: h, exact: true }) });
  await card("선생님").getByRole("button", { name: "+ 선생님 추가" }).click();
  const d = page.getByRole("dialog", { name: "선생님 추가" });
  await expect(d.getByText("비고 (500자까지)")).toBeVisible();
  await expect(d.getByText("과목(쉼표로 구분, 한 과목 20자·10개까지)")).toBeVisible();
  await d.getByLabel("이름 (40자까지)").fill("가상강사");
  await d.locator("textarea").fill("메".repeat(501));
  await d.getByRole("button", { name: "저장" }).click();
  const err = d.getByTestId("form-error");
  await expect(err).toHaveText("메모는 500자까지입니다(지금 501자). 줄여서 다시 저장해 주세요.");
  await expect(err).toHaveAttribute("data-field", "memo");
  await expect(err).toBeInViewport();
  await expect(d.locator("textarea")).toHaveAttribute("aria-invalid", "true");
  await shot2(page, "R-2_강사메모_창안");
  // 고치면 저장되고 창이 닫힘
  await d.locator("textarea").fill("메".repeat(500));
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toBeHidden();
  expect((await call(request, "orgList")).staff.some((s: J) => s.name === "가상강사")).toBe(true);
  // 이모지 21자 센터 이름(눈으로 21자) → 저장됨(R-10)
  await card("센터").getByRole("button", { name: "+ 추가" }).click();
  const c = page.getByRole("dialog", { name: "센터 추가" });
  await c.getByLabel("이름 (40자까지)").fill("😀".repeat(21));
  await c.getByRole("button", { name: "저장" }).click();
  await expect(c).toBeHidden();
  expect((await call(request, "orgList")).centers.some((x: J) => x.name === "😀".repeat(21))).toBe(true);
});

test("R-13·R-6: 창을 연 뒤 다른 창이 바꾼 계정은 지우지 않고 알림 → 그사이 지워졌으면 [다시 불러오기]는 빈 '계정 추가' 창을 열지 않는다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /del97@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(d).toBeVisible();
  // 다른 창이 이름을 바꿈
  const u = (await call(request, "userList")).users.find((x: J) => x.email === "del97@test.kr");
  await call(request, "userSave", { email: "del97@test.kr", name: "가상바뀜", status: "approved", memberships: u.memberships, stamp: u.stamp });
  await d.getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog", { name: "계정 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect(d.getByTestId("user-changed")).toContainText("삭제하지 않았습니다");
  expect((await call(request, "userList")).users.some((x: J) => x.email === "del97@test.kr")).toBe(true);
  // 이번엔 다른 창이 지움 → [다시 불러오기]
  await call(request, "userDelete", { email: "del97@test.kr" });
  await d.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole("dialog", { name: "계정 추가" })).toHaveCount(0);
  await expect(page.locator(".toast").filter({ hasText: "이 계정은 그사이 삭제되었습니다" })).toBeVisible();
  await expect(page.getByRole("row", { name: /del97@test.kr/ })).toHaveCount(0);
});

test("R-7: 학기 번호 없는 주소(0)로 들어와 학기를 고쳐 넣은 뒤 [뒤로]를 누르면 앞 화면으로 간다(같은 주소로 되돌아와 갇히지 않음)", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.getByTestId("denied")).toHaveCount(0);
  await page.goto("/#/weiz/class/0/overview");
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/overview$`));
  await page.goBack();
  await expect(page).toHaveURL(/#\/weiz\/home$/);
  await page.waitForTimeout(500); // 학기 고치기가 다시 일어나 앞으로 밀려나지 않는지
  await expect(page).toHaveURL(/#\/weiz\/home$/);
});

test("R-11·R-16: 이 작업공간에 없는 화면·관리의 없는 하위 주소는 '없는 화면'으로 안내(옮기는 중·권한 요청이라고 하지 않음)", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  const card = page.getByTestId("denied");
  await page.goto("/#/yonsei/class");
  await expect(card).toHaveAttribute("data-kind", "missing");
  await expect(card).toContainText("연세국제에는 이 화면이 없습니다");
  await page.goto("/#/weiz/nothing");
  await expect(card).toHaveAttribute("data-kind", "missing");
  await expect(card).toContainText("주소가 잘못되었거나 없어진 화면입니다");
  await shot2(page, "R-11_없는화면");
  await page.goto("/#/weiz/admin/log");
  await expect(card).toHaveAttribute("data-kind", "missing");
  await expect(card).toContainText("‘관리’에 그런 화면이 없습니다");
  // 실전특강도 같은 판정·같은 안내(shell/denied.ts unknownScreen, 미리 훑기 ②. 내신은 naesin.spec)
  await page.goto(`/#/weiz/class/${S.term}/nonexistent`);
  await expect(card).toContainText("‘실전특강’에 그런 화면이 없습니다");
  await page.goto("/#/weiz/admin/log");
  await card.getByRole("link", { name: "계정·권한으로 가기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/admin\/users$/);
  await expect(page.getByTestId("denied")).toHaveCount(0);
});
