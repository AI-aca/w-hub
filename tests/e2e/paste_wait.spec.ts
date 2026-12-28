// 틀67: 칸을 고친 저장의 답이 오기 전에 바로 붙여넣어도, 내가 방금 고친 칸을 '다른 분이 바꾼 칸'으로 보고 붙여넣기 전체를 거절하지 않는다.
//   화면 넷: 내신 성적 입력 · 모의고사 성적 입력 · 모의고사 설정 커트라인 · 기출 문항 입력. 서버는 바로 저장하고 답만 1.5초 늦춘다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {}, YEAR = 2026, NAMES = ["기다가", "기다나", "기다다"];
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
/** 이 동작의 답만 늦춘다(서버는 이미 저장함) */
async function late(page: Page, action: string): Promise<void> {
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ response: x });
  });
}
const paste = (page: Page, text: string) => page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
/** 저장됐다는 알림이 뜨고 거절 알림은 없음 */
async function pasted(page: Page, n: number, name: string): Promise<void> {
  await expect(page.locator("#toasts")).toContainText(/칸을 붙여넣어 저장했습니다|아무것도 넣지 않았습니다/);
  await shot(page, `pw_${name}`);
  await expect(page.locator("#toasts")).toContainText(`${n}칸을 붙여넣어 저장했습니다`);
  await expect(page.locator("#toasts")).not.toContainText("다른 분이 바꾼 칸");
}

test("준비: 가상 학교 · 학생 셋 · 내신 시험 · 모의고사 · 기출 문항", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '기다중', '중')`);
  const school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "기다중")!.id;
  S.exam = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: YEAR, semester: 1, period: "중간", subject: "수학" })).id;
  const ids: string[] = [];
  for (const [i, n] of NAMES.entries()) {
    ids.push((await call(request, "naesinStudentAdd", { center_id: S.cid, school_year: YEAR, school_id: school, grade_at: "중2", name: n })).student.id);
    await call(request, "naesinRowAdd", { id: S.exam, school_id: school, grade_at: "중2", student_id: ids[i], score: String(70 + i) });
  }
  S.mock = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 기다 1차" })).id;
  const area = (await call(request, "mockGet", { id: S.mock })).exam.areas.math[0];
  await call(request, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area, max: 5 }, { no: "2", area, max: 5 }], client_key: "pw-items" });
  await call(request, "mockTakerAdd", { id: S.mock, student_ids: ids });
  await call(request, "mockCutoffAdd", { id: S.mock, rows: [{ name: "가상기다고", math: 20, sci: 10 }] });
  S.paper = (await call(request, "anaEnsure", { school_id: school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" })).id;
  for (const n of [1, 2]) await call(request, "anaRowAdd", { id: S.paper, values: { no: String(n), content: `가상 문항 ${n}` }, client_key: `pw-${n}` });
  S.school = school;
});

test("내신 성적 입력: 점수를 비우고 바로 세 줄 붙여넣기", async ({ page, request }) => {
  const c = (n: string) => page.getByLabel(`기다중 중2 ${n} 점수`, { exact: true });
  const scores = async () => ((await call(request, "naesinExamGet", { id: S.exam })).rows as J[]).map((r) => [r.name, r.score]).sort();
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 60_000);
  await late(page, "naesinCell");
  await c(NAMES[1]).fill(""); await c(NAMES[1]).press("Tab");
  await expect.poll(async () => (await scores())[1][1]).toBeNull();
  await c(NAMES[0]).focus(); await paste(page, "91\n82\n73\n");
  await page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click();
  await pasted(page, 3, "naesin");
  expect(await scores()).toEqual([[NAMES[0], 91], [NAMES[1], 82], [NAMES[2], 73]]);
});

test("모의고사 성적 입력: 점수를 넣고 바로 두 줄 붙여넣기", async ({ page, request }) => {
  const c = (n: string) => page.getByLabel(new RegExp(`^${n}\\S* 수학 1번$`));
  const m = async () => ((await call(request, "mockGet", { id: S.mock })).takers as J[]).map((t) => t.m[0]);
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}`, 60_000);
  await late(page, "mockCell");
  await c(NAMES[0]).fill("2"); await c(NAMES[0]).press("Tab");
  await expect.poll(async () => (await m()).filter((x) => x === 2).length).toBe(1);
  await c(NAMES[0]).focus(); await paste(page, "1\n1\n");
  const go = page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" });
  await expect(go.or(page.locator("#toasts > *")).first()).toBeVisible(); // 고치기 전에는 묻는 창 없이 곧바로 거절 알림이 떴다
  if (await go.isVisible()) await go.click();
  await pasted(page, 2, "mock");
  expect((await m()).filter((x) => x === 1).length).toBe(2);
});

test("모의고사 설정 커트라인: 점수를 고치고 바로 붙여넣기", async ({ page, request }) => {
  const cuts = async () => ((await call(request, "mockGet", { id: S.mock })).cutoffs as J[]).filter((x) => x.name === "가상기다고").map((x) => [x.math, x.sci])[0];
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/settings`, 60_000);
  const n = ((await call(request, "mockGet", { id: S.mock })).cutoffs as J[]).findIndex((x) => x.name === "가상기다고") + 1, c = page.getByLabel(`커트라인 ${n} 수학`, { exact: true });
  await late(page, "mockCutoffCell");
  await c.fill("22"); await c.press("Tab");
  await page.getByRole("dialog", { name: "커트라인 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click(); // 앞 시험에서 점수를 넣어 두어 먼저 묻는다
  await expect.poll(async () => (await cuts())[0]).toBe(22);
  await c.focus(); await paste(page, "24\t12\n");
  await page.getByRole("dialog", { name: "붙여넣기로 계산 값 바꾸기" }).getByRole("button").filter({ hasText: /바꾸기|붙여넣기|계속/ }).last().click();
  await pasted(page, 2, "cutoff");
  expect(await cuts()).toEqual([24, 12]);
});

test("기출 문항 입력: 문항 내용을 고치고 바로 두 줄 붙여넣기", async ({ page, request }) => {
  const rows = async () => ((await call(request, "anaGet", { school_id: S.school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" })).questions as J[]).map((q) => q.content);
  await openAs(page, "owner@test.kr", `/#/weiz/naesin/qinput`, 60_000);
  await page.getByLabel("학년도", { exact: true }).selectOption(String(YEAR));
  await page.getByLabel("학교", { exact: true }).selectOption(String(S.school));
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const c = page.locator('[data-gr="0"][data-f="content"]');
  await expect(c).toHaveValue("가상 문항 1");
  await late(page, "anaCell");
  await c.fill("고친 가상 문항"); await c.press("Tab");
  await expect.poll(async () => (await rows())[0]).toBe("고친 가상 문항");
  await c.focus(); await paste(page, "붙인 문항 1\n붙인 문항 2\n");
  await pasted(page, 2, "analysis");
  expect(await rows()).toEqual(["붙인 문항 1", "붙인 문항 2"]);
});

test("끝: 켠 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
});
