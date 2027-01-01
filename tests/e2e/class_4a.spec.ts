// 4회차 PR 4-A 화면 시험(실전특강 수업 묶음 + 설정): 칸 저장 새 길(slotCellSave·sessionCellSave·currSave·rosterSave·setupCell·mockMaxSave + from · 학기 모의고사 잇기),
// 공용 충돌 창([내 값으로 바꾸기][그대로 두기]) · [바뀐 내역] 옆 창 · 되돌리기 · 담당 강사 403 not_mine 안내 · 학생 상세 링크 · 평가 기준 묶음 충돌(409) · 커트라인 입력 자리(평가·경보 기준).
// 자료는 서버 기능으로 넣는다(가상 자료, 실제 학생 아님). 파일마다 DB 를 비우고(resetDb) 스스로 만든다.
// SHOTS_4A=<폴더> 이면 마지막 시험이 바뀐 화면을 1440·1280·390 너비로 찍는다(사람이 눈으로 확인하는 사진).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { okIfAsked } from "./ask_ok";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const dlg = (page: Page) => page.locator("dialog[open]");
const conflictBox = (page: Page) => page.locator("dialog[open]", { has: page.getByTestId("class-conflict") });
const savest = (page: Page) => page.locator(".hsave .savest");

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 화면이 보낸 서버 동작(이름·내용)을 모은다 */
function spy(page: Page): J[] {
  const got: J[] = [];
  page.on("request", (r) => { if (r.url() === API && r.method() === "POST") { const b = r.postDataJSON() as J | null; if (b?.action) got.push(b); } });
  return got;
}
async function owner(page: Page, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 가상 과정·반·선생님·학생·시간표를 서버 기능으로 넣기", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "userSave", { email: "t4a1@test.kr", name: "가상강사일", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }, { workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call(request, "staffSave", { name: "가상강사일", email: "t4a1@test.kr" });
  await call(request, "staffSave", { name: "가상강사이" });
  await call(request, "classSetup", { kind: "course", name: "가상 실전과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 4A", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const n of ["A반", "B반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; [S.A, S.B] = m.classes.map((c: J) => c.id);
  S.alg = m.subjects.find((x: J) => x.name === "대수").id; S.phy = m.subjects.find((x: J) => x.name === "물리").id;
  S.t1 = m.staff.find((x: J) => x.name === "가상강사일").id; S.t2 = m.staff.find((x: J) => x.name === "가상강사이").id;
  const cells = [{ class_id: S.A, subject_id: S.alg, staff_id: S.t1 }, { class_id: S.B, subject_id: S.alg, staff_id: S.t2 }];
  S.slot = (await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells })).slots[0].id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주", mock: true, cells });
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-14", start_t: "10:00", end_t: "12:00", week_label: "2주", mock: true, cells });
  [S.s1, S.s2] = t.sessions.map((x: J) => x.id);
  // 학기에 아직 잇지 않은 가상 모의고사 하나(설정 › 학기 모의고사에서 화면으로 잇는다 — 실전특강 시험 = 모의고사, 총괄 결정 12-19)
  S.mockA = (await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2092, round: 1, date: "2026-03-07", mathMax: 100, sciMax: 120, rows: [], link: false })).aid;
  // 진도 주차는 회차 저장이 같은 이름으로 같이 만든다('1주' · '2주' — 총괄 결정 12-21, timetable.ts ensureWeek). 진도 칸 시험은 '1주'(A반) · 마지막 주 '2주'(B반 Enter)
  S.wk = t.weeks.find((x: J) => x.category === "수학" && x.label === "1주").id;
  for (const [n, k] of [["가상학생가", S.A], ["가상학생나", S.B]]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: k });
    S[n] = s.id;
  }
});

test("시간표: 반 칸은 칸 저장(학기 전체를 다시 받지 않음 — 다른 분이 먼저 고친 줄일 때만 한 번) · 그사이 바뀌면 충돌 창 · 성적이 있는 칸은 비우지 못함", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, "summary");
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  const n0 = got.length;
  await page.locator("table.tt tbody tr").first().locator("td").nth(1).click();
  await dlg(page).getByLabel("메모").fill("보강 안내");
  await call(request, "slotCellSave", { term_id: S.term, slot_id: S.slot, class_id: S.A, field: "note", value: "다른 분 메모", from: "" }); // 창을 연 사이 다른 분이 바꿈
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(conflictBox(page)).toContainText("다른 분 메모");
  await expect(conflictBox(page)).toContainText("보강 안내");
  await expect(dlg(page), "시간표 칸 창 위에 충돌 창").toHaveCount(2);
  await expect(conflictBox(page), "창 위에 겹치는 충돌 창은 고르기 창(확인 창 종류, 뼈대 9절)").toHaveClass(/\bconfirm\b/);
  const again = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "classTerm");
  await conflictBox(page).getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await expect(dlg(page)).toHaveCount(0);
  await (await again).finished(); // 다시 받기가 끝난 뒤에 다음 칸을 저장(도중에 저장하면 규칙대로 한 번 더 받음 — save_walk_class_tt)
  await expect(page.locator("table.tt tbody")).toContainText("보강 안내");
  await expect(savest(page)).toHaveText("저장됨");
  const sent = got.slice(n0).map((b) => b.action);
  expect(sent.filter((a) => a === "slotCellSave")).toHaveLength(2); // 충돌 → 지금 값을 from 으로 다시
  expect(sent).not.toContain("slotSave");
  // 충돌 = 그사이 다른 분이 이 줄을 고쳤음 → 못 본 고침(시각 · 다른 반 칸)을 받으려고 저장 뒤 학기를 한 번 다시 받는다(PR 428). 충돌 없는 저장은 아래에서 0번
  const terms = (from: number) => got.slice(from).filter((b) => b.action === "classTerm").length;
  await expect.poll(() => terms(n0), { message: "충돌 뒤 학기 다시 받기 한 번" }).toBe(1);
  expect(got.slice(n0).find((b) => b.action === "slotCellSave")).toMatchObject({ field: "note", value: "보강 안내", from: "" });

  await page.getByRole("tab", { name: "날짜별 수업" }).click();
  await page.locator("table.tt tbody tr").first().locator("td").nth(3).click();
  const n1 = got.length;
  await dlg(page).getByLabel("선생님").selectOption({ label: "가상강사이" });
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator("table.tt tbody tr").first().locator("td").nth(3)).toContainText("가상강사이");
  await expect(savest(page)).toHaveText("저장됨");
  expect(terms(n1), "다른 분 고침이 없는 칸 저장은 학기 전체를 다시 받지 않음").toBe(0);
  expect(got.slice(n0).map((b) => b.action)).toContain("sessionCellSave");
  // 성적이 있는 B반 칸: 비우기는 서버가 막고(400 has_records) 창은 열어 둔다
  await call(request, "recordSave", { session_id: S.s1, class_id: S.B, student_id: S["가상학생나"], field: "test", value: 70 });
  await page.reload();
  await page.locator("table.tt tbody tr").first().locator("td").nth(4).click();
  await dlg(page).getByRole("button", { name: "칸 비우기" }).click();
  await expect(dlg(page).locator(".dlg-err", { hasText: "비울 수 없습니다" })).toBeVisible();
  await expect(dlg(page)).toHaveCount(1);
});

test("진도: 칸 길(field·from) · 충돌 창 그대로 두기 · Enter 로 아래 칸 · [바뀐 내역]에서 되돌리기", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, "math");
  const cell = page.getByLabel("1주 A반");
  await cell.fill("진도 하나");
  await cell.blur();
  await expect(savest(page)).toHaveText("저장됨");
  expect(got.find((b) => b.action === "currSave")).toMatchObject({ field: "content", value: "진도 하나", from: "" });
  await expect(page.locator(".chip.ok")).toHaveCount(0); // 본문 자체 저장 칩은 없앰(머리 공용 저장 표시 하나)
  await expect(page.getByRole("group", { name: "조건" }).getByRole("combobox", { name: "보기", exact: true })).toBeVisible(); // 보기 고르기는 조건 줄
  // 다른 분이 같은 칸을 먼저 바꿈 → 내 저장은 쓰이지 않고 충돌 창 → 그대로 두기
  await call(request, "currSave", { week_id: S.wk, subject_id: S.alg, class_id: S.A, field: "content", value: "다른 분 진도", from: "진도 하나" });
  await cell.fill("내 진도");
  await cell.blur();
  await expect(conflictBox(page)).toContainText("다른 분 진도");
  await expect(page.locator(".hsave .savest.bad"), "고르기 전에는 저장되지 않은 것").toHaveText("저장 안 됨");
  await conflictBox(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(page.locator(".hsave .savest.bad"), "고른 뒤에는 저장 실패로 남지 않음").toHaveCount(0);
  await expect(cell).toHaveValue("다른 분 진도");
  // Enter: 아래 칸이 없으면(마지막 주차) 칸을 벗어나 저장
  const bRes = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "currSave");
  await page.getByLabel("2주 B반").fill("B반 진도");
  await page.getByLabel("2주 B반").press("Enter");
  await bRes;
  await expect(page.getByLabel("2주 B반")).not.toBeFocused();
  await expect(savest(page)).toHaveText("저장됨");
  // [바뀐 내역]: 가장 최근 기록(다른 분 진도)부터 되돌린다
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const drawer = page.locator("dialog.drawer");
  await expect(drawer.locator("tbody tr").first()).toContainText("B반 진도");
  const row = drawer.locator("tbody tr", { hasText: "다른 분 진도" });
  await expect(row).toContainText("진도 하나 → 다른 분 진도");
  // 되돌리기 응답을 붙잡은 채 닫기 → '저장하는 중' 물음(창 안 [되돌리기]가 서버에 씀 — 항목 117 독립 검수 1) · 확인 창에 답하기 전에는 묻지 않음
  let release: () => void = () => {}, held = 0;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(API, async (r) => {
    let a = "";
    try { a = (r.request().postDataJSON() as { action?: string } | null)?.action ?? ""; } catch { /* 본문 없음 */ }
    if (a === "classUndo") { held++; await gate; }
    await r.continue().catch(() => {});
  });
  try {
    await row.getByRole("button", { name: "되돌리기" }).click();
    await page.locator("dialog[open]", { hasText: "이 내역을 되돌릴까요?" }).getByRole("button", { name: "되돌리기" }).click();
    await expect.poll(() => held).toBe(1);
    await page.keyboard.press("Escape");
    const ask = page.getByRole("dialog", { name: "닫을까요?" });
    await expect(ask, "되돌리는 중 닫기 → 묻기").toContainText("저장하는 중입니다. 닫아도 저장은 끝까지 됩니다.");
    await ask.getByRole("button", { name: "기다리기", exact: true }).click();
    await expect(ask).toHaveCount(0);
    await expect(drawer).toBeVisible();
  } finally { release(); }
  await expect(page.locator(".toast", { hasText: "되돌렸습니다." })).toBeVisible();
  await page.unroute(API);
  await expect(drawer.locator("tbody tr").first()).toContainText("다른 분 진도 → 진도 하나"); // 되돌린 것도 기록에 남음
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(cell).toHaveValue("진도 하나");
});

test("반편성: 한국어 칸 이름 · 학생 상세 링크 · 칸 길 저장 · Enter 로 아래 학생 · 충돌 창 내 값으로", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, "roster");
  const ga = page.locator("table.roster tbody tr", { hasText: "가상학생가" });
  await expect(ga.getByRole("link", { name: "가상학생가" })).toHaveAttribute("href", new RegExp(`class/${S["가상학생가"]}$`));
  await expect(page.getByLabel("alg")).toHaveCount(0);
  await ga.getByLabel("가상학생가 대수").fill("30");
  await ga.getByLabel("가상학생가 대수").press("Enter");
  await expect(page.getByLabel("가상학생나 대수")).toBeFocused();
  await expect(ga.locator("td.tot")).toHaveText("30");
  await expect(savest(page)).toHaveText("저장됨");
  expect(got.find((b) => b.action === "rosterSave")).toMatchObject({ field: "alg", value: 30, from: null });
  await call(request, "rosterSave", { course_id: S.course, student_id: S["가상학생가"], field: "note", value: "다른 분 메모", from: "" });
  await ga.getByLabel("가상학생가 메모").fill("내 메모");
  await ga.getByLabel("가상학생가 메모").blur();
  await expect(conflictBox(page)).toContainText("다른 분 메모");
  const noteRes = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "rosterSave");
  await conflictBox(page).getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await noteRes;
  await expect(savest(page)).toHaveText("저장됨");
  await page.reload();
  await expect(page.getByLabel("가상학생가 메모")).toHaveValue("내 메모");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody")).toContainText("가상학생가");
});

test("설정: 고친 칸만 setupCell · 평가 기준은 묶음 충돌(409) 때 묻기 · 학기 모의고사 잇기 · 만점 칸 없음", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, "setup");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "반", exact: true }) });
  await card.getByRole("button", { name: "A반 고치기" }).click();
  await dlg(page).getByLabel(/짧은 이름/).fill("A");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(card.locator("tbody tr", { hasText: "A반" }).locator("td").nth(1)).toHaveText("A"); // 짧은 이름 칸
  const sc = got.filter((b) => b.action === "setupCell");
  expect(sc).toHaveLength(1);
  expect(sc[0]).toMatchObject({ kind: "class", field: "short", value: "A" });
  expect("from" in sc[0]).toBe(true);
  expect(got.map((b) => b.action)).not.toContain("classSetup");
  await expect(savest(page)).toHaveText("저장됨");

  await page.getByRole("tab", { name: "평가·경보 기준" }).click();
  await expect(page.locator(".content")).not.toContainText("다음 단계");
  // 과정의 학년도를 정하면 그 학년도 모의고사가 보인다. 어느 시험이 평가에 드는지는 셈으로 정해져 고르는 칸이 없고(원장님 12-31), 석차 기준만 바꾼다(점수가 없는 시험은 묻지 않고 바로). 커트라인 입력 칸은 없음(모의고사 설정에서 넣음 — 짜임 글 4-2)
  await expect(page.locator("table.cutt")).toHaveCount(0);
  await call(request, "setupCell", { kind: "course", id: S.course, field: "school_year", value: 2092, from: null });
  await page.reload();
  const tmTable = page.getByRole("table", { name: "평가에 드는 모의고사 표" }), basis = page.getByLabel("2092학년도 1회 석차 기준");
  await expect(tmTable.locator("tbody tr")).toHaveCount(1);
  await expect(tmTable.getByRole("checkbox"), "넣고 빼는 체크 칸 없음").toHaveCount(0);
  await expect(tmTable.locator("tbody tr")).toContainText("점수를 넣으면 들어갑니다");
  const res = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "termMockSave");
  await basis.selectOption("all");
  await res;
  await expect(basis).toBeEnabled();
  expect(got.find((b) => b.action === "termMockSave")).toMatchObject({ assessment_id: S.mockA, rank_basis: "all" });
  expect(got.map((b) => b.action)).not.toContain("termMockDelete");
  // 회차별 만점 · 과목별 기본 만점 칸은 화면에 없다(총괄 결정 12-21 — 어느 셈에도 쓰이지 않음)
  await expect(page.locator("main input[aria-label$=' 만점']")).toHaveCount(0);
  await page.reload();
  await expect(basis, "새로 고쳐도 그대로").toHaveValue("all");
  // 평가 기준 묶음: 연 뒤에 다른 분이 바꿈 → 409 → 묻고 바뀐 기준 불러오기
  const now = (await call(request, "rulesGet", { course_id: S.course })).rules;
  // 항목 가중치 합은 100 이어야 저장됨(rulesSave) — 테스트를 바꾼 만큼 모의(API)·과제(화면)에서 빼고 더해 합 100 을 지킨다
  await call(request, "rulesSave", { course_id: S.course, ...now, weights: { ...now.weights, test: 33, mock: now.weights.mock + now.weights.test - 33 } });
  const w = page.locator("label", { hasText: "위클리테스트" }).locator("input");
  await w.fill("25");
  await page.getByLabel("과제", { exact: true }).fill(String(now.weights.hw + now.weights.test - 25));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okIfAsked(page, "평가·경보 기준 바꾸기", "바꾸기");
  const ask = page.locator("dialog[open]", { hasText: "다른 분이 먼저 바꿨습니다" });
  await expect(ask).toContainText("바뀐 기준을 불러올까요?");
  await ask.getByRole("button", { name: "바뀐 기준 불러오기" }).click();
  await expect(w).toHaveValue("33");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody")).toContainText("평가·경보 기준");
});

test("설정: 768·390·360px 에서 반 목록 이름이 두 줄로 꺾이지 않고 화면도 옆으로 밀리지 않음", async ({ page }) => {
  await owner(page, "setup");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "반", exact: true }) });
  await expect(card.locator("tbody tr", { hasText: "A반" })).toBeVisible();
  // 과정·학기·과목·반 네 표: 줄 높이가 하나 · 줄 끝 [고치기]만 눌리고 줄(칸)에는 손가락 커서가 없음(총괄 12-21)
  const four = await page.locator("main .content").evaluate((m) => {
    const ts = ["과정", "학기", "과목", "반"].map((n) => m.querySelector<HTMLElement>(`table[aria-label="${n} 목록"]`));
    const rows = ts.flatMap((t) => (t ? [...t.querySelectorAll<HTMLElement>("tbody tr")] : []));
    return { tables: ts.filter(Boolean).length, heights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))],
      pointer: rows.flatMap((r) => [...r.querySelectorAll<HTMLElement>("td, td > :not(button)")]).filter((e) => getComputedStyle(e).cursor === "pointer").length,
      edits: rows.filter((r) => [...r.querySelectorAll("button")].some((b) => b.textContent?.trim() === "고치기")).length, n: rows.length };
  });
  expect(four.tables).toBe(4);
  expect(four.heights, "네 표 줄 높이 하나").toHaveLength(1);
  expect(four.pointer, "칸에 손가락 커서 없음").toBe(0);
  expect(four.edits, "줄마다 [고치기]").toBe(four.n);
  for (const w of [768, 390, 360]) {
    await page.setViewportSize({ width: w, height: 800 });
    await expect(card.locator("tbody tr").first()).toBeVisible();
    const r = await card.evaluate((c) => ({
      // 이름 칸 높이가 한 줄(글자 높이의 1.5배 아래)이고 말줄임으로 잘리지도 않음
      lines: [...c.querySelectorAll<HTMLElement>("td > .kn")].map((s) => [s.textContent, s.offsetHeight <= parseFloat(getComputedStyle(s).fontSize) * 1.5 * 1.5 && s.scrollWidth <= s.clientWidth + 1] as const),
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    }));
    if (process.env.SHOTS_DIR) await card.screenshot({ path: `${process.env.SHOTS_DIR}/4a_setup_반목록_${w}.png` });
    expect(r.lines.length).toBeGreaterThan(0);
    for (const [name, one] of r.lines) expect(one, `${w}px 반 이름 ${name} 한 줄`).toBe(true);
    expect(r.sw, `${w}px 설정 화면 가로 넘침`).toBeLessThanOrEqual(r.iw);
  }
});

test("담당 선생님: 맡지 않은 반의 진도 칸은 처음부터 잠기고 담당 선생님 이름이 보임 · 그사이 남의 칸이 되면 서버 거절(403 not_mine)을 쉬운 말로", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "t4a1@test.kr", "가상강사일");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/math`);
  const b = page.getByLabel("2주 B반", { exact: true }), grid = page.getByRole("table", { name: "수학 진도 표" });
  await expect(b).toHaveAttribute("readonly", "");
  await expect(b).toHaveAttribute("title", "담당 가상강사이");
  await expect(grid.locator("thead")).toContainText("B반담당 가상강사이");
  await expect(page.getByTestId("plan-own")).toContainText("담당하신 반·과목의 칸만 고칠 수 있습니다");
  await expect(page.getByRole("button", { name: /중요/ })).toHaveCount(0); // [중요] 단추는 뺌(원장님 12-27 항목 208)
  // 화면을 연 뒤 원장이 A반 대수를 다른 선생님에게 맡김 → 서버가 막고, 쓴 글은 칸에 남음
  const own = page.getByLabel("2주 A반", { exact: true }), was = await own.inputValue();
  await expect(own).not.toHaveAttribute("readonly", "");
  const give = (staff: unknown) => { for (const t of ["slot", "session"]) sql(`update class.${t}_cells set staff_id = '${staff}' where class_id = ${S.A} and subject_id = ${S.alg}`); };
  give(S.t2);
  await call(request, "slotSave", { term_id: S.term, weekday: 0, start_t: "20:00", end_t: "21:00", cells: [{ class_id: S.B, subject_id: S.phy, staff_id: S.t1 }] }); // 그래도 담당 선생님으로 남게 다른 칸 하나
  await own.fill("이제 남의 진도");
  await own.blur();
  await expect(page.locator(".toast.bad", { hasText: "담당하신 반·과목의 칸만 고칠 수 있습니다" })).toBeVisible();
  // 거절돼도 쓴 글은 칸에 남고 까닭이 보임(틀80). 서버에는 들어가지 않음
  await expect(own).toHaveValue("이제 남의 진도");
  await expect(own).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("kept-why")).toContainText("담당하신 반·과목의 칸만 고칠 수 있습니다");
  give(S.t1);
  const extra = (await call(request, "classTerm", { term_id: S.term })).slots.find((x: J) => x.start_t === "20:00");
  sql(`delete from class.slots where id = ${extra.id}`);
  await page.reload();
  await expect(own, "서버에는 들어가지 않음").toHaveValue(was);
  await expect(own).not.toHaveAttribute("readonly", "");
  const a = page.getByLabel("1주 A반");
  await a.fill("내 반 진도");
  await a.blur();
  await expect(savest(page)).toHaveText("저장됨");
});

test("사진: 바뀐 화면(1440·1280·390) · 바뀐 내역 옆 창 · 충돌 창", async ({ page, request }) => {
  const dir = process.env.SHOTS_4A;
  test.skip(!dir, "SHOTS_4A 가 없으면 찍지 않는다");
  await owner(page, "overview");
  const snap = async (name: string, w: number) => { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(150); await page.screenshot({ path: `${dir}/${name}_${w}.png`, fullPage: true }); };
  for (const [path, heading] of [["overview", "수업 현황"], ["summary", "시간표"], ["detail", "시간표"], ["math", "진도"], ["science", "진도"], ["roster", "학생·반편성"], ["setup", "실전특강 설정"], ["rules", "실전특강 설정"]]) {
    await page.goto(`/#/weiz/class/${S.term}/${path}`);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator(".loading")).toHaveCount(0);
    for (const w of [1440, 1280, 390]) await snap(path, w);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/weiz/class/${S.term}/math`);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody tr").first()).toBeVisible();
  for (const w of [1440, 390]) await snap("drawer_plan", w);
  await page.locator("dialog.drawer").getByRole("button", { name: "닫기", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await call(request, "currSave", { week_id: S.wk, subject_id: S.alg, class_id: S.A, field: "content", value: "사진용 다른 값", from: "내 반 진도" });
  await page.getByLabel("1주 A반").fill("사진용 내 값");
  await page.getByLabel("1주 A반").blur();
  await expect(conflictBox(page)).toBeVisible();
  for (const w of [1440, 390]) await snap("conflict_plan", w);
  await conflictBox(page).getByRole("button", { name: "그대로 두기" }).click();
});
