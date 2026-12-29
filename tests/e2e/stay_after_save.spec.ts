// 만들기 · 지우기를 누르고 기다리지 않고 다른 화면으로 옮겨 글을 쓰는 중에 그 저장이 끝날 때(틀109).
//   있던 화면에 그대로 있고(주소 그대로) · 이어 친 글이 칸에 남고 · 그 글이 이 과정에 저장되고 · 만들었다는 알림만 뜬다.
//   전에는 새 시험 설정 · 날짜별 수업 · 새 과정 설정으로 끌려가고 이어 친 글이 사라졌다(과정 추가는 메모가 새 과정으로 보내져 404).
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 stay_after_save/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, NAMES = ["가상머묾일", "가상머묾이", "가상머묾삼", "가상머묾사"];
const shot = shooter("stay_after_save");
const call = (p: Page, a: string, b: J) => apiCall(p.request, a, b, S.T, "weiz");
const memo = (p: Page, i: number) => p.locator(".main").getByLabel(`${NAMES[i]} 메모`, { exact: true });
const noteOf = async (p: Page, i: number, course = S.course) => ((await call(p, "rosterList", { course_id: course })).rows as J[]).find((r) => r.student_id === S.stu[i])!.note ?? "";
const roster = () => `#/weiz/class/${S.term}/roster`;
const to = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const path = (p: Page) => p.evaluate(() => location.hash.split("?")[0]);

/** 이 동작의 답을 놓아줄 때까지 붙든다(서버는 바로 처리) */
async function hold(p: Page, action: string) {
  let free!: () => void, got!: () => void;
  const gate = new Promise<void>((ok) => { free = ok; }), done = new Promise<void>((ok) => { got = ok; });
  await p.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    const res = await r.fetch(); got(); await gate; await r.fulfill({ response: res });
  });
  return { done, free };
}

/** 누른 뒤 기다리지 않고 학생 · 반편성으로 옮겨 메모를 쓰고, 쓰는 중에 답이 온다 → 그대로 있어야 함 */
async function leaveAndType(p: Page, i: number, h: Awaited<ReturnType<typeof hold>>, said: RegExp, name: string, then = "") {
  await h.done;
  await to(p, roster());
  const move = p.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "옮기기" }), box = memo(p, i);
  await expect(move.or(box).first()).toBeVisible();
  if (await move.isVisible()) await move.click();
  await expect(box).toBeVisible();
  await box.click(); await p.keyboard.type("앞에 쓴 글 ");
  await shot(p, `${name}_a_답이_오기_전`);
  // 답 뒤에 목록을 다시 받는 일(then)은 그 답까지 기다린다 — 전에는 그 목록을 받은 뒤에 끌려갔다(느린 PC 에서 0.7초만 보면 놓침)
  const more = then ? p.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes(`"action":"${then}"`), { timeout: 60_000 }) : null;
  h.free();
  await more;
  await expect(p.locator("#toasts")).toContainText(said);
  await p.waitForTimeout(700); // 답 뒤에 이어지는 다시 받기 · 옮김까지
  await p.keyboard.type("뒤에 이어 쓴 글");
  await shot(p, `${name}_b_답이_온_뒤`);
  expect(await path(p), "있던 화면에 그대로").toBe(roster());
  await expect(box, "이어 친 글이 칸에 남음").toHaveValue("앞에 쓴 글 뒤에 이어 쓴 글");
  await box.press("Tab");
  await expect.poll(() => noteOf(p, i), "이 과정에 저장됨").toBe("앞에 쓴 글 뒤에 이어 쓴 글");
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'scores_mock'`], { stdio: "inherit" });
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, "weiz");
  for (const name of ["가상 첫 과정", "가상 둘째 과정"]) await c("classSetup", { kind: "course", name });
  const cs = (await c("classMeta")).courses as J[];
  S.course = cs.find((x) => x.name === "가상 첫 과정")!.id; S.other = cs.find((x) => x.name === "가상 둘째 과정")!.id;
  for (const id of [S.course, S.other]) {
    await c("classSetup", { kind: "term", course_id: id, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2027-02-28" });
    await c("classSetup", { kind: "class", course_id: id, name: "가상머묾반" });
  }
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상수학", category: "수학" });
  const m = await c("classMeta"), of = (k: string, id: number) => (m[k] as J[]).find((x) => x.course_id === id)!.id;
  S.term = of("terms", S.course); S.term2 = of("terms", S.other);
  S.stu = [];
  for (const name of NAMES) S.stu.push((await c("studentSave", { name })).id);
  await Promise.all([S.course, S.other].map((id) => c("rosterAdd", { course_id: id, student_ids: S.stu })));
  await c("slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: of("classes", S.course), subject_id: of("subjects", S.course) }] });
  for (const round of [1, 2]) S[`mock${round}`] = (await c("mockCreate", { school_year: 2026, round, title: `가상 머묾 ${round}차` })).id;
  await rq.dispose();
});

test("109 새 시험 만들기: 답을 기다리지 않고 옮겨 쓰던 메모가 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.mock1}/input`, 60_000);
  await page.getByRole("button", { name: "새 시험 만들기" }).click();
  const h = await hold(page, "mockCreate");
  await page.getByRole("dialog", { name: "새 시험 만들기" }).getByRole("button", { name: "만들기", exact: true }).click();
  await leaveAndType(page, 0, h, /시험을 만들었습니다/, "109_1_새_시험", "mockList");
});

test("109 시험 삭제: 답을 기다리지 않고 옮겨 쓰던 메모가 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.mock2}/settings`, 60_000);
  const h = await hold(page, "mockDelete");
  await page.locator(".mk-danger").getByRole("button", { name: "시험 삭제" }).click();
  await page.getByRole("dialog", { name: "시험 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await leaveAndType(page, 1, h, /시험을 삭제했습니다/, "109_2_시험_삭제", "mockList");
});

test("109 여러 주 수업 한꺼번에 만들기: 답을 기다리지 않고 옮겨 쓰던 메모가 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/summary`, 60_000);
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기", exact: true }).click();
  const d = page.getByRole("dialog", { name: "여러 주 수업 한꺼번에 만들기" });
  await d.getByLabel("주차 이름").fill("1주차");
  await d.getByLabel("토요일 날짜").fill("2026-03-07");
  const h = await hold(page, "sessionsFromSlots");
  await d.getByRole("button", { name: "복사해 만들기" }).click();
  await leaveAndType(page, 2, h, /1주차/, "109_3_주차");
});

test("109 과정 추가: 답을 기다리지 않고 옮겨 쓰던 메모가 그대로 · 이 과정에 저장", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/setup`, 60_000);
  await page.locator(".card").filter({ has: page.getByRole("heading", { name: "과정", exact: true }) }).getByRole("button", { name: "추가" }).click();
  const d = page.getByRole("dialog", { name: "과정 추가" });
  await d.getByLabel("이름", { exact: true }).fill("가상 새 과정");
  const h = await hold(page, "classSetup");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await leaveAndType(page, 3, h, /저장했습니다/, "109_4_과정");
});
