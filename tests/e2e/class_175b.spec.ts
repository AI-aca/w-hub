// 항목 175 묶음 B 화면 시험(가짜 자료, 실제 학생 · 선생님 아님): 옛 실전특강 사이트에서 빠졌던 시간표 둘
//   8 날짜별 수업: 모의고사 칸(학기에 이은 모의고사 날의 회차 = 'n회') · 해설 칸(그 뒤 첫 수업 = 'n회 해설') · 수업 없는 날 모의고사 한 줄
//   7 요일별 시간표 아래: 수업 시각(시간대 차례 · 쉬는 시간) · 담당 강사(반 × 과목, 맡은 회차 수) · 보통 주 / 모의고사 보는 주 시간표 · 운영 원칙 글 칸(0044 tt_rules, 관리 권한이 고침)
// 파일마다 DB 를 비우고(resetDb) 스스로 과정 · 학기 · 과목 · 반 · 강사 · 요일별 시간표 · 회차 · 모의고사(점수 없이 날짜만)를 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { linkMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 과정 · 학기 · 과목 둘 · 반 둘 · 선생님 둘 · 토요일 두 시간대 · 3주 회차 · 모의고사 두 회(날짜만)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 시간표과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 시간표" });
  for (const name of ["대수", "기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  for (const name of ["가상강사갑", "가상강사을"]) await call(request, "staffSave", { name, subjects: ["수학"] });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, cls = (n: string) => m.classes.find((x: J) => x.name === n).id, st = (n: string) => m.staff.find((x: J) => x.name === n).id;
  const [A, B, alg, geo, gap, eul] = [cls("가상가반"), cls("가상나반"), sub("대수"), sub("기하"), st("가상강사갑"), st("가상강사을")];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: A, subject_id: alg, staff_id: gap }, { class_id: B, subject_id: geo, staff_id: eul }] });
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "13:00", end_t: "15:00", cells: [{ class_id: A, subject_id: geo, staff_id: eul }, { class_id: B, subject_id: alg, staff_id: gap }] });
  for (const [wl, d] of [["1주차", "2026-11-07"], ["2주차", "2026-11-14"], ["3주차", "2026-11-21"]]) await call(request, "sessionsFromSlots", { term_id: S.term, week_label: wl, dates: { 6: d } });
  // 모의고사(점수 없음): 1회 = 2주차 토요일, 2회 = 수업 없는 날
  for (const [round, d] of [[1, "2026-11-14"], [2, "2026-11-28"]] as [number, string][]) {
    const mid = (await call(request, "mockCreate", { school_year: 2096, round, title: `가상 시간표 모의 ${round}` })).id;
    linkMock(S.term, mid, round, d);
  }
  expect((await call(request, "termMockDays", { term_id: S.term })).days).toMatchObject([{ no: 1, date: "2026-11-14" }, { no: 2, date: "2026-11-28" }]);
});

test("8 날짜별 수업: 모의고사 날 회차 = '1회'(같은 날 마지막 회차) · 그 뒤 첫 수업 = '1회 해설' · 수업 없는 날 모의고사는 표 아래 한 줄", async ({ page }) => {
  await owner(page, "detail");
  const head = page.locator("table.tt thead th");
  await expect(head.filter({ hasText: /^모의고사$/ })).toHaveCount(1, LOAD);
  const rowOf = (date: string, time: string) => page.locator("table.tt tbody tr").filter({ hasText: date }).filter({ hasText: time });
  await expect(rowOf("11-14", "13:00~15:00")).toContainText("모의고사 1회", LOAD);
  await expect(rowOf("11-14", "10:00~12:00")).not.toContainText("1회");
  await expect(rowOf("11-21", "10:00~12:00")).toContainText("1회 해설");
  await expect(rowOf("11-21", "13:00~15:00")).not.toContainText("해설");
  await expect(page.getByTestId("tt-mock-loose")).toContainText("모의고사 2회");
});

test("8-2 해설 날 고치기(원장님 12-24): 다른 수업 날 · 수업 없는 날 · 다음 수업 날로 되돌리기 · 새로 고침 뒤에도 그대로", async ({ page }) => {
  await owner(page, "detail");
  const rowOf = (date: string, time: string) => page.locator("table.tt tbody tr").filter({ hasText: date }).filter({ hasText: time });
  const dlg = page.locator("dialog[open]");
  const edit = page.getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" });
  const set = async (d: string) => { await edit.click(); await dlg.getByLabel("해설 날").fill(d); await dlg.getByRole("button", { name: "저장", exact: true }).click(); await expect(dlg).toHaveCount(0, LOAD); };
  await expect(rowOf("11-21", "10:00~12:00")).toContainText("1회 해설", LOAD);
  // 뒤에 수업이 없는 2회는 표 아래에서 정한다
  await expect(page.getByTestId("tt-review-off")).toContainText("2회 해설 날 없음");
  // 모의고사 날보다 앞이면 저장되지 않고 까닭이 보임
  await edit.click();
  await dlg.getByLabel("해설 날").fill("2026-11-07");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg.getByRole("alert")).toContainText("앞일 수 없습니다", LOAD);
  await dlg.getByRole("button", { name: "취소" }).click();
  await page.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(dlg).toHaveCount(0);
  // 시험 날 당일 수업으로
  await set("2026-11-14");
  await expect(rowOf("11-14", "10:00~12:00")).toContainText("1회 해설", LOAD);
  await expect(rowOf("11-21", "10:00~12:00")).not.toContainText("해설");
  // 수업이 없는 날로(센터에서 따로 하는 해설) → 표 아래 한 줄, 새로 고쳐도 그대로
  await set("2026-11-25");
  await expect(page.getByTestId("tt-review-off")).toContainText("1회 해설 2026-11-25", LOAD);
  await page.reload();
  await expect(page.getByTestId("tt-review-off")).toContainText("1회 해설 2026-11-25", LOAD);
  await expect(page.locator("table.tt tbody")).not.toContainText("1회 해설");
  // 다음 수업 날로 되돌리기
  await edit.click();
  await dlg.getByRole("button", { name: "다음 수업 날로 되돌리기" }).click();
  await expect(rowOf("11-21", "10:00~12:00")).toContainText("1회 해설", LOAD);
});

test("7 요일별 시간표 아래: 수업 시각 · 담당 선생님(맡은 회차 수) · 보통 주 / 모의고사 보는 주 · 운영 원칙 글 칸(저장)", async ({ page }) => {
  await owner(page, "summary");
  const per = page.getByTestId("tt-periods");
  await expect(per).toBeVisible(LOAD);
  for (const t of ["1교시", "10:00~12:00", "쉬는 시간", "12:00~13:00", "2교시", "13:00~15:00", "수업 합계", "240"]) await expect(per).toContainText(t);
  const tea = page.getByTestId("tt-teachers");
  await expect(tea.locator("tr").filter({ hasText: "가상가반" }).filter({ hasText: "가상강사갑" }).locator("td").last()).toHaveText("3번");
  await expect(tea.locator("tr").filter({ hasText: "가상가반" }).filter({ hasText: "가상강사을" }).locator("td").last()).toHaveText("3번");
  const wk = page.getByTestId("tt-weekkinds");
  await expect(wk).toContainText("보통 주 시간표 1주차 · 3주차", LOAD);
  await expect(wk).toContainText("모의고사 보는 주 시간표 2주차");
  await expect(wk.locator("table").first()).toContainText("대수 · 가상강사갑");
  // 운영 원칙(관리 권한 = 글 칸): 쓰고 칸을 떠나면 저장
  const box = page.getByTestId("text-tt_rules").getByLabel("운영 원칙", { exact: true });
  await expect(box).toBeVisible(LOAD);
  await box.fill("가상 운영 원칙: 결원 시 같은 반 다른 선생님이 대신");
  await page.getByTestId("tt-periods").click();
  await expect.poll(async () => (await call(page.request, "syllabusList", { term_id: S.term })).texts.tt_rules.body, LOAD).toBe("가상 운영 원칙: 결원 시 같은 반 다른 선생님이 대신");
  await page.reload();
  await expect(page.getByTestId("text-tt_rules").getByLabel("운영 원칙", { exact: true })).toHaveValue("가상 운영 원칙: 결원 시 같은 반 다른 선생님이 대신", LOAD);
});

test("담당 선생님 표: 선생님을 정하지 않은 수업도 '정하지 않음' 줄로 나오고, 수업이 없는 반 · 과목은 줄이 없음", async ({ page }) => {
  const rq = page.request, m = await call(rq, "classMeta"), cid = (n: string) => m.classes.find((x: J) => x.name === n).id, geo = m.subjects.find((x: J) => x.name === "기하").id;
  await call(rq, "classSetup", { kind: "class", course_id: S.course, name: "가상다반" }); // 수업이 하나도 없는 반
  const free = async (week: string) => { // 그 주의 가상나반 기하에서 선생님을 비움
    const x = (await call(rq, "classTerm", { term_id: S.term })).sessions.find((s: J) => s.week_label === week && s.cells.some((c: J) => c.class_id === cid("가상나반") && c.subject_id === geo));
    await call(rq, "sessionSave", { term_id: S.term, id: x.id, ver: x.ver, on_date: x.on_date, start_t: x.start_t, end_t: x.end_t, week_label: x.week_label, mock: x.mock,
      cells: x.cells.map((c: J) => c.class_id === cid("가상나반") && c.subject_id === geo ? { ...c, staff_id: null } : c) });
  };
  const rows = page.getByTestId("tt-teachers").locator("tbody tr"), na = rows.filter({ hasText: "가상나반" }).filter({ hasText: "기하" });
  const texts = () => na.evaluateAll((xs) => xs.map((x) => [...x.querySelectorAll("td")].map((t) => t.textContent!.trim()).join("|")));
  await free("1주차");
  await owner(page, "summary");
  await expect.poll(texts, LOAD).toEqual(["가상나반|기하|가상강사을|2번", "가상나반|기하|정하지 않음|1번"]);
  await free("2주차"); await free("3주차");
  await page.reload();
  await expect.poll(texts, LOAD).toEqual(["가상나반|기하|정하지 않음|3번"]);
  await expect(rows.filter({ hasText: "가상다반" }), "수업이 없는 반").toHaveCount(0);
  await expect(rows).toHaveCount(4);
  for (const [w, h] of [[1707, 897], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h }); await page.getByTestId("tt-teachers").scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/class_175b/담당선생님_정하지않음_${w}.png` });
  }
});
