// 모의고사 걷기(12-25)에서 나온 고침 일곱(총괄 결정 1~7)을 화면에서 확인(PC 1707×897). 자료는 모두 가상.
//   1: 인원 = 점수가 하나라도 있는 학생 수 — 성적 추이의 석차 뒤 인원 · 반 · 센터 평균의 인원 · 성적표 2쪽 '응시 n명 기준'과 아래 안내 줄
//      추이의 석차 뒤 인원은 그 과목(값)이 있는 학생 수, 성적표 평균 칩의 인원과 '10명 미만' 규칙도 점수가 있는 학생만
//   2: 엑셀로 만든 새 시험은 시행일이 없어 학년이 빈칸(시행일이 있으면 그날의 학교 학년 — 서버 시험 tests/server/mock_import_test.ts)
//   3: 일괄 PDF · 이미지에서 점수가 하나도 없는 학생도 빈 성적표로 넣고, 내보내기 전에 그 학생 수와 이름을 보여 줌(옛 사이트와 같음)
//   4: 점수 없는 막대는 0.0 이 아니라 '-'(막대 없음)
//   5: 만점 넘는 값이 거절되어 앞 값으로 돌아오면 빨강도 지움
//   6: 새 시험 만들기 창에서 학년도를 바꾸면 차수와 '복사할 시험'이 그 학년도 것으로
//   8: 앞 차수를 복사해 만든 직후 환산 만점과 영역이 빈 문항 수를 알리고, 설정 화면의 만점은 점수에 드는 문항만으로
//   7: 나눠 넣기의 센터 이름은 파일에 적힌 그대로(띄어쓰기 유지)
// 사진은 SHOTS_DIR 아래 mock_count/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect as expect0, request as rqNew, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { prPhoto } from "./pr_photo";
import { mockYear } from "./naesin_year";

const expect = expect0.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_count`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = any;
const S: J = {}, PR = 1000, ZIP_PR = 1046;
/** 학생 13명: 01~09 센터 1(중1) · 10~13 센터 2(중1 셋, 13 만 중3). 12 · 13 은 점수가 하나도 없음, 11 은 수학만 → 응시 줄 13, 점수가 있는 학생 11 */
const NAMES = Array.from({ length: 13 }, (_, i) => `가상인원${String(i + 1).padStart(2, "0")}`);

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); }
const ITEMS = { math: [["1", 10], ["2", 5]], sci: [["1", 10]] } as const;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock';
       update core.workspaces set name = case when id = 'weiz' then '작업공간 A' else '작업공간 B' end;
       update org.centers set aliases = '{}';
       with o as (select id, row_number() over (partition by workspace_id order by sort, id) as r from org.centers) update org.centers c set name = '센터 ' || o.r from o where o.id = c.id`);
  const rq = await rqNew.newContext();
  const cred = await (await rq.get(`${SIGN}?email=owner%40test.kr&name=owner`)).text();
  S.owner = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const cs = (await call(rq, "me")).centers as J[], cid = (n: string) => cs.find((c) => c.workspace_id === "weiz" && c.name === n)?.id ?? cs.find((c) => c.name === n).id;
  const ids: string[] = [];
  for (const [i, n] of NAMES.entries()) ids.push((await call(rq, "studentSave", { name: n, center_id: cid(i < 9 ? "센터 1" : "센터 2") })).id);
  const make = async (year: number, round: number) => (await call(rq, "mockCreate", { school_year: year, round, title: `가상 ${round}차 모의고사` })).id as number;
  S.e1 = await make(mockYear, 1); S.e2 = await make(mockYear, 2); await make(mockYear + 1, 5);
  S.e3 = await make(mockYear - 1, 1); // 중1 응시 줄 10 · 점수가 있는 학생 9(열째는 점수 없음)
  for (const id of [S.e1, S.e2, S.e3]) {
    const small = id === S.e3, who = small ? ids.slice(0, 10) : ids;
    let g = await call(rq, "mockGet", { id });
    const it = (s: "math" | "sci") => ITEMS[s].map(([no, max]) => ({ id: null, no, area: g.exam.areas[s][0], max }));
    await call(rq, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: g.exam.round, title: g.exam.title, date: null, conv: g.exam.conv, memo: "", areas: g.exam.areas,
      in_mock_total: true, class_session_id: null, items: { math: it("math"), sci: it("sci") }, cutoffs: [] });
    g = await call(rq, "mockTakerAdd", { id, student_ids: who });
    sql(`update assess.attempts set grade_at = case when student_id = '${ids[12]}' then '중3' else '중1' end where assessment_id = ${id}`); // 학년은 자료로 바로 적는다(시행일이 없는 시험)
    const cells = g.takers.flatMap((t: J) => {
      const i = ids.indexOf(t.student_id);
      if (i >= (small ? 9 : 11)) return [];
      return [...g.items.math.map((x: J, n: number) => ({ attempt_id: t.id, item_id: x.id, value: n ? i % 6 : 10 - (i % 8), from: null })),
        ...(i === 10 ? [] : g.items.sci.map((x: J) => ({ attempt_id: t.id, item_id: x.id, value: 3 + (i % 7), from: null })))];
    });
    await call(rq, "mockPaste", { id, cells });
  }
  // 실전특강 반 하나: 10~13(응시 줄 4, 점수가 있는 학생 2)
  await call(rq, "classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "classSetup", { kind: "class", course_id: course, name: "가상 1반" });
  const cls = (await call(rq, "classMeta")).classes.find((c: J) => c.name === "가상 1반").id;
  await call(rq, "rosterAdd", { course_id: course, student_ids: ids.slice(9) });
  for (const x of (await call(rq, "rosterList", { course_id: course })).rows) await call(rq, "rosterSave", { course_id: course, student_id: x.student_id, ver: x.ver, class_id: cls });
  await rq.dispose();
});
async function open(page: Page, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${path}`);
  await expect(page.locator(".loading")).toHaveCount(0);
}
async function viewer(page: Page, name: string): Promise<void> {
  await page.locator(".mk-rp-list").getByRole("button", { name: `${name} 성적표 보기`, exact: true }).click();
  await expect(page.locator("dialog.pv .mrp")).toHaveCount(2);
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
}

test("1: 성적 추이 — 석차 뒤 인원과 반 · 센터 평균의 인원이 점수가 있는 학생 수", async ({ page }) => {
  await open(page, `${S.e2}/trend`);
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[0]} (센터 1)` });
  const row = page.locator(".mtrend table.mk-tr tbody tr").first();
  await expect(row).toContainText("1차");
  await shot(page, "1_추이_학생");
  // 환산 · 총점 · 수학은 11명, 과학은 10명(11 은 수학만 봄). 옆 백분위 = 석차 ÷ 이 인원
  for (const [i, n] of [[2, 11], [5, 11], [8, 11], [11, 10]]) {
    const td = row.locator("td"), t = (await td.nth(i).innerText()).trim();
    expect(t).toMatch(new RegExp(` / ${n}$`));
    await expect(td.nth(i + 1)).toHaveText(`${(Math.round(Number(t.split(" / ")[0]) / n * 1000 + 1e-9) / 10).toFixed(1)}%`);
  }
  await page.getByRole("tab", { name: "반", exact: true }).click();
  await expect(page.locator(".mtrend thead")).toContainText("가상 1반");
  await shot(page, "1_추이_반");
  for (const [i, n] of [[2, 11], [4, 2]]) await expect(row.locator("td").nth(i)).toHaveText(`${n}명`);
  await page.getByRole("tab", { name: "센터", exact: true }).click();
  await expect(page.locator(".mtrend thead")).toContainText("센터 2");
  await shot(page, "1_추이_센터");
  // 전체 13줄 중 11 · 센터 1 = 9 · 센터 2 = 4줄 중 2
  for (const [i, n] of [[2, 11], [4, 9], [6, 2]]) await expect(row.locator("td").nth(i)).toHaveText(`${n}명`);
});

test("1: 성적표 2쪽 — '응시 n명 기준'과 아래 안내 줄이 점수가 있는 학생 수", async ({ page }) => {
  await open(page, `${S.e2}/report`);
  await viewer(page, NAMES[0]);
  const p2 = page.locator("dialog.pv .mrp").nth(1);
  await p2.locator(".who2").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await shot(page, "1_성적표_2쪽");
  await expect(p2.locator(".who2")).toContainText("응시 11명 기준");
  await expect(p2.locator(".note").last()).toContainText("중1 응시자(11명)"); // 중1 응시 줄 12 중 11
});

test("1: 성적표 평균 칩 — 인원은 점수가 있는 학생만, 응시 줄 10 · 점수 9명인 학년은 평균에서 빠짐", async ({ page }) => {
  await open(page, `${S.e2}/report`);
  const chip = (t: string) => page.locator(".avgbar label.chip", { hasText: t });
  await expect(chip("전체 평균")).toContainText("11명");
  await expect(chip("중1 평균")).toContainText("11명"); // 응시 줄 12
  await expect(chip("중1 평균")).toHaveClass(/on/);
  await expect(chip("중3 평균")).toHaveCount(0); // 점수 없는 한 명뿐
  await shot(page, "1_성적표_평균칩");
  await page.goto(`/#/weiz/mock/${S.e3}/report`);
  await expect(chip("중1 평균")).toContainText("9명");
  await expect(chip("중1 평균")).toHaveClass(/off/);
  await expect(chip("전체 평균")).toHaveClass(/on/);
  await shot(page, "1_성적표_10명미만");
  await viewer(page, NAMES[0]);
  await expect(page.locator("dialog.pv .mrp").first()).toContainText("전체 평균");
  await expect(page.locator("dialog.pv .mrp").first()).not.toContainText("중1 평균");
});

test("4: 점수가 없는 막대는 '-' — 하나도 없는 학생은 셋 다, 수학만 본 학생은 과학만", async ({ page }) => {
  await open(page, `${S.e2}/report`);
  await viewer(page, NAMES[11]);
  const pic = page.locator("dialog.pv .mrp").first().locator(".chartbox svg");
  await shot(page, "4_성적표_점수없음");
  await expect(pic.getByText("0.0", { exact: true })).toHaveCount(0);
  await expect(pic.getByText("-", { exact: true })).toHaveCount(3);
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  await viewer(page, NAMES[10]);
  await expect(pic.getByText("-", { exact: true })).toHaveCount(1);
});

test("3: 일괄 PDF · 이미지 — 점수가 하나도 없는 학생도 빈 성적표로 넣고 이름을 미리 보여 줌(옛 사이트와 같음), 모두 없어도 내려받음", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `${S.e2}/report?c=${encodeURIComponent("센터 2")}`);
  await page.getByRole("button", { name: "모두 PDF로 받기" }).click();
  const dlg = page.getByRole("dialog", { name: "모두 PDF로 받기" });
  await expect(dlg).toBeVisible();
  await page.waitForTimeout(400); // 여는 움직임(사진용)
  await shot(page, "3_일괄_PDF");
  await expect(dlg).toContainText("점수가 없어 빈 성적표로 들어가는 학생 2명: 가상인원12, 가상인원13");
  await expect(dlg).toContainText("학생 4명의 성적표 PDF");
  await prPhoto(page, ZIP_PR, "zip-ask"); await prPhoto(page, ZIP_PR, "zip-ask-1280", 1280);
  const down = page.waitForEvent("download", { timeout: 60_000 });
  await dlg.getByRole("button", { name: "만들기" }).click();
  const got = await down;
  expect(got.suggestedFilename()).toMatch(/_4명\.zip$/);
  const names = new Set((readFileSync((await got.path())!).toString("utf8").match(/가상인원\d\d/g)) ?? []); // ZIP 안의 파일 이름
  expect([...names].sort()).toEqual([9, 10, 11, 12].map((i) => NAMES[i]));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 중3 = 점수 없는 13 하나뿐
  await page.goto(`/#/weiz/mock/${S.e2}/report?g=${encodeURIComponent("중3")}`);
  await expect(page.locator(".mk-rp-list tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "모두 이미지로 받기" }).click();
  const one = page.getByRole("dialog", { name: "모두 이미지로 받기" });
  await expect(one).toContainText("점수가 없어 빈 성적표로 들어가는 학생 1명: 가상인원13");
  const img = page.waitForEvent("download", { timeout: 60_000 });
  await one.getByRole("button", { name: "만들기" }).click();
  expect((await img).suggestedFilename()).toMatch(/_1명\.zip$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 그 학생의 성적표에 찍히는 것(옛 reportHtml · reportPage2): 점수는 '-', 상위 %는 '미응시', 2쪽 문항 점수도 '미응시'
  await page.locator(".mk-rp-list tbody tr").getByRole("button", { name: /보기/ }).click();
  const paper = page.locator("dialog.pv .mrp");
  await expect(paper.first().locator("tr.me").first().locator("td").first()).toHaveText("-"); await expect(paper.first()).toContainText("미응시");
  for (const td of await paper.nth(1).locator("tr.me td:not(.pad)").all()) await expect(td).toHaveText("미응시");
  await prPhoto(page, ZIP_PR, "empty-paper"); await prPhoto(page, ZIP_PR, "empty-paper-1280", 1280);
});

test("5: 만점 넘는 값은 저장하지 않고 빨간 칸에 남고, 새로 고치면 저장된 값", async ({ page }) => {
  await open(page, `${S.e2}/input?v=math`);
  const box = page.getByLabel(`${NAMES[0]} 수학 1번`, { exact: true });
  await box.fill("99");
  await expect(page.locator("td.over")).toHaveCount(1); // 쓰는 동안은 빨강
  await box.press("Tab");
  await expect(page.locator("tr.row-note.bad")).toContainText("만점");
  await expect(box).toHaveValue("99");
  await shot(page, "5_만점초과_거절뒤");
  await expect(page.locator("td.over")).toHaveCount(1);
  await page.reload();
  await expect(box).toHaveValue("10"); await expect(page.locator("td.over")).toHaveCount(0);
});

test("6: 새 시험 만들기 — 학년도를 바꾸면 차수와 복사할 시험이 그 학년도 것으로", async ({ page }) => {
  await open(page, `${S.e2}/manage`);
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).first().click();
  const dlg = page.getByRole("dialog", { name: "새 시험 만들기" }), year = dlg.getByLabel("학년도"), round = dlg.getByLabel("차수"), copy = dlg.getByRole("checkbox");
  await expect(year).toHaveValue(String(mockYear));
  await expect(round).toHaveValue("3");
  await expect(dlg).toContainText("2차 시험의 문항 구성");
  await year.fill(String(mockYear + 1));
  await page.waitForTimeout(400); // 여는 움직임(사진용)
  await shot(page, "6_새시험_학년도_바꿈");
  await expect(round).toHaveValue("6");
  await expect(dlg).toContainText("5차 시험의 문항 구성");
  await year.fill(String(mockYear + 3)); // 시험이 없는 학년도
  await expect(round).toHaveValue("1");
  await expect(copy).toHaveCount(0);
  await round.fill("4"); // 손으로 고친 뒤 학년도를 바꿔도 그 학년도 차수로
  await year.fill(String(mockYear));
  await expect(round).toHaveValue("3");
  await expect(copy).toBeChecked();
  await copy.uncheck(); // 끈 것은 학년도를 바꿔도 그대로
  await year.fill(String(mockYear + 1));
  await expect(copy).not.toBeChecked();
  await copy.check();
  await dlg.getByRole("button", { name: "만들기" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByLabel("시험", { exact: true })).toContainText("6차");
});

test("7: 엑셀 나눠 넣기의 센터 이름은 파일에 적힌 그대로, 고르면 그 센터 줄만", async ({ page }) => {
  await open(page, `${S.e2}/manage`);
  const file = xlsxBytes(toolSheets({ year: mockYear + 2, round: 1, title: "가상 모의고사", items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [],
    rows: [{ name: NAMES[0], center: "센터 1", m: [7], s: [5] }, { name: NAMES[1], center: "센터 1", m: [6], s: [4] }, { name: NAMES[9], center: "센터 2", m: [8], s: [3] }], avg: { m: [7], s: [4] } }));
  await page.locator("input[type=file]").setInputFiles({ name: "가상.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(file) });
  const sel = page.locator(".mk-imp").getByLabel("넣을 센터", { exact: true }), subj = page.locator(".mk-imp").getByLabel("넣을 과목", { exact: true });
  await expect(page.locator(".mk-imp")).toContainText("넣을 점수 6개");
  await sel.scrollIntoViewIfNeeded();
  await sel.selectOption({ index: 1 });
  await expect(page.locator(".mk-imp")).toContainText("넣을 점수 4개");
  await shot(page, "7_나눠넣기_센터");
  expect(await sel.locator("option").allTextContents()).toEqual(["전체 센터", "센터 1", "센터 2"]);
  // 한 칸에 한 가지: 과목과 센터를 고르는 칸이 저마다 제 머리 아래에 있고, 둘을 함께 걸 수 있다
  await subj.selectOption({ label: "수학만" });
  await expect(page.locator(".mk-imp")).toContainText("넣을 점수 2개");
  await page.locator("input[type=file]").setInputFiles({ name: "가상 못 읽는 파일.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("엑셀이 아님") });
  const rows = page.locator(".mk-imp tbody tr"), width = (i: number) => rows.nth(i).locator("td").evaluateAll((l) => (l as HTMLTableCellElement[]).reduce((n, x) => n + x.colSpan, 0));
  await expect(rows).toHaveCount(2);
  const heads = (await page.locator(".mk-imp thead th").allTextContents()).map((t) => t.trim()), cell = async (l: typeof sel) => l.evaluate((e) => (e.closest("td") as HTMLTableCellElement).cellIndex);
  expect([heads[await cell(subj)], heads[await cell(sel)], await width(0), await width(1)]).toEqual(["넣을 과목", "넣을 센터", heads.length, heads.length]);
  expect(await rows.first().locator("td").evaluateAll((l) => l.filter((x) => x.querySelectorAll("select").length > 1).length), "칸 하나에 고르기 하나").toBe(0);
  for (const w of [1707, 1280] as const) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await expect.poll(() => page.locator(".mk-imp .tbox").evaluate((e) => e.scrollWidth - e.clientWidth), { message: `${w}: 표가 카드 안에 듦` }).toBeLessThanOrEqual(1);
    await sel.scrollIntoViewIfNeeded();
    await prPhoto(page, PR, w === 1707 ? "import-cols" : "import-cols-1280", w);
  }
});

test("2: 엑셀로 만든 새 시험 — 시행일이 없어 학년은 빈칸(앞 차수 학년을 가져오지 않음)", async ({ page }) => {
  await open(page, `${S.e2}/manage`);
  const file = xlsxBytes(toolSheets({ year: mockYear, round: 3, title: "가상 3차 모의고사", items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [],
    rows: NAMES.map((name, i) => ({ name, center: i < 9 ? "센터 1" : "센터 2", m: [i % 10], s: [5] })), avg: { m: [5], s: [5] } }));
  await page.locator("input[type=file]").setInputFiles({ name: "가상 3차.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(file) });
  await expect(page.locator(".mk-imp")).toContainText("명부 학생 13명");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await page.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click();
  await expect(page.locator(".mk-imp")).toContainText("넣음: 바뀐 칸 26개");
  await expect(page.getByTestId("mock-about")).toContainText("환산 만점은 18.7점입니다(수학 10점 × 1.2 + 과학 10점 × 2/3). 보통은 200점입니다."); // 넣은 뒤에도 남음
  await shot(page, "2_엑셀_새시험_환산만점");
  await prPhoto(page, 872, "import-full");
  await page.locator("tr", { hasText: "가상 3차 모의고사" }).getByRole("link", { name: "열기" }).click();
  await expect(page).toHaveURL(/\/input/);
  await expect(page.getByLabel(`${NAMES[0]} 학년`, { exact: true })).toHaveValue("");
  const last = page.getByLabel(`${NAMES[12]} 학년`, { exact: true });
  await expect(last).toHaveValue("");
  await expect(page.getByText("1개 파일을 가져왔습니다.")).toHaveCount(0);
  await shot(page, "2_엑셀_새시험_학년");
  // 시행일을 넣으면 학년이 빈칸인 줄만 그날의 학교 학년으로 채우고, 채운 수를 알림(입학 연도를 모르는 학생은 빈칸 그대로)
  sql(`update people.students set entry_year = ${mockYear - 2} where name in ('${NAMES[0]}', '${NAMES[1]}')`);
  await page.goto(page.url().replace(/\/mock\/(\d+)\/.*$/, "/mock/$1/settings"));
  await expect(page.locator(".loading")).toHaveCount(0);
  await page.getByLabel("시행일").fill(`${mockYear - 1}-03-01`);
  await page.getByLabel("시행일").blur();
  await expect(page.locator("#toasts")).toContainText("학년이 비어 있던 2명을 채웠습니다.");
  await shot(page, "2_시행일_학년채움");
  await page.goto(page.url().replace(/\/mock\/(\d+)\/.*$/, "/mock/$1/input"));
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(page.getByLabel(`${NAMES[0]} 학년`, { exact: true })).toHaveValue("중2");
  await expect(page.getByLabel(`${NAMES[1]} 학년`, { exact: true })).toHaveValue("중2");
  await expect(last).toHaveValue("");
});

test("8: 앞 차수를 복사해 만들면 환산 만점 · 영역이 빈 문항을 바로 알림", async ({ page, request }) => {
  const id = (await call(request, "mockCreate", { school_year: mockYear + 4, round: 1, title: "가상 1차 모의고사" })).id;
  await call(request, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 60 }, { no: "2", area: "기하", max: 40 }, { no: "3", area: "", max: 5 }] });
  await call(request, "mockItemAdd", { id, subject: "sci", items: [{ no: "1", area: "물리", max: 100 }] });
  await open(page, `${id}/manage`);
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).first().click();
  const dlg = page.getByRole("dialog", { name: "새 시험 만들기" });
  await dlg.getByLabel("학년도").fill(String(mockYear + 4));
  await expect(dlg).toContainText("1차 시험의 문항 구성");
  await dlg.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/settings/);
  const note = page.locator("#toasts");
  await expect(note).toContainText("환산 만점은 186.7점입니다(수학 100점 × 1.2 + 과학 100점 × 2/3)");
  await expect(note).toContainText("영역이 빈 문항 1개(수학 1)는 점수와 만점에 들어가지 않습니다.");
  await expect(page.getByTestId("area-none")).toContainText("영역이 빈 문항 1개(수학 1)");
  await expect(page.getByTestId("full-odd")).toContainText("186.7점"); // 빈 영역 5점까지 세면 192.7
  await expect(page.getByLabel("환산 비율(수학)").or(page.locator("[data-f='conv.math']")).first()).toHaveValue("1.2");
  await shot(page, "8_앞차수_복사_환산만점");
  await prPhoto(page, 872, "copy-full");
});
