// 5회차 PR 5-B 홈 화면 시험: homeData 세 묶음(숫자 카드 · 지금 바로 할 일 · 이어서 하기) · go → 새 주소 변환(전수) ·
// 오른쪽 위 내 계정 메뉴의 내 권한 · 원장/선생님/작업공간 B · 390px 회귀. 자료는 서버 기능으로 넣는 가상 자료(실제 학생 아님).
// SHOTS_5B=<폴더> 이면 원장·선생님·작업공간 B 홈과 내 권한 창을 1440·390 너비로 찍는다(사람이 눈으로 확인하는 사진).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { goHref } from "../../web/src/areas/home/go";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const OUT = process.env.SHOTS_5B;
const shot = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const TEACHER = "t5b1@test.kr";

async function token(rq: APIRequestContext, email: string, name: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 한국 날짜(오늘에서 d일) YYYY-MM-DD — 시험은 언제 돌려도 '오늘까지의 수업'이 있게 날짜를 오늘 기준으로 만든다 */
const day = (d: number) => new Date(Date.now() + 9 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);

async function login(page: Page, email: string, name: string, path = "/#/weiz/home"): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(path);
  await expect(page.locator(".home, .home-none").first()).toBeVisible();
}

test("준비: 가상 계정·과정·학기·반·시간표·학생을 서버 기능으로 넣기", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await token(request, "wait5b@test.kr", "가상신청자"); // 승인 대기 1명
  await call(request, "userSave", { email: TEACHER, name: "가상강사오", status: "approved", memberships: [
    { workspace_id: "weiz", area: "class", role: "editor" }, { workspace_id: "weiz", area: "scores_weekly", role: "editor" },
    { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
  await call(request, "staffSave", { name: "가상강사오", email: TEACHER });
  await call(request, "classSetup", { kind: "course", name: "가상 실전과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 5B", starts_on: day(-60), ends_on: day(60) });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "A반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = m.subjects[0].id;
  S.staff = m.staff.find((x: J) => x.name === "가상강사오").id;
  const cells = [{ class_id: S.cls, subject_id: S.sub, staff_id: S.staff }];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells });
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: day(-7), start_t: "10:00", end_t: "12:00", week_label: "1주", cells });
  S.sess = t.sessions[0].id;
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주" }); // 주간 기록의 주(회차 week_label 과 같은 이름)
  const s = await call(request, "studentSave", { name: "가상학생오" });
  S.stu = s.id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
  await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
});

test("원장 홈: 할 일 묶음(급한 정도·건수)·카드의 갈 곳·이어서 하기(할 일 칸 높이만큼 + 더 보기/접기), 누르면 그 화면으로", async ({ page, request }) => {
  await login(page, "owner@test.kr", "원장");
  // 할 일을 센 카드(승인 대기·실전특강 미입력·과목 경보·집중관리)는 같은 수가 할 일 묶음에 있어 현황 카드로 두지 않는다(항목 117 B — 같은 정보 한 곳)
  await expect(page.locator(".hm-prog .pg", { hasText: /승인 대기 계정|주간 기록 안 쓴 수업|처리할 경보|관리 대상 학생/ })).toHaveCount(0); // 할 일이 아닌 카드는 진행 판 줄의 수 하나 판(.pg-one — 따로 현황 상자 없음, 총괄 결정 msg_b381a217f346)
  // 서버가 주는 카드의 갈 곳은 그대로(화면에 카드로 두지 않아도 go 변환은 같음 — 아래 go 전수 시험)
  const cards = (await call(request, "homeData")).cards as J[];
  const href = (key: string) => goHref("weiz", cards.find((c) => c.key === key)!.go);
  expect(href("pending")).toBe("#/weiz/admin/users");
  expect(href("weekly_missing")).toBe(`#/weiz/class/${S.term}/status?only=0`); // 원장 = 모든 칸(홈이 센 범위를 주소에, 누름 점검 #10)
  expect(href("weekly_alerts")).toBe(`#/weiz/class/${S.term}/alerts/all`); // 선생님 연결 없는 원장 → 전체 현황(누름 점검 #10)
  expect(href("weekly_focus")).toMatch(new RegExp(`^#/weiz/class/${S.term}/focus/class\\?k=\\d+$`)); // 원장 → 반별 + 센 리포트 구간(같은 꼴 2)
  expect(cards.find((c) => c.key === "weekly_missing")!.value).toBe(1);
  // 할 일: 승인 대기(신청자 이름 · 급함) · 성적 미입력(밀린 입력 · 그 반·과목·회차 칸으로 바로)
  const pend = page.locator('.ht-g[data-key="pending"]');
  await expect(pend).toContainText("가상신청자");
  await expect(pend).toHaveAttribute("data-u", "bad");
  await expect(pend.locator(".ht-u")).toHaveText("급함");
  await expect(pend.locator(".ht-n")).toHaveText("1개"); // 세는 말 = 같은 것을 센 카드(승인 대기 계정 1개)와 같게(홈·관리 둘러보기)
  // 줄이 다 보이면(건수 = 보이는 줄) '모두 보기'를 두지 않는다(총괄 12-19 H7) — 그 화면으로는 줄을 눌러 간다
  await expect(pend.locator(".ht-more")).toHaveCount(0);
  await expect(pend.locator(".ht-list a").first()).toHaveAttribute("href", /^#\/weiz\/admin\/users\?at=\d+$/);
  const miss = page.locator('.ht-g[data-key="weekly_missing"]');
  await expect(miss.locator(".ht-u")).toHaveText("밀린 입력"); // 준비한 수업은 이레 전뿐 — 이번 주(월~일)에는 수업이 없다
  await expect(miss.locator(".ht-list a")).toHaveCount(1);
  await expect(miss.locator(".ht-list a")).toContainText("A반 대수");
  await expect(miss.locator(".ht-list a")).toHaveAttribute("href", `#/weiz/class/${S.term}/input/${S.sess}/${S.cls}`);
  await expect(miss.locator(".ht-more")).toHaveCount(0); // 1건 = 보이는 줄 1(H7)
  // 이어서 하기(서버 최대 12건): 할 일 칸 높이에 들어가는 만큼만, 나머지는 [더 보기 (n건)] — 그 자리에서 펼치고 [접기](다른 화면으로 가는 '모두 보기 ›'와 다른 글자)
  const all = (await call(request, "homeData")).recent as J[];
  expect(all.length).toBeGreaterThan(0);
  expect(all.length).toBeLessThanOrEqual(12);
  // 숨긴 줄은 hidden 으로 그려 둔다(빈 곳 채우기가 그 높이를 잼 — 총괄 051252 새1) → 보이는 줄만 셈. 채우기는 그린 뒤 몇 번 이어지므로 줄 수가 멈출 때까지 기다림
  const rec = page.locator(".hr-list li:not([hidden]) a");
  let shown = -1;
  await expect.poll(async () => { const n = await rec.count(); const same = n === shown; shown = n; return same; }, { intervals: [300] }).toBe(true);
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThanOrEqual(all.length);
  for (const h of await rec.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))) expect(h).toMatch(/^#\/weiz\/(students|class|mock|naesin|record)(\/|\?|$)/);
  const more = page.locator(".home-recent .hr-more");
  // 줄 높이는 모두 같다(긴 줄만 꺾여 높아지지 않게 — 총괄 결정 12-24). 폭이 달라도
  for (const w of [1707, 1440]) {
    await page.setViewportSize({ width: w, height: 897 });
    const hs = await page.locator(".hr-list li:not([hidden])").evaluateAll((x) => x.map((e) => e.getBoundingClientRect().height));
    expect(Math.max(...hs) - Math.min(...hs), `이어서 하기 줄 높이 ${w}: ${hs}`).toBeLessThan(1.5);
  }
  if (shown < all.length) {
    await expect(more).toHaveText(`더 보기 (${all.length - shown}건)`);
    await more.click();
    await expect(rec).toHaveCount(all.length);
    await expect(more).toHaveText("접기");
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await more.click();
    await expect(rec).toHaveCount(shown);
    await expect(more).toHaveText(`더 보기 (${all.length - shown}건)`);
  } else await expect(more).toHaveCount(0);
  await expect(page.locator(".main")).not.toContainText("준비 중");
  await expect(page.locator(".main")).not.toContainText("옮기는 중");
  await shot(page, "01_원장_홈_1440");
  // 할 일 줄을 누르면 그 칸의 주간 기록(옛 성적 입력 주소 → 그 회차가 든 주 · 그 반 · 그 과목)
  await miss.locator(".ht-list a").click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/week/now/${S.cls}/${S.sub}/\\d+$`));
  await expect(page.locator(".head h1")).toHaveText("주간 기록");
  // 승인 대기 줄을 누르면 계정·권한
  await page.goto("/#/weiz/home");
  await page.locator('.ht-g[data-key="pending"] .ht-list a').first().click();
  await expect(page).toHaveURL(/#\/weiz\/admin\/users$/);
  await expect(page.getByRole("row", { name: /wait5b@test\.kr/ })).toBeVisible();
});

test("선생님 홈: 내 담당 할 일 · 기록 학생은 남색 상자 · 학생 카드의 갈 곳 → 학생 명단 연도 그대로 · 내 권한은 영역마다", async ({ page, request }) => {
  await login(page, TEACHER, "가상강사오");
  // 학생 수는 진행이 아니라 기록 학생 상자 · 할 일을 센 카드는 할 일 묶음으로(항목 117 — 같은 정보 한 곳). 현황 카드로 남는 것이 없음
  await expect(page.locator(".home .kpis")).toHaveCount(0); // 현황 상자 없음 — 남는 카드는 진행 판 줄의 판으로(총괄 결정 msg_b381a217f346)
  await expect(page.locator(".hm-prog .pg", { hasText: /승인 대기 계정|주간 기록 안 쓴 수업|처리할 경보|관리 대상 학생|생기부 · 진단할 학생/ })).toHaveCount(0);
  await expect(page.locator(".hm-prog .pg.roster")).toContainText("기록 학생"); // 기록 학생 수는 남색 상자 한 곳(총괄 12-19 H8 — 인사말 줄 덧글에서 옮김)
  await expect(page.locator(".head .hm-day")).not.toContainText("기록 학생");
  const tt = await token(request, TEACHER, "가상강사오");
  const home = await (await request.post(API, { headers: { origin: WEB }, data: { action: "homeData", token: tt, ws: "weiz" } })).json();
  // 서버 카드 차례·내용은 그대로(학생 카드 · 실전특강 카드 '내 담당')
  expect((home.cards as J[]).map((c) => c.key)).toContain("students");
  expect((home.cards as J[]).find((c) => c.key === "weekly_missing")!.note).toContain("내 담당");
  expect((home.cards as J[]).some((c) => c.key === "pending")).toBe(false);
  await expect(page.locator('.ht-g[data-key="pending"]')).toHaveCount(0);
  await expect(page.locator('.ht-g[data-key="weekly_missing"] .ht-list a')).toHaveAttribute("href", `#/weiz/class/${S.term}/input/${S.sess}/${S.cls}`);
  await shot(page, "03_선생님_홈_1440");
  // 내 권한(원장 아님): 쓸 수 있는 영역마다 권한 단계, 관리 메뉴 없음
  await page.getByRole("button", { name: "내 계정" }).click();
  const perm = page.locator(".top .me .pop .myperm");
  await expect(perm).not.toContainText("전체 권한");
  await expect(perm.locator('li[data-area="scores_weekly"]')).toContainText("입력");
  await expect(perm.locator('li[data-area="class"]')).toContainText("보기·입력");
  await expect(perm.locator('li[data-area="students"]')).toContainText("열람");
  await expect(perm.locator('li[data-area="students"]')).toContainText("전체 센터");
  await expect(perm.locator("li")).toHaveCount(3);
  await shot(page, "04_선생님_내권한_1440");
  await page.getByRole("button", { name: "내 계정" }).click();
  // 학생 카드의 갈 곳 → 학생 명단, 주소의 연도(?y=)가 명단의 연도 고르기에 그대로
  const h = goHref("weiz", (home.cards as J[]).find((c) => c.key === "students")!.go);
  expect(h).toMatch(/^#\/weiz\/students\?y=[\w]+$/);
  const y = h.split("?y=")[1];
  await page.goto(`/${h}`);
  await expect(page).toHaveURL(new RegExp(`#/weiz/students\\?y=${y}`));
  await expect(page.getByRole("combobox", { name: "연도" })).toHaveValue(y);
  // 처음 들어올 때(새 창) 주소의 연도가 풀리지 않는다: 기본과 다른 '연도 없음'으로 바로 열기
  await page.goto("about:blank");
  await page.goto("/#/weiz/students?y=none");
  await expect(page.getByRole("combobox", { name: "연도" })).toHaveValue("none");
  await expect(page).toHaveURL(/[?&]y=none/);
});

test("작업공간 B 홈: 실전특강·모의고사·입시 없음 · 진행 판은 내신 · 기록 학생은 남색 상자 하나 · 현황 카드는 진행 판·할 일에 없는 것만", async ({ page }) => {
  await login(page, "owner@test.kr", "원장", "/#/yonsei/home");
  // 항목 117 총괄 12-19 H8: 기록 학생 수는 남색 상자 한 곳(제목 줄 덧글에는 없음)
  await expect(page.locator(".hm-prog .pg.roster")).toContainText("기록 학생");
  await expect(page.locator(".head .hm-day")).not.toContainText("기록 학생");
  const progs = await page.locator(".hm-prog .pg:not(.roster)").evaluateAll((ps) => ps.map((p) => p.getAttribute("data-key") ?? ""));
  for (const k of progs) expect(["naesin"], "작업공간 B 진행 판 = 내신만(생기부 진단·실전특강 없음)").toContain(k);
  // 현황 카드: 진행 판(내신 점수 입력)·기록 학생·할 일(승인 대기)에 이미 있는 수는 없음(같은 정보 한 곳 — 항목 117 B)
  const labels = await page.locator(".hm-prog .pg-one .pg-k").allInnerTexts(); // 현황 카드 = 진행 판 줄의 수 하나 판(총괄 결정 msg_b381a217f346)
  expect(labels.length).toBeLessThanOrEqual(4);
  for (const l of labels) expect(["기출 시험", "오늘 일일보고"], l).toContain(l);
  await expect(page.locator(".main")).not.toContainText("실전특강");
  await shot(page, "05_작업공간B_홈_1440");
  await page.getByRole("button", { name: "내 계정" }).click();
  await expect(page.locator(".top .me .pop .myperm")).toContainText("전체 권한 (원장)");
  await page.getByRole("button", { name: "내 계정" }).click();
});

/** homeData 응답을 바꿔 끼운다(화면 변환만 보는 시험) */
async function fakeHome(page: Page, data: J | null): Promise<void> {
  await page.unroute(API);
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "homeData") return r.fallback();
    if (!data) return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 오류" }) });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ws: "weiz", today: day(0), cards: [], todos: [], recent: [], ...data }) });
  });
}

/** 홈을 떠났다가 다시 열기(홈 자료를 새로 받음). 학생 화면이 그려진 것을 본 뒤에 돌아온다 —
 *  주소를 잇달아 두 번 바꾸면 화면이 첫 번째를 보기 전에 다시 홈이라, 홈을 떠난 적이 없는 것이 되어 자료를 새로 받지 않는다(느린 CI 에서 앞 자료가 그대로 남던 까닭) */
async function reHome(page: Page): Promise<void> {
  await page.goto("/#/weiz/students");
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생");
  await page.goto("/#/weiz/home");
}

test("go → 새 주소: 서버가 주는 모든 갈 곳을 지금 화면 주소로(전수)", async ({ page }) => {
  const cases: [J, string][] = [
    [{ menu: "admin", screen: "users" }, "#/weiz/admin/users"],
    [{ menu: "class", screen: "status", params: { term_id: 7 } }, "#/weiz/class/7/status"],
    [{ menu: "class", screen: "alerts", params: { term_id: 7 } }, "#/weiz/class/7/alerts"],
    [{ menu: "class", screen: "alerts", params: { term_id: 7, view: "all" } }, "#/weiz/class/7/alerts/all"],
    [{ menu: "class", screen: "alerts", params: { term_id: 7, view: "teacher" } }, "#/weiz/class/7/alerts/teacher"],
    [{ menu: "class", screen: "alerts", params: { term_id: 7, view: "nope" } }, "#/weiz/class/7/alerts"],
    [{ menu: "class", screen: "focus", params: { term_id: 7, view: "teacher" } }, "#/weiz/class/7/focus/teacher"],
    [{ menu: "class", screen: "focus", params: { term_id: 7, view: "all" } }, "#/weiz/class/7/focus"],
    [{ menu: "class", screen: "status", params: { term_id: 7, view: "all" } }, "#/weiz/class/7/status"],
    [{ menu: "class", screen: "status", params: { term_id: 7, only: "0" } }, "#/weiz/class/7/status?only=0"],
    [{ menu: "class", screen: "alerts", params: { term_id: 7, view: "teacher", t: "s1", f: "open" } }, "#/weiz/class/7/alerts/teacher?t=s1&f=open"],
    [{ menu: "class", screen: "focus", params: { term_id: 7, view: "class", k: "0" } }, "#/weiz/class/7/focus/class?k=0"],
    [{ menu: "class", screen: "focus", params: { term_id: 7 } }, "#/weiz/class/7/focus"],
    [{ menu: "class", screen: "input", params: { term_id: 7, session_id: 31, class_id: 4 } }, "#/weiz/class/7/input/31/4"],
    [{ menu: "class", params: { term_id: 7 } }, "#/weiz/class/7"],
    [{ menu: "class" }, "#/weiz/class"],
    [{ menu: "mock", screen: "input", params: { id: 12 } }, "#/weiz/mock/12/input"],
    [{ menu: "mock" }, "#/weiz/mock"],
    [{ menu: "naesin", screen: "input", params: { school_year: 2026 } }, "#/weiz/naesin/input?y=2026"],
    [{ menu: "naesin", screen: "input", params: { exam_id: 55 } }, "#/weiz/naesin/input"], // 옛 서버(번호만)
    // 이어서 하기 내신 = 그 시험(찾기 시험 여덟째 — 번호를 버리고 다른 시험을 열던 것) · 할 일의 경보 · 관리 대상 줄 = 그 학생
    [{ menu: "naesin", screen: "input", params: { exam_id: 55, center_id: 3, school_year: 2026, subject: "수학", exam: "1-중간" } }, `#/weiz/naesin/input?c=3&y=2026&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`],
    [{ menu: "class", screen: "alerts", params: { term_id: 7, view: "teacher", t: "s1", f: "open", s: "a1b2-c3" } }, "#/weiz/class/7/alerts/teacher?t=s1&f=open&s=a1b2-c3"],
    [{ menu: "class", screen: "focus", params: { term_id: 7, view: "class", k: "0", s: "a1b2-c3" } }, "#/weiz/class/7/focus/class?k=0&s=a1b2-c3"],
    [{ menu: "naesin", screen: "papers", params: { school_year: 2026 } }, "#/weiz/naesin/qlist?y=2026"],
    [{ menu: "naesin", screen: "papers" }, "#/weiz/naesin/qlist"],
    [{ menu: "students", params: { year: "2026" } }, "#/weiz/students?y=2026"],
    [{ menu: "students", params: { year: "all" } }, "#/weiz/students?y=all"],
    [{ menu: "students", params: { id: "a1b2-c3" } }, "#/weiz/students/a1b2-c3"],
    [{ menu: "admission", screen: "list" }, "#/weiz/record?g=none&y=all"], // 홈 '생기부 · 진단할 학생' → 생기부 목록 진단 전
    [{ menu: "admission" }, "#/weiz/record"],
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3" } }, "#/weiz/record/a1b2-c3"],
    // 홈 입시 할 일 세 묶음(항목 117 뼈대 5): 모두 보기 = 그 목록 + 같은 조건 칩(f) · 줄 = 그 묶음의 학생 한 명
    [{ menu: "admission", screen: "list", params: { page: "essay", f: "최종제출" } }, `#/weiz/essay?y=all&f=${encodeURIComponent("최종제출")}`],
    [{ menu: "admission", screen: "list", params: { page: "interview", f: "ans" } }, "#/weiz/interview?y=all&f=ans"],
    [{ menu: "admission", screen: "list", params: { page: "apply", f: "nr" } }, "#/weiz/apply?y=all&f=nr"],
    [{ menu: "admission", screen: "list", params: { page: "bulk", f: "x" } }, "#/weiz/record?g=none&y=all"], // 모르는 목록 → 예전 갈 곳
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3", page: "essay", track_id: 9 } }, "#/weiz/essay/a1b2-c3/9"],
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3", page: "interview", track_id: 9 } }, "#/weiz/interview/a1b2-c3/9"],
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3", page: "apply", track_id: 9 } }, "#/weiz/apply?y=all&s=a1b2-c3"],
    // 이어서 하기 = 줄 이름이 말하는 일을 하는 화면(찾기 시험 아홉째)
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3", page: "apply", track_id: 9, year: 2028 } }, "#/weiz/apply?y=2028&s=a1b2-c3"],
    [{ menu: "admission", screen: "student", params: { student_id: "a1b2-c3", page: "apply", track_id: 9, year: 2027, done: 1 } }, "#/weiz/apply?y=2027&s=a1b2-c3&done=1"],
    [{ menu: "class", screen: "science", params: { term_id: 7 } }, "#/weiz/class/7/science"],
    [{ menu: "class", screen: "care", params: { term_id: 7, f: "all" } }, "#/weiz/class/7/care?f=all"],
    [{ menu: "class", screen: "detail", params: { term_id: 7, id: 31 } }, "#/weiz/class/7/detail?id=31"],
    [{ menu: "class", screen: "calendar", params: { term_id: 7, ym: "2026-12" } }, "#/weiz/class/7/calendar/2026-12"],
    [{ menu: "mock", screen: "settings", params: { id: 12 } }, "#/weiz/mock/12/settings"],
    [{ menu: "daily", screen: "month", params: { d: "2026-12-16" } }, "#/weiz/daily/month?d=2026-12-16"], // '오늘 일일보고' 판의 'n월 마감 전'
    [{ menu: "daily", screen: "day", params: { d: "2026-12-16" } }, "#/weiz/daily/day?d=2026-12-16"], // 작업공간 B 홈 '오늘 일일보고'·이어서 하기
    [{ menu: "없는메뉴" }, "#/weiz/home"],
  ];
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.locator(".home .ht-head")).toBeVisible();
  await fakeHome(page, {
    cards: cases.slice(0, 4).map(([go], i) => ({ key: `c${i}`, label: `카드${i}`, value: i, unit: "건", note: "", go })),
    todos: [{ key: "all", title: "모든 갈 곳", total: cases.length, items: cases.map(([go], i) => ({ text: `줄${i}`, sub: "", go })), more: { menu: "admin", screen: "users" } }],
    recent: cases.slice(0, 3).map(([go], i) => ({ what: `대상${i}`, did: "학생 변경", at: new Date().toISOString(), go })),
  });
  await reHome(page);
  await expect(page.locator(".ht-list a")).toHaveCount(cases.length);
  const got = await page.locator(".ht-list a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(got).toEqual(cases.map(([, h]) => h));
  // 수 하나 판(전 현황 카드 · a.kpi → .hm-prog a.pg-one, 총괄 결정 msg_b381a217f346)은 갈 곳 메뉴의 위 띠 차례로 선다(menu.ts — 같은 메뉴끼리는 받은 차례)
  const rk = (h: string) => ["home", "students", "naesin", "mock", "record", "essay", "interview", "apply", "class", "daily", "admin"].indexOf(h.replace(/^#\/?/, "").split(/[/?]/)[1] ?? "");
  expect(await page.locator(".hm-prog a.pg-one").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(cases.slice(0, 4).map(([, h]) => h).sort((x, y) => rk(x) - rk(y)));
  expect(await page.locator(".hr-list a").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(cases.slice(0, 3).map(([, h]) => h));
  // 묶음은 처음 5줄(칸 높이를 맞춰 빈 곳이 생기면 더) — 나머지 줄은 hidden 으로 그려 둠(갈 곳 변환은 위에서 다 봄). '모두 보기' = 숨긴 줄 수(총괄 051252 새1 · 12-19 H7)
  const vis = page.locator(".ht-list li:not([hidden])");
  await expect(vis).toHaveCount(5);
  await expect(page.locator(".ht-more")).toHaveText(`모두 보기 (${cases.length - 5}건 더)`);
  // 빈 묶음: 할 일 없음 · 이어서 하기 없음 → 쉬운 안내
  await fakeHome(page, { cards: [{ key: "students", label: "학생", value: 0, unit: "명", note: "", go: { menu: "students", params: { year: "2026" } } }] });
  await reHome(page);
  await expect(page.locator(".home-todo")).toContainText("지금 할 일이 없습니다.");
  await expect(page.locator(".home-recent")).toContainText("최근 30일 동안 고친 것이 없습니다."); // 고친 것이 없어도 칸은 그 자리에(짜임은 계정에 따라 달라지지 않음 — 총괄 결정 msg_b381a217f346)
  // 세 묶음이 모두 비어도 위 띠에 메뉴가 있으면 '메뉴 없음'이 아니다(작업공간 B 걷기 H1) — 그 안내는 위 띠 메뉴(홈 빼고)가 0개일 때만
  await fakeHome(page, {});
  await reHome(page);
  await expect(page.locator(".home-todo")).toContainText("지금 할 일이 없습니다.");
  await expect(page.locator(".home")).not.toContainText("쓸 수 있는 메뉴가 아직 없습니다");
  // 불러오지 못함 → 안내 + 다시 불러오기
  await fakeHome(page, null);
  await reHome(page);
  await expect(page.getByRole("alert")).toContainText("홈 자료를 불러오지 못했습니다");
  await page.unroute(API);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.locator(".home .hm-prog .pg").first()).toBeVisible(); // 진짜 자료로 다시 그림(원장 홈 현황 카드는 진행 판·할 일과 겹쳐 없음 — 항목 117 B)
});

/** 내 계정 창이 화면 안에 있고 로그아웃까지 보이는지 */
async function popInside(page: Page, w: number, h: number): Promise<void> {
  await page.getByRole("button", { name: "내 계정" }).click();
  const box = (await page.locator(".top .me .pop").boundingBox())!;
  expect(box.x, `${w}: 창 왼쪽`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${w}: 창 오른쪽`).toBeLessThanOrEqual(w);
  expect(box.y + box.height, `${w}: 창 아래`).toBeLessThanOrEqual(h);
  await expect(page.locator(".top .me .pop").getByRole("button", { name: "로그아웃" })).toBeInViewport();
}

test("390px·1440px: 홈이 옆으로 밀리지 않고, 진행 판 두 칸(현황 카드가 있으면 2칸), 내 계정 창(내 권한)이 화면 밖으로 잘리지 않음", async ({ page }) => {
  for (const [email, name, path, tag] of [["owner@test.kr", "원장", "/#/weiz/home", "원장"], [TEACHER, "가상강사오", "/#/weiz/home", "선생님"], ["owner@test.kr", "원장", "/#/yonsei/home", "작업공간B"]]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().clearCookies();
    await login(page, email, name, path);
    await expect(page.locator(".home .hm-prog .pg").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${tag} 390: 옆으로 밀림 없음`).toBeLessThanOrEqual(390);
    const cols = (css: string) => page.locator(css).evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length);
    expect(await cols(".home .hm-prog"), `${tag} 390: 진행 판 두 칸(총괄 051252 결정 4)`).toBe(2);
    await shot(page, `${tag === "원장" ? "02" : tag === "선생님" ? "03" : "05"}_${tag}_홈_390`);
    await popInside(page, 390, 844);
    await shot(page, `${tag === "선생님" ? "04" : "06"}_${tag}_내권한_390`);
    await page.getByRole("button", { name: "내 계정" }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await expect(page.locator(".home .hm-prog .pg").first()).toBeVisible();
    await popInside(page, 1440, 900);
    if (tag !== "선생님") await shot(page, `06_${tag}_내권한_1440`);
    await page.getByRole("button", { name: "내 계정" }).click();
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  }
});

test("내 계정 창: Esc·창 밖 누르기·다른 화면으로 옮기기에 닫힌다(창 안을 누르면 그대로)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().clearCookies();
  await login(page, "owner@test.kr", "원장");
  const me = page.getByRole("button", { name: "내 계정" }), pop = page.locator(".top .me .pop");
  await me.click();
  await expect(pop).toBeVisible();
  await pop.locator(".myperm").click(); // 창 안 누르기는 닫지 않는다
  await expect(pop).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await expect(me).toBeFocused(); // 닫은 뒤 커서는 내 계정 단추로
  await me.click();
  await expect(pop).toBeVisible();
  await page.locator(".head h1").click(); // 창 밖
  await expect(pop).toHaveCount(0);
  await me.click();
  await expect(pop).toBeVisible();
  await page.evaluate(() => { location.hash = "#/weiz/admin/users"; }); // 주소가 바뀌면(뒤로 가기·링크) 닫힌다
  await expect(page.locator(".head h1")).toHaveText("계정·권한");
  await expect(pop).toHaveCount(0);
});

test("이름이 빈 계정의 인사는 '선생님, 안녕하세요'(선생님님 아님) — 이름이 있으면 '이름님'", async ({ page }) => {
  await prepare(page);
  // 내 정보(me) 응답의 이름만 비운다(서버는 로그인 때 구글 이름으로 빈 이름을 채우므로 화면 갈래만 본다)
  await page.route(API, async (route) => {
    if (!/"action":"me"/.test(route.request().postData() ?? "")) return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    j.user.name = "";
    await route.fulfill({ response: res, json: j });
  });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("heading", { name: "선생님, 안녕하세요", exact: true })).toBeVisible();
  await page.unroute(API);
  await page.reload();
  await expect(page.getByRole("heading", { name: "원장님, 안녕하세요", exact: true })).toBeVisible();
});

test("이번 주에 수업이 있으면 성적 미입력 묶음의 앞 말은 '이번 주'", async ({ page, request }) => {
  await call(request, "sessionSave", { term_id: S.term, on_date: day(0), start_t: "10:00", end_t: "12:00", week_label: "2주", cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: S.staff }] });
  await login(page, "owner@test.kr", "원장");
  await expect(page.locator('.ht-g[data-key="weekly_missing"] .ht-u')).toHaveText("이번 주");
});
