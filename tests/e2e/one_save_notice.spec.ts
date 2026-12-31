// 고르기 칸 저장이 끊겼을 때 알림은 하나, 그 글은 실제 동작과 같다(총괄 12-25).
//   고르기 칸은 모두 보관했다가 다시 보낸다: '저장하지 못했습니다 … 다시 보냅니다' 알림 하나, 실패 띠 없음, 고른 값은 표시(빨간 바깥선)와 함께 남음 → 연결되면 손대지 않아도 저장됨.
//   실전특강 지망 · 담임 · 반 · 출결 · 과제, 내신 학년 · 학교 · 상태, 모의고사 응시자 학년 · 설정, 일일보고, 기출 분석. 자료는 모두 지어낸 가상 자료.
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
const NAME = "가상알림일", DAY = "2026-03-10";
const band = (page: Page) => page.locator("#net .net-band");
/** 화면이 알리는 자리: 오른쪽 아래 알림, 창이 열려 있으면 창 머리 아래 빨간 줄(ui.ts toast) */
const bad = (page: Page) => page.locator("#toasts .toast.bad:not(.out), dialog[open] > .dlg-err:visible");
const savest = (page: Page) => page.locator(".hsave .savest");
const cls = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;

/** 끊긴 채 고르기 칸을 바꾼다 → 알림 하나 · 값 남음 → 연결되면 저절로 저장됨 */
async function resends(page: Page, o: { action: string; sel: Locator; name: string; saved: () => Promise<unknown>; picks: [[string, unknown], [string, unknown]]; held?: () => Promise<void>; line?: Locator }) {
  await expect(o.sel).toBeEnabled({ timeout: 15_000 });
  for (const how of ["cut", "500"] as const) {
    const [pick, want] = o.picks[how === "cut" ? 0 : 1];
    const f = await failAction(page, o.action, how);
    await o.sel.focus(); // 내신 표의 고르기 칸은 쓰려는 순간에 보기를 채운다(lazy_opts)
    await o.sel.selectOption(pick);
    await expect.poll(() => f.hit.length, `${o.name} ${how}: 보냄`).toBeGreaterThan(0);
    await page.waitForTimeout(700); // 실패 띠는 0.3초 뒤에 뜬다(net.ts)
    const said = o.line ?? bad(page); // line = 화면 안의 안내 줄이 알리는 화면(일일보고) — 알림은 겹치지 않는다
    await expect(said, `${o.name} ${how}: 알림 하나`).toHaveCount(1);
    await expect(said).toContainText("다시 보냅니다");
    if (o.line) await expect(bad(page), `${o.name} ${how}: 알림을 겹치지 않음`).toHaveCount(0);
    await expect(band(page), `${o.name} ${how}: 띠 없음`).toHaveCount(0);
    await expect(o.sel).toHaveValue(pick);
    await (o.held ?? (() => expectBad(o.sel)))();
    if (how === "cut") await shot(page, `${o.name}_끊김`);
    f.off();
    await expect(savest(page), `${o.name} ${how}: 연결되면 저절로 저장`).toHaveText("저장됨", { timeout: 20_000 });
    expect(await o.saved(), `${o.name} ${how}: 서버에 저장됨`).toEqual(want);
    await expect(bad(page), `${o.name} ${how}: 저장된 뒤에는 실패 알림이 남지 않음`).toHaveCount(0);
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
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '알림둘중', '중')`);
  const two = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "알림둘중")!.id;
  S.schools = [school, two];
  S.mock = (await call(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 알림 모의고사" })).id;
  const g = await call(request, "mockGet", { id: S.mock });
  await call(request, "mockConfigSave", { id: S.mock, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: [{ id: null, no: "1", area: "대수", max: 10 }, { id: null, no: "2", area: "대수", max: 10 }], sci: [{ id: null, no: "1", area: "물리", max: 10 }] }, cutoffs: [] });
  await call(request, "mockTakerAdd", { id: S.mock, student_ids: [S.st] });
  sql("update core.workspace_areas set ready = true where (workspace_id, area) in (('weiz', 'analysis'), ('yonsei', 'daily'))");
  S.cname = ((await call(request, "me")).centers as J[]).find((c) => c.id === S.cid)!.name;
  S.paperKey = { school_id: school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서술형"] });
  const paper = (await call(request, "anaEnsure", S.paperKey)).id;
  await call(request, "anaRowAdd", { id: paper, values: { no: "1", content: "가상 문항" }, client_key: "notice-1" });
  await apiCall(request, "dailyEntrySave", { day: DAY, values: { type: "new", course: "regular", student_name: "가상보고일", grade: 5, amount: 300000 } }, S.owner, "yonsei");
});

const roster = async (rq: APIRequestContext) => ((await call(rq, "rosterList", { course_id: S.course, term_id: S.term })).rows as J[])[0];
const openHope = async (page: Page) => {
  await openAs(page, "owner@test.kr", cls("dash"));
  await page.locator("table.ev tbody tr", { hasText: NAME }).locator('[data-act="detail"]').click();
  const sel = page.locator("dialog.ev-sheet").getByLabel("1지망");
  await expect(sel.locator("option").nth(4), "학교 목록이 채워진 뒤에 고른다").toBeAttached({ timeout: 15_000 });
  return sel;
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

test("실전특강 › 학생·반편성의 반(미배정으로 · 첫 반으로 — 반이 있는 학생을 다른 반으로 옮기는 것은 창을 거친다)", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", cls("roster"));
  const sel = page.getByLabel(`${NAME} 반`, { exact: true });
  await resends(page, { action: "rosterSave", sel, name: "반", saved: async () => (await roster(request)).class_id ?? null, picks: [["", null], [String(S.cls), S.cls]] });
});

test("실전특강 › 주간 기록의 과제", async ({ page }) => {
  await openAs(page, "owner@test.kr", cls(`week/now/${S.cls}/${S.sub}/${S.week}`));
  const sel = page.locator('select[data-f="hw"]').first();
  await resends(page, { action: "recordSave", sel, name: "과제", saved: () => sel.inputValue(), picks: [["B", "B"], ["C", "C"]] });
  await page.reload();
  await expect(sel).toHaveValue("C", { timeout: 15_000 });
});

test("실전특강 › 주간 기록의 출결", async ({ page }) => {
  await openAs(page, "owner@test.kr", cls(`week/now/${S.cls}/${S.sub}/${S.week}`));
  const sel = page.getByLabel(`${NAME} 출결`, { exact: true });
  await resends(page, { action: "recordSave", sel, name: "출결", saved: () => sel.inputValue(), picks: [["지각", "지각"], ["결석", "결석"]] });
  await page.reload();
  await expect(sel).toHaveValue("결석", { timeout: 15_000 });
});

const openNaesin = (page: Page) => openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
const naesinRow = async (rq: APIRequestContext) => (await call(rq, "naesinExamGet", { id: S.exam })).rows[0] as J;
test("성적 › 내신 입력의 학교", async ({ page, request }) => {
  await openNaesin(page);
  const [a, b] = S.schools as number[];
  await resends(page, { action: "naesinCell", sel: page.getByLabel(new RegExp(`${NAME} 학교$`)), name: "내신학교", saved: async () => (await naesinRow(request)).school_id, picks: [[String(b), b], [String(a), a]] });
});

test("성적 › 내신 입력의 상태", async ({ page, request }) => {
  await openNaesin(page);
  await resends(page, { action: "naesinCell", sel: page.getByLabel(new RegExp(`${NAME} 상태$`)), name: "내신상태", saved: async () => (await naesinRow(request)).status, picks: [["미응시", "미응시"], ["정상", "정상"]] });
});

test("성적 › 내신 입력의 학년", async ({ page, request }) => {
  await openNaesin(page);
  const sel = page.getByLabel(new RegExp(`${NAME} 학년$`));
  await resends(page, { action: "naesinCell", sel, name: "내신학년", saved: async () => (await call(request, "naesinExamGet", { id: S.exam })).rows[0].grade_at, picks: [["1", "중1"], ["3", "중3"]] });
});

const mockGrade = async (rq: APIRequestContext) => ((await call(rq, "mockGet", { id: S.mock })).takers as J[])[0].grade as string;
const openMock = async (page: Page): Promise<Locator> => {
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/input`);
  const sel = page.getByLabel(new RegExp(`^${NAME}.* 학년$`));
  await expect(sel).toBeEnabled({ timeout: 15_000 });
  return sel;
};
const clash = (page: Page) => page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });

test("성적 › 모의고사 응시자의 학년", async ({ page, request }) => {
  const sel = await openMock(page);
  await resends(page, { action: "mockTakerSave", sel, name: "모의고사학년", saved: () => mockGrade(request), picks: [["중1", "중1"], ["중3", "중3"]] });
});

test("성적 › 모의고사 응시자의 학년: 답만 끊김 → 충돌 창 없이 저장됨 · 답이 끊긴 채 또 고쳐도 마지막 값이 저장됨", async ({ page, request }) => {
  const sel = await openMock(page);
  for (const more of ["", "초6"]) {
    const lost = await lostReply(page, "mockTakerSave"), pick = more ? "중1" : "중2";
    await sel.selectOption(pick);
    await expect.poll(() => lost.n).toBe(1);
    await expect(bad(page)).toHaveCount(1);
    expect(await mockGrade(request), "서버는 이미 저장함").toBe(pick);
    if (more) await sel.selectOption(more);
    await expect(savest(page)).toHaveText("저장됨", { timeout: 20_000 });
    await expect(clash(page)).toHaveCount(0);
    await expect(band(page)).toHaveCount(0);
    await expect(sel).toHaveValue(more || pick);
    expect(await mockGrade(request)).toBe(more || pick);
    await page.locator("#toasts").evaluate((e) => e.replaceChildren());
  }
});

test("성적 › 모의고사 응시자의 학년: 끊긴 사이 다른 분이 바꿨으면 덮지 않고 묻는다 — 늦게 눌러도 [내 값으로 바꾸기]가 듣는다", async ({ page, request }) => {
  const sel = await openMock(page);
  for (const mine of [true, false]) {
    const t = ((await call(request, "mockGet", { id: S.mock })).takers as J[])[0], [my, other] = t.grade === "중2" ? ["중1", "중3"] : ["중2", t.grade === "중3" ? "초6" : "중3"];
    const f = await failAction(page, "mockTakerSave", "cut");
    await sel.selectOption(my);
    await expect(bad(page)).toHaveCount(1);
    await call(request, "mockTakerSave", { id: S.mock, attempt_id: t.id, ver: t.ver, grade: other });
    f.off();
    await expect(clash(page)).toContainText(`다른 분이 넣은 값: ${other}`, { timeout: 20_000 });
    expect(await mockGrade(request), "덮지 않음").toBe(other);
    await expect(sel, "창이 떠 있는 동안 서버 값").toHaveValue(other);
    if (mine) await page.waitForTimeout(6500); // 그사이 5초 확인이 자료를 새로 받아도
    await clash(page).getByRole("button", { name: mine ? `내 값(${my})으로 바꾸기` : `다른 분 값(${other}) 그대로 두기` }).click();
    await expect.poll(() => mockGrade(request)).toBe(mine ? my : other);
    await expect(sel).toHaveValue(mine ? my : other);
    await page.locator("#toasts").evaluate((e) => e.replaceChildren());
  }
});

test("성적 › 모의고사 점수 칸: 충돌 창을 보는 사이 다른 분이 다른 칸을 고쳐도 [내 값으로 바꾸기]를 누르면 내 값이 저장됨", async ({ page, request }) => {
  await openMock(page);
  const g = await call(request, "mockGet", { id: S.mock }), box = page.getByLabel(new RegExp(`^${NAME}.* 수학 1번$`)), was = g.takers[0].m[0], my = was === 7 ? "8" : "7";
  const f = await failAction(page, "mockCell", "cut");
  await box.fill(my);
  await box.press("Enter");
  await expect(bad(page)).toHaveCount(1);
  await call(request, "mockCell", { id: S.mock, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: "4", from: was });
  f.off();
  await expect(clash(page)).toBeVisible({ timeout: 20_000 });
  const sci = g.takers[0].s[0], synced = page.waitForResponse(async (r) => (r.request().postData() ?? "").includes('"action":"mockChanged"') && (await r.text()).includes('"takers":[{'), { timeout: 20_000 });
  await call(request, "mockCell", { id: S.mock, attempt_id: g.takers[0].id, item_id: g.items.sci[0].id, value: sci === 3 ? "2" : "3", from: sci });
  await synced; // 창이 떠 있는 동안 5초 확인이 자료를 새로 받음
  await page.waitForTimeout(500);
  await clash(page).getByRole("button", { name: `내 값(${my})으로 바꾸기` }).click();
  await expect.poll(async () => (await call(request, "mockGet", { id: S.mock })).takers[0].m[0], { timeout: 15_000 }).toBe(Number(my));
  await expect(box).toHaveValue(my);
});

test("성적 › 모의고사 설정의 문항 영역", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/settings`);
  const sel = page.getByLabel("수학 2번 영역", { exact: true }); // 1번은 앞 시험이 점수를 넣어, 영역을 바꾸면 확인 창이 먼저 뜬다
  const area = async () => ((await call(request, "mockGet", { id: S.mock })).items as J).math[1].area;
  await expect(sel).toBeEnabled({ timeout: 15_000 });
  const was = await sel.inputValue(), to = (await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).find((x) => x && x !== was)!;
  await resends(page, { action: "mockItemCell", sel, name: "모의고사설정", saved: area, picks: [[to, to], [was, was]] });
});

test("일일보고 › 일별 보고의 유형(줄째 저장 — 그 줄이 모두 빨갛게)", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/yonsei/daily/day?d=${DAY}`);
  const sel = page.getByLabel("1번째 줄 유형", { exact: true });
  const saved = async () => ((await apiCall(request, "dailyDay", { day: DAY }, S.owner, "yonsei")).rows as J[])[0].course;
  await resends(page, { action: "dailyEntrySave", sel, name: "일일보고유형", saved, picks: [["special", "special"], ["regular", "regular"]], line: page.locator(".daily-lock.bad"), held: () => expect(sel.locator("xpath=..")).toHaveClass(/\bover\b/) });
});

test("일일보고: 긴 표를 아래로 굴려 고쳐도 못 보낸 줄 안내가 보임(알림 없이 안내 줄 하나)", async ({ page, request }) => {
  const day = "2026-03-12";
  await apiCall(request, "dailyEntryPaste", { day, rows: Array.from({ length: 50 }, (_, i) => ({ type: "new", course: "regular", student_name: `가상긴표${i + 1}`, school_name: "가상중", grade: 5, class_name: "", amount: 300000, memo: "" })) }, S.owner, "yonsei");
  await openAs(page, "owner@test.kr", `/#/yonsei/daily/day?d=${day}`);
  const sel = page.getByLabel("45번째 줄 유형", { exact: true }), line = page.locator(".daily-lock.held");
  const f = await failAction(page, "dailyEntrySave", "cut");
  await sel.selectOption("special");
  await expect(line).toContainText("저장하지 못한 줄 1개");
  await sel.scrollIntoViewIfNeeded();
  await expect(line, "굴려도 안내 줄이 보임").toBeInViewport({ ratio: 1 });
  await expect(sel).toBeInViewport();
  // 안내 줄과 표 머리(좁은 화면은 떠 있는 머리)가 서로 덮지 않음
  for (const [w, h, head] of [[1707, 897, "table.daily-ent thead th"], [390, 844, ".thfloat thead th"]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await sel.scrollIntoViewIfNeeded();
    const th = page.locator(head).first();
    await expect(th, `${w}: 머리 칸 사이 세로 선`).toHaveCSS("border-right-width", "1px");
    await expect(line).toBeInViewport({ ratio: 1 });
    await expect(th, `${w}: 표 머리도 보임`).toBeInViewport({ ratio: 0.9 });
    const [a, b] = [(await line.boundingBox())!, (await th.boundingBox())!];
    expect(b.y, `${w}: 겹치지 않음`).toBeGreaterThanOrEqual(a.y + a.height - 1);
  }
  await expect(bad(page)).toHaveCount(0);
  await shot(page, "일일보고_긴표_끊김");
  f.off();
  await expect(line).toHaveCount(0, { timeout: 20_000 });
  await expect(savest(page)).toHaveText("저장됨");
});

test("기출 분석 › 문항 입력의 형태", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/analysis/input");
  await page.getByLabel("센터", { exact: true }).selectOption({ label: S.cname }, { timeout: 30_000 });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  await page.getByLabel("학교", { exact: true }).selectOption(String(S.schools[0]));
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const saved = async () => ((await call(request, "anaSheet", S.paperKey)).questions as J[])[0].form;
  await resends(page, { action: "anaCell", sel: page.getByLabel("1번째 줄 형태", { exact: true }), name: "분석형태", saved, picks: [["객관식", "객관식"], ["서술형", "서술형"]] });
});
