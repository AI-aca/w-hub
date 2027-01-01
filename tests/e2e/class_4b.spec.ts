// 4회차 PR 4-B 화면 시험(실전특강 평가 묶음 7화면): 조건 줄로 옮긴 고르기(회차·반·차수·학생·교사) · 공용 입력 표(Enter·화살표 이동) · 한국어 칸 이름 ·
// [바뀐 내역](주간 기록 = 그 회차·반 · 되돌리기는 성적 편집) · 학생 상세 링크 · 주간 기록 › 입력 현황 '내 수업만' · 평가 대시보드 커트라인 바로가기·지망 칸 저장(from·충돌 창) ·
// 학생 리포트 총평 칸 저장(from·충돌 창·담당 강사 403 안내)·작업공간 이름 · 담당 강사 남의 칸 잠금·서버 거절 안내 · 4-A 검수 낮음 2건(반 0 → 커트라인 다시 읽기, 409 뒤 저장 표시).
// 자료는 서버 기능으로 넣는다(가상 자료, 실제 학생 아님). 파일마다 DB 를 비우고(resetDb) 스스로 만든다.
// SHOTS_4B=<폴더> 이면 마지막 시험이 평가 7화면을 1440·1280·390 너비로 찍는다(사람이 눈으로 확인하는 사진).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { okIfAsked } from "./ask_ok";
import { failShown } from "./toast_kit";
import { auditPrint } from "./print_audit";
import { SHEET_MODES } from "./sheet_rules";
const PRINT_OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const dlg = (page: Page) => page.locator("dialog[open]");
const conflictBox = (page: Page) => page.locator("dialog[open]", { has: page.getByTestId("class-conflict") });
const savest = (page: Page) => page.locator(".hsave .savest");
const T1 = "t4b1@test.kr";
const T2 = "t4b2@test.kr"; // 성적 열람 전용 · 가상강사이와 연결
const side = (page: Page) => page.getByLabel("실전특강 화면");
/** PR 사진(docs/화면_기준.md): 1707x897 로 찍고 원래 크기로. 작업공간 이름은 가림 */
async function prShot(page: Page, name: string): Promise<void> {
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/pr/890/${name}.png`, mask: [page.getByText(S.ws), page.locator(".brand-top"), page.locator(".top .ws, .top .ws-pick, .top .wsname")] });
  await page.setViewportSize(was);
}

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
const res = (page: Page, action: string) => page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === action);
async function as(page: Page, email: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}
const owner = (page: Page, path: string) => as(page, "owner@test.kr", "원장", path);

test("준비: 가상 과정·반·선생님·학생·평가 회차 3주·성적을 서버 기능으로 넣기", async ({ request }) => {
  test.setTimeout(90_000); // 주 3개 넣기(weekSave)가 더해짐
  S.owner = await token(request, "owner@test.kr");
  await token(request, T1);
  await call(request, "userSave", { email: T1, name: "가상강사일", status: "approved",
    memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }, { workspace_id: "weiz", area: "students", role: "viewer" }] });
  await call(request, "staffSave", { name: "가상강사일", email: T1 });
  await token(request, T2);
  await call(request, "userSave", { email: T2, name: "가상강사이", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  await call(request, "staffSave", { name: "가상강사이", email: T2 });
  await call(request, "classSetup", { kind: "course", name: "가상 평가과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 4B", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const n of ["가반", "나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; [S.A, S.B] = m.classes.map((c: J) => c.id);
  S.alg = m.subjects.find((x: J) => x.name === "대수").id; S.phy = m.subjects.find((x: J) => x.name === "물리").id;
  S.t1 = m.staff.find((x: J) => x.name === "가상강사일").id; S.t2 = m.staff.find((x: J) => x.name === "가상강사이").id;
  const base = { course_id: S.course, ...SHEET_MODES, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  await call(request, "rulesSave", { ...base, mock_default: { [S.alg]: 40, [S.phy]: 30 } });
  // 평가 회차 3주(토 = 대수, 일 = 물리). 가반 대수는 가상강사일, 나머지는 가상강사이
  S.sess = [];
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) {
    const sun = `2026-03-${String(Number(d.slice(8)) + 1).padStart(2, "0")}`;
    const a = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true,
      cells: [{ class_id: S.A, subject_id: S.alg, staff_id: S.t1 }, { class_id: S.B, subject_id: S.alg, staff_id: S.t2 }] });
    const b = await call(request, "sessionSave", { term_id: S.term, on_date: sun, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true,
      cells: [{ class_id: S.A, subject_id: S.phy, staff_id: S.t2 }, { class_id: S.B, subject_id: S.phy, staff_id: S.t2 }] });
    S.sess.push({ alg: a.sessions.find((x: J) => x.on_date === d).id, phy: b.sessions.find((x: J) => x.on_date === sun).id });
  }
  // 주간 기록의 주(수학 주차 이름 = 회차 week_label — weekSave 가 같은 이름의 회차를 그 주에 붙임)
  S.wk = [];
  for (const i of [0, 1, 2]) S.wk.push((await call(request, "weekSave", { term_id: S.term, category: "수학", label: `${i + 1}주` })).weeks.find((x: J) => x.category === "수학" && x.label === `${i + 1}주`).id);
  S.stu = {};
  for (const [n, k] of [["가상가일", S.A], ["가상가이", S.A], ["가상나일", S.B]] as [string, number][]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: k });
    S.stu[n] = s.id;
  }
  const P: Record<string, number[]> = { 가상가일: [90, 85, 80], 가상가이: [60, 55, 50], 가상나일: [75, 70, 78] };
  for (const [w, x] of S.sess.entries()) {
    for (const [cls, names] of [[S.A, ["가상가일", "가상가이"]], [S.B, ["가상나일"]]] as [number, string[]][]) {
      const paste = (session_id: number, field: string, f: (n: string) => unknown) =>
        call(request, "recordsPaste", { session_id, class_id: cls, field, rows: names.map((n) => ({ student_id: S.stu[n], value: f(n) })) });
      await paste(x.alg, "mock", (n) => Math.round(40 * P[n][w] / 100));
      await paste(x.phy, "mock", (n) => Math.round(30 * P[n][w] / 100));
      await paste(x.alg, "test", (n) => P[n][w]);
      await paste(x.alg, "hw", (n) => (P[n][w] >= 70 ? "A" : "D"));
    }
  }
  // 실전특강 시험 = 학기에 이은 모의고사(총괄 결정 12-19): 수업 칸 원점수와 같은 값을 주마다 한 회로(리포트 1차 = 3회)
  for (const [w, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) {
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2093, round: w + 1, date: d, mathMax: 40, sciMax: 30,
      rows: Object.keys(P).map((n) => ({ student_id: S.stu[n], m: Math.round(40 * P[n][w] / 100), s: Math.round(30 * P[n][w] / 100) })) });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  S.ws = (await call(request, "me")).workspaces.find((w: J) => w.id === "weiz").name;
});

// 옛 성적 입력 · 입력 현황 = 주간 기록(짜임 1절, 총괄 결정 msg_4a25120fc931). 옛 주소는 같은 뜻의 보기로 간다.
// 위클리테스트 · 평가 원점수 칸은 이 화면에 없다(평가 화면으로 — 다음 차례). 칸 저장 · 바뀐 내역 · 잠금은 과제 칸으로 본다.
test("주간 기록 › 주간 입력: 주·반·과목은 조건 줄 고르기 · 한국어 칸 이름 · Enter·화살표 이동 · 학생 상세 링크 · 붙여넣기는 창 · [바뀐 내역] 되돌리기", async ({ page }) => {
  await owner(page, `input/${S.sess[0].alg}/${S.A}`);
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`week/now/${S.A}/${S.alg}/${S.wk[0]}$`));
  const cond = page.locator(".cond");
  await expect(cond.getByLabel("주", { exact: true })).toBeVisible();
  await expect(cond.getByLabel("반", { exact: true })).toHaveValue(String(S.A));
  await expect(cond.getByLabel("과목", { exact: true })).toHaveValue(String(S.alg));
  await expect(page.locator(".content .pickbar .seg")).toHaveCount(0); // 본문에 고르기 줄이 따로 없다
  await expect(page.getByLabel("hw", { exact: true })).toHaveCount(0); // 영어 칸 이름 없음
  const ga = page.locator("table.wk tbody tr", { hasText: "가상가일" });
  await expect(ga.getByRole("link", { name: "가상가일" })).toHaveAttribute("href", new RegExp(`class/${S.stu["가상가일"]}$`));
  // Enter = 아래 학생 같은 칸 · → = 같은 줄 다음 칸
  await page.getByLabel("가상가이 태도 지적").focus(); // 가나다 순: 가상가이 → 가상가일
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("가상가일 태도 지적")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("가상가일 노트 미흡")).toBeFocused();
  await page.getByLabel("가상가일 교재 미지참").focus();
  await page.keyboard.press("ArrowRight"); // 체크 칸에서도 옆 칸으로
  await expect(page.getByLabel("가상가일 태도 지적")).toBeFocused();
  // 칸 저장 → 바뀐 내역에 그 회차·반 기록 → 되돌리기(성적 편집). 과제 칸: 대시보드 값이 바뀌는 칸
  const t = page.getByLabel("가상가일 과제");
  await expect(t).toHaveValue("A");
  // 평가 › 반 명단 대수 칸: 되돌리기 뒤 새로 고침 없이 처음 값으로 돌아와야 한다(검수 M-1, 되돌리기도 다른 화면 다시 읽기 신호)
  const dashCell = page.locator("table.ev tbody tr", { hasText: "가상가일" }).locator("td").nth(6); // 석차 · 이름 · 학교 · 평가 상세 · 관리 대상 · 경보 · 대수
  const toDash = async () => { await side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }).click(); await expect(dashCell).toBeVisible(); };
  const back = async () => { await page.goBack(); await expect(t).toBeVisible(); };
  await toDash();
  const v0 = (await dashCell.textContent())!.trim();
  await back();
  const saved = res(page, "recordSave");
  await t.selectOption("D");
  await saved;
  await expect(savest(page)).toHaveText("저장됨");
  await expect(savest(page)).not.toHaveAttribute("title", /⚠/);
  await toDash();
  await expect(dashCell).not.toHaveText(v0);
  await back();
  const logReq = page.waitForRequest((r) => (r.postDataJSON() as J | null)?.action === "classLog");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  expect((await logReq).postDataJSON()).toMatchObject({ screen: "input", session_id: S.sess[0].alg, class_id: S.A, term_id: S.term });
  const drawer = page.locator("dialog.drawer");
  await expect(drawer).toContainText("주간 기록");
  const row = drawer.locator("tbody tr", { hasText: "A → D" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "되돌리기" }).click();
  await page.locator("dialog[open]", { hasText: "이 내역을 되돌릴까요?" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(page.locator(".toast", { hasText: "되돌렸습니다." })).toBeVisible();
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(t).toHaveValue("A");
  await toDash();
  await expect(dashCell).toHaveText(v0);
  await back();
  // 붙여넣기는 창 안에서(주 단추 [넣기]는 창 안에만)
  await expect(page.locator(".head .btn.pri")).toHaveCount(0);
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  await dlg(page).getByLabel("붙여넣을 항목").selectOption("act");
  await dlg(page).getByLabel("붙여넣을 내용").fill("가상가일\tB");
  await dlg(page).getByRole("button", { name: "넣기", exact: true }).click();
  await expect(dlg(page).locator(".note b", { hasText: "1명에게 넣었습니다(이름으로 맞춤)" })).toBeVisible();
  await dlg(page).getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(page.getByLabel("가상가일 발표")).toHaveValue("3"); // 전에 쓰던 B 를 붙여넣어도 3 으로
  // 다른 주 = 주 고르기 칸(같은 반 · 과목)
  await cond.getByLabel("주", { exact: true }).selectOption(String(S.wk[1]));
  await expect(page).toHaveURL(new RegExp(`week/now/${S.A}/${S.alg}/${S.wk[1]}$`));
});

test("담당 선생님: 남의 칸은 미리 잠그고 까닭 · 내 칸은 저장 · 그사이 남의 칸이 되면 서버 거절(403)을 쉬운 말로", async ({ page, request }) => {
  await as(page, T1, "가상강사일", `input/${S.sess[0].alg}/${S.B}`);
  await expect(page.locator(".callout.warn")).toContainText("가상강사이 선생님 담당입니다");
  await expect(page.locator(".callout.warn")).toContainText("담당하신 반·과목의 칸만 고칠 수 있습니다");
  await expect(page.getByLabel("가상나일 과제")).toBeDisabled();
  await expect(page.getByRole("button", { name: "엑셀에서 붙여넣기" })).toHaveCount(0);
  const dir = process.env.SHOTS_4B;
  if (dir) for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(200); await page.screenshot({ path: `${dir}/input_notmine_${w}.png`, fullPage: true }); }
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.locator(".cond").getByLabel("반", { exact: true }).selectOption(String(S.A));
  const t = page.getByLabel("가상가이 과제");
  await expect(t).toBeEnabled();
  await t.selectOption("B");
  await expect(savest(page)).toHaveText("저장됨");
  // 화면을 연 뒤 원장이 그 칸 강사를 바꿈 → 화면은 아직 내 칸으로 앎 → 서버가 403 not_mine → 쉬운 말 알림, 칸은 서버 값으로
  await call(request, "sessionCellSave", { term_id: S.term, session_id: S.sess[0].alg, class_id: S.A, field: "staff_id", value: S.t2, from: S.t1 });
  await t.selectOption("C");
  await expect(page.locator(".toast.bad", { hasText: "가상가이 과제: 담당하신 반·과목의 칸만 고칠 수 있습니다" })).toBeVisible();
  await expect(t).toHaveValue("B");
  await call(request, "sessionCellSave", { term_id: S.term, session_id: S.sess[0].alg, class_id: S.A, field: "staff_id", value: S.t1, from: S.t2 });
});

test("성적 열람 전용 선생님: 남의 칸을 열어도 담당 안내 배너는 없다(원래 고칠 수 없음, 검수 L-1)", async ({ page }) => {
  await as(page, T2, "가상강사이", `input/${S.sess[0].alg}/${S.A}`);
  await expect(page.getByLabel("가상가일 과제")).toBeDisabled();
  await expect(page.locator(".callout.warn")).toHaveCount(0);
});

test("주간 기록 › 입력 현황: 목록 표 · 담당 강사는 처음에 '내 수업만' · 칸 머리에 담당 · 백업 단추는 관리 권한만", async ({ page }) => {
  await as(page, T1, "가상강사일", "status");
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  const cond = page.locator(".cond");
  await expect(cond.getByRole("tab", { name: "안 쓴 곳 보기", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(cond.getByLabel("누구 수업", { exact: true })).toHaveValue("mine");
  const table = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect(table).toBeVisible();
  await expect(table.locator("thead th")).toHaveText(["주차", "시작 날짜", "때", "가반 대수"]);
  await expect(table.locator("thead th").nth(3)).toHaveAttribute("title", "가상강사일");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await cond.getByLabel("누구 수업", { exact: true }).selectOption("all");
  await expect(table.locator("thead th")).toHaveCount(7); // 주차 · 시작 날짜 · 때 + 가반·나반 × 대수·물리
  await prShot(page, "week-status");
  await expect(page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기", exact: true })).toHaveCount(0); // 백업은 관리 권한만
  await table.locator("tbody tr").first().getByRole("link").first().click();
  await expect(cond.getByRole("tab", { name: "한 주씩 쓰기", exact: true })).toHaveAttribute("aria-selected", "true");
  await prShot(page, "week-input");
});

test("평가 › 반 명단: 커트라인 표 없음·모의고사 바로가기 · 지망 칸 저장(from) · 충돌 창 · [바뀐 내역] · 학생 이름 링크", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, `dash/${S.A}`);
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  const rows = page.locator("table.ev tbody tr");
  const sheet = page.locator("dialog.ev-sheet");
  await rows.filter({ hasText: "가상가이" }).locator('[data-act="detail"]').click(); // 학생 상세 = 평가 상세 칸의 [보기](줄 누르기 없음 — 짜임 승인 12-20)
  await expect(sheet.locator(".dh .note")).toContainText("가상가이");
  await expect(sheet.locator(".tbox", { hasText: "영재학교" }).locator("input")).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "모의고사 설정·종합성적" })).toHaveAttribute("href", /#\/weiz\/mock$/); // 커트라인은 모의고사 설정에서(짜임 글 4-2)
  await page.getByLabel("1지망").selectOption({ label: "서울과학고" });
  await expect(savest(page)).toHaveText("저장됨");
  expect(got.find((b) => b.action === "hopeSave")).toMatchObject({ field: "hope1", value: "서울과학고", from: "" });
  await expect(page.getByLabel("1지망")).toHaveValue("서울과학고"); // 커트라인이 없어 목록 지망 칸은 '-'
  // 그사이 다른 분이 바꿈 → 충돌 창 → 그대로 두기 = 다른 분 값
  await call(request, "hopeSave", { term_id: S.term, student_id: S.stu["가상가이"], field: "hope1", value: "경기과학고", from: "서울과학고" });
  await page.getByLabel("1지망").selectOption({ label: "대구과학고" });
  await expect(conflictBox(page)).toContainText("경기과학고");
  await conflictBox(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(page.getByLabel("1지망")).toHaveValue("경기과학고");
  await page.keyboard.press("Escape"); // 머리의 [바뀐 내역]은 옆 창을 닫은 뒤(옆 창 위에 옆 창을 띄우지 않음)
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody")).toContainText("1지망");
  await page.locator("dialog.drawer").getByRole("button", { name: "닫기", exact: true }).click();
  // 이름 링크는 학생 요약 옆 창(다른 메뉴 표와 같음, #204 검수 6) — 종합 [보기](학생 상세 옆 창)와 따로, 주소 그대로 · 거기서 [학생 화면 열기]
  const url = page.url();
  await rows.filter({ hasText: "가상가일" }).getByRole("link", { name: "가상가일", exact: true }).click();
  await expect(page.getByTestId("stu-sheet")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "학생 상세" })).toHaveCount(0);
  expect(page.url()).toBe(url);
  await page.getByRole("dialog").getByRole("link", { name: "학생 화면 열기" }).click();
  await expect(page).toHaveURL(new RegExp(`/${S.stu["가상가일"]}`));
});

// #203 확인 검수: 옆 창이 열린 채 다른 반 학생 주소로 옮기면(즐겨찾기·주소 붙여넣기·뒤로 가기) 닫히는 창이 그 이동을 무르지 않음 — 눌러 연 창·주소로 연 창 둘 다
test("평가 › 반 명단 옆 창이 열린 채 다른 반 학생 주소로: 주소는 그대로 그 반 학생 · 그 반 창이 열림(눌러 연 창 · 주소로 연 창)", async ({ page }) => {
  const sheet = page.locator("dialog.ev-sheet"), sub = sheet.locator(".dh .note");
  const toB = `#/weiz/class/${S.term}/dash/${S.B}/${S.stu["가상나일"]}`;
  const atB = new RegExp(`/dash/${S.B}/${S.stu["가상나일"]}$`);
  // 눌러 연 창
  await owner(page, `dash/${S.A}`);
  await page.locator("table.ev tbody tr").filter({ hasText: "가상가이" }).locator('[data-act="detail"]').click();
  await expect(sub).toContainText("가상가이");
  await page.evaluate((h) => { location.hash = h; }, toB);
  await expect(sub).toContainText("가상나일");
  await page.waitForTimeout(500); // 되돌리는 이동(뒤로)이 있었다면 여기서 났을 것
  await expect(page, "눌러 연 창이 닫혀도 옮긴 주소 그대로").toHaveURL(atB);
  await expect(sub).toContainText("가상나일");
  // 주소로 연 창
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.A}/${S.stu["가상가이"]}`);
  await expect(sub).toContainText("가상가이");
  await page.evaluate((h) => { location.hash = h; }, toB);
  await expect(sub).toContainText("가상나일");
  await page.waitForTimeout(500);
  await expect(page, "주소로 연 창이 닫혀도 옮긴 주소 그대로(앞 반 목록 주소로 덮지 않음)").toHaveURL(atB);
  await expect(sub).toContainText("가상나일");
});

test("학생 리포트: 반·차수는 조건 줄 · 학생은 목록 → 보기 창(작업공간 이름·출력물 틀) · 고치러 가기 = 총평 옆 창 · 총평 칸 저장(from)·충돌 창", async ({ page, request }) => {
  const got = spy(page);
  await owner(page, `report/${S.A}/1`);
  await expect(page.getByRole("heading", { name: "학생 리포트" })).toBeVisible();
  const cond = page.locator(".cond");
  await expect(page.locator(".head .hfacts")).toHaveText(/^리포트 1차 · /); // 어느 리포트인지는 제목 옆(고르는 곳은 만든 리포트 목록)
  await expect(cond.getByRole("link", { name: "만든 리포트 목록" })).toBeVisible();
  await expect(cond.getByLabel("학생")).toHaveCount(0); // 학생은 목록에서 고른다
  await expect(page.locator(".head .btn.pri")).toHaveText("고른 학생 인쇄");
  await expect(page.locator(".head .btn.pri")).toBeDisabled();
  await expect(page.locator(".content .pickbar")).toHaveCount(0);
  const row = page.locator(".rp-list tbody tr", { hasText: "가상가이" });
  await row.getByRole("button", { name: "가상가이 리포트 보기", exact: true }).click();
  const dlg = page.locator("dialog.pv");
  await expect(dlg.locator(".namebox")).toHaveText("가상가이");
  await expect(dlg.locator(".rp-page")).toHaveCount(3);
  await expect(dlg.locator(".paper-org").first()).toHaveText(S.ws);
  await prShot(page, "report-view");
  await expect(dlg.locator(".paper-info").first()).toContainText("가상 평가과정");
  await expect(dlg.locator(".paper-f span").last()).toHaveText(S.ws);
  await expect(dlg.locator(".rp-sum textarea")).toHaveCount(0); // 보기 창은 읽기·인쇄만
  await expect(page).toHaveURL(new RegExp(`report/${S.A}/1\\?o=${S.stu["가상가이"]}$`));
  await dlg.getByRole("button", { name: "총평·계획 쓰기" }).click();
  await expect(page.locator("dialog.pv")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`report/${S.A}/1$`));
  // 총평: 다른 분이 먼저 저장 → 충돌 창 → 내 값으로 바꾸기
  await call(request, "reportTextSave", { term_id: S.term, student_id: S.stu["가상가이"], k: 1, body: "다른 분 총평", from: "" });
  const ta = page.locator("dialog.sheet .rp-sum textarea");
  await ta.fill("내 총평");
  await ta.press("Tab");
  await expect(conflictBox(page)).toContainText("다른 분 총평");
  const again = res(page, "reportTextSave");
  await conflictBox(page).getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await again;
  await expect(savest(page)).toHaveText("저장됨");
  const sent = got.filter((b) => b.action === "reportTextSave");
  expect(sent[0]).toMatchObject({ body: "내 총평", from: "" });
  expect(sent[1]).toMatchObject({ body: "내 총평", from: "다른 분 총평" });
  await page.reload();
  await page.locator(".rp-list tbody tr", { hasText: "가상가이" }).getByRole("button", { name: /총평·계획 쓰기$/ }).click(); // 칸 이름 = 고치기(0044 — 총평 · 실행 계획 옆 창 하나)
  await expect(page.locator("dialog.sheet .rp-sum textarea")).toHaveValue("내 총평");
  await expect(page.locator("dialog.sheet .rp-tools")).toContainText("저장된 총평");
});

test("학생 리포트: 담당 강사가 맡지 않은 반 학생 총평은 서버가 막고(403) 쉬운 말로", async ({ page }) => {
  await as(page, T1, "가상강사일", `report/${S.B}/1`);
  await page.locator(".rp-list tbody tr", { hasText: "가상나일" }).getByRole("button", { name: /총평·계획 쓰기$/ }).click(); // 칸 이름 = 고치기(0044 — 총평 · 실행 계획 옆 창 하나)
  const ta = page.locator("dialog.sheet .rp-sum textarea");
  await ta.fill("남의 반 총평");
  await ta.press("Tab");
  await expect(failShown(page).filter({ hasText: "담당하신 반·과목의 칸만 고칠 수 있습니다" })).toHaveCount(1);
  await expect(ta, "거절돼도 쓴 글이 남음(틀80)").toHaveValue("남의 반 총평");
  await expect(page.locator("dialog.sheet").getByTestId("kept-why")).toContainText("담당하신 반·과목의 칸만 고칠 수 있습니다");
  await page.reload();
  await page.locator(".rp-list tbody tr", { hasText: "가상나일" }).getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  await expect(ta, "서버에는 들어가지 않음").toBeVisible();
  await expect(ta).not.toHaveValue("남의 반 총평");
});

test("학생 리포트 출력물 머리: 출력물 로고가 있으면 그림, 없으면 글자 W(덧붙임 8-3) · 고른 학생 인쇄는 학생마다 3쪽", async ({ page, request }) => {
  // 시험 안에서 만든 1×1 점 PNG(실제 로고 아님)
  const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  await call(request, "brandSave", { slot: "doc", data: dot });
  try {
    await owner(page, `report/${S.A}/1`);
    await page.locator(".rp-list button.pv-open").first().click();
    await expect(page.locator("dialog.pv .rp-page .paper-logo").first()).toHaveAttribute("src", `data:image/png;base64,${dot}`);
    await expect(page.locator("dialog.pv .rp-page .paper-mark")).toHaveCount(0);
  } finally { await call(request, "brandClear", { slot: "doc" }); }
  await page.reload();
  await expect(page.locator("dialog.pv .rp-page")).toHaveCount(3); // 새로 고침 = 같은 창
  await expect(page.locator("dialog.pv .rp-page .paper-mark").first()).toHaveText("W");
  const pv = process.env.SHOTS_DIR; // 사람이 눈으로 보는 사진: 보기 창 1440 · 390 · 390 뒤 학생
  if (pv) {
    const still = () => page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
    await still(); await page.screenshot({ path: `${pv}/pv10_리포트_보기창_1440.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await page.locator("dialog.pv .rp-page").first().boundingBox())?.width ?? 999).toBeLessThanOrEqual(390);
    await still(); await page.screenshot({ path: `${pv}/pv11_리포트_보기창_390.png` });
    const next = page.locator("dialog.pv").getByRole("button", { name: "다음 학생 ▶" });
    if (await next.isEnabled()) { await next.click(); await page.waitForTimeout(300); await page.screenshot({ path: `${pv}/pv12_리포트_보기창_390_뒤학생.png` }); }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  const boxes = page.locator(".rp-list tbody input[type=checkbox]");
  const n = Math.min(2, await boxes.count());
  for (let i = 0; i < n; i++) await boxes.nth(i).check();
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator(".head .btn.pri").click();
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(3 * n);
  await expect(page, "인쇄 창 PDF 파일 이름 = 출력물 이름(둘러보기 12-17)").toHaveTitle(/^\[학습 성취 분석 리포트\] /);
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(3 * n);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
});

test("평가 › 관리 대상(옛 집중관리·과목 경보)·실전특강 성적표: 고르기는 조건 줄 · 처리할 것 복사는 머리 · 학생 이름 링크 · 그림 문자 없음 · 옛 주소", async ({ page }) => {
  await owner(page, "care/class/all?f=all");
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  const cond = page.locator(".head .cond");
  await expect(cond.getByRole("tab", { name: "관리 대상" })).toHaveAttribute("aria-selected", "true");
  await expect(cond.getByLabel("볼 때", { exact: true }), "점수는 반 명단과 같은 학기 처음 ~ 오늘 하나뿐(원장님 12-31)").toHaveCount(0);
  await expect(page.locator(".content .pickbar")).toHaveCount(0);
  await expect(page.locator("table.fu").first().locator("a[data-sheet]").first()).toHaveAttribute("href", /\/class\/[0-9a-f-]{36}$/); // 학생 한 명 화면의 [실전특강] 탭(차례 4-2)
  await expect(cond.getByLabel("반", { exact: true }).locator("option", { hasText: "가반" })).toHaveCount(1);
  await cond.getByLabel("모아 보기", { exact: true }).selectOption("teacher");
  await expect(page).toHaveURL(/\/care\/teacher\/all\?/);
  await expect(cond.getByLabel("선생님", { exact: true })).toBeVisible();
  await expect(page.locator(".content .seg[aria-label='교사']")).toHaveCount(0);
  await expect(page.locator(".head").getByRole("button", { name: "처리할 것 복사" })).toBeVisible();
  await expect(page.locator(".content")).not.toContainText("🔔");

  // 옛 집중관리 · 과목 경보 주소(즐겨찾기 · 홈 카드)는 관리 대상의 같은 묶음으로
  await page.goto(`/#/weiz/class/${S.term}/alerts/class`);
  await expect(page).toHaveURL(/\/care\/class\/all\?f=open$/);
  await page.goto(`/#/weiz/class/${S.term}/focus/class`);
  await expect(page).toHaveURL(/\/care\/class\/all\?f=open$/);
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();

  // 옛 실전특강 성적표 주소는 모의고사로 간다(성적표·종합성적은 모의고사 한 곳 — 짜임 글 3절)
  await page.goto(`/#/weiz/class/${S.term}/mock`);
  await expect(page).toHaveURL(/#\/weiz\/mock$/);
});

test("4-A 검수 낮음: 반 0개 → 기준 탭 → 반 추가 → 돌아와도 학기 모의고사 칸이 멈추지 않음 · 409 뒤 '바뀐 기준 불러오기'면 저장 표시를 비움", async ({ page, request }) => {
  await call(request, "classSetup", { kind: "course", name: "가상 빈과정" });
  const m = await call(request, "classMeta");
  const c = m.courses.find((x: J) => x.name === "가상 빈과정").id;
  await call(request, "classSetup", { kind: "term", course_id: c, name: "[시험] 빈", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  const term = (await call(request, "classMeta")).terms.find((t: J) => t.course_id === c).id;
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${term}/rules`);
  const cut = page.locator(".card:not([data-card=report-periods])", { hasText: "평가 · 리포트에 드는 모의고사" }) // 리포트 카드 글에도 "이 학기 평가에 넣은 모의고사"가 있음(0044);
  await expect(cut).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다");
  await page.getByRole("tab", { name: "과정·반" }).click();
  await page.locator(".card", { has: page.getByRole("heading", { name: "반", exact: true }) }).getByRole("button", { name: "+ 반 추가" }).click();
  await dlg(page).getByLabel("이름", { exact: true }).fill("빈과정반");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await page.getByRole("tab", { name: "평가·경보 기준" }).click();
  await expect(cut).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다");
  await expect(cut.locator(".loading")).toHaveCount(0);
  // 409: 연 뒤에 다른 분이 기준을 바꿈 → 바뀐 기준 불러오기 → 머리 '저장 안 됨'이 남지 않음
  const now = (await call(request, "rulesGet", { course_id: c })).rules;
  // 항목 가중치 합은 100 이어야 저장됨(rulesSave) — 테스트를 바꾼 만큼 모의(API)·과제(화면)에서 빼고 더해 합 100 을 지킨다
  await call(request, "rulesSave", { course_id: c, ...now, weights: { ...now.weights, test: 33, mock: now.weights.mock + now.weights.test - 33 } });
  const w = page.locator("label", { hasText: "위클리테스트" }).locator("input");
  await w.fill("25");
  await page.getByLabel("과제", { exact: true }).fill(String(now.weights.hw + now.weights.test - 25));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okIfAsked(page, "평가·경보 기준 바꾸기", "바꾸기");
  const ask = page.locator("dialog[open]", { hasText: "다른 분이 먼저 바꿨습니다" });
  await ask.getByRole("button", { name: "바뀐 기준 불러오기" }).click();
  await expect(w).toHaveValue("33");
  await expect(savest(page)).toHaveCount(0);
});

test("사진: 평가 화면(1440·1280·390) · 주간 기록 바뀐 내역 옆 창", async ({ page }) => {
  const dir = process.env.SHOTS_4B;
  test.skip(!dir, "SHOTS_4B 가 없으면 찍지 않는다");
  await owner(page, "status");
  const snap = async (name: string, w: number) => { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(200); await page.screenshot({ path: `${dir}/${name}_${w}.png`, fullPage: true }); };
  const screens: [string, string, string][] = [
    ["input", `input/${S.sess[0].alg}/${S.A}`, "주간 기록"], ["status", "status", "주간 기록"], ["dash", `dash/${S.A}`, "평가 기록 대시보드"],
    ["report", `report/${S.A}/1`, "학생 리포트"], ["care", "care/class/all", "평가 기록 대시보드"], ["care_t", "care/teacher/all", "평가 기록 대시보드"]];
  for (const [name, path, heading] of screens) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/#/weiz/class/${S.term}/${path}`);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(".loading")).toHaveCount(0);
    for (const w of [1440, 1280, 390]) await snap(name, w);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess[0].alg}/${S.A}`);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer tbody tr").first()).toBeVisible();
  for (const w of [1440, 390]) await snap("drawer_input", w);
});

// 소수 꼬리(보이는 자리만): 서버 셈은 0.1 단위로 끊어 오지만, 받은 값에 꼬리가 있어도 리포트 모의고사 표 칸 · 백분율은 짧게(report_paper.ts mockCell numText)
//   — 응답의 원점수 · 백분율 칸에 2.4000000000000004 · 33.300000000000004 를 넣어 본다(화면만, DB 는 그대로)
test("인쇄물 점검 · 소수 꼬리: 학생 리포트 모의고사 표 칸 · 반 전체 인쇄(A4 미리보기)", async ({ page }) => {
  test.setTimeout(240_000);
  let hit = 0;
  await page.route(API, async (route) => {
    const b = route.request().postDataJSON() as J | null;
    if (b?.action !== "reportData") return route.continue();
    const res = await route.fetch(), j = await res.json() as J;
    for (const r of (j.reports ?? []) as J[]) for (const m of (r.mock ?? []) as J[]) for (const x of m.rows ?? []) if (x.c?.v != null && !x.sum) { x.c.v = 2.4000000000000004; x.c.pct = 33.300000000000004; hit++; }
    await route.fulfill({ response: res, json: j });
  });
  await owner(page, `report/${S.A}/1`);
  const row = page.locator(".rp-list tbody tr", { hasText: "가상가이" });
  await row.getByRole("button", { name: "가상가이 리포트 보기", exact: true }).click();
  const pages = page.locator("dialog.pv .rp-page");
  await expect(pages).toHaveCount(3);
  expect(hit, "응답에 모의고사 원점수 칸이 있음").toBeGreaterThan(0);
  const txt = (await pages.allInnerTexts()).join(" ");
  expect(txt, "소수 꼬리 없음").not.toMatch(/\d\.\d{6,}/);
  expect(txt).toContain("2.4");
  expect(txt).toContain("33.3%");
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  await page.evaluate(() => { window.print = () => {}; });
  const boxes = page.locator(".rp-list tbody input[type=checkbox]");
  for (let i = 0; i < 2; i++) await boxes.nth(i).check();
  await page.locator(".head .btn.pri").click(); // 고른 학생 인쇄
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(6);
  await auditPrint(page, PRINT_OUT, "A_실전특강_학생리포트_고른학생", { allowPages: 6 });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  for (let i = 0; i < 2; i++) await boxes.nth(i).uncheck();
  await page.getByRole("button", { name: "반 전체 인쇄" }).click();
  await auditPrint(page, PRINT_OUT, "A_실전특강_학생리포트_반전체");
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.unroute(API);
});
