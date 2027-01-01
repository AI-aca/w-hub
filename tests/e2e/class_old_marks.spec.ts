// 전에 '미응시' · '빼기'로 둔 복습 칸이 회차 삭제 · 반 칸 비우기를 막을 때(총괄 결정 01-01): 학생 이름과 까닭을 알림 → [닫기]면 그대로 → [표시 비우기]만 비움 → 다시 누르면 됨. 자료는 모두 지어낸 것.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_old_marks");
const both = async (page: Page, no: string) => { for (const w of [1280, 1707]) { await page.setViewportSize({ width: w, height: 897 }); await shot(page, `${no}_${w}`); } };
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const dlg = (page: Page, name?: string) => (name ? page.getByRole("dialog", { name }) : page.locator("dialog[open]").last());
const ASK = "전에 둔 표시가 남아 있습니다";
const marks = async () => { const db = testDb(); try { return (await db`select state, score::float as score from class.review_scores order by no, student_id`).map((x) => `${x.state}:${x.score}`).sort(); } finally { await db.end(); } };
/** 옛 화면이 남긴 표시: 학생 하나는 점수 없이 미응시, 하나는 70점 빼기 */
const seed = async () => {
  const db = testDb();
  try { for (const [i, state, score] of [[0, "미응시", null], [1, "빼기", 70]] as const) await db`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, session_id)
    values (${S.term}, ${S.alg}, ${S.kids[i]}, 1, ${score}, ${state}, ${S.cls}, ${S.ses}) on conflict (term_id, subject_id, student_id, no) do update set score = excluded.score, state = excluded.state`; } finally { await db.end(); }
};
const sessions = async (rq: APIRequestContext) => (await call(rq, "classTerm", { term_id: S.term })).sessions as J[];
const quiet = async (page: Page) => { await expect(page.locator("#toasts .toast.bad:not(.out), .net-band:visible"), "같은 까닭을 알림이나 맨 위 띠로 또 알리지 않음").toHaveCount(0); };

test("준비: 과정 · 학기 · 과목 · 회차 하나 · 학생 둘 · 옛 표시 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 표시 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: day(-20), ends_on: day(20) });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상갑반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.alg = m.subjects[0].id; S.kids = [];
  for (const n of ["가상표시가", "가상표시나"]) {
    const id = (await call(request, "studentSave", { name: n })).id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [id] });
    await call(request, "rosterSave", { course_id: S.course, student_id: id, field: "class_id", value: S.cls });
    S.kids.push(id);
  }
  S.ses = (await call(request, "sessionSave", { term_id: S.term, on_date: day(0), start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.alg, staff_id: null, note: "" }] })).sessions[0].id;
  await seed();
});

test("반 칸 비우기: 이름 · 까닭을 알림 → [닫기]면 표시도 칸도 그대로 → [표시 비우기] 뒤 다시 저장하면 비워짐", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/detail`, 45_000);
  await page.getByRole("button", { name: /18:00 가상갑반 칸 고치기$/ }).click(long);
  const clear = () => dlg(page).getByRole("button", { name: "칸 비우기", exact: true }).click();
  await clear();
  await expect(dlg(page, ASK)).toContainText("전에 미응시 · 빼기로 둔 복습 테스트 칸이 남아 있어 가상갑반 칸을 비울 수 없습니다. 학생 2명(가상표시가 · 가상표시나)의 복습 테스트 2칸 · 빼기 칸에 남은 점수 1개.");
  await quiet(page); await both(page, "1_반칸_비우기_막음");
  await dlg(page, ASK).getByRole("button", { name: "닫기", exact: true }).last().click();
  expect(await marks(), "닫으면 그대로").toEqual(["미응시:null", "빼기:70"]);
  expect((await sessions(request))[0].cells).toHaveLength(1);
  await clear();
  await dlg(page, ASK).getByRole("button", { name: "표시 비우기", exact: true }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText("학생 2명의 표시를 비웠습니다(남은 점수 1개 삭제). 하려던 일을 다시 눌러 주세요.");
  expect(await marks()).toEqual(["응시:null", "응시:null"]);
  expect((await sessions(request))[0].cells, "칸은 다시 눌러야 비움").toHaveLength(1);
  await both(page, "2_표시_비운_뒤");
  await clear();
  await expect.poll(async () => (await sessions(request))[0].cells.length).toBe(0);
  await quiet(page);
});

test("회차 삭제: 알린 뒤 그사이 칸이 달라졌으면 비우지 않고 새 글로 다시 물음 → 비우면 삭제됨 · 새로 고쳐도 없음", async ({ page, request }) => {
  await seed();
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/detail`, 45_000);
  await page.getByRole("button", { name: /날짜·시간 고치기$/ }).first().click(long);
  const del = async () => { await dlg(page, "회차 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await dlg(page, "회차 삭제").getByRole("button", { name: "삭제", exact: true }).click(); };
  await del();
  await expect(dlg(page, ASK)).toContainText("이 회차를 삭제할 수 없습니다. 학생 2명(가상표시가 · 가상표시나)");
  await quiet(page); await both(page, "3_회차_삭제_막음");
  const db = testDb(); await db`update class.review_scores set state = '응시' where student_id = ${S.kids[0]}`; await db.end();
  await dlg(page, ASK).getByRole("button", { name: "표시 비우기", exact: true }).click();
  await expect(dlg(page, ASK)).toContainText("그사이 칸이 달라져 비우지 않았습니다. 학생 1명(가상표시나)의 복습 테스트 1칸 · 빼기 칸에 남은 점수 1개.");
  expect(await marks()).toEqual(["빼기:70", "응시:null"]);
  await quiet(page);
  await dlg(page, ASK).getByRole("button", { name: "표시 비우기", exact: true }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText("학생 1명의 표시를 비웠습니다");
  await del();
  await expect.poll(async () => (await sessions(request)).length).toBe(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "+ 회차 추가" })).toBeVisible(long);
  await expect(page.getByRole("button", { name: /날짜·시간 고치기$/ })).toHaveCount(0);
});
