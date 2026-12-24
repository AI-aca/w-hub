// 고르기 칸 저장이 끊겼을 때 알림은 하나, 그 글은 실제 동작과 같다(총괄 12-25).
//   ① 보관했다가 다시 보내는 칸(실전특강 지망 · 담임 · 출결, 내신 학년): '저장하지 못했습니다 … 다시 보냅니다' 알림 하나, 실패 띠 없음 → 연결되면 손대지 않아도 저장됨.
//   ② 다시 보내지 않는 칸(모의고사 응시자 학년): '저장됐는지 알 수 없습니다 … [다시 불러오기]' 띠 하나, 알림 없음 → 연결돼도 보내지 않음. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { expectBad, resetDb } from "./fixtures";
import { countSent, failAction, lostReply, shot, shotNames } from "./save_walk_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ actionTimeout: 15_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const NAME = "가상알림일";
const band = (page: Page) => page.locator("#net .net-band");
/** 화면이 알리는 자리: 오른쪽 아래 알림, 창이 열려 있으면 창 머리 아래 빨간 줄(ui.ts toast) */
const bad = (page: Page) => page.locator("#toasts .toast.bad:not(.out), dialog[open] > .dlg-err:visible");
const savest = (page: Page) => page.locator(".hsave .savest");
const cls = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;

/** 끊긴 채 고르기 칸을 바꾼다 → 알림 하나 · 값 남음 → 연결되면 저절로 저장됨 */
async function resends(page: Page, o: { action: string; sel: Locator; name: string; saved: () => Promise<unknown>; picks: [[string, unknown], [string, unknown]] }) {
  await expect(o.sel).toBeEnabled({ timeout: 15_000 });
  for (const how of ["cut", "500"] as const) {
    const [pick, want] = o.picks[how === "cut" ? 0 : 1];
    const f = await failAction(page, o.action, how);
    await o.sel.focus(); // 내신 표의 고르기 칸은 쓰려는 순간에 보기를 채운다(lazy_opts)
    await o.sel.selectOption(pick);
    await expect.poll(() => f.hit.length, `${o.name} ${how}: 보냄`).toBeGreaterThan(0);
    await page.waitForTimeout(700); // 실패 띠는 0.3초 뒤에 뜬다(net.ts)
    await expect(bad(page), `${o.name} ${how}: 알림 하나`).toHaveCount(1);
    await expect(bad(page)).toContainText("다시 보냅니다");
    await expect(band(page), `${o.name} ${how}: 띠 없음`).toHaveCount(0);
    await expect(o.sel).toHaveValue(pick);
    await expectBad(o.sel);
    if (how === "cut") await shot(page, `${o.name}_끊김`);
    f.off();
    await expect(savest(page), `${o.name} ${how}: 연결되면 저절로 저장`).toHaveText("저장됨", { timeout: 20_000 });
    expect(await o.saved(), `${o.name} ${how}: 서버에 저장됨`).toEqual(want);
    await page.locator("#toasts").evaluate((e) => e.replaceChildren());
  }
}

// 준비: 가상 과정 · 학기 · 반 · 회차 · 학생 · 내신 시험 · 모의고사(API) — 시험마다 따로 돌아도 되게 여기서 모두 만든다
test.beforeAll(async ({ request }) => {
  await resetDb();
  shotNames();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "classSetup", { kind: "course", name: "가상 알림 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 가상 알림 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상알림반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  await call(request, "staffSave", { name: "가상담임" });
  S.st = (await call(request, "studentSave", { name: NAME, center_id: S.cid })).id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [S.st] });
  const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[])[0];
  await call(request, "rosterSave", { course_id: S.course, student_id: S.st, ver: r.ver, class_id: S.cls });
  S.sub = m.subjects[0].id;
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 1주", cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
  await call(request, "recordSave", { session_id: (t.sessions as J[])[0].id, class_id: S.cls, student_id: S.st, field: "test", value: 80 });
  S.week = (await call(request, "weekStatus", { term_id: S.term })).weeks[0].id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '알림중', '중')`);
  const school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "알림중")!.id;
  S.exam = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  await call(request, "naesinRowAdd", { id: S.exam, school_id: school, grade_at: "중2", student_id: S.st, score: "88" });
  S.mock = (await call(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 알림 모의고사" })).id;
  const g = await call(request, "mockGet", { id: S.mock });
  await call(request, "mockConfigSave", { id: S.mock, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: [{ id: null, no: "1", area: "대수", max: 10 }], sci: [{ id: null, no: "1", area: "물리", max: 10 }] }, cutoffs: [] });
  await call(request, "mockTakerAdd", { id: S.mock, student_ids: [S.st] });
});

const roster = async (rq: APIRequestContext) => ((await call(rq, "rosterList", { course_id: S.course })).rows as J[])[0];
const openHope = async (page: Page) => {
  await openAs(page, "owner@test.kr", cls("dash"));
  await page.locator("table.ev tbody tr", { hasText: NAME }).locator('[data-act="detail"]').click();
  return page.locator("dialog.ev-sheet").getByLabel("1지망");
};

test("실전특강 › 평가 › 학생 상세의 1지망", async ({ page }) => {
  const sel = await openHope(page), v = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  await resends(page, { action: "hopeSave", sel, name: "1지망", saved: () => sel.inputValue(), picks: [[v[0], v[0]], [v[1], v[1]]] });
  await page.reload(); // 새로 받아도 그대로 = 서버에 있음(학생 창은 주소로 다시 열린다)
  await expect(sel).toHaveValue(v[1], { timeout: 15_000 });
});

test("실전특강 › 평가 1지망: 서버는 저장했는데 답만 끊김 → 다시 보내도 충돌 창 없이 저장됨", async ({ page }) => {
  const sel = await openHope(page), v = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  const lost = await lostReply(page, "hopeSave"), n = countSent(page, "hopeSave");
  await sel.selectOption(v[2]);
  await expect.poll(() => lost.n).toBe(1);
  await expect(savest(page)).toHaveText("저장됨", { timeout: 20_000 });
  expect(n.n, "다시 보냄").toBe(2);
  await expect(page.getByTestId("class-conflict")).toHaveCount(0);
  await expect(band(page)).toHaveCount(0);
  await expect(sel).toHaveValue(v[2]);
});

test("실전특강 › 평가 1지망: 끊긴 채 [저장 안 됨]을 누르면 아직 못 보냈다고 알림(말없이 넘어가지 않음)", async ({ page }) => {
  const sel = await openHope(page), v = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  const f = await failAction(page, "hopeSave", "cut");
  await sel.selectOption(v[3]);
  await expect(bad(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.locator("#toasts").evaluate((e) => e.replaceChildren());
  await page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  await expect(bad(page)).toContainText("아직 저장하지 못했습니다");
  await page.waitForTimeout(500);
  await expect(band(page)).toHaveCount(0);
  f.off();
  await expect(savest(page)).toHaveText("저장됨", { timeout: 20_000 });
});

test("실전특강 › 학생·반편성의 담임", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", cls("roster"));
  const sel = page.getByLabel(`${NAME} 담임`), id = await sel.locator("option", { hasText: "가상담임" }).getAttribute("value");
  await resends(page, { action: "rosterSave", sel, name: "담임", saved: async () => (await roster(request)).homeroom_staff_id ?? "", picks: [[id!, id], ["", ""]] });
});

test("실전특강 › 주간 기록의 출결", async ({ page }) => {
  await openAs(page, "owner@test.kr", cls(`week/now/${S.cls}/${S.sub}/${S.week}`));
  const sel = page.getByLabel(`${NAME} 출결`, { exact: true });
  await resends(page, { action: "recordSave", sel, name: "출결", saved: () => sel.inputValue(), picks: [["지각", "지각"], ["결석", "결석"]] });
  await page.reload();
  await expect(sel).toHaveValue("결석", { timeout: 15_000 });
});

test("성적 › 내신 입력의 학년", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  const sel = page.getByLabel(new RegExp(`${NAME} 학년$`));
  await resends(page, { action: "naesinCell", sel, name: "내신학년", saved: async () => (await call(request, "naesinExamGet", { id: S.exam })).rows[0].grade_at, picks: [["1", "중1"], ["3", "중3"]] });
});

test("성적 › 모의고사 응시자의 학년: 다시 보내지 않는 칸 — 확인하라는 띠 하나", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/input`);
  const sel = page.getByLabel(new RegExp(`^${NAME}.* 학년$`)), was = await sel.inputValue();
  const pick = (await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).find((x) => x && x !== was)!;
  const f = await failAction(page, "mockTakerSave", "cut"), n = countSent(page, "mockTakerSave");
  await sel.selectOption(pick);
  await expect(band(page)).toHaveCount(1);
  await expect(band(page)).toContainText("저장됐는지 알 수 없습니다");
  await expect(band(page).getByRole("button", { name: "다시 불러오기" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(bad(page), "알림을 겹치지 않음").toHaveCount(0);
  await expect(savest(page).filter({ hasText: "저장됨" }), "거짓 저장됨 없음").toHaveCount(0);
  await shot(page, "모의고사학년_끊김");
  f.off();
  await page.waitForTimeout(6500); // 다시 보내기(5초)가 있었다면 갔을 때
  expect(n.n, "저절로 다시 보내지 않음").toBe(1);
  expect(((await call(request, "mockGet", { id: S.mock })).takers as J[])[0].grade ?? "").toBe(was);
  await band(page).getByRole("button", { name: "다시 불러오기" }).click();
  await expect(sel).toHaveValue(was, { timeout: 15_000 });
});
