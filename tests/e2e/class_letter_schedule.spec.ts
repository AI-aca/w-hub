// 실전특강 걷기 12-22(총괄 결정 msg_dea4d287c1b3):
//   (2) 학부모 안내장 '일정'은 날짜마다 표 한 줄(날짜 · 주차 · 수업 · 모의고사 · 비고) — 반별은 그 반의 시간 차례로 '10:00 대수 · 13:00 물리', 통합은 과목을 한 번씩 '대수, 물리'(전에는 시간대마다 시각 없이 두 줄).
//       비고 = 휴강 · 달력의 특별 일정 제목(메모는 안 나감). '시간표'는 보통 주 · 모의고사 보는 주 표 — 중간에 바뀐 과목은 바뀐 차례로 · 회차가 없으면 요일별 시간표.
//   (3) 모의고사 메뉴의 시험 날(시간표 날짜별 수업의 모의고사 칸과 같은 자료)도 모의고사 칸에 'n회'로(수업 없는 날도 한 줄).
//   (4) 수업 현황 요약 머리에 저장 표시('쓰면 바로 저장' → 작년과 달라지는 점을 저장하면 '저장됨').
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다. 1707 사진.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { auditPrint } from "./print_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
const shot = async (page: Page, name: string, full = false) => { if (shots) { await expect(page.getByRole("progressbar")).toHaveCount(0, LOAD); await page.waitForTimeout(500); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); } };
async function owner(page: Page, path: string) {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 과정 · 학기 · 대수 · 물리 · 반 둘 · 토요일 두 시간대 · 2주 회차 · 휴강 · 모의고사 두 회(수업 날 · 수업 없는 날)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 안내일정과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const name of ["가상일정A반", "가상일정B반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, cls = (n: string) => m.classes.find((x: J) => x.name === n).id;
  const [A, B, alg, phy] = [cls("가상일정A반"), cls("가상일정B반"), sub("대수"), sub("물리")];
  S.A = A; S.B = B; S.alg = alg; S.phy = phy;
  // 13:00 시간대를 먼저 넣어도 줄 안 차례는 시각 차례
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "13:00", end_t: "15:00", cells: [{ class_id: A, subject_id: phy }, { class_id: B, subject_id: alg }] });
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: A, subject_id: alg }, { class_id: B, subject_id: phy }] });
  for (const [wl, d] of [["1주차", "2026-11-07"], ["2주차", "2026-11-14"]]) await call(request, "sessionsFromSlots", { term_id: S.term, week_label: wl, dates: { 6: d } });
  await call(request, "sessionSave", { term_id: S.term, kind: "holiday", on_date: "2026-11-21", start_t: "", end_t: "", week_label: "", note: "가상 휴원", cells: [] });
  for (const [round, d] of [[1, "2026-11-14"], [2, "2026-11-18"]] as [number, string][]) {
    const mid = (await call(request, "mockCreate", { school_year: 2096, round, title: `가상 일정 모의 ${round}` })).id;
    await call(request, "termMockSave", { term_id: S.term, assessment_id: mid, on_date: d });
  }
  const st = await call(request, "studentSave", { name: "가상일정학생" });
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
  await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: A });
});

const rows = async (page: Page, table: string) => (await page.getByRole("table", { name: table, exact: true }).locator("tbody tr").all().then((xs) => Promise.all(xs.map((x) => x.locator("td").allInnerTexts())))).map((r) => r.map((c) => c.replace(/\s*\n\s*/g, " / ").trim()).join(" | "));

test("안내장 일정 표: 통합 = 과목 한 번씩 · 모의고사 n회 · 특별 일정, 반별 = 그 반 시간 차례 · 일정 메모는 안 나감", async ({ page, request }) => {
  await call(request, "eventSave", { term_id: S.term, on_date: "2026-11-15", title: "가상 자소서특강", note: "가상 안쪽 메모", important: false, status: "todo", client_key: crypto.randomUUID() });
  await owner(page, "letter");
  const both = ["11/07 (토) | 1주차 | 대수, 물리 | - | -", "11/14 (토) | 2주차 | 대수, 물리 | 1회 | -", "11/15 (일) | - | - | - | 가상 자소서특강", "11/18 (수) | - | - | 2회 | -", "11/21 (토) | - | - | - | 휴강"];
  await expect.poll(() => rows(page, "안내장 일정"), LOAD).toEqual(both);
  await expect(page.locator('article[aria-label="학부모 안내장"]')).not.toContainText("가상 안쪽 메모");
  await shot(page, "letter_sched_01_통합_1707", true);
  const cls = page.locator(".head .cond").getByLabel("반", { exact: true });
  const one = (a: string, b: string) => both.map((x) => x.replace("대수, 물리", `10:00 ${a} · 13:00 ${b}`));
  await cls.selectOption(String(S.B));
  await expect.poll(() => rows(page, "안내장 일정"), LOAD).toEqual(one("물리", "대수"));
  await cls.selectOption(String(S.A));
  await expect.poll(() => rows(page, "안내장 일정"), LOAD).toEqual(one("대수", "물리"));
  await shot(page, "letter_sched_02_A반_1707", true);
});

test("안내장 시간표: 보통 주 · 모의고사 보는 주 두 표 — 한 주만 있는 시간은 그 주차 · 중간에 바뀐 과목은 바뀐 차례로", async ({ page, request }) => {
  await owner(page, "letter");
  const base = ["토 10:00~12:00 | 대수 | 물리", "토 13:00~15:00 | 물리 | 대수"];
  await expect.poll(() => rows(page, "안내장 보통 주 시간표"), LOAD).toEqual(base);
  await expect.poll(() => rows(page, "안내장 모의고사 보는 주 시간표")).toEqual(base);
  // 3주차(보통 주)는 10시 A반 과목이 물리로 바뀌고, 수요일 보강이 한 번 더 있음
  await call(request, "sessionSave", { term_id: S.term, kind: "class", on_date: "2026-11-28", start_t: "10:00", end_t: "12:00", week_label: "3주차", note: "", cells: [{ class_id: S.A, subject_id: S.phy }, { class_id: S.B, subject_id: S.phy }] });
  await call(request, "sessionSave", { term_id: S.term, kind: "class", on_date: "2026-11-25", start_t: "19:00", end_t: "21:00", week_label: "3주차", note: "", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await page.reload();
  await expect.poll(() => rows(page, "안내장 보통 주 시간표"), LOAD).toEqual([
    "수 19:00~21:00 (3주차) | 대수 | -",
    "토 10:00~12:00 | 대수 1주차 / 물리 3주차 | 물리",
    "토 13:00~15:00 (1주차) | 물리 | 대수",
  ]);
  await expect(page.locator('article[aria-label="학부모 안내장"]')).toContainText("2주 · 1주차, 3주차");
  await shot(page, "letter_sched_04_시간표_1707", true);
});

test("인쇄물 점검: 학부모 안내장 [인쇄·PDF](A4 미리보기 — 잘림 · 넘침 · 빈 쪽 · 화면 단추)", async ({ page }) => {
  await owner(page, "letter");
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(String(S.A));
  await expect(page.locator("section").filter({ has: page.getByRole("heading", { name: "일정", exact: true }) }).locator("tbody tr").first()).toBeVisible(LOAD);
  // 인쇄 창이 열리는 바로 그때 종이 밖을 숨기는 표시(body.pr-paper)가 이미 있어야 한다 — 없으면 화면이 종이에 찍힌다
  await page.evaluate(() => { const w = window as unknown as { __pr: boolean[] }; w.__pr = []; window.print = () => { w.__pr.push(document.body.classList.contains("pr-paper")); }; });
  await page.locator(".head").getByRole("button", { name: "인쇄·PDF", exact: true }).click();
  await page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click();
  await expect(page.locator("#paper-print .paper")).toHaveCount(1);
  await auditPrint(page, `${shots ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_실전특강_안내장");
  expect(await page.evaluate(() => (window as unknown as { __pr: boolean[] }).__pr), "인쇄 창이 열릴 때 종이 밖 숨김").toEqual([true]);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
});

test("종이 1쪽: 8주 · 모의고사 두 회 · 휴강 · 특별 일정 두 건이면 통합 · 반 모두 한 쪽 — 두 시간표는 나란히, 이어진 주차는 묶어서", async ({ page, request }) => {
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 8주 학기" });
  const term = (await call(request, "classMeta")).terms.find((x: J) => x.name === "가상 8주 학기").id;
  for (const [a, b, x, y] of [["10:00", "12:00", S.alg, S.phy], ["13:00", "15:00", S.phy, S.alg]]) await call(request, "slotSave", { term_id: term, weekday: 6, start_t: a, end_t: b, cells: [{ class_id: S.A, subject_id: x }, { class_id: S.B, subject_id: y }] });
  for (const [i, d] of ["2026-11-07", "2026-11-14", "2026-11-28", "2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26", "2027-01-02"].entries()) await call(request, "sessionsFromSlots", { term_id: term, week_label: `${i + 1}주차`, dates: { 6: d } });
  await call(request, "sessionSave", { term_id: term, kind: "holiday", on_date: "2026-11-21", start_t: "", end_t: "", week_label: "", note: "", cells: [] });
  for (const [round, d] of [[3, "2026-11-14"], [4, "2026-11-18"]] as [number, string][]) await call(request, "termMockSave", { term_id: term, assessment_id: (await call(request, "mockCreate", { school_year: 2096, round, title: `가상 일정 모의 ${round}` })).id, on_date: d });
  for (const [d, t] of [["2026-11-15", "가상 자소서특강"], ["2026-12-19", "가상 학부모 설명회"]]) await call(request, "eventSave", { term_id: term, on_date: d, title: t, note: "", important: false, status: "todo", client_key: crypto.randomUUID() });
  await owner(page, "letter");
  await page.goto(`/#/weiz/class/${term}/letter`);
  await expect(page.locator('article[aria-label="학부모 안내장"]')).toContainText("7주 · 1주차, 3주차~8주차", LOAD);
  const top = async (n: string) => (await page.getByRole("table", { name: n, exact: true }).boundingBox())!.y;
  expect(await top("안내장 보통 주 시간표")).toBe(await top("안내장 모의고사 보는 주 시간표"));
  await page.evaluate(() => { window.print = () => {}; });
  for (const [name, cls] of [["통합", ""], ["반", String(S.A)]]) {
    if (cls) await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(cls);
    await page.locator(".head").getByRole("button", { name: "인쇄·PDF", exact: true }).click();
    await page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click();
    await expect(page.locator("#paper-print .paper")).toHaveCount(1);
    const r = await auditPrint(page, `${shots ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, `A_실전특강_안내장_8주_${name}`);
    expect(r.pages).toBe(1);
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
    await expect(page.locator("#paper-print")).toHaveCount(0);
  }
});

test("수업 현황 요약 머리 저장 표시: '쓰면 바로 저장' → 작년과 달라지는 점 저장 뒤 '저장됨'", async ({ page }) => {
  await owner(page, "overview");
  const box = page.getByTestId("text-plan_diff").getByLabel("작년과 달라지는 점", { exact: true });
  await expect(box).toBeVisible(LOAD);
  await expect(page.locator(".hsave .savest")).toHaveText("쓰는 대로 저장됩니다");
  await box.fill("가상: 모의고사를 수요일에도");
  await box.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect.poll(async () => (await call(page.request, "syllabusList", { term_id: S.term })).texts.plan_diff.body, LOAD).toBe("가상: 모의고사를 수요일에도");
  await shot(page, "letter_sched_03_수업현황_저장됨_1707");
});
