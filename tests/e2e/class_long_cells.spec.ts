// 긴 글 칸(실전특강 · 틀102): 한도를 넘겨 붙여 넣어도 뒤가 말없이 잘리지 않는다. 자료는 모두 지어낸 가상 자료.
//   창 안의 칸([저장]을 눌러야 보냄): 쓴 글이 칸에 그대로 · 빨간 칸 · 칸 옆 '저장 안 됨 · 몇 자까지' · [저장]을 눌러도 보내지 않고 알림 → 줄이면 보냄
//   칸을 벗어나면 저장하는 칸: 쓴 글이 칸에 그대로 · 빨간 칸 · 까닭 → 줄이면 저장 · 새로 고쳐도 그대로
//   넣기는 붙여 넣기와 같은 insertText 로 한다(fill 은 글자 한도 속성을 지나쳐 잘림이 보이지 않는다).
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 30_000 }, NAME = "가상긴글일";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_long_cells");
const open = (p: Page, scr: string) => openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/${scr}`);
const go = async (p: Page, scr: string) => { await p.evaluate((h) => { location.hash = h; }, `/weiz/class/${S.term}/${scr}`); };
const dlg = (p: Page, name: string | RegExp) => p.getByRole("dialog", { name });
const why = (at: Page | Locator) => at.getByTestId("kept-why");
const num = (n: number) => n.toLocaleString("en-US");
/** 한도보다 7자 긴 글(끝말이 살아 있는지 봄) */
const over = (max: number) => "가".repeat(max + 5) + "끝말";
async function paste(page: Page, box: Locator, text: string): Promise<void> {
  await box.click(long);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

interface Cell { box: Locator; what: string; max: number }
/** 창 안의 칸들: 하나씩 넘겨 보고, 모두 넘긴 채 [저장] → 보내지 않음 → 줄이면 보냄 */
async function dialogCells(page: Page, at: Page | Locator, cells: Cell[], save: () => Promise<void>, action: string, name: string): Promise<void> {
  const sent = countSent(page, action);
  for (const [i, c] of cells.entries()) {
    await paste(page, c.box, over(c.max));
    await expect(c.box, `${c.what} 쓴 글이 그대로`).toHaveValue(over(c.max));
    await expect(c.box).toHaveAttribute("aria-invalid", "true");
    await expect(why(at), `${c.what} 칸 옆 까닭`).toHaveCount(i + 1);
    await expect(why(at).filter({ hasText: `저장 안 됨 · ${c.what} ${num(c.max)}자까지입니다(지금 ${num(c.max + 7)}자).` }).first()).toBeVisible();
  }
  await save();
  await expect(failShown(page).filter({ hasText: `저장하지 않았습니다. ${cells[0].what} ${num(cells[0].max)}자까지입니다` }).first()).toBeVisible();
  await expect(cells[0].box, "넘긴 첫 칸으로").toBeFocused();
  expect(sent.n, `${name}: 보내지 않음`).toBe(0);
  await shot(page, name);
  for (const c of cells) { await paste(page, c.box, "가".repeat(c.max)); await expect(c.box).not.toHaveAttribute("aria-invalid", "true"); }
  await expect(why(at)).toHaveCount(0);
  await expect(failShown(page).filter({ hasText: "저장하지 않았습니다" }), "줄이면 앞의 빨간 알림도 접힘").toHaveCount(0);
  await save();
  await expect.poll(() => sent.n, { message: `${name}: 줄이면 보냄`, ...long }).toBeGreaterThan(0);
}
/** 칸을 벗어나면 저장하는 칸 하나 */
async function autoCell(page: Page, box: Locator, what: string, max: number, name = ""): Promise<string> {
  await expect(box).toBeVisible(long);
  await paste(page, box, over(max)); await box.press("Tab");
  await expect(why(page).filter({ hasText: `${what} ${num(max)}자까지입니다(지금 ${num(max + 7)}자)` }).first(), `${what} 까닭`).toBeVisible(long);
  await expect(box, `${what} 쓴 글이 그대로`).toHaveValue(over(max));
  await expect(box).toHaveAttribute("aria-invalid", "true");
  if (name) await shot(page, name);
  const fit = "가".repeat(max - 2) + "끝말";
  await paste(page, box, fit); await box.press("Tab");
  await expect(why(page)).toHaveCount(0, long);
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", long);
  await expect(failShown(page).filter({ hasText: `${num(max)}자까지입니다` }), "저장되면 앞의 빨간 알림도 접힘").toHaveCount(0);
  return fit;
}

test("준비: 가상 과정 · 학기 · 반 · 과목 · 학생 둘 · 시간표 · 모의고사 세 회", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 긴글 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 긴글 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상긴글반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = m.subjects[0].id;
  const stu: string[] = [];
  for (const n of [NAME, "가상긴글이"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    stu.push(s.id);
  }
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: stu[0], m: 36, s: 27 }, { student_id: stu[1], m: 18, s: 12 }] });
  const cells = [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells });
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 2주", cells });
  const sid = (t.sessions as J[]).find((x) => x.on_date === "2026-03-18")!.id;
  for (const [i, v] of [90, 40].entries()) await call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: stu[i], field: "test", value: v });
});

test("특이사항 · 요청: 특이사항 2,000자 · 요청 제목 80자와 내용 2,000자 · 답글 1,000자", async ({ page, request }) => {
  await open(page, "incidents");
  await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click(long);
  let d = dlg(page, "특이사항 쓰기");
  await dialogCells(page, d, [{ box: d.locator("textarea"), what: "내용은", max: 2000 }], () => d.getByRole("button", { name: "특이사항 쓰기" }).click(), "incidentSave", "특이사항");
  await expect(d).toHaveCount(0, long);
  await go(page, "requests");
  await page.getByRole("button", { name: "+ 요청 쓰기" }).click(long);
  d = dlg(page, "요청·건의 쓰기");
  await dialogCells(page, d, [{ box: d.locator("label", { hasText: "제목" }).locator("input"), what: "제목은", max: 80 }, { box: d.locator("textarea"), what: "내용은", max: 2000 }],
    () => d.getByRole("button", { name: "요청 쓰기" }).click(), "requestSave", "요청");
  await expect(d).toHaveCount(0, long);
  const q = (await call(request, "notesList", { course_id: S.course })).requests[0];
  expect([q.title.length], "80자 제목은 끝까지 저장").toEqual([80]);
  await page.getByRole("link", { name: q.title }).click(long);
  d = dlg(page, "요청·건의");
  await dialogCells(page, d, [{ box: d.locator("textarea"), what: "답글은", max: 1000 }], () => d.getByRole("button", { name: "저장" }).click(), "requestAnswer", "답글");
});

test("조치 기록 500자 · 닫으면 까닭도 지워짐", async ({ page }) => {
  await open(page, "care?f=all");
  await page.locator('table.fu tbody tr[data-kind="low5"]').first().getByRole("button", { name: "조치 기록 쓰기" }).click(long);
  const d = dlg(page, /^조치 기록/);
  await dialogCells(page, d, [{ box: d.locator(".fu-body"), what: "내용은", max: 500 }], () => d.getByRole("button", { name: "저장", exact: true }).click(), "followupSave", "조치기록");
  await expect(d).toHaveCount(0, long);
});

test("시간표: 칸 메모 200자 · 회차 주차 30자와 메모 300자 · 한꺼번에 만들기 주차 30자 · 일정 제목 60자와 메모 300자", async ({ page }) => {
  await open(page, "summary");
  await page.getByRole("button", { name: "토 10:00 가상긴글반 칸 고치기" }).click(long);
  let d = page.locator("dialog[open]").last();
  await dialogCells(page, d, [{ box: d.locator("label", { hasText: "메모" }).locator("input"), what: "메모는", max: 200 }], () => d.getByRole("button", { name: "저장" }).click(), "slotCellSave", "시간표칸");
  await expect(page.locator("dialog[open]")).toHaveCount(0, long);
  await go(page, "detail");
  await page.getByRole("button", { name: "+ 휴강 추가" }).click(long);
  d = dlg(page, "휴강 추가");
  await d.getByLabel("날짜").fill("2026-04-11");
  await dialogCells(page, d, [{ box: d.getByPlaceholder("예: 3주차"), what: "주차 이름은", max: 30 }, { box: d.locator("label", { hasText: "휴강 사유" }).locator("input"), what: "메모는", max: 300 }],
    () => d.getByRole("button", { name: "저장" }).click(), "sessionSave", "회차");
  await expect(d).toHaveCount(0, long);
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기", exact: true }).click(long);
  d = dlg(page, "여러 주 수업 한꺼번에 만들기");
  await d.locator("input[type=date]").fill("2026-05-09");
  await dialogCells(page, d, [{ box: d.locator("label", { hasText: "주차 이름" }).locator("input"), what: "주차 이름은", max: 30 }], () => d.getByRole("button", { name: "복사해 만들기" }).click(), "sessionsFromSlots", "한꺼번에");
  await expect(d).toHaveCount(0, long);
  await go(page, "calendar/2026-04");
  await page.getByRole("button", { name: "+ 일정 추가", exact: true }).click(long);
  d = dlg(page, "일정 추가");
  await d.getByLabel("일정 날짜", { exact: true }).fill("2026-04-15");
  await dialogCells(page, d, [{ box: d.getByLabel("일정 제목"), what: "일정 제목은", max: 60 }, { box: d.getByLabel("일정 메모"), what: "일정 메모는", max: 300 }],
    () => d.getByRole("button", { name: "저장", exact: true }).click(), "eventSave", "일정");
  await expect(d).toHaveCount(0, long);
});

test("설정: 과목 이름 30자와 그림 글자 4자 · 반 약어 10자와 석차 묶음 20자 · 리포트 기간 이름 30자", async ({ page }) => {
  await open(page, "setup");
  await page.locator("tr").filter({ hasText: "가상대수" }).getByRole("button", { name: /고치기/ }).click(long);
  let d = page.locator("dialog[open]").last();
  await dialogCells(page, d, [{ box: d.locator("label", { hasText: /^이름/ }).locator("input"), what: "이름은", max: 30 }, { box: d.locator("label", { hasText: "과목 앞 그림 글자" }).locator("input"), what: "과목 앞 그림 글자는", max: 4 }],
    () => d.getByRole("button", { name: "저장" }).click(), "setupCell", "과목");
  await expect(page.locator("dialog[open]")).toHaveCount(0, long);
  await page.locator("tr").filter({ hasText: "가상긴글반" }).getByRole("button", { name: /고치기/ }).click(long);
  d = page.locator("dialog[open]").last();
  await d.getByLabel("같이 석차 낼 반", { exact: true }).selectOption({ label: "새로 만들기" });
  await dialogCells(page, d, [{ box: d.locator("label", { hasText: "짧은 이름" }).locator("input"), what: "짧은 이름은", max: 10 }, { box: d.locator("label", { hasText: "새 이름" }).locator("input"), what: "같이 석차 낼 반 이름은", max: 20 }],
    () => d.getByRole("button", { name: "저장" }).click(), "setupCell", "반");
  await expect(page.locator("dialog[open]")).toHaveCount(0, long);
  await go(page, "rules");
  const card = page.locator("[data-card=report-periods]");
  await card.getByRole("button", { name: "고치기", exact: true }).click(long);
  await dialogCells(page, card, [{ box: card.getByLabel("1번째 리포트 이름"), what: "리포트 이름은", max: 30 }], async () => {
    await card.getByRole("button", { name: "고른 대로 저장" }).click();
    const q = page.getByRole("dialog", { name: "리포트에 넣는 모의고사 바꾸기" }); // 걸리는 학생이 있으면 묻는다(넘긴 이름이면 묻기 전에 멈춤)
    if (await q.waitFor({ timeout: 3000 }).then(() => true, () => false)) await q.getByRole("button", { name: "바꾸기" }).click();
  }, "reportPeriodSave", "기간이름");
});

test("반 · 휴회 창: 휴회 메모 · 고칠 휴회 메모 300자 — 한 칸을 넘겨도 다른 저장은 막지 않음", async ({ page }) => {
  await open(page, "roster");
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${NAME}` }).click(long);
  const d = dlg(page, "반 옮기기 · 휴회");
  await d.getByRole("tab", { name: "휴회 · 복귀" }).click();
  await d.getByLabel("휴회 시작 날").fill("2026-03-25");
  await d.getByLabel("휴회 복귀 날").fill("2026-04-08");
  await dialogCells(page, d, [{ box: d.getByLabel("휴회 메모", { exact: true }), what: "메모는", max: 300 }], () => d.getByRole("button", { name: "휴회 넣기" }).click(), "classPauseSet", "휴회메모");
  await expect(d.getByTestId("pause-row")).toHaveCount(1, long);
  await d.getByRole("button", { name: "2026-03-25 휴회 고치기" }).click();
  const box = d.getByLabel("고칠 휴회 메모");
  await paste(page, box, over(300));
  await expect(box).toHaveValue(over(300));
  await expect(why(d)).toContainText("메모는 300자까지입니다");
  await d.getByTestId("pause-edit").getByRole("button", { name: "취소" }).click();
  await expect(why(d), "취소하면 까닭도 없음").toHaveCount(0);
});

test("계산에서 빼기 까닭 100자", async ({ page }) => {
  await open(page, `dash/${S.cls}`);
  await page.getByRole("link", { name: `${NAME} 성적 자세히` }).click(long);
  const sh = page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
  await sh.getByRole("button", { name: "1회 계산에서 빼기" }).click(long);
  await dialogCells(page, sh, [{ box: sh.getByLabel("1회 빼는 까닭"), what: "까닭은", max: 100 }], () => sh.getByRole("button", { name: "빼기 저장" }).click(), "mockSkipSave", "빼는까닭");
});

test("벗어나면 저장하는 칸: 수업 계획서 목표 140자 · 안내 문구 틀 800자 · 안내장 글 3,000자 · 지난 반 20자 · 발송 메모 200자 · 실행 계획 40 · 300 · 120자", async ({ page }) => {
  await open(page, "syllabus");
  const goal = page.getByLabel("목표", { exact: true });
  const g = await autoCell(page, goal, "목표는", 140, "계획서목표");
  await page.reload();
  await expect(goal, "새로 고쳐도 끝까지").toHaveValue(g, long);
  await go(page, "setup");
  await autoCell(page, page.getByTestId("guide-texts").getByLabel("과정 틀", { exact: true }), "안내 문구 틀은", 800, "안내문구틀");
  await autoCell(page, page.getByLabel("운영 개요", { exact: true }), "안내장 글은", 3000);
  await go(page, "roster");
  await autoCell(page, page.getByLabel(`${NAME} 지난 반`, { exact: true }), "지난 반은", 20, "지난반");
  await go(page, `reportsend/${S.cls}/1`);
  await autoCell(page, page.getByLabel(`${NAME} 메모`, { exact: true }), "메모는", 200, "발송메모");
  await go(page, `report/${S.cls}/1`);
  await page.getByRole("button", { name: `${NAME} 총평·계획 쓰기` }).click(long);
  const d = page.locator("dialog.sheet");
  for (const [f, w, max] of [["제목", "제목은", 40], ["학원에서 할 일", "학원에서 할 일은", 300], ["가정에서 할 일", "가정에서 할 일은", 300], ["목표", "목표는", 120]] as const) {
    await autoCell(page, d.getByLabel(`실행 계획 1 ${f}`, { exact: true }), w, max, f === "목표" ? "실행계획" : "");
  }
});
