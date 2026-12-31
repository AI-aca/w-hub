// 저장이 끝나기 전에 학기 · 과정을 옮겨도 쓴 글이 쓴 학기 · 과정에 저장(틀110). 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 class_save_where/.
//   끊김: 연결이 끊겨 보관한 칸을 옮긴 뒤 다시 보냄 · 느림: 앞 저장의 답을 기다리느라 줄 선 칸을 옮긴 뒤 보냄 · 뒤로 가기: 칸을 떠나지 않은 채 화면이 바뀜
//   전에는 옮긴 쪽 학기 · 과정에 저장되고(쓴 쪽에는 없음), 옮긴 쪽 값이 다르면 아무도 안 고쳤는데 '다른 분이 먼저 바꿨습니다' 창이 떴다.
//   보내는 자리 모두(발송 기록 · 리포트 · 지망 · 옮겨 온 횟수 등)는 tools/save-at-check.mjs 가 본다.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, KIDS = ["가상자리일", "가상자리이", "가상자리삼"];
const shot = shooter("class_save_where");
const call = (p: Page, a: string, b: J) => apiCall(p.request, a, b, S.T, "weiz");
const at = (term: number, scr: string) => `#/weiz/class/${term}/${scr}`;
const to = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const clash = (p: Page) => p.getByTestId("class-conflict");
const syl = (p: Page, sub: string, f: string) => p.getByRole("region", { name: `${sub} 수업 계획서` }).getByLabel(f, { exact: true });
/** [봄학기, 여름학기] 계획서의 그 칸 */
const sylOf = async (p: Page, sub: number, f: string) => Promise.all([S.spring, S.summer].map(async (t) => ((await call(p, "syllabusList", { term_id: t })).subjects as J[]).find((x) => x.id === sub)![f]));
const memo = (p: Page, kid: string) => p.locator(".main").getByLabel(`${kid} 메모`, { exact: true });
/** [첫 과정, 둘째 과정] 명단의 메모 */
const memoOf = async (p: Page, i: number) => Promise.all([S.course, S.other].map(async (c) => ((await call(p, "rosterList", { course_id: c })).rows as J[]).find((r) => r.student_id === S.kids[i])!.note ?? ""));
const review = (p: Page, kid: string) => p.getByLabel(`${kid} 복습 1회 점수`);
const revOf = async (p: Page, term: number, sub: number, kid: string) => ((await call(p, "weekItemGrid", { term_id: term, class_id: S.cls, subject_id: sub, item: "review" })).rows as J[]).find((r) => r.student.name === kid)!.values[0] ?? null;

/** 이 저장의 길: off = 연결 끊김 · hold = 답을 붙들어 둠(느림). n = 보낸 수 */
async function wire(p: Page, action: string) {
  const w = { off: false, hold: false, n: 0 };
  await p.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    w.n++;
    if (w.off) return r.abort();
    if (!w.hold) return r.fallback();
    const res = await r.fetch();
    while (w.hold) await new Promise((ok) => setTimeout(ok, 50));
    await r.fulfill({ response: res });
  });
  return w;
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, "weiz");
  for (const name of ["가상 첫 과정", "가상 둘째 과정"]) await c("classSetup", { kind: "course", name });
  const cs = (await c("classMeta")).courses as J[], cid = (n: string) => cs.find((x) => x.name === n)!.id;
  S.course = cid("가상 첫 과정"); S.other = cid("가상 둘째 과정");
  await c("rulesSave", { course_id: S.course, ...SHEET_RULES }); // 복습 점수를 넣는 셈 방식
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 봄학기", starts_on: "2026-03-01", ends_on: "2026-05-31" });
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 여름학기", starts_on: "2026-06-01", ends_on: "2026-08-31" });
  await c("classSetup", { kind: "term", course_id: S.other, name: "가상 다른학기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  for (const name of ["가상대수", "가상기하"]) await c("classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  await c("classSetup", { kind: "class", course_id: S.course, name: "가상자리반" });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  S.spring = id("terms", "가상 봄학기"); S.summer = id("terms", "가상 여름학기"); S.far = id("terms", "가상 다른학기");
  S.alg = id("subjects", "가상대수"); S.geo = id("subjects", "가상기하"); S.cls = id("classes", "가상자리반");
  S.kids = [];
  for (const name of KIDS) S.kids.push((await c("studentSave", { name })).id);
  for (const course_id of [S.course, S.other]) await c("rosterAdd", { course_id, student_ids: S.kids });
  for (const r of (await c("rosterList", { course_id: S.course })).rows as J[]) await c("rosterSave", { course_id: S.course, student_id: r.student_id, ver: r.ver, class_id: S.cls });
  const cells = [S.alg, S.geo].map((subject_id) => ({ class_id: S.cls, subject_id }));
  for (const [term_id, d] of [[S.spring, "2026-03-07"], [S.summer, "2026-06-06"]]) for (const [i, x] of cells.entries())
    await c("sessionSave", { term_id, on_date: d, start_t: `${10 + i * 2}:00`, end_t: `${12 + i * 2}:00`, week_label: "1주", cells: [x] });
  await c("syllabusSave", { term_id: S.summer, subject_id: S.alg, field: "goal", value: "가상 여름 목표", from: "" });
  await rq.dispose();
});

test("계획서 · 연결 끊김: 봄학기에서 쓰고 여름학기로 옮긴 뒤 다시 보내도 봄학기에 저장 · 헛된 '먼저 바꿨습니다' 창 없음 · 돌아오면 쓴 글이 보임", async ({ page }) => {
  await openAs(page, OWNER, `/${at(S.spring, "syllabus")}`, 60_000);
  const w = await wire(page, "syllabusSave"); w.off = true;
  await syl(page, "가상대수", "목표").fill("가상 봄 목표"); await syl(page, "가상대수", "목표").press("Tab");
  await expect.poll(() => w.n).toBeGreaterThan(0);
  await to(page, at(S.summer, "syllabus"));
  await expect(syl(page, "가상대수", "목표")).toHaveValue("가상 여름 목표");
  const n = w.n; w.off = false;
  await expect.poll(() => w.n, "다시 보냄").toBeGreaterThan(n);
  await page.waitForTimeout(1500);
  await shot(page, "1_연결_끊김_옮긴_뒤");
  expect(await sylOf(page, S.alg, "goal"), "[봄, 여름]").toEqual(["가상 봄 목표", "가상 여름 목표"]);
  await expect(clash(page)).toHaveCount(0);
  await expect(syl(page, "가상대수", "목표")).toHaveValue("가상 여름 목표");
  await to(page, at(S.spring, "syllabus"));
  await expect(syl(page, "가상대수", "목표")).toHaveValue("가상 봄 목표");
});

test("계획서 · 느림: 앞 저장의 답을 기다리는 칸도 옮긴 뒤 봄학기에 저장", async ({ page }) => {
  await openAs(page, OWNER, `/${at(S.spring, "syllabus")}`, 60_000);
  const w = await wire(page, "syllabusSave"), box = syl(page, "가상기하", "목표"); w.hold = true;
  await box.fill("가상 첫 글"); await box.press("Tab");
  await expect.poll(() => w.n).toBe(1);
  await box.fill("가상 첫 글에 이어 쓴 글"); await box.press("Tab");
  await to(page, at(S.summer, "syllabus"));
  await expect(syl(page, "가상대수", "목표")).toHaveValue("가상 여름 목표");
  w.hold = false;
  await expect.poll(() => w.n, "줄 선 저장을 보냄").toBe(2);
  await expect.poll(() => sylOf(page, S.geo, "goal"), "[봄, 여름]").toEqual(["가상 첫 글에 이어 쓴 글", ""]);
  await expect(clash(page)).toHaveCount(0);
  await expect(syl(page, "가상기하", "목표")).toHaveValue("");
  await shot(page, "2_느림_옮긴_뒤");
});

test("계획서 · 정말로 다른 분이 봄학기 칸을 먼저 바꿈: 창에 봄학기라고 보이고 [내 값]도 봄학기에 저장", async ({ page }) => {
  await openAs(page, OWNER, `/${at(S.spring, "syllabus")}`, 60_000);
  const w = await wire(page, "syllabusSave"), box = syl(page, "가상대수", "내용"); w.off = true;
  await box.fill("가상 내 내용"); await box.press("Tab");
  await expect.poll(() => w.n).toBeGreaterThan(0);
  await call(page, "syllabusSave", { term_id: S.spring, subject_id: S.alg, field: "content", value: "가상 다른 분 내용", from: "" });
  await to(page, at(S.summer, "syllabus"));
  await expect(syl(page, "가상대수", "목표")).toHaveValue("가상 여름 목표");
  w.off = false;
  await expect(clash(page)).toContainText("가상 봄학기 · 가상대수");
  await shot(page, "3_먼저_바뀐_칸");
  await page.getByRole("button", { name: /^내 값/ }).click();
  await expect.poll(() => sylOf(page, S.alg, "content"), "[봄, 여름]").toEqual(["가상 내 내용", ""]);
});

test("명단 메모 · 연결 끊김: 다른 과정으로 옮긴 뒤 다시 보내도 쓴 과정에 저장", async ({ page }) => {
  await openAs(page, OWNER, `/${at(S.spring, "roster")}`, 60_000);
  const w = await wire(page, "rosterSave"); w.off = true;
  await memo(page, KIDS[0]).fill("가상 끊긴 동안 쓴 글"); await memo(page, KIDS[0]).press("Tab");
  await expect.poll(() => w.n).toBeGreaterThan(0);
  await to(page, at(S.far, "roster"));
  await expect(memo(page, KIDS[0])).toHaveValue("");
  w.off = false;
  await expect.poll(() => memoOf(page, 0), "[쓴 과정, 옮긴 과정]").toEqual(["가상 끊긴 동안 쓴 글", ""]);
});

test("명단 메모 · 쓰던 채로 뒤로 가기: 쓰던 과정에 저장", async ({ page }) => {
  await openAs(page, OWNER, `/${at(S.far, "roster")}`, 60_000);
  await expect(memo(page, KIDS[1])).toBeVisible();
  await to(page, at(S.spring, "roster"));
  await expect(page.locator(".side")).toContainText("가상 첫 과정");
  await memo(page, KIDS[1]).click(); await page.keyboard.type("가상 뒤로 가기 전에 쓴 글");
  await page.goBack();
  await expect.poll(() => memoOf(page, 1), "[쓴 과정, 옮긴 과정]").toEqual(["가상 뒤로 가기 전에 쓴 글", ""]);
});

test("복습 점수 · 연결 끊김: 기다리는 점수가 다른 과목 · 다른 학기 칸에 보이지 않고, 다시 보내면 쓴 자리에 저장", async ({ page }) => {
  const scr = (sub: number) => `week/item/${S.cls}/${sub}/review`;
  await openAs(page, OWNER, `/${at(S.spring, scr(S.alg))}`, 60_000);
  const w = await wire(page, "reviewSave"); w.off = true;
  await review(page, KIDS[2]).fill("77"); await review(page, KIDS[2]).press("Tab");
  await expect.poll(() => w.n).toBeGreaterThan(0);
  await to(page, at(S.spring, scr(S.geo)));
  await expect(page.locator("select option:checked", { hasText: "가상기하" }).first()).toBeAttached();
  await expect(review(page, KIDS[2]), "다른 과목 칸").toHaveValue("");
  await to(page, at(S.summer, scr(S.alg)));
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(review(page, KIDS[2]), "다른 학기 칸").toHaveValue("");
  await shot(page, "4_복습_다른_학기");
  w.off = false;
  await expect.poll(async () => [await revOf(page, S.spring, S.alg, KIDS[2]), await revOf(page, S.summer, S.alg, KIDS[2]), await revOf(page, S.spring, S.geo, KIDS[2])], "[봄 대수, 여름 대수, 봄 기하]").toEqual([77, null, null]);
});

test("못 보낸 알림: 옮긴 뒤 다시 보내기가 되면 접힘 · 다른 화면의 칸이 아직 못 갔으면 남음 · 서버 오류로 멈춘 칸의 알림은 그 칸이 저장되면 접힘", async ({ page }) => {
  const held = page.locator("#toasts .toast.bad:not(.out)", { hasText: "연결되면 다시 보냅니다" }), stuck = page.locator("#toasts .toast.bad:not(.out)", { hasText: "서버 오류로 3번 실패해" });
  await openAs(page, OWNER, `/${at(S.spring, "syllabus")}`, 60_000);
  const plan = await wire(page, "syllabusSave"), rev = await wire(page, "reviewSave"); plan.off = rev.off = true;
  await syl(page, "가상기하", "목표").fill("가상 알림 목표"); await syl(page, "가상기하", "목표").press("Tab");
  await expect(held).toHaveCount(1);
  await to(page, at(S.spring, `week/item/${S.cls}/${S.geo}/review`));
  await review(page, KIDS[0]).fill("55"); await review(page, KIDS[0]).press("Tab");
  await expect.poll(() => rev.n).toBeGreaterThan(0);
  plan.off = false;
  await expect.poll(async () => (await sylOf(page, S.geo, "goal"))[0]).toBe("가상 알림 목표");
  await page.waitForTimeout(1500);
  await expect(held, "복습 점수가 아직 못 감").toHaveCount(1);
  await to(page, at(S.summer, "syllabus"));
  rev.off = false;
  await expect.poll(() => revOf(page, S.spring, S.geo, KIDS[0])).toBe(55);
  await expect(held, "다 갔으면 접힘").toHaveCount(0);
  await shot(page, "5_다시_보낸_뒤_알림_없음");
  // 서버 오류 3번 → 멈춤 → [저장 안 됨]을 눌러 저장
  let bad = true;
  await page.route(API, async (r) => (bad && (r.request().postData() ?? "").includes('"action":"syllabusSave"') ? r.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false,"error":"가상 서버 오류"}' }) : r.fallback()));
  await syl(page, "가상기하", "목표").fill("가상 멈춤 목표"); await syl(page, "가상기하", "목표").press("Tab");
  await expect(stuck).toHaveCount(1, { timeout: 40_000 });
  await expect(held, "멈추면 '저절로 다시 보냅니다'는 접힘").toHaveCount(0);
  bad = false;
  await page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  await expect.poll(async () => (await sylOf(page, S.geo, "goal"))[1]).toBe("가상 멈춤 목표");
  await expect(stuck).toHaveCount(0);
});
