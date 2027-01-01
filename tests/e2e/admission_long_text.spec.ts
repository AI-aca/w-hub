// 입시의 긴 글: 한도를 넘긴 글을 칸이나 서버가 말없이 자르지 않는다(긴 글 칸 훑기 둘째).
//   선생님: 자소서 첨삭 메모 · 예상질문 답 첨삭 메모(2,000) · 잠금 메모(300) · 작업공간 B 생기부 총평(20,000) · 특기사항(2,000) · 모의면접 면접관 · 구간 문구(40)
//   학생 링크: 학생 메모(5,000) · 자소서 글(20,000) · 예상질문 답 · 작업공간 B 공통과제 답(20,000) — 넘치면 다 남고 알림 → 줄이면 저장 → 새로 열어도 그대로. 저장하는 동안 이어 쓴 글 · 연결이 끊긴 뒤에도 남음.
//   글은 사람이 붙여넣는 길(insertText)로. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 admission_long/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, SCH = "가상긴글과고", Q1 = "가상 동기", TXT = "가상 학생이 쓴 글입니다. 가상 실험을 했습니다.", ANS = "가상 답입니다. 지어낸 문장입니다.";
const T1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1";
const db = testDb(), shot = shooter("admission_long");
test.afterAll(() => db.end());
const long = (n: number) => `${"가상긴글".repeat(n / 4 + 1).slice(0, n - 2)}끝!`;
const said = (page: Page) => page.locator("#toasts, dialog[open] .dlg-err, dialog[open] [role=alert]");
async function put(p: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete"); await p.keyboard.insertText(v);
}
/** 넘치게 붙여넣기 → 다 남고 몇 자까지인지 */
async function over(p: Page, c: Locator, max: number, name: string): Promise<void> {
  await put(p, c, long(max + 50));
  await shot(p, name);
  expect.soft((await c.inputValue()).length, `${name}: 붙여넣은 글이 다 남음`).toBe(max + 50);
  await expect.soft(said(p).filter({ hasText: `${max.toLocaleString()}자까지입니다(지금 ${(max + 50).toLocaleString()}자)` }).first(), `${name}: 알림`).toBeVisible({ timeout: 6_000 });
}
const openStu = async (p: Page) => { await prepare(p); await p.goto(`/?student=${encodeURIComponent(S.link)}`); await expect(p.locator(".loading")).toHaveCount(0); };
const nav = (p: Page, n: string) => p.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: n, exact: true });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'admission'"], { stdio: "inherit" });
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const cs = (await apiCall(rq, "me", {}, S.T, "weiz")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) {
    const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, ws), cid = cs.find((x) => x.workspace_id === ws)!.id;
    S[ws] = (await c("studentSave", { name: "가상긴입시", center_id: cid, school_name: "가상중" })).id;
    await c("studentTrackSave", { student_id: S[ws], school_year: 2028 });
    S[`t_${ws}`] = ((await c("admList")).rows as J[]).find((r) => r.student_id === S[ws])!.track_id;
  }
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, "weiz");
  await c("admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 3000, details: [] }] });
  await c("admProfileSave", { track_id: S.t_weiz, ver: 0, target_school: SCH });
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${S.t_weiz}, ${SCH}, ${Q1}, ${TXT}, '학생', 'student-link')`;
  await db`insert into admission.annotations (track_id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_by) values (${S.t_weiz}, ${SCH}, ${Q1}, '가상 실험', 0, 'red', '처음 첨삭 메모', '선생님', 'owner@test.kr')`;
  const QS = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류 1", subTitle: "가상 소제목 1", mainQuestion: "가상 질문?", intention: "가상 의도", tailQuestions: [] }];
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.t_weiz}, 'ps', ${db.json(QS)}, 'test-model', 'owner@test.kr')`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.t_weiz}, 'ps', ${T1}, ${ANS})`;
  await c("admIqAnnotSave", { track_id: S.t_weiz, kind: "ps", question_title: T1, quote: "지어낸 문장", occurrence: 0, color: "green", memo: "처음 답 첨삭 메모" });
  S.link = (await c("admLink", { track_id: S.t_weiz })).token;
  await apiCall(rq, "admAsgSave", { school_year: 2028, sig: "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }] }, S.T, "yonsei");
  S.linkB = (await apiCall(rq, "admLink", { track_id: S.t_yonsei }, S.T, "yonsei")).token;
  await rq.dispose();
});

test("선생님 자소서: 첨삭 메모 2,000자 — 넘치면 남고 거절돼도 남음 → 줄이면 저장 · 잠금 메모 300자", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/essay/${S.weiz}/${S.t_weiz}`, 60_000);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await page.locator(".ps-alist li").first().getByRole("button", { name: "고치기" }).click();
  const d = page.getByRole("dialog", { name: "첨삭 고치기" }), memo = d.locator("textarea"), save = d.getByRole("button", { name: "저장", exact: true });
  await over(page, memo, 2000, "자소서첨삭");
  if ((await memo.inputValue()).length > 2000) { await save.click(); await expect(d).toContainText("메모는 2,000자까지입니다"); await expect(memo).toHaveValue(long(2050)); }
  const got = async () => (await db`select memo from admission.annotations where track_id = ${S.t_weiz}`)[0].memo;
  expect(await got()).toBe("처음 첨삭 메모");
  await put(page, memo, long(2000)); await save.click(); await expect(d).toHaveCount(0); expect(await got()).toBe(long(2000));
  await page.getByRole("button", { name: "학생이 못 고치게 하기" }).first().click();
  const k = page.getByRole("dialog", { name: "학생이 못 고치게 하기" }), note = k.locator("textarea"), go = k.getByRole("button", { name: "못 고치게 하기" });
  await over(page, note, 300, "자소서잠금메모");
  if ((await note.inputValue()).length > 300) { await go.click(); await expect(k).toContainText("학생에게 보일 메모는 300자까지입니다"); await expect(note).toHaveValue(long(350)); }
  expect((await db`select essay_teacher_lock as l from admission.profiles where track_id = ${S.t_weiz}`)[0].l, "거절되면 잠그지도 않음").toBe(false);
});

test("선생님 예상질문: 답 첨삭 메모 2,000자", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/interview/${S.weiz}/${S.t_weiz}`, 60_000);
  await page.locator(".iq-notes li").first().getByRole("button", { name: "고치기" }).click();
  const d = page.getByRole("dialog", { name: "첨삭 고치기" }), memo = d.locator("textarea"), save = d.getByRole("button", { name: "저장", exact: true });
  await over(page, memo, 2000, "답첨삭");
  if ((await memo.inputValue()).length > 2000) { await save.click(); await expect(d).toContainText("메모는 2,000자까지입니다"); await expect(memo).toHaveValue(long(2050)); }
  await put(page, memo, "줄인 답 첨삭"); await save.click(); await expect(d).toHaveCount(0);
  expect((await db`select memo from admission.interview_annotations where track_id = ${S.t_weiz}`)[0].memo).toBe("줄인 답 첨삭");
});

test("작업공간 B 생기부 점수: 총평 20,000자", async ({ page }) => {
  await openAs(page, OWNER, `/#/yonsei/record/${S.yonsei}`, 60_000);
  const c = page.getByRole("textbox", { name: "총평", exact: true }), save = page.getByRole("button", { name: "점수 저장" });
  await over(page, c, 20_000, "B총평");
  if ((await c.inputValue()).length > 20_000) { await save.click(); await expect(page.locator("main, #toasts").filter({ hasText: "총평은 20,000자까지입니다" }).first()).toBeVisible(); await expect(c).toHaveValue(long(20_050)); }
  expect((await db`select count(*)::int as n from admission.diagnoses where student_id = ${S.yonsei}`)[0].n, "잘린 총평으로 저장되지 않음").toBe(0);
});

test("작업공간 B 생기부 점수: 학폭 등 특기사항 2,000자", async ({ page }) => {
  await openAs(page, OWNER, `/#/yonsei/record/${S.yonsei}`, 60_000);
  const c = page.getByRole("textbox", { name: "학폭 등 특기사항" }), save = page.getByRole("button", { name: "점수 저장" });
  await over(page, c, 2000, "B특기사항");
  if ((await c.inputValue()).length > 2000) { await save.click(); await expect(page.locator("main, #toasts").filter({ hasText: "학폭 특기사항은 2,000자까지입니다" }).first()).toBeVisible(); await expect(c).toHaveValue(long(2050)); }
  expect((await db`select count(*)::int as n from admission.diagnoses where student_id = ${S.yonsei}`)[0].n, "잘린 글로 저장되지 않음").toBe(0);
});

test("모의면접 날짜 추가: 면접관 이름을 이어 붙여 400자를 넘겨도 뒤쪽 이름이 잘리지 않고 모두 저장", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/interview/mock", 60_000);
  await page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }).click();
  const d = page.getByRole("dialog", { name: "모의면접 날짜 추가" }), who = Array.from({ length: 16 }, (_, i) => `가상 면접관 ${i + 1}번 ${"긴이름".repeat(6)}`), all = who.join(", "), bad = `${all}${"가".repeat(30)}`;
  expect(all.length).toBeGreaterThan(420);
  await d.getByLabel("날짜", { exact: true }).fill("2028-10-05"); await d.getByLabel("시작", { exact: true }).fill("09:00"); await d.getByLabel("끝", { exact: true }).fill("10:00");
  const c = d.getByLabel("면접관"), save = d.getByRole("button", { name: "저장", exact: true });
  await put(page, c, bad); await shot(page, "면접관");
  expect.soft((await c.inputValue()).length, "붙여넣은 이름이 다 남음").toBe(bad.length);
  // 한 이름이 40자를 넘으면 서버가 거절하고 쓴 글은 남는다
  if ((await c.inputValue()) === bad) { await save.click(); await expect(d).toContainText("면접관 이름은 1~40자로 넣으세요"); await expect(c).toHaveValue(bad); }
  await put(page, c, all); await save.click(); await expect(d).toHaveCount(0);
  expect((await db`select interviewers from admission.mock_interview_days where workspace_id = 'yonsei'`)[0].interviewers).toEqual(who);
});

test("생기부 설정: 구간 문구 40자", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/record/settings", 60_000);
  const card = page.getByLabel("목표 점수 · 몇 점이면 무엇이라고 적을지"), c = card.getByLabel("1번째 구간 문구"), save = card.getByRole("button", { name: "저장", exact: true }), told = (t: string) => page.locator("main, #toasts").filter({ hasText: t }).first();
  await over(page, c, 40, "설정_구간문구");
  if ((await c.inputValue()).length > 40) { await save.click(); await expect(told("문구는 40자까지입니다")).toBeVisible(); await expect(c).toHaveValue(long(90)); }
  await put(page, c, long(40)); await save.click(); await expect(told("저장했습니다")).toBeVisible();
  await page.reload(); await expect(c).toHaveValue(long(40));
});

test("작업공간 B 학생 링크: 공통과제 답 20,000자", async ({ page }) => {
  await prepare(page); await page.goto(`/?student=${encodeURIComponent(S.linkB)}`); await expect(page.locator(".loading")).toHaveCount(0);
  const go = async () => { await nav(page, "과제 및 예상질문 연습").click(); await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click(); };
  await go();
  const c = page.getByLabel("공통과제 1 내 답"), save = page.getByRole("button", { name: "답 저장" }), now = async () => (await db`select answer from admission.assignment_answers where track_id = ${S.t_yonsei}`)[0]?.answer;
  await over(page, c, 20_000, "B학생공통과제");
  if ((await c.inputValue()).length > 20_000) { await save.click(); await expect(page.locator("body")).toContainText("답이 너무 깁니다(20,000자까지)"); await expect(c).toHaveValue(long(20_050)); }
  expect(await now(), "거절되면 저장 안 됨").toBeUndefined();
  await put(page, c, long(20_000)); await save.click(); await expect.poll(now).toBe(long(20_000));
  await page.reload(); await go(); await expect(c).toHaveValue(long(20_000));
});

test("학생 링크: 학생 메모 5,000 · 자소서 글 20,000 · 예상질문 답 20,000 — 넘치면 남고 알림, 거절돼도 남음 → 줄이면 저장 · 새로 열어도 그대로", async ({ page }) => {
  await openStu(page);
  await nav(page, "자소서").click(); await page.getByRole("button", { name: /쓰기|열기/ }).first().click();
  const memo = page.getByLabel("학생 메모 글");
  await over(page, memo, 5000, "학생메모");
  if ((await memo.inputValue()).length > 5000) { await page.getByRole("button", { name: "메모 저장" }).click(); await expect(said(page).filter({ hasText: "메모가 너무 깁니다" }).first()).toBeVisible(); await expect(memo).toHaveValue(long(5050)); }
  await put(page, memo, long(5000)); await page.getByRole("button", { name: "메모 저장" }).click();
  await expect.poll(async () => (await db`select student_memo from admission.profiles where track_id = ${S.t_weiz}`)[0].student_memo).toBe(long(5000));
  // 자소서 글: 서버가 거절하고 쓴 글은 남음
  const ta = page.getByRole("textbox", { name: "자소서 글" }), top = page.locator(".ps-top").getByRole("button", { name: "저장", exact: true });
  const yes = page.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }), save = { click: async () => { await top.click(); await yes.click(); } }; // 확인 창을 거쳐 저장
  await over(page, ta, 20_000, "학생자소서");
  const last = async () => (await db`select content from admission.essays where track_id = ${S.t_weiz} order by id desc limit 1`)[0].content as string;
  await put(page, ta, long(20_050)); await save.click(); await expect(page.locator("#toasts")).toContainText("2만 자까지"); await expect(page.locator(".ps-top")).toContainText("저장 안 됨"); await expect(ta).toHaveValue(long(20_050)); expect(await last()).toBe(TXT);
  await expect(page.locator(".ps-cnt.over").last(), "저장되지 않는 글에 '저장은 됩니다'라고 하지 않음").toContainText("2만 자를 넘어 저장되지 않습니다"); await expect(page.locator(".ps-main")).not.toContainText("저장은 됩니다");
  await shot(page, "학생자소서_거절");
  // 저장하는 동안 이어서 치기: 이어 쓴 글이 남고, 다시 저장하면 들어감
  await page.route(API, async (r) => { if (!(r.request().postData() ?? "").includes("stuEssaySave")) return r.fallback(); const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, 1200)); await r.fulfill({ response: x }); });
  await put(page, ta, "줄인 자소서 글"); await save.click(); await ta.press("End"); await page.keyboard.type(" 이어 쓴 글", { delay: 40 });
  await expect.poll(last).toBe("줄인 자소서 글"); await page.waitForTimeout(2_500); await expect(ta).toHaveValue("줄인 자소서 글 이어 쓴 글");
  await page.unrouteAll({ behavior: "wait" }); await save.click(); await expect.poll(last).toBe("줄인 자소서 글 이어 쓴 글");
  // 연결이 끊긴 뒤: 쓴 글이 남고, 다시 이어지면 저장됨
  await ta.press("End"); await page.keyboard.type(" 끊긴 뒤", { delay: 30 });
  await page.route(API, (r) => r.abort("internetdisconnected")); await save.click(); await page.waitForTimeout(2_000);
  await expect(ta).toHaveValue("줄인 자소서 글 이어 쓴 글 끊긴 뒤"); await expect(page.locator(".ps-top")).toContainText("저장 안 됨"); await shot(page, "학생자소서_끊김");
  await page.unrouteAll({ behavior: "wait" }); await save.click(); await expect.poll(last).toBe("줄인 자소서 글 이어 쓴 글 끊긴 뒤");
});

test("학생 링크: 예상질문 답 20,000자", async ({ page }) => {
  await openStu(page);
  await nav(page, "예상질문 연습").click();
  await page.getByRole("button", { name: "연습하기" }).first().click();
  const a = page.getByLabel("내 답", { exact: true }); await expect(a).toHaveValue(ANS);
  await over(page, a, 20_000, "학생답");
  const save = { click: async () => { await page.getByRole("button", { name: "답 저장" }).first().click(); await page.getByRole("dialog", { name: "답 저장" }).getByRole("button", { name: "저장", exact: true }).click(); } }, now = async () => (await db`select answer from admission.interview_answers where track_id = ${S.t_weiz}`)[0].answer;
  if ((await a.inputValue()).length > 20_000) { await save.click(); await expect(said(page).filter({ hasText: "2만 자까지" }).first()).toBeVisible(); await expect(a).toHaveValue(long(20_050)); }
  expect(await now()).toBe(ANS);
  await put(page, a, "줄인 내 답"); await save.click(); await expect.poll(now).toBe("줄인 내 답");
});

test("입시 설정(틀95): 자소서 문항의 항목명 40 · 내용 3,000 · 학생에게 보낼 문자 글 1,000 — 넘치면 남고, 거절돼도 남음 → 줄이면 저장", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/essay/settings", 60_000);
  await page.getByRole("button", { name: `${SCH} 기본 고치기` }).click();
  const d = page.getByRole("dialog", { name: "자소서 문항 고치기" }), body = d.getByLabel("1번 문항 내용"), name = d.getByLabel("1번 문항 이름"), save = d.getByRole("button", { name: "자소서 문항 저장" });
  await over(page, name, 40, "설정_항목명"); await put(page, name, Q1);
  await over(page, body, 3000, "설정_문항내용");
  if ((await body.inputValue()).length > 3000) { await save.click(); await expect(d).toContainText("1번째 문항의 내용은 3000자까지입니다"); await expect(body).toHaveValue(long(3050)); }
  await put(page, body, long(3000)); await save.click(); await expect(d).toHaveCount(0);
  expect((await db`select q.content from admission.essay_questions q join admission.essay_schools s on s.id = q.school_id where s.school_name = ${SCH}`)[0].content).toBe(long(3000));
  await page.goto("/#/weiz/apply/settings");
  const sms = page.getByRole("textbox", { name: "학생에게 보낼 문자 글" }), card = page.locator('[aria-label="학생에게 보낼 문자 글"]').filter({ has: page.getByRole("button", { name: "저장", exact: true }) }).first();
  await over(page, sms, 1000, "설정_문자안내");
  if ((await sms.inputValue()).length > 1000) { await card.getByRole("button", { name: "저장", exact: true }).click(); await expect(card).toContainText("학생에게 보낼 문자 글은 1000자까지입니다"); await expect(sms).toHaveValue(long(1050)); }
  await put(page, sms, "줄인 안내"); await card.getByRole("button", { name: "저장", exact: true }).click(); await expect(card).toContainText("저장했습니다");
  await page.reload(); await expect(sms).toHaveValue("줄인 안내");
});
