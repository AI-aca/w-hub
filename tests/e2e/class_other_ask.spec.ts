// 맡지 않은 반의 기록(원장님 결정 12-28, 항목 211): 막지 않고 넣기 전에 한 번 묻는다. 자료는 모두 지어낸 가상 자료.
//   복습 점수 · 계산에서 빼기 · 조치 기록 · 발송 기록 — [취소]면 보내지 않고 앞 값으로, [그래도 넣기]면 저장 · 같은 반에서는 다시 묻지 않음 · 맡은 반을 거치면 다시 묻음
//   맡은 반 · 관리 권한(원장) · 시간표 이름이 없는 계정은 묻지 않는다. 누가 넣었는지는 전처럼 남는다.
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent, secondWindow } from "./save_walk_kit";
import { SHEET_RULES } from "./sheet_rules";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 30_000 }, TEACHER = "other1@test.kr", FREE = "other2@test.kr";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_other_ask");
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const asked = (p: Page) => p.getByRole("dialog", { name: "맡지 않은 반입니다" });
const review = (p: Page, kid: string) => p.getByLabel(`${kid} 복습 1회 점수`);
const goto = async (p: Page, scr: string) => { await p.evaluate((h) => { location.hash = h; }, url(scr).slice(2)); };
const saved = async (rq: APIRequestContext, cls: number) => ((await call(rq, "weekItemGrid", { term_id: S.term, class_id: cls, subject_id: S.sub, item: "review" })).rows as J[])[0].values[0];

test("준비: 반 둘(가반 = 가상강사하나 · 나반 = 가상강사둘) · 학생 · 회차 · 모의고사", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const mem = ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" }));
  for (const [email, name] of [[TEACHER, "가상강사하나"], [FREE, "가상편집자"]]) {
    await token(request, email, name);
    await call(request, "userSave", { email, name, status: "approved", memberships: mem });
  }
  await call(request, "staffSave", { name: "가상강사하나", email: TEACHER });
  await call(request, "staffSave", { name: "가상강사둘" });
  await call(request, "classSetup", { kind: "course", name: "가상 맡은반 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 복습 점수를 넣는 셈 방식(새 과정 기본은 주간 테스트)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 맡은반 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  for (const n of ["가반", "나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call(request, "classMeta");
  const id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  S.term = m.terms[0].id; S.sub = m.subjects[0].id; S.ga = id("classes", "가반"); S.na = id("classes", "나반");
  const cells = [{ class_id: S.ga, subject_id: S.sub, staff_id: id("staff", "가상강사하나") }, { class_id: S.na, subject_id: S.sub, staff_id: id("staff", "가상강사둘") }];
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "1주", cells });
  const kids: J = {};
  for (const [n, c] of [["가상학생하나", S.ga], ["가상학생둘", S.na], ["가상학생셋", S.na]] as const) { // 셋: 5명 이하 반은 반 평균보다 낮은 학생만 관리 대상에 나와, 견줄 학생이 있어야 한다
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: c });
    await call(request, "recordSave", { session_id: t.sessions[0].id, class_id: c, student_id: s.id, field: "test", value: 40 });
    kids[n] = s.id;
  }
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: Object.entries(kids).map(([n, x]) => ({ student_id: x as string, ...(n === "가상학생셋" ? { m: 40, s: 30 } : { m: 10, s: 5 }) })) });
  await seedReport((a, b) => call(request, a, b), S.term);
});

test("복습 점수: 맡은 반은 묻지 않음 → 맡지 않은 반은 물음 · [취소]면 안 넣음 · [그래도 넣기]면 저장하고 같은 반은 다시 안 물음 · 맡은 반을 거치면 다시 물음", async ({ browser, request }) => {
  const p = await secondWindow(browser, TEACHER, url(`week/item/${S.ga}/${S.sub}/review`)), n = countSent(p, "reviewSave");
  await review(p, "가상학생하나").fill("70", long); await review(p, "가상학생하나").press("Tab");
  await expect.poll(() => saved(request, S.ga), long).toBe(70);
  await expect(asked(p)).toHaveCount(0);
  await goto(p, `week/item/${S.na}/${S.sub}/review`);
  const box = review(p, "가상학생둘");
  await box.fill("55", long); await box.press("Tab");
  await expect(asked(p)).toContainText("나반은 선생님이 맡은 반이 아닙니다. 그래도 넣을까요?", long);
  await expect(box, "묻는 동안 쓴 값은 칸에").toHaveValue("55");
  await shot(p, "1_복습_점수");
  await asked(p).getByRole("button", { name: "취소" }).click();
  await expect(box, "취소면 앞 값으로").toHaveValue("");
  expect(n.n, "보내지 않음").toBe(1);
  await box.fill("56"); await box.press("Tab");
  await asked(p).getByRole("button", { name: "그래도 넣기" }).click(long);
  await expect.poll(() => saved(request, S.na), long).toBe(56);
  await expect(box).toHaveValue("56");
  await box.fill("57"); await box.press("Tab");
  await expect.poll(() => saved(request, S.na), long).toBe(57);
  await expect(asked(p), "같은 반은 다시 묻지 않음").toHaveCount(0);
  await goto(p, `week/item/${S.ga}/${S.sub}/review`);
  await review(p, "가상학생하나").fill("71", long); await review(p, "가상학생하나").press("Tab");
  await expect.poll(() => saved(request, S.ga), long).toBe(71);
  await goto(p, `week/item/${S.na}/${S.sub}/review`);
  await box.fill("58", long); await box.press("Tab");
  await expect(asked(p), "반을 바꿨다 오면 다시 물음").toBeVisible(long);
  await asked(p).getByRole("button", { name: "취소" }).click();
  await expect(box).toHaveValue("57");
  await p.context().close();
});

test("조치 기록 · 계산에서 빼기: 맡지 않은 반이면 물음 · [취소]면 쓴 글이 창에 남음 → [그래도 넣기]면 저장", async ({ browser, request }) => {
  const p = await secondWindow(browser, TEACHER, url("care/class/all?f=all")), n = countSent(p, "followupSave");
  await p.locator("table.fu tbody tr").filter({ hasText: "가상학생둘" }).first().getByRole("button", { name: "조치 기록 쓰기" }).click(long);
  const d = p.getByRole("dialog", { name: /^조치 기록/ }), save = d.getByRole("button", { name: "저장", exact: true });
  await d.getByLabel("날짜").fill("2026-04-01"); // 오늘은 시험용 학기 밖이라 목록에 안 나옴
  await d.locator(".fu-body").fill("가상 전화 상담");
  await save.click();
  await expect(asked(p)).toBeVisible(long);
  await shot(p, "2_조치_기록");
  await asked(p).getByRole("button", { name: "취소" }).click();
  await expect(d.locator(".fu-body"), "쓴 글은 창에").toHaveValue("가상 전화 상담");
  expect(n.n).toBe(0);
  await save.click();
  await asked(p).getByRole("button", { name: "그래도 넣기" }).click(long);
  await expect(d).toHaveCount(0, long);
  // 누가 넣었는지는 그대로 남는다. 메일은 쓴 사람 자기 답에만 실리고(자기 기록의 [삭제]에 씀) 다른 분께는 빈 글
  const logs = async (tk: string) => ((await apiCall(request, "focusData", { term_id: S.term, k: null }, tk, "weiz")).follows as J[]).map((x) => [x.body, x.created_by]);
  expect(await logs(await token(request, TEACHER, "가상강사하나")), "누가 넣었는지 그대로 남음").toEqual([["가상 전화 상담", TEACHER]]);
  expect(await logs(S.owner), "남의 메일은 싣지 않음").toEqual([["가상 전화 상담", ""]]);
  await p.reload();
  await goto(p, `dash/${S.na}`);
  await p.getByRole("link", { name: "가상학생둘 성적 자세히" }).click(long);
  const sh = p.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
  await sh.getByRole("button", { name: "1회 계산에서 빼기" }).click(long);
  await sh.getByRole("button", { name: "빼기 저장" }).click();
  await expect(asked(p)).toBeVisible(long);
  await shot(p, "3_회차_빼기");
  await asked(p).getByRole("button", { name: "그래도 넣기" }).click();
  await expect(sh.getByRole("button", { name: "1회 다시 넣기" })).toBeVisible(long);
  await p.context().close();
});

test("발송 기록: 보낸 날 · 메모 · 안내 문구 — [취소]면 앞 값으로 · [그래도 넣기] 뒤에는 묻지 않음", async ({ browser, request }) => {
  const p = await secondWindow(browser, TEACHER, url(`reportsend/${S.na}/1`)), n = countSent(p, "sendSave");
  const memo = p.getByLabel("가상학생둘 메모", { exact: true }), day = p.getByLabel("가상학생둘 보낸 날");
  await memo.fill("가상 메모", long); await memo.press("Tab");
  await expect(asked(p)).toBeVisible(long);
  await expect(memo).toHaveValue("가상 메모");
  await shot(p, "4_발송_기록");
  await asked(p).getByRole("button", { name: "취소" }).click();
  await expect(memo).toHaveValue("");
  expect(n.n).toBe(0);
  await day.fill("2026-04-02"); await day.press("Tab");
  await asked(p).getByRole("button", { name: "그래도 넣기" }).click(long);
  await expect.poll(() => n.n, long).toBe(1);
  await memo.fill("가상 메모 둘"); await memo.press("Tab");
  await expect.poll(async () => ((await call(request, "reportExtra", { term_id: S.term, k: 1 })).sends as J[]).map((s) => [s.sent_on, s.note]), long).toEqual([["2026-04-02", "가상 메모 둘"]]);
  await expect(asked(p)).toHaveCount(0);
  await p.context().close();
});

test("묻지 않는 계정: 시간표 이름이 없는 편집 계정 · 원장", async ({ page, browser, request }) => {
  const type = async (p: Page, v: number) => {
    await review(p, "가상학생둘").fill(String(v), long); await review(p, "가상학생둘").press("Tab");
    await expect.poll(() => saved(request, S.na), long).toBe(v);
    await expect(asked(p)).toHaveCount(0);
  };
  const free = await secondWindow(browser as Browser, FREE, url(`week/item/${S.na}/${S.sub}/review`));
  await type(free, 61);
  await free.context().close();
  await openAs(page, "owner@test.kr", url(`week/item/${S.na}/${S.sub}/review`));
  await type(page, 62);
});

test("시간표: 요일별 시간표 줄 삭제 물음에 없어지는 반 칸 수 · 다른 분 칸 수 · 자기 칸을 비우기 전에 한 번 물음([취소]면 그대로)", async ({ browser, page, request }) => {
  const staff = (await call(request, "classMeta")).staff as J[], me = staff.find((x) => x.name === "가상강사하나")!.id, other = staff.find((x) => x.name === "가상강사둘")!.id;
  const two = [{ class_id: S.ga, subject_id: S.sub, staff_id: me }, { class_id: S.na, subject_id: S.sub, staff_id: other }];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: two });
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "14:00", end_t: "16:00", cells: [] });
  const cells = async () => ((await call(request, "classTerm", { term_id: S.term })).slots as J[]).find((x) => x.start_t === "10:00")!.cells.length;
  const p = await secondWindow(browser, TEACHER, url("summary")), n = countSent(p, "slotCellSave");
  const question = async (q: Page, at: string, title: string) => {
    await q.getByRole("button", { name: new RegExp(`${at}.* 시간 고치기$`) }).click(long);
    await q.getByRole("dialog", { name: /고치기$/ }).getByRole("button", { name: "삭제", exact: true }).click(long);
    return q.getByRole("dialog", { name: title });
  };
  const shut = async (q: Page, d: ReturnType<Page["locator"]>) => { await d.getByRole("button", { name: "취소" }).click(); await q.getByRole("dialog", { name: /고치기$/ }).getByRole("button", { name: "취소" }).click(); await expect(q.getByRole("dialog")).toHaveCount(0); };
  let d = await question(p, "10:00~12:00", "시간대 삭제");
  await expect(d).toContainText("토 10:00~12:00 줄과 반 칸 2개를 삭제할까요? 다른 분 칸 1개(가상강사둘 1개)가 들어 있습니다.", long);
  await shot(p, "5_요일틀_삭제");
  await shut(p, d);
  d = await question(p, "14:00~16:00", "시간대 삭제");
  await expect(d, "빈 줄은 칸 이야기 없음").toContainText("토 14:00~16:00 줄을 삭제할까요?", long);
  await expect(d).not.toContainText("다른 분 칸");
  await shut(p, d);
  // 자기 칸 비우기: 먼저 물음 → [취소]면 보내지 않고 창 그대로 → [비우기]면 비움 → 다시 넣기는 서버가 막음(물음에 적은 그대로)
  const cell = p.getByRole("button", { name: "토 10:00 가반 칸 고치기" }), edit = p.getByRole("dialog", { name: "토 10:00 · 가반" }), sure = p.getByRole("dialog", { name: "내 칸 비우기" });
  await cell.click(); await edit.getByRole("button", { name: "칸 비우기" }).click();
  await expect(sure).toContainText("비우면 다시 넣을 때 관리 선생님께 요청해야 합니다.", long);
  await shot(p, "6_내_칸_비우기");
  await sure.getByRole("button", { name: "취소" }).click();
  await expect(edit).toBeVisible();
  expect([n.n, await cells()], "취소면 보내지 않음").toEqual([0, 2]);
  await edit.getByRole("button", { name: "칸 비우기" }).click();
  await sure.getByRole("button", { name: "비우기", exact: true }).click(long);
  await expect(edit).toHaveCount(0, long);
  expect(await cells()).toBe(1);
  await cell.click(); await edit.getByLabel("선생님").selectOption({ label: "가상강사하나" }); await edit.getByRole("button", { name: "저장" }).click();
  await expect(failShown(p)).toContainText("담당하신 반·과목의 칸만 고칠 수 있습니다.", long);
  await p.context().close();
  // 원장: 이어진 선생님 이름이 없으니 칸 수만 · 비우기도 묻지 않고 바로
  await openAs(page, "owner@test.kr", url("summary"));
  d = await question(page, "10:00~12:00", "시간대 삭제");
  await expect(d).toContainText("줄과 반 칸 1개를 삭제할까요?", long);
  await expect(d).not.toContainText("다른 분 칸");
  await shut(page, d);
  await page.getByRole("button", { name: "토 10:00 나반 칸 고치기" }).click();
  await page.getByRole("dialog", { name: "토 10:00 · 나반" }).getByRole("button", { name: "칸 비우기" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, long);
  expect(await cells()).toBe(0);
});
