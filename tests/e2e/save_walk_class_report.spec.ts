// 저장 걷기 — 실전특강 진도 · 평가 · 리포트: 주차(weekSave) · 조치 기록 쓰기·삭제(followupSave · followupDelete) · 리포트 실행 계획·총평(reportPlanSave · reportTextSave)
//   · 리포트 발송 기록(sendSave) · 모의고사 석차 기준(termMockSave).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 묻기·안내) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음 · 지우기에 확인.
//   이미 다른 시험이 보는 것: 진도 칸 두 창·되돌리기(class_4a) · 조치 기록 창 닫기 물음(class) · 기준 묶음(save_walk_class). 자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { expectBad, resetDb } from "./fixtures";
import { failAction, lastToast, lostReply, noFalseSaved, secondWindow, sent, shot, shotNames } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const extra = async (rq: APIRequestContext) => await call(rq, "reportExtra", { term_id: S.term, k: 1 });
const savest = (page: Page) => page.locator(".hsave .savest");
const DATES = ["2026-03-07", "2026-03-14", "2026-03-21"];

test("준비: 가상 과정·학기·반·과목 · 학생 둘 · 학기 모의고사 세 회(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 평가 걷기" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 평가 걷기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상평가반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  S.stu = {};
  for (const n of ["가상걷기일", "가상걷기이"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[n] = s.id;
  }
  for (const [i, d] of DATES.entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: S.stu["가상걷기일"], m: 36, s: 27 }, { student_id: S.stu["가상걷기이"], m: 18, s: 12 }] });
  // 1차 기간 안 회차 하나와 점수(평균보다 낮은 학생 하나 = 관리 대상 '반 하위 5')
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 2주", cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
  const sid = (t.sessions as J[]).find((x) => x.on_date === "2026-03-18")!.id;
  for (const [n, v] of [["가상걷기일", 90], ["가상걷기이", 40]] as const) await call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: S.stu[n], field: "test", value: v });
  await seedReport((a, b) => call(request, a, b), S.term);
});

test("진도 주차: 추가 답이 끊긴 뒤 다시 눌러도 하나 · 삭제는 묻고 서버 오류면 남음 → 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
  const weeks = async () => ((await call(request, "classTerm", { term_id: S.term })).weeks as J[]).map((w) => w.label);
  await openAs(page, "owner@test.kr", url("math"));
  await page.getByRole("button", { name: "+ 주차 추가" }).click();
  const d = dlg(page, "주차 추가");
  await d.getByLabel("주차 이름").fill("가상주차");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "weekSave", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /^저장했습니다/);
    await expect(d.getByLabel("주차 이름"), `${how}: 쓴 이름 남음`).toHaveValue("가상주차");
    await expect(d.getByRole("button", { name: "저장" })).toBeEnabled();
  }
  const lost = await lostReply(page, "weekSave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await expect(d.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await sent(page, "weekSave", () => d.getByRole("button", { name: "저장" }).click());
  await page.waitForTimeout(1000);
  expect((await weeks()).filter((l) => l === "가상주차"), "다시 눌러도 하나").toHaveLength(1);
  await page.reload();
  const edit = page.getByRole("button", { name: "가상주차 이름 바꾸기 · 삭제" });
  await expect(edit, "새로 고쳐도 그대로").toBeVisible({ timeout: 45_000 });
  await edit.click();
  const e = dlg(page, "주차 이름 바꾸기"), ask = dlg(page, "주차 삭제");
  await e.getByRole("button", { name: "삭제" }).click();
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await weeks(), "확인에서 [취소]면 그대로").toContain("가상주차");
  const f = await failAction(page, "weekSave", "500");
  await e.getByRole("button", { name: "삭제" }).click();
  await ask.getByRole("button", { name: "삭제" }).click();
  await expect.poll(() => f.hit.length).toBeGreaterThan(0);
  f.off();
  await noFalseSaved(page, /삭제했습니다/);
  await expect(e.getByRole("button", { name: "삭제" })).toBeEnabled();
  await e.getByRole("button", { name: "삭제" }).click();
  await sent(page, "weekSave", () => ask.getByRole("button", { name: "삭제" }).click());
  await expect(lastToast(page)).toContainText("삭제했습니다");
  await page.reload();
  await expect(page.getByRole("button", { name: "+ 주차 추가" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("button", { name: "가상주차 이름 바꾸기 · 삭제" }), "새로 고쳐도 없음").toHaveCount(0);
});

test("조치 기록: 쓰기 답이 끊긴 뒤 다시 눌러도 하나 · 새로 고쳐도 그대로 → 삭제는 묻고 서버 오류면 남음 · 다른 창이 먼저 지운 줄은 안내하고 화면에서도 빠짐", async ({ page, browser, request }) => {
  const care = `${url("care")}?f=all`;
  const follows = async () => ((await call(request, "focusData", { term_id: S.term, k: null })).follows as J[]).map((f) => f.body);
  await openAs(page, "owner@test.kr", care);
  const low = (p: Page) => p.locator('table.fu tbody tr[data-kind="low5"]');
  await low(page).first().getByRole("button", { name: "조치 기록 쓰기" }).click();
  const d = page.getByRole("dialog", { name: /^조치 기록/ }), save = d.getByRole("button", { name: "저장", exact: true });
  await d.getByLabel("날짜").fill("2026-04-01"); // 이 차수 기간 안(기간 밖 날짜는 이 목록에 안 나옴)
  await d.getByLabel("내용").fill("가상 전화 상담");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "followupSave", how);
    await save.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /기록했습니다/);
    await expect(d.getByLabel("내용"), `${how}: 쓴 글 남음`).toHaveValue("가상 전화 상담");
    await expect(save).toBeEnabled();
  }
  const lost = await lostReply(page, "followupSave");
  await save.click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await sent(page, "followupSave", () => save.click());
  await expect(d).toHaveCount(0);
  expect(await follows(), "다시 눌러도 하나").toEqual(["가상 전화 상담"]);
  await page.reload();
  const line = (p: Page) => low(p).first().locator(".lg-x", { hasText: "가상 전화 상담" });
  await expect(line(page), "새로 고쳐도 그대로").toBeVisible({ timeout: 45_000 });
  const b = await secondWindow(browser, "owner@test.kr", care);
  await expect(line(b)).toBeVisible({ timeout: 30_000 });
  const recs = (p: Page) => p.getByRole("dialog", { name: /^조치 기록 보기/ });
  const del = async (p: Page) => {
    if (!await recs(p).count()) await low(p).first().getByRole("button", { name: /기록 \d+건 보기$/ }).click();
    await expect(recs(p).locator("thead th.act"), "[삭제] 칸 머리는 정렬하지 않음").not.toHaveClass(/sort/);
    await recs(p).getByRole("button", { name: /기록 삭제$/ }).click();
    await dlg(p, "기록 삭제").getByRole("button", { name: "삭제" }).click();
  };
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "followupDelete", how);
    await del(page);
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /삭제했습니다/);
    await expect(recs(page).getByRole("button", { name: /기록 삭제$/ })).toBeEnabled();
  }
  expect(await follows(), "실패하는 동안 그대로").toHaveLength(1);
  await sent(page, "followupDelete", () => del(page));
  await expect(line(page)).toHaveCount(0, { timeout: 15_000 });
  expect(await follows()).toEqual([]);
  // 늦은 창: 이미 지워진 기록을 삭제 → 안내, 화면에서도 빠짐(남아 있으면 눌러도 눌러도 '없는 기록입니다')
  await sent(b, "followupDelete", () => del(b));
  await noFalseSaved(b, /^삭제했습니다/);
  await expect(line(b), "이미 지워진 줄은 화면에서도 빠짐").toHaveCount(0, { timeout: 15_000 });
  await b.context().close();
});

test("조치 기록 날짜가 학기 처음 ~ 오늘 밖: 저장 전에 그 자리에 한 줄로 알림(막지 않음) · 기간 안으로 고치면 사라짐 · 끝날과 다음 날 · 그대로 저장하면 목록에 없고 미조치", async ({ page, request }) => {
  shotNames();
  await openAs(page, "owner@test.kr", `${url("care")}?f=all`);
  const row = page.locator('table.fu tbody tr[data-kind="low5"]').first();
  await row.getByRole("button", { name: "조치 기록 쓰기" }).click();
  const d = page.getByRole("dialog", { name: /^조치 기록/ }), day = d.getByLabel("날짜"), note = d.locator("#fu-out");
  const OUT = "이 기록은 학기 처음(03-01 (일)) ~ 오늘까지의 기록이 아니라 이 목록에는 안 보이고 ‘조치 전’으로 남습니다.";
  await day.fill("2026-04-01");
  await expect(note, "기간 안이면 없음").toHaveCount(0);
  const kst = (add: number) => new Date(Date.now() + 9 * 36e5 + add * 864e5).toISOString().slice(0, 10);
  for (const [v, out] of [[kst(0), false], [kst(1), true], ["2026-03-01", false], ["2026-02-28", true]] as const) {
    await day.fill(v);
    if (out) await expect(note, v).toHaveText(OUT); else await expect(note, v).toHaveCount(0);
  }
  await d.getByLabel("내용").fill("가상 기간 밖 상담");
  await expect(day, "다시 그려도 고른 날짜 그대로").toHaveValue("2026-02-28");
  await shot(page, "care_period_note");
  await sent(page, "followupSave", () => d.getByRole("button", { name: "저장", exact: true }).click());
  await expect(d).toHaveCount(0);
  await expect(row, "알린 대로 미조치").toHaveAttribute("data-st", "pend");
  await expect(row.locator(".lg-line")).toHaveCount(0);
  expect(((await call(request, "focusData", { term_id: S.term, k: null })).follows as J[]), "이 기간 목록에 없음").toEqual([]);
});

const editRep = async (page: Page, n: string): Promise<ReturnType<Page["locator"]>> => {
  await page.locator(".rp-list tbody tr", { hasText: n }).getByRole("button", { name: /총평·계획 쓰기$/ }).click({ timeout: 45_000 });
  return page.locator("dialog.sheet");
};

test("리포트 실행 계획: 한 칸 저장이 끝나는 동안 다음 칸·총평에 쓰던 글이 지워지지 않음 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(`report/${S.cls}/1`));
  const d = await editRep(page, "가상걷기일");
  // 제목 저장의 답을 늦춘다(그사이 다음 칸에 씀)
  let go = () => {};
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes('"action":"reportPlanSave"') || !(r.request().postData() ?? "").includes('"field":"title"')) return r.fallback();
    const x = await r.fetch(); await gate; await r.fulfill({ response: x });
  });
  await d.getByLabel("실행 계획 1 제목").fill("가상 제목");
  await d.getByLabel("실행 계획 1 학원에서 할 일").click();
  await page.keyboard.type("쓰는 중인 글");
  await Promise.all([page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"field":"title"')), go()]);
  await expect(savest(page)).toHaveText("저장됨", { timeout: 15_000 });
  await expect(d.getByLabel("실행 계획 1 학원에서 할 일"), "쓰던 글 남음").toHaveValue("쓰는 중인 글");
  await sent(page, "reportPlanSave", () => d.getByLabel("실행 계획 1 목표").click());
  await page.unrouteAll({ behavior: "wait" });
  await expect.poll(async () => (await extra(request)).plans.map((p: J) => [p.title, p.academy])).toEqual([["가상 제목", "쓰는 중인 글"]]);
  // 새로 고친 뒤 계획 자료가 창보다 늦게 와도 빈칸으로 남지 않음(답을 붙잡아 둠)
  let open = () => {};
  const late = new Promise<void>((ok) => { open = ok; });
  await page.route(API, async (r) => { if ((r.request().postData() ?? "").includes('"action":"reportExtra"')) await late; await r.fallback(); });
  await page.reload();
  const d2 = await editRep(page, "가상걷기일");
  await expect(d2.getByLabel("총평")).toBeVisible();
  open();
  await expect(d2.getByLabel("실행 계획 1 제목"), "새로 고쳐도 그대로").toHaveValue("가상 제목", { timeout: 15_000 });
  await expect(d2.getByLabel("실행 계획 1 학원에서 할 일")).toHaveValue("쓰는 중인 글");
});

test("리포트 실행 계획 · 총평: 서버 오류면 '저장 안 됨' · 다른 칸을 저장해도 쓴 글이 칸에 남음 → 다시 보내면 저장 · 두 창 — 늦은 창은 묻기, [그대로 두기]면 먼저 것", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url(`report/${S.cls}/1`));
  const b = await secondWindow(browser, "owner@test.kr", url(`report/${S.cls}/1`));
  const d = await editRep(page, "가상걷기이"), db = await editRep(b, "가상걷기이");
  const home = "실행 계획 2 가정에서 할 일", goal = "실행 계획 2 목표";
  const f = await failAction(page, ["reportPlanSave", "reportTextSave"], "500");
  await d.getByLabel(home).fill("가상 가정 일");
  await d.getByLabel("총평").fill("가상 총평 글");
  await d.getByLabel(goal).focus();
  await expect.poll(() => new Set(f.hit).size, { timeout: 30_000 }).toBe(2);
  await expectBad(d.getByLabel(home)); // 보내지 못한 칸은 옆 창에서도 빨간 바깥선
  await expectBad(d.getByLabel("총평"));
  f.off();
  await expect(savest(page)).not.toHaveText("저장됨");
  await d.getByLabel(goal).fill("가상 목표");
  await sent(page, "reportPlanSave", () => d.getByLabel("실행 계획 3 제목").focus());
  await page.waitForTimeout(500);
  await expect(d.getByLabel(home), "실패한 칸의 글 남음").toHaveValue("가상 가정 일");
  await expect(d.getByLabel("총평"), "실패한 총평 남음").toHaveValue("가상 총평 글");
  await expect.poll(async () => (await extra(request)).plans.filter((p: J) => p.student_id === S.stu["가상걷기이"]).map((p: J) => [p.home, p.goal]), { timeout: 45_000, message: "저절로 다시 보내 저장됨" }).toEqual([["가상 가정 일", "가상 목표"]]);
  await expect(savest(page)).toHaveText("저장됨", { timeout: 45_000 });
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "저장된 뒤에는 실패 알림이 남지 않음").toHaveCount(0);
  // 늦은 창(빈칸으로 보고 있음)
  await db.getByLabel(home).fill("늦은 창 글");
  await db.getByLabel(goal).focus();
  await expect(b.getByTestId("class-conflict")).toContainText("가상 가정 일", { timeout: 15_000 });
  await b.getByRole("button", { name: "그대로 두기" }).click();
  await expect(db.getByLabel(home), "먼저 것").toHaveValue("가상 가정 일");
  await db.getByLabel("총평").fill("늦은 창 총평");
  await db.getByLabel(goal).focus();
  await expect(b.getByTestId("class-conflict")).toContainText("가상 총평 글", { timeout: 15_000 });
  await b.getByRole("button", { name: "그대로 두기" }).click();
  await expect(db.getByLabel("총평"), "먼저 것").toHaveValue("가상 총평 글");
  await b.context().close();
  await page.reload();
  const d2 = await editRep(page, "가상걷기이");
  await expect(d2.getByLabel("총평"), "새로 고쳐도 그대로").toHaveValue("가상 총평 글");
  await expect(d2.getByLabel(home)).toHaveValue("가상 가정 일", { timeout: 15_000 });
});

test("리포트 발송 기록: 서버 오류면 '저장 안 됨' · 쓴 값 남음 → 저절로 다시 보냄 · 두 창 — 늦은 창은 묻기 · 새로 고쳐도 그대로", async ({ page, browser, request }) => {
  const path = url(`reportsend/${S.cls}/1`);
  await openAs(page, "owner@test.kr", path);
  const b = await secondWindow(browser, "owner@test.kr", path);
  const day = "가상걷기일 보낸 날", memo = "가상걷기일 메모";
  await expect(b.getByLabel(memo)).toBeVisible({ timeout: 30_000 });
  const f = await failAction(page, "sendSave", "500");
  await page.getByLabel(day).fill("2026-04-02");
  await page.getByLabel(memo).fill("가상 메모");
  await page.getByLabel(memo).blur();
  await expect.poll(() => f.hit.length, { timeout: 30_000 }).toBeGreaterThan(1);
  f.off();
  await expect(savest(page)).not.toHaveText("저장됨");
  await expect(page.getByLabel(day)).toHaveValue("2026-04-02");
  await expect(page.getByLabel(memo)).toHaveValue("가상 메모");
  await expect.poll(async () => (await extra(request)).sends.map((s: J) => [s.sent_on, s.note]), { timeout: 45_000 }).toEqual([["2026-04-02", "가상 메모"]]);
  await b.getByLabel(memo).fill("늦은 메모");
  await b.getByLabel(memo).blur();
  await expect(b.getByTestId("class-conflict")).toContainText("가상 메모", { timeout: 15_000 });
  await b.getByRole("button", { name: "그대로 두기" }).click();
  await expect(b.getByLabel(memo)).toHaveValue("가상 메모");
  await b.context().close();
  await page.reload();
  await expect(page.getByLabel(day), "새로 고쳐도 그대로").toHaveValue("2026-04-02", { timeout: 45_000 });
  await expect(page.getByLabel(memo)).toHaveValue("가상 메모");
});

test("리포트 발송 기록: 학부모 연락처는 학생 메뉴의 것(없으면 -) · 안내 문구는 저절로 채워지고 고친 글은 남음 · 둘 다 [복사] · 학생 메뉴를 못 보는 분에게는 연락처 칸이 없음", async ({ page, browser, request }) => {
  const one = (await call(request, "studentGet", { id: S.stu["가상걷기일"] })).student as J;
  await call(request, "studentSave", { ...one, parent_phone: "010-0000-1234" });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const path = url(`reportsend/${S.cls}/1`), clip = () => page.evaluate(() => navigator.clipboard.readText()), row = (p: Page, n: string) => p.locator("table.t tbody tr", { hasText: n });
  await openAs(page, "owner@test.kr", path);
  await expect(page.locator("table.t thead th")).toHaveText(["학생", "학교", "반", "학부모 연락처", "보낸 날", "보낸 사람", "메모", "안내 문구", "글 복사"], { timeout: 30_000 });
  await expect(row(page, "가상걷기일").locator("td").nth(3)).toContainText("010-0000-1234", { timeout: 30_000 });
  await expect(row(page, "가상걷기이").locator("td").nth(3)).toHaveText("-");
  await page.getByRole("button", { name: "가상걷기일 학부모 연락처 번호 복사" }).click();
  await expect.poll(clip).toBe("010-0000-1234");
  const g = page.getByLabel("가상걷기일 안내 문구", { exact: true }), text = "가상 안내 첫 줄\n둘째 줄";
  await expect(g, "학생에 맞춰 저절로 채워짐").toHaveValue(/가상걷기일 학생 학부모님[\s\S]*1차 학습 리포트[\s\S]*가상 2주/);
  const auto = await g.inputValue(), back = page.getByRole("button", { name: "가상걷기일 처음 글로 되돌리기" });
  expect(auto, "자리가 남지 않음").not.toMatch(/[{}]/);
  await expect(back, "자동인 줄에는 되돌리기가 없음").toHaveCount(0);
  await g.fill(text); await sent(page, "sendSave", () => g.blur());
  await page.getByRole("button", { name: "가상걷기일 안내 문구 글 복사" }).click();
  await expect.poll(async () => (await clip()).replace(/\r/g, "")).toBe(text);
  await page.reload();
  await expect(g, "새로 고쳐도 그대로").toHaveValue(text, { timeout: 45_000 });
  await expect(row(page, "가상걷기일")).toContainText("고친 글");
  // 저장이 끝나기 전에 이어 친 글도 남음
  await page.route((u) => u.pathname.endsWith("/api"), async (r) => { if (r.request().postData()?.includes("sendSave")) await page.waitForTimeout(700); await r.fallback(); });
  await g.fill("가상 첫 글"); await g.blur(); await g.fill("가상 이어 친 글"); await sent(page, "sendSave", () => g.blur());
  await expect.poll(async () => ((await call(request, "reportExtra", { term_id: S.term, k: 1 })).sends as J[]).find((s) => s.student_id === S.stu["가상걷기일"])?.guide).toBe("가상 이어 친 글");
  await page.unrouteAll({ behavior: "wait" });
  await expect(g).toHaveValue("가상 이어 친 글");
  // 틀을 바꾸면 자동인 줄만 바뀜
  await call(request, "guideTextSave", { course_id: S.course, term_id: S.term, value: "가상 새 틀 {이름}", from: "" });
  await page.reload();
  await expect(page.getByLabel("가상걷기이 안내 문구", { exact: true })).toHaveValue("가상 새 틀 가상걷기이", { timeout: 45_000 });
  await expect(g, "직접 고친 줄은 그대로").toHaveValue("가상 이어 친 글");
  await call(request, "guideTextSave", { course_id: S.course, term_id: S.term, value: "", from: "가상 새 틀 {이름}" });
  // 빈 글도 직접 고친 글 · 되돌리면 다시 자동
  await sent(page, "sendSave", async () => { await g.fill(""); await g.blur(); });
  await expect(page.getByRole("button", { name: "가상걷기일 안내 문구 글 복사" })).toBeDisabled();
  await page.reload();
  await expect(g, "비운 글이 자동으로 돌아오지 않음").toHaveValue("", { timeout: 45_000 });
  await page.screenshot({ path: "test-results/shots/reportsend_guide_own.png" });
  await back.click(); await sent(page, "sendSave", () => page.getByRole("button", { name: "되돌리기", exact: true }).click());
  await expect(g).toHaveValue(auto); await expect(back).toHaveCount(0);
  await expect(page.getByLabel("가상걷기일 메모"), "메모는 그대로").toHaveValue("가상 메모");
  for (const w of [1707, 1600, 1440, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await page.waitForTimeout(300);
    expect(await page.locator(".snd-rep>.tbox").evaluate((b) => b.querySelector("table")!.getBoundingClientRect().right - b.getBoundingClientRect().right), `${w}: 표가 상자 안(안내 문구 [복사]까지 보임)`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/shots/reportsend_guide_${w}.png` });
  }
  // 학생 영역이 없는 분: 연락처 칸이 없고 부르지도 않음
  await call(request, "userSave", { email: "nophone@test.kr", name: "가상연락처없음", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  const b = await secondWindow(browser, "nophone@test.kr", path);
  await expect(b.locator("table.t thead th")).toHaveText(["학생", "학교", "반", "보낸 날", "보낸 사람", "메모", "안내 문구", "글 복사"], { timeout: 30_000 });
  await expect(b.locator("body")).not.toContainText("010-0000-1234");
  await b.context().close();
});

test("다시 열면 새로 받음(12-27): 다른 메뉴에 있는 동안 다른 분이 고친 발송 메모가 보임 · 학생 리포트 · 평가도 새로 부름", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(`reportsend/${S.cls}/1`));
  const memo = page.getByLabel("가상걷기일 메모"), go = (h: string) => page.evaluate((x) => { location.hash = x; }, h), away = async () => { await go("/weiz/students"); await expect(page.locator(".main h1")).toHaveText(/학생/); await page.waitForTimeout(500); };
  await expect(memo).toHaveValue("가상 메모", { timeout: 30_000 });
  await away();
  const s0 = (await extra(request)).sends.find((s: J) => s.note === "가상 메모");
  await call(request, "sendSave", { term_id: S.term, student_id: S.stu["가상걷기일"], kind: "report", k: 1, field: "note", value: "다른 분 메모", ver: s0.ver, from: "가상 메모" });
  await go(url(`reportsend/${S.cls}/1`).slice(2));
  await expect(memo).toHaveValue("다른 분 메모", { timeout: 30_000 });
  // 앞 요청이 도는 동안 다시 열면 같은 요청으로 합쳐진다(api.ts) — 다 끝난 뒤에 나간다
  let busy = 0; page.on("request", () => { busy++; }); for (const e of ["requestfinished", "requestfailed"] as const) page.on(e as "requestfinished", () => { busy--; });
  for (const [p, act] of [[`report/${S.cls}/1`, "reportData"], [`dash/${S.cls}`, "evalClass"]]) {
    await go(url(p).slice(2)); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(300); await expect.poll(() => busy, { timeout: 30_000 }).toBeLessThanOrEqual(0);
    await away();
    const again = page.waitForRequest((r) => (r.postData() ?? "").includes(`"${act}"`), { timeout: 30_000 });
    await go(url(p).slice(2)); await again;
  }
});

test("칸 머리 정렬: 발송 기록(적는 동안 줄이 옮겨 다니지 않음 · 세 번째 누르면 처음 차례) · 학생 리포트 목록(앞 · 다음 학생도 같은 차례) · 관리 대상", async ({ page, request }) => {
  const A = "가상걷기일", B = "가상걷기이";
  const day = async (n: string, value: string) => { const s = ((await call(request, "reportExtra", { term_id: S.term, k: 1 })).sends as J[]).find((x) => x.student_id === S.stu[n]); await call(request, "sendSave", { term_id: S.term, student_id: S.stu[n], kind: "report", k: 1, field: "sent_on", value, from: s?.sent_on ?? "" }); };
  await day(A, "2026-04-09"); await day(B, "2026-04-05");
  const names = async (p: Page, sel: string) => (await p.locator(`${sel} tbody tr`).allInnerTexts()).map((x) => [A, B].find((n) => x.includes(n))).filter(Boolean);
  await openAs(page, "owner@test.kr", url(`reportsend/${S.cls}/1`));
  const th = (sel: string, h: string) => page.locator(`${sel} thead th`, { hasText: new RegExp(`^${h}`) }), sent1 = th("table.t", "보낸 날");
  await expect(sent1).toBeVisible({ timeout: 30_000 });
  const first = await names(page, "table.t");
  await sent1.click(); await expect(sent1).toContainText("▲"); expect(await names(page, "table.t")).toEqual([B, A]);
  await sent(page, "sendSave", () => page.getByLabel(`${B} 보낸 날`).fill("2026-04-20"));
  await expect(page.getByLabel(`${B} 보낸 날`)).toHaveValue("2026-04-20");
  expect(await names(page, "table.t"), "적어도 줄은 그 자리").toEqual([B, A]);
  await sent1.click(); await expect(sent1).toContainText("▼"); expect(await names(page, "table.t"), "다시 누르면 새 값으로").toEqual([B, A]);
  await sent1.click(); await expect(sent1).toHaveText("보낸 날"); expect(await names(page, "table.t")).toEqual(first);
  // 리포트 목록: 모의 평균은 처음 누르면 높은 것부터 = 일 → 이, 다시 누르면 이 → 일. 보기 창의 다음 학생도 그 차례
  await page.goto(url(`report/${S.cls}/1`));
  const avg = th(".rp-list", "넣은 .*평균");
  await expect(avg).toBeVisible({ timeout: 30_000 });
  await avg.click(); await expect(avg).toContainText("▼"); expect(await names(page, ".rp-list"), "점수는 높은 것부터").toEqual([A, B]);
  await avg.click(); await expect(avg).toContainText("▲"); expect(await names(page, ".rp-list")).toEqual([B, A]);
  // 고른 학생 인쇄 · 반 전체 인쇄도 보이는 차례
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator(".rp-list thead input[type=checkbox]").check();
  for (const b of [/^고른 학생 인쇄/, /^반 전체 인쇄/]) {
    await page.getByRole("button", { name: b }).click();
    const pages = page.locator("#paper-print .rp-page");
    await expect(pages.first()).toContainText(B); await expect(pages.last()).toContainText(A);
    await expect(page.locator("body")).toHaveClass(/pr-paper/); // 종이는 한 프레임 먼저 붙는다 — 인쇄 모양을 입은 뒤(끝을 기다리는 중)에 끝을 알림
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
    await expect(pages).toHaveCount(0);
  }
  await page.locator(".rp-list button.pv-open").first().click();
  const v = page.locator("dialog.pv");
  await expect(v.locator(".namebox").first()).toHaveText(B);
  await v.getByRole("button", { name: "다음 학생 ▶" }).click();
  await expect(v.locator(".namebox").first(), "다음 학생 = 목록의 다음 줄").toHaveText(A);
  await page.goto(`${url("care")}?f=all`);
  const kind = th("table.fu", "종류"), kinds = () => page.locator("table.fu tbody tr td:nth-child(5)").allInnerTexts();
  await expect(kind).toBeVisible({ timeout: 30_000 });
  const was = await kinds(), ko = [...was].sort((a, b) => a.localeCompare(b, "ko"));
  await kind.click(); await expect(kind).toContainText("▲"); expect(await kinds()).toEqual(ko);
  await kind.click(); await kind.click(); await expect(kind).toHaveText("종류"); expect(await kinds(), "처음 차례 = 처리할 것 먼저").toEqual(was);
});

test("모의고사 석차 기준 바꾸기: 묻기 · 서버 오류·끊김이면 그대로 · 두 창 — 다른 창이 바꾼 회차는 덮지 않고 안내 → 바꾸기 · 새로 고쳐도 그대로 · 넣고 빼는 칸 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("rules"));
  const tb = page.getByRole("table", { name: "평가에 드는 모의고사 표" }), sel = tb.locator("tbody tr").last().getByLabel(/3회 석차 기준$/);
  await expect(tb.locator("tbody tr")).toHaveCount(3, { timeout: 30_000 });
  await expect(tb.getByRole("checkbox"), "어느 시험이 드는지는 셈으로 정함(원장님 12-31)").toHaveCount(0);
  const ask = dlg(page, "석차 기준 바꾸기"), to = async (v: string) => { await sel.selectOption(v); await ask.getByRole("button", { name: "바꾸기" }).click(); };
  const three = async () => ((await call(request, "evalRounds", { term_id: S.term })).rounds as J[]).find((x) => x.no === 3)!;
  await expect(sel).toHaveValue("course");
  await sel.selectOption("all");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(sel, "취소하면 그대로").toHaveValue("course");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "termMockSave", how);
    await to("all");
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /석차 기준을 바꿨습니다/);
    await expect(sel, `${how}: 그대로`).toBeEnabled({ timeout: 15_000 });
    await expect(sel, `${how}: 그대로`).toHaveValue("course");
  }
  // 다른 창이 먼저 바꿈 → 이 창의 저장은 거절 · 표를 새로 받음
  const r = await three();
  await call(request, "termMockSave", { term_id: S.term, ver: r.ver, assessment_id: r.assessment_id, rank_basis: "all" });
  await sent(page, "termMockSave", () => to("all"));
  await noFalseSaved(page, /석차 기준을 바꿨습니다/);
  await expect(sel, "다른 창이 바꾼 기준을 받아 옴").toHaveValue("all", { timeout: 15_000 });
  await sent(page, "termMockSave", () => to("course"));
  await expect(sel).toBeEnabled({ timeout: 15_000 });
  await page.reload();
  await expect(tb.locator("tbody tr")).toHaveCount(3, { timeout: 45_000 });
  await expect(sel, "새로 고쳐도 바꾼 기준").toHaveValue("course");
  expect((await three()).rank_basis).toBe("course");
});
