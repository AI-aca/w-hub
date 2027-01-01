// 답만 잃은 뒤 고쳐서 다시 저장(2027-01-01): 저장은 서버에 들어갔는데 답이 오지 않은 창에서 값을 고쳐 다시 저장해도 줄이 하나 — 고친 값.
//   입시의 셋: 모의면접 날짜 추가 · 자소서 첨삭 달기 · 예상질문 답 첨삭 달기. 창을 새로 열어 하나 더 넣으면 전처럼 둘이 된다.
//   자료는 모두 지어낸 가상 자료(시험 DB). 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {}, OWNER = "owner@test.kr", SCH = "가상다시과고", Q1 = "가상 동기", TXT = "가상 학생이 쓴 지어낸 글입니다. 가상 실험을 했습니다.", ANS = "가상 학생의 지어낸 답 하나", TITLE = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
/** 그 동작을 한 번만: 서버에는 들어가고 답은 화면에 오지 않는다 */
async function loseOnce(page: Page, action: string): Promise<{ lost: number }> {
  const st = { lost: 0 };
  await page.route(API, async (r) => { if (st.lost || !(r.request().postData() ?? "").includes(`"${action}"`)) return r.fallback(); st.lost++; await r.fetch(); await r.abort("connectionreset"); });
  return st;
}
const pick = async (ta: Locator, q: string) => {
  await ta.evaluate((el: HTMLTextAreaElement, t: string) => { const s = el.value.indexOf(t); el.focus(); el.setSelectionRange(s, s + t.length); el.dispatchEvent(new Event("mouseup", { bubbles: true })); }, q);
  await ta.page().getByRole("button", { name: "색·메모 달기" }).click();
};

test("준비: 입시 영역 켜기(시험 DB 만) · 가상 학생 · 자소서 글 · 예상질문과 답", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'weiz'"], { stdio: "inherit" });
  S.owner = await token(request, OWNER, "원장");
  const c = ((await call(request, "me")).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  S.s = (await call(request, "studentSave", { name: "가상다시갑", center_id: c, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.s, school_year: 2028 });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 300, details: [] }] });
  S.t = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.s)!.track_id;
  await call(request, "admProfileSave", { track_id: S.t, ver: 0, target_school: SCH });
  await call(request, "admEssaySave", { track_id: S.t, base: 0, items: [{ school: SCH, label: Q1, content: TXT }] });
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.t}, 'ps', ${db.json([{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "", tailQuestions: [] }])}, 'test-model', ${OWNER})`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.t}, 'ps', ${TITLE}, ${ANS})`;
});

test("모의면접 날짜 추가: 답을 잃고 시각을 고쳐 다시 저장 → 날짜 하나 · 새 창으로 하나 더 → 둘", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/interview/mock");
  const d = page.getByRole("dialog", { name: /모의면접 날짜 추가$/ }), open = () => page.getByRole("button", { name: "+ 날짜 추가" }).first().click(), days = () => db`select start_time as s, end_time as e from admission.mock_interview_days where workspace_id = 'weiz' order by id`;
  await open(); await d.getByLabel("날짜", { exact: true }).fill("2027-10-05");
  const st = await loseOnce(page, "admMockDaySave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d.getByRole("alert")).toBeVisible();
  expect([st.lost, await days()], "서버에는 들어감").toEqual([1, [{ s: "09:00", e: "12:00" }]]);
  await d.getByLabel("시작", { exact: true }).fill("10:00"); await d.getByRole("button", { name: "저장" }).click(); await expect(d).toHaveCount(0);
  expect(await days()).toEqual([{ s: "10:00", e: "12:00" }]);
  await open(); await d.getByLabel("날짜", { exact: true }).fill("2027-10-05"); await d.getByRole("button", { name: "저장" }).click(); await expect(d).toHaveCount(0);
  expect(await days(), "일부러 하나 더").toEqual([{ s: "10:00", e: "12:00" }, { s: "09:00", e: "12:00" }]);
});

test("자소서 첨삭 달기: 답을 잃고 메모를 고쳐 다시 저장 → 첨삭 하나", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/essay/${S.s}/${S.t}`);
  const ta = page.getByRole("textbox", { name: "자소서 글" }), d = dlg(page, "첨삭 달기"), rows = () => db`select color, memo from admission.annotations where track_id = ${S.t} order by id`;
  await expect(ta).toHaveValue(TXT); await page.getByRole("tab", { name: /문장 표시/ }).click(); await pick(ta, "가상 실험");
  const st = await loseOnce(page, "admAnnotSave");
  await d.getByLabel(/^메모/).fill("가상 메모"); await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(async () => [st.lost, (await rows()).length], { message: "서버에는 들어감" }).toEqual([1, 1]);
  await expect(d.getByRole("button", { name: "저장" }), "창은 열린 채").toBeEnabled();
  await d.getByLabel(/^메모/).fill("가상 고친 메모"); await d.getByRole("radio", { name: /초록/ }).click(); await d.getByRole("button", { name: "저장" }).click(); await expect(d).toHaveCount(0);
  expect(await rows()).toEqual([{ color: "green", memo: "가상 고친 메모" }]);
  await expect(page.locator(".ps-alist li")).toHaveCount(1); await expect(page.locator(".ps-alist li")).toContainText("가상 고친 메모");
});

test("예상질문 답 첨삭 달기: 답을 잃고 메모를 고쳐 다시 저장 → 하나 · 그사이 다른 분이 고쳤으면 덮지 않고 알림", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/interview/${S.s}/${S.t}`);
  const ta = page.getByLabel("고른 질문").locator(".iq-read"), d = dlg(page, "첨삭 달기"), rows = () => db`select color, memo from admission.interview_annotations where track_id = ${S.t} order by id`, band = page.locator("#net .net-band");
  await expect(ta).toHaveValue(ANS); await pick(ta, "지어낸 답");
  await loseOnce(page, "admIqAnnotSave");
  await d.getByLabel(/^메모/).fill("가상 메모"); await d.getByRole("button", { name: "저장" }).click(); await expect(d.getByRole("alert")).toBeVisible();
  await d.getByLabel(/^메모/).fill("가상 고친 메모"); await d.getByRole("button", { name: "저장" }).click(); await expect(d).toHaveCount(0);
  expect(await rows()).toEqual([{ color: "red", memo: "가상 고친 메모" }]);
  await expect(page.getByLabel("첨삭 메모").locator(".ps-alist li")).toHaveCount(1);
  await pick(ta, "가상 학생"); const st = await loseOnce(page, "admIqAnnotSave");
  await d.getByLabel(/^메모/).fill("가상 둘째"); await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(async () => [st.lost, (await rows()).length], { message: "서버에는 들어감(앞 저장의 붉은 줄이 남아 있어 줄 수로 봄)" }).toEqual([1, 2]); await expect(d.getByRole("button", { name: "저장" }), "창은 열린 채").toBeEnabled();
  await expect(band).toContainText("저장됐는지 알 수 없습니다");
  expect((await db`update admission.interview_annotations set memo = '가상 다른 분', ver = ver + 1, updated_at = now() where track_id = ${S.t} and memo = '가상 둘째'`).count).toBe(1);
  await d.getByLabel(/^메모/).fill("가상 둘째 고침"); await d.getByRole("button", { name: "저장" }).click();
  await expect(d.getByRole("alert").filter({ hasText: "그 뒤에 다른 곳에서 바뀌었습니다" })).toBeVisible();
  await expect(band, "앞 저장이 들어간 것을 알았으므로 붉은 줄은 내림 — 노란 글과 어긋나지 않게").toHaveCount(0); await page.waitForTimeout(600); await expect(band).toHaveCount(0);
  await expect(page.locator(".toast.ok"), "사진: 앞 첨삭의 초록 알림이 사라진 뒤").toHaveCount(0, { timeout: 15_000 });
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `annot-changed-${w}`, w);
  await d.getByRole("alert").filter({ hasText: "그 뒤에 다른 곳에서 바뀌었습니다" }).getByRole("button", { name: "다시 불러오기" }).click();
  expect((await rows()).map((r) => r.memo)).toEqual(["가상 고친 메모", "가상 다른 분"]);
  await expect(page.getByLabel("첨삭 메모").locator(".ps-alist li")).toHaveCount(2);
});
