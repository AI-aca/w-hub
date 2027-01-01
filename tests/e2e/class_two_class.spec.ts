// 수학 반 · 과학 반 따로 두기(0060, 원장님 12-31 "A학생은 수학은 W1인데 과학은 W2와 같이") — 화면.
//   꺼진 과정: 반편성 표 · 반 옮기기 창 · 새 학기 반 나누기 · 리포트 종이가 전과 같다(칸 머리와 낱말까지).
//   켠 과정의 걸음: 설정에서 켜기 → 학생의 과학 반 정하기 → 주간 기록 과학 장이 새 반으로 → 리포트 종이 '수학 ○ · 과학 ○' → 끄기는 막힘 → 새 학기 과학 반 칸 → 바로잡기.
//   자료는 모두 가상. 날짜는 돌리는 날에 맞춘다(수업 = 14일 전 · 7일 전 · 오늘).
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { seedReport } from "./report_seed";
import { seedTermMock } from "./term_mock_seed";
import { moveTo, sciOf, twoClass } from "../../web/src/shared/core/two_class";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 20_000 });
test.beforeAll(resetDb);
const S: J = {}, PR = 930, OWNER = "owner@test.kr", COURSE = "가상 두반과정", W1 = "가상W1", W2 = "가상W2", KIDS = ["가상두반일", "가상두반이", "가상두반삼", "가상두반사"]; // 앞의 셋 = W1, 끝 = W2
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
const open = async (p: Page, path: string) => { await p.setViewportSize({ width: 1707, height: 897 }); await openAs(p, OWNER, `/#/weiz/class/${path}`, 60_000); };
const to = async (p: Page, path: string) => { await p.goto(`/#/weiz/class/${path}`); await expect(p.locator(".loading")).toHaveCount(0, { timeout: 60_000 }); };
const table = (p: Page) => p.getByRole("table", { name: "학생·반편성 표" });
const next = (p: Page) => p.getByRole("table", { name: "새 학기 반 나누기 명단" });
const heads = async (t: ReturnType<typeof table>) => (await t.locator("thead tr").last().locator("th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]/g, ""));
const dlg = (p: Page) => p.getByRole("dialog", { name: "반 옮기기 · 휴회" });
const row = async (rq: APIRequestContext, i: number): Promise<J> => ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.stu[i])!;
/** 주간 기록 한 장(반 · 과목 · 주)에 나오는 학생 이름 — 화면에서 읽는다 */
async function kidsOn(p: Page, cls: number, sub: number, wk: number): Promise<string[]> {
  await to(p, `${S.term}/week/now/${cls}/${sub}/${S.wk[wk]}`);
  await expect(p.locator(".content table tbody tr").first()).toBeVisible();
  const text = await p.locator(".content table tbody").first().innerText();
  return KIDS.filter((n) => text.includes(n));
}
/** 리포트 종이 머리의 반(다시 연 화면은 받아 둔 것을 먼저 보이고 새로 받아 바꾸므로 기다린다) */
async function paperIs(p: Page, cls: number, i: number, want: string): Promise<void> {
  await to(p, `${S.term}/report/${cls}/${S.rep}?o=${S.stu[i]}`);
  await expect(p.locator(".rp-id .pill.t").first()).toHaveText(want);
}
/** 표의 반 칸: 켠 과정은 [수학 반] · [과학 반] 두 칸(한 칸에 둘을 적지 않음), 꺼진 과정은 [반] 한 칸. cells = 그 칸들의 글 */
async function cellsAre(t: Locator, tr: Locator, cells: string[], pre = ""): Promise<void> {
  const labels = (cells.length === 2 ? ["수학반", "과학반"] : ["반"]).map((x) => pre + x);
  await expect(tr).toBeVisible();
  const h = await heads(t), at = h.indexOf(labels[0]);
  expect(h.filter((x) => /^(지금)?(수학|과학)?반$/.test(x) && x.startsWith(pre)), "반 칸 머리").toEqual(labels);
  for (const [j, x] of cells.entries()) await expect(tr.locator("td").nth(at + j)).toHaveText(x);
  await expect(t, "한 칸에 둘을 적지 않음").not.toContainText(/수학 가상W\d · 과학/);
}
const both = (p: Page, tag: string) => prPhoto(p, PR, tag).then(() => prPhoto(p, PR, `${tag}-1280`, 1280));
/** 반을 적는 다른 자리: 안내장 글(want) · 안내장과 리포트의 발송 기록 표 · 학생별 담임 표(cells)에서 i 번 학생의 반 */
async function wordsIs(p: Page, i: number, want: string, cells: string[], tag = ""): Promise<void> {
  await to(p, `${S.term}/letter/letter/0`);
  await p.getByLabel("받는 분").selectOption({ label: KIDS[i] });
  await expect(p.getByTestId("letter-to")).toHaveText(`${KIDS[i]} 학생 학부모님께 — ${want}에 배정되었습니다.`);
  if (tag) await prPhoto(p, PR, `${tag}-letter`);
  for (const [path, name] of [[`letter/sends/0`, "sends"], [`reportsend/${S.w1}/${S.rep}`, "reportsend"]]) {
    await to(p, `${S.term}/${path}`);
    const t = p.locator(".content table.t.wide");
    await cellsAre(t, t.locator("tbody tr").filter({ hasText: KIDS[i] }), cells);
    if (tag) await both(p, `${tag}-${name}`);
  }
  await to(p, `${S.term}/roster/homeroom`);
  const hr = p.getByRole("table", { name: "담임 학생 목록" });
  await cellsAre(hr, hr.locator("tbody tr").filter({ hasText: KIDS[i] }), cells);
  if (tag) await both(p, `${tag}-homeroom`);
}
/** 관리 대상의 '반 하위 5' 줄(반 평균보다 낮은 학생만 나옴)에서 i 번 학생의 반 칸 */
async function careIs(p: Page, i: number, cells: string[], tag = ""): Promise<void> {
  await to(p, `${S.term}/care/class/all?f=all`);
  await cellsAre(p.getByRole("table", { name: "관리 대상" }), p.locator(`tr[data-sid="${S.stu[i]}"][data-kind=low5]`).first(), cells);
  if (tag) await both(p, `${tag}-care`);
}
/** 학부모 안내장을 인쇄해 종이마다의 글을 받는다(cls = 반, who = 받는 분, all = 학생마다 한 장). far = 과학 반이 다른 학생이 있다고 먼저 묻는 창에 있어야 할 글 */
async function sheets(p: Page, cls: number, { who = "", all = false, far = [] as string[], pages = 0, tag = "" } = {}): Promise<string[]> {
  await to(p, `${S.term}/letter/letter/${cls}`);
  await p.getByLabel("받는 분").selectOption(who ? { label: who } : { index: 0 }); // 맨 앞 = 공용(앞에서 고른 분이 남아 있음)
  await p.evaluate(() => { const w = window as unknown as { __pp: string[]; print: () => void }; w.__pp = []; w.print = () => { w.__pp = [...document.querySelectorAll<HTMLElement>("#paper-print section.paper")].map((x) => x.innerText); }; });
  await p.getByRole("button", { name: all ? /^(반 전체|모든 학생) 인쇄/ : /^인쇄$/ }).click();
  const ask = p.getByRole("dialog", { name: "과학 반이 다른 학생" });
  if (far.length) {
    for (const x of far) await expect(ask).toContainText(x);
    if (tag) { await prPhoto(p, PR, tag); await prPhoto(p, PR, `${tag}-1280`, 1280); }
    await ask.getByRole("button", { name: `모두 ${pages}장 인쇄` }).click();
  }
  await p.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click(); // 손글 · 과목 요약을 넣지 않은 자료
  await expect(ask).toHaveCount(0);
  const got = () => p.evaluate(() => (window as unknown as { __pp: string[] }).__pp);
  await expect.poll(async () => (await got()).length).toBeGreaterThan(0);
  const out = await got();
  await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  return out;
}

test("글과 고르기 셈: 다를 때만 두 반을 적고, 옮겨도 그대로인 반은 고르지 못함", () => {
  expect([twoClass("W1"), twoClass("W1", ""), twoClass("W1", "W1"), twoClass("W1", "W2"), twoClass("", "W2")]).toEqual(["W1", "W1", "W1", "수학 W1 · 과학 W2", ""]);
  const cs = [1, 2, 3].map((id) => ({ id, active: true })).concat({ id: 4, active: false }), ids = (w: "both" | "math" | "sci", r: J) => moveTo(cs, w, r as { class_id: number }).map((c) => c.id);
  const same = { class_id: 1, sci_class_id: null }, two = { class_id: 1, sci_class_id: 2 };
  expect([sciOf(same), sciOf(two)]).toEqual([1, 2]);
  expect([ids("both", same), ids("math", same), ids("sci", same)]).toEqual([[2, 3], [2, 3], [2, 3]]);
  expect([ids("both", two), ids("math", two), ids("sci", two)]).toEqual([[1, 2, 3], [2, 3], [1, 3]]);
});

test("준비: 반 둘 · 학생 넷 · 수학과 과학 수업 세 주 · 모의고사 · 리포트 · 다음 학기", async ({ request }) => {
  S.owner = await token(request, OWNER, "원장");
  await call(request, "classSetup", { kind: "course", name: COURSE });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 이번학기", starts_on: plus(-20), ends_on: plus(20) });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 다음학기", starts_on: plus(30), ends_on: plus(90) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category });
  for (const name of [W1, W2]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  Object.assign(S, { term: id(m.terms, "가상 이번학기"), nextTerm: id(m.terms, "가상 다음학기"), w1: id(m.classes, W1), w2: id(m.classes, W2), math: id(m.subjects, "대수"), sci: id(m.subjects, "물리"), stu: [] });
  for (const [i, name] of KIDS.entries()) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    S.stu.push(s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: (await row(request, i)).ver, class_id: i < 3 ? S.w1 : S.w2 });
  }
  for (const [i, d] of [plus(-14), plus(-7), today].entries()) for (const [h, subject_id, cs] of [[10, S.math, [S.w1, S.w2]], [14, S.sci, [S.w1]], [16, S.sci, [S.w2]]] as [number, number, number[]][]) // 과학은 두 반이 다른 시간
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: `${h}:00`, end_t: `${h + 2}:00`, week_label: `${i + 1}주차`, cells: cs.map((class_id) => ({ class_id, subject_id, staff_id: null })) });
  S.wk = ((await call(request, "classTerm", { term_id: S.term })).weeks as J[]).map((w) => w.id);
  await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: 1, date: today, mathMax: 40, sciMax: 30, rows: (S.stu as string[]).map((student_id, j) => ({ student_id, m: [20, 22, 40, 30][j], s: [15, 16, 30, 20][j] })) /* 앞의 둘은 반 평균보다 낮아 관리 대상 '반 하위 5'에 나온다 */, cutoffs: [{ name: "경기", math: 80, sci: 60 }] });
  S.rep = await seedReport((a, b) => call(request, a, b), S.term, { rounds: [1] });
});

test("꺼진 과정: 칸 머리 · 반 옮기기 창 · 새 학기 · 리포트 종이가 전과 같음", async ({ page }) => {
  await open(page, `${S.term}/roster`);
  await expect(table(page).locator("tbody tr")).toHaveCount(4);
  expect(await heads(table(page))).toEqual(["학생", "센터", "학교", "학년", "반", "지난반", "대수", "기하", "조합", "합계", "학생담임", "메모", "상태", "반옮기기·쉬기", "그만둠"]);
  await expect(page.locator("body")).not.toContainText("과학 반");
  await expect(page.getByLabel(`${KIDS[0]} 반`, { exact: true })).toHaveValue(String(S.w1));
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${KIDS[0]}` }).click();
  await expect(dlg(page).getByTestId("move-now")).toContainText("지금 반");
  await expect(dlg(page).getByRole("radiogroup")).toHaveCount(1); // 까닭 하나뿐
  await expect(dlg(page)).not.toContainText(/수학 반|과학 반/);
  await dlg(page).getByRole("button", { name: "닫기" }).first().click();
  await to(page, `${S.term}/roster/next`);
  await expect(next(page).locator("tbody tr")).toHaveCount(4);
  const h = await heads(next(page));
  expect(h).toContain("새학기반");
  await expect(page.locator(".content")).not.toContainText(/수학 반|과학 반/);
  await paperIs(page, S.w1, 0, W1);
  await wordsIs(page, 0, W1, [W1]);
  await careIs(page, 0, [W1]);
  // 켠 뒤와 견줄 안내장 종이 글(공용 한 장 · 학생마다 한 장)
  S.offOne = await sheets(page, S.w1);
  S.offAll = [await sheets(page, S.w1, { all: true }), await sheets(page, S.w2, { all: true })];
  expect([S.offOne.length, S.offAll[0].length, S.offAll[1].length]).toEqual([1, 3, 1]);
  for (const x of [...S.offOne, ...S.offAll[0]]) { expect(x).toContain("10:00 대수 · 14:00 물리"); expect(x).not.toMatch(/16:00 물리|16:00~18:00/); }
});

test("설정에서 켜고 과학 반을 정하면 주간 기록 과학 장과 리포트 종이가 따라옴", async ({ page, request }) => {
  await open(page, `${S.term}/setup`);
  await page.getByRole("button", { name: `${COURSE} 고치기` }).click();
  const d = page.getByRole("dialog", { name: "과정 고치기" }), chk = d.getByLabel("수학 반과 과학 반을 따로 둔다");
  await expect(chk).not.toBeChecked();
  await chk.check();
  await prPhoto(page, PR, "setup"); await prPhoto(page, PR, "setup-1280", 1280);
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  expect((await call(request, "classMeta")).courses[0].split_sci).toBe(true);

  await to(page, `${S.term}/roster`);
  expect((await heads(table(page))).slice(4, 7)).toEqual(["수학반", "과학반", "지난반"]);
  for (const n of KIDS) await expect(page.getByLabel(`${n} 과학 반`, { exact: true })).toHaveValue(""); // 켠 것만으로는 아무도 안 바뀜
  await paperIs(page, S.w1, 0, W1); // 켰지만 과학 반이 빈 학생은 전과 같음
  expect([await kidsOn(page, S.w1, S.sci, 2), await kidsOn(page, S.w2, S.sci, 2)]).toEqual([KIDS.slice(0, 3), KIDS.slice(3)]);

  // 이미 지난 수업이 있는 학생: 표에서 고르면 과학 반이 골라진 채 창이 열린다
  await to(page, `${S.term}/roster`);
  await page.getByLabel(`${KIDS[0]} 과학 반`, { exact: true }).selectOption(String(S.w2));
  const mv = dlg(page);
  await expect(mv.getByRole("radio", { name: "과학 반", exact: true })).toBeChecked();
  await expect(mv.getByLabel("옮길 반")).toHaveValue(String(S.w2));
  await expect(mv.getByTestId("move-now-sci")).toHaveText("수학 반과 같음");
  await mv.getByLabel("옮긴 날").fill(plus(-7));
  await mv.getByRole("radio", { name: "기타", exact: true }).check();
  await prPhoto(page, PR, "move"); await prPhoto(page, PR, "move-1280", 1280);
  await mv.getByRole("button", { name: "옮기기", exact: true }).click();
  await expect(mv).toHaveCount(0);
  await expect(page.getByLabel(`${KIDS[0]} 과학 반`, { exact: true })).toHaveValue(String(S.w2));
  await expect(page.getByLabel(`${KIDS[0]} 수학 반`, { exact: true })).toHaveValue(String(S.w1));
  await prPhoto(page, PR, "roster"); await prPhoto(page, PR, "roster-1280", 1280);

  // 옮긴 날 앞(1주차)은 그대로, 그날부터(2 · 3주차) 과학만 새 반
  expect([await kidsOn(page, S.w1, S.sci, 0), await kidsOn(page, S.w2, S.sci, 0)]).toEqual([KIDS.slice(0, 3), KIDS.slice(3)]);
  for (const w of [1, 2]) {
    expect([await kidsOn(page, S.w1, S.sci, w), await kidsOn(page, S.w2, S.sci, w)], `${w + 1}주차 과학`).toEqual([KIDS.slice(1, 3), [KIDS[0], KIDS[3]]]);
    expect([await kidsOn(page, S.w1, S.math, w), await kidsOn(page, S.w2, S.math, w)], `${w + 1}주차 수학`).toEqual([KIDS.slice(0, 3), KIDS.slice(3)]);
  }
  await paperIs(page, S.w1, 0, `수학 ${W1} · 과학 ${W2}`);
  await prPhoto(page, PR, "report"); await prPhoto(page, PR, "report-1280", 1280);
  await paperIs(page, S.w1, 1, W1);
});

test("반을 적는 다른 자리: 글은 다른 학생만 '수학 ○ · 과학 ○', 표는 [수학 반] · [과학 반] 두 칸(과학 반이 빈 학생은 두 칸이 같은 반)", async ({ page }) => {
  await open(page, `${S.term}/roster`);
  await wordsIs(page, 0, `수학 ${W1} · 과학 ${W2}`, [W1, W2], "two");
  await careIs(page, 0, [W1, W2], "two");
  await wordsIs(page, 1, W1, [W1, W1]);
  await careIs(page, 1, [W1, W1]);
  // [과학 반] 머리로 정렬: 과학이 W1 인 학생이 먼저, W2 인 학생(첫째 · 넷째)이 뒤
  await to(page, `${S.term}/roster/homeroom`);
  const hr = page.getByRole("table", { name: "담임 학생 목록" }), sciAt = (await heads(hr)).indexOf("과학반");
  await hr.getByRole("columnheader", { name: "과학 반" }).click();
  await expect(hr.locator(`tbody tr td:nth-child(${sciAt + 1})`)).toHaveText([W1, W1, W2, W2]);
});

test("학부모 안내장: 과학 반이 다른 학생의 종이는 과학 시간이 그 학생의 과학 반 것, 나머지 종이는 켜기 전과 한 글자도 같음", async ({ page }) => {
  await open(page, `${S.term}/letter/letter/${S.w1}`);
  const two = `수학 ${W1} · 과학 ${W2}`, day = (x: string) => `${x.slice(5).replace("-", "/")}`;
  const mine = (x: string) => {
    expect(x).toContain(`${KIDS[0]} 학생 학부모님께`);
    expect(x.split("10:00 대수 · 16:00 물리").length - 1, "일정 세 날").toBe(3);
    expect(x).not.toContain("14:00");
    expect(x, "시간표 줄").toMatch(/16:00~18:00[^\n]*\s+물리/);
    expect(x).toContain(day(today));
  };
  const all = await sheets(page, S.w1, { all: true }), one = await sheets(page, S.w1, { who: KIDS[0] });
  expect([all.length, one.length]).toEqual([3, 1]);
  const at = all.findIndex((x) => x.includes(`${KIDS[0]} 학생`));
  mine(all[at]); mine(one[0]);
  expect(one[0]).toBe(all[at]);
  expect(all.filter((_, i) => i !== at), "과학 반이 빈 학생").toEqual((S.offAll[0] as string[]).filter((_, i) => i !== at));
  expect(await sheets(page, S.w2, { all: true }), "다른 반").toEqual(S.offAll[1]);
  // 이름 없는 공용 한 장: 먼저 알리고, 공용 뒤에 그 학생 것을 이어서
  await to(page, `${S.term}/letter/letter/${S.w1}`);
  await page.getByLabel("받는 분").selectOption({ index: 0 });
  await page.getByRole("button", { name: "종이로 보기", exact: true }).click(); // 공용을 보면 과학 반이 다른 학생 것도 이어서
  await expect(page.locator("dialog.pv .pv-who")).toContainText("과학 반이 다른 학생 1명 것까지 2장");
  await expect(page.locator("dialog.pv .paper.lt-page")).toHaveCount(2);
  await expect(page.locator("dialog.pv .paper.lt-page").nth(1)).toContainText(`${KIDS[0]} 학생 학부모님께`);
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  const common = await sheets(page, S.w1, { far: ["1명", KIDS[0]], pages: 2, tag: "two-letter-ask" });
  expect(common).toEqual([S.offOne[0], one[0]]);
  // 화면에 보이는 안내장도 같은 표
  await to(page, `${S.term}/letter/letter/${S.w1}`);
  await page.getByLabel("받는 분").selectOption({ label: KIDS[0] });
  const tt = page.getByRole("table", { name: "안내장 일정" });
  await expect(tt.locator("tbody tr").first()).toContainText("10:00 대수 · 16:00 물리");
  await expect(page.getByRole("columnheader", { name: two })).toHaveCount(2); // 정상주 · 모의고사주
  await tt.scrollIntoViewIfNeeded();
  await prPhoto(page, PR, "two-letter-time"); await prPhoto(page, PR, "two-letter-time-1280", 1280);
});

test("담임을 차례로 맡기는 창의 미리 보기 표도 [수학 반] · [과학 반] 두 칸", async ({ page, request }) => {
  for (const name of ["가상두반강사갑", "가상두반강사을"]) await call(request, "staffSave", { name, title: "", phone: "010-0000-0000", memo: "", subjects: ["수학"] });
  for (const [round, date] of [[1, plus(-60)], [2, plus(-40)]] as [number, string][])
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2097, round, date, mathMax: 100, sciMax: 100, link: false, rows: (S.stu as string[]).map((student_id, j) => ({ student_id, m: 90 - 10 * j, s: 50 })) });
  await open(page, `${S.term}/roster/homeroom`);
  await page.getByRole("button", { name: /^담임 차례로 나눠 주기$/ }).click();
  const d = page.locator("dialog[open]").last();
  for (const x of ["갑", "을"]) await d.getByLabel(`가상두반강사${x} 맡기`).check();
  await d.getByRole("button", { name: "미리 보기" }).click();
  const pv = d.getByRole("table", { name: /나눠 주기 미리 보기/ });
  await expect(pv.locator("tbody tr")).toHaveCount(4);
  const kid = (i: number) => pv.locator("tbody tr").filter({ hasText: KIDS[i] });
  await cellsAre(pv, kid(0), [W1, W2]); await cellsAre(pv, kid(1), [W1, W1]); await cellsAre(pv, kid(3), [W2, W2]);
  for (const [name, w] of [["two-preview", 1707], ["two-preview-1280", 1280]] as [string, 1707 | 1280][]) {
    await pv.scrollIntoViewIfNeeded();
    await prPhoto(page, PR, name, w);
  }
});

test("1280 에서도 메모 칸을 밀어서 보고 고칠 수 있음(오른쪽에 붙은 칸에 가리지 않음)", async ({ page, request }) => {
  await open(page, `${S.term}/roster`);
  await page.setViewportSize({ width: 1280, height: 800 });
  const memo = page.getByLabel(`${KIDS[0]} 메모`, { exact: true });
  /** 메모 칸의 왼쪽 · 가운데 · 오른쪽 끝을 눌렀을 때 그 칸이 잡히는가 */
  const clear = () => memo.evaluate((el) => { const b = el.getBoundingClientRect(); return [b.left + 3, (b.left + b.right) / 2, b.right - 3].map((x) => document.elementFromPoint(x, b.top + b.height / 2) === el); });
  const wrap = table(page).locator("xpath=ancestor::*[contains(@class,'gridwrap')][1]");
  console.log("1280 넘침", await wrap.evaluate((el) => el.scrollWidth - el.clientWidth), "밀기 전", await clear());
  await memo.focus(); // 글쇠로 옮겨 가도 가린 채로 남지 않음
  await expect.poll(clear, { message: "글쇠로 옮겨 간 메모 칸" }).toEqual([true, true, true]);
  await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect.poll(clear, { message: "끝까지 민 메모 칸" }).toEqual([true, true, true]);
  await memo.click();
  await memo.fill("가상 메모");
  await memo.press("Tab");
  await expect.poll(async () => (await row(request, 0)).note).toBe("가상 메모");
  await prPhoto(page, PR, "memo-1280", 1280);
});

test("과학 반이 다른 학생이 있으면 켜는 칸을 끄지 못하고 까닭이 창에 남음", async ({ page, request }) => {
  await open(page, `${S.term}/setup`);
  await page.getByRole("button", { name: `${COURSE} 고치기` }).click();
  const d = page.getByRole("dialog", { name: "과정 고치기" });
  await d.getByLabel("수학 반과 과학 반을 따로 둔다").uncheck();
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d.getByTestId("set-split").getByRole("alert")).toContainText("과학 반");
  expect((await call(request, "classMeta")).courses[0].split_sci).toBe(true);
});

test("반 옮기기 창: 둘 다 · 수학 반만 · 바로잡기", async ({ page, request }) => {
  await open(page, `${S.term}/roster`);
  const mv = dlg(page), move = async (i: number, which: string, cls: number) => {
    await page.getByRole("button", { name: `반 옮기기·쉬기: ${KIDS[i]}` }).click();
    await expect(mv.getByRole("radio", { name: "둘 다", exact: true })).toBeChecked(); // 처음 값
    await mv.getByRole("radio", { name: which, exact: true }).check();
    await mv.getByLabel("옮길 반").selectOption(String(cls));
    await mv.getByRole("radio", { name: "승급", exact: true }).check();
    await mv.getByRole("button", { name: "옮기기", exact: true }).click();
    await expect(mv).toHaveCount(0);
  };
  await move(1, "수학 반", S.w2);
  await expect.poll(async () => { const r = await row(request, 1); return [r.class_id, r.sci_class_id]; }).toEqual([S.w2, S.w1]); // 과학은 옛 반에 남음
  await move(2, "둘 다", S.w2);
  await expect.poll(async () => { const r = await row(request, 2); return [r.class_id, r.sci_class_id]; }).toEqual([S.w2, null]);
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${KIDS[0]}` }).click();
  await expect(mv.getByTestId("move-history")).toContainText(`과학 반 수학 반과 같음 → ${W2}`);
  await mv.getByRole("button", { name: "바로잡기", exact: true }).click();
  await page.getByRole("dialog", { name: "반 이동 바로잡기" }).getByRole("button", { name: "바로잡기", exact: true }).click();
  await expect(mv.getByTestId("move-now-sci")).toHaveText("수학 반과 같음");
  await expect.poll(async () => { const r = await row(request, 0); return [r.class_id, r.sci_class_id]; }).toEqual([S.w1, null]);
});

test("새 학기 반 나누기: 과학 반 칸을 골라 저장하면 예정에 남음", async ({ page, request }) => {
  await open(page, `${S.term}/roster/next`);
  await expect(next(page).locator("tbody tr")).toHaveCount(4);
  const h = await heads(next(page));
  expect(h.indexOf("과학반")).toBe(h.indexOf("수학반") + 1);
  const kid = (i: number) => next(page).locator(`tr[data-sid="${S.stu[i]}"]`);
  await cellsAre(next(page), kid(0), [W1, W1], "지금"); await cellsAre(next(page), kid(1), [W2, W1], "지금");
  // 표의 모든 칸이 밀지 않아도 보이고, 반 상자는 1707 에서 표 오른쪽 · 1280 에서 표 위
  for (const [width, height] of [[1707, 897], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => next(page).evaluate((t) => { const b = t.closest<HTMLElement>(".tbox")!; return Math.max(0, b.scrollWidth - b.clientWidth - 1); }), { message: `${width} 에서 표가 옆으로 넘친 px` }).toBe(0);
    const t = (await next(page).boundingBox())!, g = (await page.getByRole("group", { name: "다음 학기 반" }).boundingBox())!;
    expect(width > 1599 ? g.x >= t.x + t.width : g.y + g.height <= t.y, `${width} 의 반 상자 자리`).toBe(true);
    console.log(`[새 학기 반 ${width}] 표 ${Math.round(t.width)} · 상자 ${Math.round(g.width)}x${Math.round(g.height)}`);
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  const math = next(page).getByLabel(`${KIDS[0]} 수학 반`, { exact: true }), sci = next(page).getByLabel(`${KIDS[0]} 과학 반`, { exact: true });
  await expect(sci).toBeDisabled(); // 수학 반을 먼저
  await math.selectOption(String(S.w1));
  await sci.selectOption(String(S.w2));
  await prPhoto(page, PR, "next"); await prPhoto(page, PR, "next-1280", 1280);
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeVisible();
  await page.reload();
  await expect(sci).toHaveValue(String(S.w2));
  const r = ((await call(request, "classBoard", { course_id: S.course, term_id: S.term, view: "next", next_term_id: S.nextTerm })).rows as J[]).find((x) => x.student.id === S.stu[0])!;
  expect([r.next_class, r.next_sci_class]).toEqual([S.w1, S.w2]);
  // [새 학기에 넣기] 창의 표도 지금 · 새 반이 두 칸씩
  await page.getByRole("button", { name: "새 학기에 넣기", exact: true }).click();
  const ap = page.getByRole("dialog", { name: "가상 다음학기 반 적용" }), chg = ap.getByRole("table", { name: "적용하면 바뀌는 것" });
  await expect(chg.locator("tbody tr")).toHaveCount(1);
  expect(await heads(chg)).toEqual(["학생", "하는일", "지금수학반", "지금과학반", "새수학반", "새과학반", "비고"]);
  expect((await chg.locator("tbody td").allInnerTexts()).slice(2, 6)).toEqual([W1, W1, W1, W2]);
  // 빠지는 학생 이름표: 두 반이 다른 학생만 둘 다 적음(전에는 수학 반만 — 과학 반이 다른 것이 안 보였다)
  const chips = (id: string) => ap.getByTestId(id).locator(".chip");
  await expect.poll(async () => (await chips("next-drop").allInnerTexts()).sort()).toEqual([`${KIDS[1]} · 수학 ${W2} · 과학 ${W1}`, `${KIDS[2]} · ${W2}`, `${KIDS[3]} · ${W2}`].sort());
  await both(page, "next-apply");
  // 그만둔 학생 이름표의 '예정한 반'도 같음 → 되돌려 둠
  const st = (value: string) => call(request, "rosterSave", { course_id: S.course, student_id: S.stu[0], field: "status", value, status_on: today });
  await st("left"); await page.reload();
  await page.getByRole("button", { name: "새 학기에 넣기", exact: true }).click();
  await expect(chips("next-quit")).toHaveText([`${KIDS[0]} · 수학 ${W1} · 과학 ${W2}`]);
  await both(page, "next-quit");
  await st("active"); const back = await row(request, 0); expect([back.status, back.class_id, back.sci_class_id]).toEqual(["active", S.w1, null]);
});

test("과학 반을 모두 비우면 끌 수 있고, 끄면 표가 전과 같아짐", async ({ page, request }) => {
  const r = await row(request, 1);
  await call(request, "classMove", { course_id: S.course, student_id: S.stu[1], what: "sci", to_class: null, on_date: today, kind: "기타", note: "", from_ver: r.ver });
  await open(page, `${S.term}/setup`);
  await page.getByRole("button", { name: `${COURSE} 고치기` }).click();
  const d = page.getByRole("dialog", { name: "과정 고치기" });
  await d.getByLabel("수학 반과 과학 반을 따로 둔다").uncheck();
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  await page.getByRole("navigation").getByRole("link", { name: "학생·반편성" }).click(); // 새로 고치지 않고 가도 옛 값이 남지 않음
  await expect(table(page).locator("tbody tr")).toHaveCount(4);
  expect((await heads(table(page))).slice(4, 6)).toEqual(["반", "지난반"]);
  await wordsIs(page, 0, W1, [W1]); // 과학 반이 따로 있었던 학생도 반 하나로
  await careIs(page, 1, [W2]); // 앞 시험에서 수학 반만 옮겨 과학 반이 따로 있던 학생
});
