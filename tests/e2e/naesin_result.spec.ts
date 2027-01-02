// 5-C 화면 시험: 성적 › 내신 결과 탭 — 통계(담당자별은 관리만), 학교별 점수 변화, 학생별 점수 변화(학교 표 → 한 학생), 우수자 명단(기준 점수·숫자·학교별, 이름 가림·실제 이름은 관리만),
// 사용법 안내. 우수자 그림 만들기는 없앰(2026-12-14). 값 하나하나의 원본 대조는 naesin_compare.spec.ts.
// scores_naesin 영역은 운영에서 꺼져 있고(ready=false) 이 시험에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { naesinYear } from "./naesin_year";
import { loginAs, prepare, resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";
import { burst, folded } from "./toast_kit";
import { API, SIGN, WEB } from "./urls";
import { prPhoto } from "./pr_photo";

/** 우수자 명단 학교별 표의 '모두' 줄(항목 117 판 — 옛 숫자 카드 다섯 장 대신 같은 수 한 곳): all = 모두의 수 · of(묶음) = 그 묶음 칸의 수 */
const honorFoot = (main: Locator) => {
  const t = main.getByRole("table", { name: "학교별 우수자 수" });
  return { all: t.locator("tfoot td").last(), of: async (g: string) => t.locator("tfoot td").nth((await t.locator("thead th").allTextContents()).indexOf(g)) };
};

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = naesinYear;
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, tab: string) {
  await prepare(page);
  await homepageOn(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/weiz/naesin/${tab}`);
  await page.getByLabel("센터").selectOption({ label: "송도" });
}
test("준비: 영역 켜기·계정(관리·열람)·과목·학교·학생·두 학년도 내신 줄", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, role] of [["nr-adm@test.kr", "admin"], ["nr-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role, center_ids: null },
      ...(role === "admin" ? [{ workspace_id: "weiz", area: "homepage_push", role, center_ids: null }] : [])] }); // 홈페이지 보내기는 따로 준 권한(원장님 12-24)
  }
  const cid = S.c["weiz:송도"]; S.cid = cid;
  await call(request, S.owner, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '결과중', '중'), ('weiz', ${cid}, '결과고', '고')`);
  const stu: string[] = [];
  for (const n of ["결과가", "결과나", "결과다", "결과라"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: cid })).id);
  const ex = async (y: number, sem: number, per: string) => (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: y, semester: sem, period: per, subject: "수학" })).id;
  const e0 = await ex(year - 1, 2, "기말"), e1 = await ex(year, 1, "중간");
  S.e0 = e0;
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${e0}, '${stu[0]}', ${cid}, ${sid("결과중")}, '중1', 70, '정상', '담당A'),
    (${e0}, '${stu[1]}', ${cid}, ${sid("결과중")}, '중1', 90, '정상', '담당A'),
    (${e1}, '${stu[0]}', ${cid}, ${sid("결과중")}, '중2', 100, '정상', '담당A'),
    (${e1}, '${stu[1]}', ${cid}, ${sid("결과중")}, '중2', 85, '정상', '담당A'),
    (${e1}, '${stu[2]}', ${cid}, ${sid("결과고")}, '고1', 93.5, '정상', '담당B'),
    (${e1}, '${stu[3]}', ${cid}, ${sid("결과고")}, '고1', 98, '특강신청', '')`);
});

test("통계: 요약·점수 범위(개수)·학교·학년별, 담당자별 표는 관리 권한만", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "stats");
  await expect(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "성적 통계", exact: true })).toBeVisible();
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("성적 통계");
  const kpi = main.locator(".kpi-strip"); // 요약 줄은 성적 입력과 같은 부품(summary.ts)
  await expect(kpi).toContainText("응시3명");
  await expect(kpi).toContainText("빼고 셈한 학생 1명"); // 입력 4줄 중 특강신청 1줄
  await expect(kpi).toContainText("92.8"); // (100+85+93.5)/3, 특강신청 98 은 빠짐
  await expect(main.getByRole("img", { name: /90점대 1명/ })).toBeVisible(); // 점수 범위 그래프
  const band = main.locator("table.nr-band tbody tr", { hasText: "90점대" }); // 범위 · 인원 · 비율(% 와 막대 한 칸)
  await expect(band.locator("td").nth(1)).toHaveText("1");
  await expect(band.getByRole("img", { name: "비율 33.3%" })).toBeVisible();
  // 표 아래 · 양옆 여백(원장님 12-24 '칼처럼 잘린 느낌'): 마지막 줄이 상자 끝에 붙지 않고, 표 폭은 상자 안쪽 폭 — 1707 · 390
  for (const [w, h] of [[1707, 897], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(() => main.locator(".card[data-chart-box]").evaluate((c) => {
      const b = c.getBoundingClientRect(), t = c.querySelector("table.nr-band")!.getBoundingClientRect();
      return [b.bottom - t.bottom, t.left - b.left, b.right - t.right].every((x) => x >= 14 && x <= 18);
    })).toBe(true);
    await main.locator(".card[data-chart-box]").scrollIntoViewIfNeeded();
    await shot(page, `점수범위_${w}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(main.getByRole("heading", { name: "담당 선생님별" })).toHaveCount(0);
  // 표 구분(원장님 12-24): 머리 줄과 이름 칸은 같은 바탕, 값 칸은 바탕 없음, 머리 아래 선은 값 줄 선과 다른 색
  const css = (sel: string, k: "backgroundColor" | "borderBottomColor") => main.locator(sel).first().evaluate((el, p) => getComputedStyle(el)[p], k);
  const fill = await css("table.t thead th", "backgroundColor");
  expect(await css("table.t tbody td.l:first-child", "backgroundColor")).toBe(fill);
  expect(await css("table.nr-band tbody td:first-child", "backgroundColor")).toBe(fill);
  expect(await css("table.t tbody td:nth-child(2)", "backgroundColor")).not.toBe(fill);
  expect(await css("table.t thead th", "borderBottomColor")).not.toBe(await css("table.t tbody td", "borderBottomColor"));
  await shot(page, "74_내신_통계_열람");
});

test("통계(관리 권한): 담당자별 표가 보임", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "stats");
  const main = page.locator(".main");
  await expect(main.getByRole("heading", { name: "담당 선생님별" })).toBeVisible();
  await expect(main.locator(".card", { hasText: "담당 선생님별" }).locator("tbody tr")).toHaveCount(3);
  await shot(page, "75_내신_통계_관리_담당자별");
  // 첫 칸이 이름이 아닌 표(성적 입력의 번호)도 첫 칸은 머리 줄과 같은 바탕(총괄 12-24 — 표마다 다르지 않게)
  await page.goto("/#/weiz/naesin/input");
  const no = main.locator("table.g tbody tr:not(.sub-h) td:first-child:not([colspan]):not(.inp)").first();
  await expect(no).toBeVisible();
  const bg = (el: Element) => getComputedStyle(el).backgroundColor;
  expect(await no.evaluate(bg)).toBe(await main.locator("table.g thead th").first().evaluate(bg));
});

test("학교별 점수 변화: 회차가 셋보다 적으면(이 자료 2회) 그래프 없이 안내 한 줄과 회차별 표(전 학년도) — 원장님 결정 12-22 8번", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "school");
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("학교별 점수 변화");
  await expect(main.getByTestId("nr-few")).toHaveText("회차가 3개 이상이면 그래프가 함께 나옵니다(지금 2회).");
  await expect(main.getByRole("img", { name: "점수 변화 그래프" })).toHaveCount(0);
  const rows = main.locator(".card", { hasText: "시험별 표" }).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`${year - 1}학년도 2학기 기말고사`);
  await shot(page, "76_내신_학교별추이");
});

test("학교별 점수 변화: 잇달아 난 알림이 그래프·표를 덮지 않음 — 앞의 성공 알림은 접힘 · 다른 화면으로 옮기면 접힘(1440·390)", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "school");
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(page.locator(".main .card", { hasText: "시험별 표" }).locator("tbody tr")).toHaveCount(2);
    await burst(page);
    await shot(page, `toast_naesin_${w}`);
    await folded(page, w);
  }
  // 앞 화면의 성공 알림은 사람이 눌러 다른 화면으로 옮기면 접힘. 사람 손 없이 코드가 옮기면(저장 알림 → 다시 받기 → 옮김) 옮긴 화면까지 남음
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.documentElement.style.setProperty("--toast-life", "10000ms"));
  const say = (m: string) => page.evaluate((m) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, "ok")), m);
  const left = (m: string) => page.locator("#toasts .toast", { hasText: m });
  await say("가상 앞 화면 알림");
  await page.waitForTimeout(1200);
  await page.evaluate(() => { location.hash = location.hash.replace("/school", "/student"); });
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  await expect(left("가상 앞 화면 알림"), "코드가 옮기면 남음").toBeVisible();
  await page.mouse.move(700, 300);
  await page.locator(".side").getByRole("link", { name: "학교별 점수 변화" }).click();
  await expect(page.locator(".main h1")).toHaveText("학교별 점수 변화");
  await expect(left("가상 앞 화면 알림"), "사람이 눌러 옮기면 접힘").toHaveCount(0);
  await page.evaluate(() => document.documentElement.style.removeProperty("--toast-life"));
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("학생별 점수 변화: 학교를 고르면 학생 표 → 이름을 누르면 한 학생(작년 중1 → 올해 중2 한 줄)", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "student");
  const main = page.locator(".main");
  await expect(main).toContainText("학교나 학생을 고르면"); // 빈 안내는 한 줄(항목 117 — 긴 안내 글 없음)
  const sel = page.getByLabel("학교", { exact: true });
  await sel.selectOption((await sel.locator("option", { hasText: "결과중" }).getAttribute("value"))!);
  const t = main.locator("table").first();
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await shot(page, "77_내신_학생별추이_학교표");
  await t.getByText("결과가").click();
  await expect(main.locator(".ch h3")).toHaveText("결과가");
  await expect(main.locator(".card table tbody tr")).toHaveCount(2);
  await expect(main.locator(".card table tbody tr").nth(1)).toContainText("100");
  await page.getByRole("button", { name: "다음 학생" }).click();
  await expect(main.locator(".ch h3")).toHaveText("결과나");
  // 360px 에서 ◀·▶ 단추가 같은 줄에 붙음(검수 낮음-2)
  await page.setViewportSize({ width: 360, height: 800 });
  const [y1, y2] = await Promise.all([
    page.getByRole("button", { name: "앞 학생" }).boundingBox().then((b) => Math.round(b!.y)),
    page.getByRole("button", { name: "다음 학생" }).boundingBox().then((b) => Math.round(b!.y)),
  ]);
  expect(Math.abs(y1 - y2)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 1360, height: 860 });
  await shot(page, "78_내신_학생별추이_한학생");
});

// 원본 B-59·C-08(대조표 53): 한 학생 머리 글은 '학교 · 지금 n학년 · 과목', 지금 1~3학년이 아니면 'n입학'(gradeTxt), [← 학교 표로]는 학교 표로 돌아감
test("학생별 점수 변화 한 학생: 머리 글(지금 n학년 · 졸업한 학생은 n입학) · [← 학교 표로]로 학교 표에 돌아감", async ({ page, request }) => {
  // 작년 고3 학생 하나(올해 기준 4학년 → 입학 연도로 보임)를 이 시험에서만 넣고 끝에 지운다(다른 시험의 줄 수를 바꾸지 않게)
  const old = (await call(request, S.owner, "studentSave", { name: "결과마", center_id: S.cid })).id as string;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${S.e0}, '${old}', ${S.cid}, (select id from org.schools where name = '결과고'), '고3', 88, '정상', '담당B')`);
  try {
    await open(page, "nr-vw@test.kr", "student");
    const main = page.locator(".main");
    const sel = page.getByLabel("학교", { exact: true });
    await sel.selectOption((await sel.locator("option", { hasText: "결과고" }).getAttribute("value"))!);
    await page.getByRole("group", { name: "조건" }).getByLabel("학년", { exact: true }).selectOption({ label: "전체 학년" }); // 학년은 고르기 칸(항목 117)
    const t = main.locator("table").first();
    await expect(main.locator(".ch h3")).toHaveText("결과고 전체 학생별 점수");
    await expect(main.locator(".ch .note")).toContainText("이름을 누르면 그 학생의 점수 변화");
    await t.getByText("결과마", { exact: true }).click();
    await expect(main.locator(".ch h3")).toHaveText("결과마");
    await expect(main.locator(".ch .note")).toHaveText(`결과고 · ${year - 4}년 입학 · 수학`);
    await main.getByRole("button", { name: "← 학교 표로" }).click();
    await expect(main.locator(".ch h3")).toHaveText("결과고 전체 학생별 점수");
    await t.getByText("결과다", { exact: true }).click();
    await expect(main.locator(".ch h3")).toHaveText("결과다");
    await expect(main.locator(".ch .note")).toHaveText("결과고 · 올해 1학년 · 수학");
  } finally {
    sql(`delete from assess.attempts where student_id = '${old}'`);
  }
});

// 원본 B-47(대조표 53): 성적 입력의 [전체 보기] 단추(학교·학년 고름 풀기)는 조건 줄의 '전체 학교'·학년 '전체' 고르기 값으로 바뀜
test("성적 입력 전체 보기: 학교·학년을 고르면 그 줄만, '전체 학교'·학년 '전체'를 고르면 시험의 모든 줄", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "input");
  const cond = page.getByRole("group", { name: "조건" });
  await expect(cond.getByRole("group", { name: "시험" }).getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true");
  const rows = page.getByRole("table", { name: "내신 성적" }).locator("tbody tr[data-row]");
  const sel = page.getByLabel("학교", { exact: true }), grade = cond.getByLabel("학년", { exact: true }); // 학년은 고르기 칸(항목 117)
  await sel.selectOption((await sel.locator("option", { hasText: "결과중" }).getAttribute("value"))!);
  await grade.selectOption({ label: "전체 학년" });
  await expect(rows).toHaveCount(2); // 결과중 중2 둘
  await grade.selectOption({ label: "1학년" });
  await expect(rows).toHaveCount(0);
  await grade.selectOption({ label: "전체 학년" });
  await expect(rows).toHaveCount(2);
  await sel.selectOption("0");
  await expect(rows).toHaveCount(2); // 학교를 고를 때 학교급이 그 학교 것(중)으로 따라가 남음 → 중학교 전체
  await page.getByLabel("학교급", { exact: true }).selectOption("");
  await expect(rows).toHaveCount(4); // 결과중 둘 + 결과고 둘(특강신청 포함)
  await grade.selectOption({ label: "1학년" });
  await expect(rows).toHaveCount(2); // 결과고 고1 둘
  await grade.selectOption({ label: "전체 학년" });
  await expect(rows).toHaveCount(4);
});

test("우수자 명단(열람): 숫자가 맨 앞, 이름은 가림, 특강신청 빠짐, 실제 이름 확인·그림 만들기 없음", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "honor");
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("우수자 명단");
  await expect(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "우수자 명단", exact: true })).toHaveClass(/on/);
  await expect(main.getByLabel("기준 점수")).toHaveValue("90");
  await expect(main.getByLabel("묶음 고등학교")).toBeVisible();
  // 숫자: 모두 2명(중2 100 · 고1 93.5), 묶음별 — 학교별 표의 '모두' 줄 하나(옛 숫자 카드 없음, 항목 117)
  const foot = honorFoot(main);
  await expect(main.locator(".kpi")).toHaveCount(0);
  await expect(foot.all).toHaveText("2");
  await expect(await foot.of("중2")).toHaveText("1");
  await expect(await foot.of("고등학교")).toHaveText("1");
  const bySchool = main.getByRole("table", { name: "학교별 우수자 수" });
  await expect(bySchool.locator("tbody tr")).toHaveCount(2);
  const list = main.getByRole("table", { name: "우수자 명단" });
  await expect(list.locator("thead th")).toHaveText(["이름", "학교", "학년", "점수"]); // 앞 칸은 학생 표 공통 차례(이름 먼저, 요구 1) · 묶음 칸은 학년과 겹쳐 없앰
  await expect(list).toContainText("결O가");
  await expect(list).toContainText("결O다");
  await expect(list).not.toContainText("결과가");
  await expect(list).not.toContainText("결O라"); // 특강신청은 대상 아님
  await expect(main.getByLabel("이름 다 보기")).toHaveCount(0);
  // 그림 만들기는 없앰(원장님 결정 2026-12-14): 문구 칸·배경 보기·저장 종류·[이미지로 저장] 없음
  await expect(main.getByRole("button", { name: "이미지로 저장" })).toHaveCount(0);
  await expect(main.getByRole("tab", { name: /배경 보기/ })).toHaveCount(0);
  await expect(main.getByLabel("저장 종류")).toHaveCount(0);
  await expect(main.getByLabel("맨 위 문구")).toHaveCount(0);
  await expect(main.locator(".hof")).toHaveCount(0);
  // 홈페이지 보내기 권한이 없으면 단추는 보이되 꺼져 있고 까닭이 보임(원장님 12-24)
  await expect(main.getByRole("button", { name: "홈페이지에 명단 보내기" })).toBeDisabled();
  await expect(main.getByText("홈페이지 보내기 권한이 있는 계정만 보낼 수 있습니다")).toBeVisible();
  await shot(page, "79_내신_우수자명단_열람_이름가림");
});

test("우수자 명단(관리 권한): 기준 점수 직접 넣기 · 만점만 · 묶음 끄기에 숫자가 따라감, 실제 이름(화면만) → 학생 화면, 홈페이지 보내기는 90·만점일 때만", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "honor");
  const main = page.locator(".main");
  const foot = honorFoot(main), list = main.getByRole("table", { name: "우수자 명단" });
  const total = foot.all;
  const push = page.locator(".head").getByRole("button", { name: "홈페이지에 명단 보내기" }); // 머리 주된 단추(항목 117)
  await expect(total).toHaveText("2");
  await expect(push).toBeEnabled();
  // 기준 점수를 직접: 85 → 결O나(85)까지 3명, 중2 2명. 홈페이지 규격(90 · 만점) 밖이라 보내기는 막히고 까닭이 보임
  await main.getByLabel("기준 점수").fill("85");
  await main.getByLabel("기준 점수").press("Tab");
  await expect(total).toHaveText("3");
  await expect(await foot.of("중2")).toHaveText("2");
  await expect(list.locator("tbody tr")).toHaveCount(3);
  await expect(push).toBeDisabled();
  await expect(main.getByText("홈페이지로는 기준 '90점 이상' 또는 '만점'만 보낼 수 있습니다")).toBeVisible();
  await shot(page, "80_내신_우수자명단_기준85");
  // 틀린 값은 알리고 앞 값으로 돌림
  await main.getByLabel("기준 점수").fill("120");
  await main.getByLabel("기준 점수").press("Tab");
  await expect(page.locator(".toast", { hasText: "기준 점수는 0~100" })).toBeVisible();
  await expect(main.getByLabel("기준 점수")).toHaveValue("85");
  // 만점만 빠른 고르기 → 1명, 보내기 다시 됨
  await main.locator("[data-cut=full]").click(); // [만점만] 하나(총괄 판정 076d8e)
  await expect(main.getByLabel("기준 점수")).toHaveValue("100");
  await expect(total).toHaveText("1");
  await expect(push).toBeEnabled();
  // 90점 이상으로 돌리고 고등 묶음 끄기 → 1명(중2만), 고등학교 칸이 숫자 줄·학교별 표에서 빠짐
  await main.locator("[data-cut=full]").click(); // 켜진 [만점만]을 다시 누르면 90점 이상
  await main.getByLabel("묶음 고등학교").uncheck();
  await expect(total).toHaveText("1");
  await expect(main.getByRole("table", { name: "학교별 우수자 수" }).locator("thead th")).toHaveText(["학교", "중1", "중2", "중3", "합계"]);
  await main.getByLabel("묶음 고등학교").check();
  // 실제 이름(화면만) → 이름을 누르면 학생 화면
  await main.getByLabel("이름 다 보기").check();
  await expect(list).toContainText("결과가");
  await shot(page, "81_내신_우수자명단_관리_실제이름");
  await list.getByRole("link", { name: "결과가" }).click();
  await expect(page).toHaveURL(/#\/weiz\/naesin\/[0-9a-f-]{36}/); // 학생 한 명 화면의 [내신] 탭(차례 4-2)
});

test("우수자 명단: 기준 점수 칸 거절(빈 값·글자·음수·소수 둘째·1e2)·0 받음 · 주소 cut= 이 남아 새로 고쳐도 그대로 · 학교·학년 칸 없음 · 학교별 줄로 명단 거르기(hs=) · 센터를 바꾸면 90", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "honor");
  const main = page.locator(".main"), cut = main.getByLabel("기준 점수");
  const total = honorFoot(main).all, list = main.getByRole("table", { name: "우수자 명단" });
  // 효과 없는 조건 칸은 보이지 않는다(센터 전체): 학교급·학교·학년 없음 — 성적 통계에는 있음(아래 시험)
  const cond = page.locator(".cond");
  await expect(cond.getByLabel("학교", { exact: true })).toHaveCount(0);
  await expect(cond.getByLabel("학교급")).toHaveCount(0);
  await expect(cond.getByLabel("학년", { exact: true })).toHaveCount(0);
  await expect(cond.getByRole("group", { name: "시험", exact: true })).toHaveCount(1);
  // 칸에 직접 쓴 값(type=number 라 글자는 브라우저가 빈 값으로 넘김) — 틀리면 알리고 앞 값(90)으로
  const raw = (v: string) => cut.evaluate((el, x) => { (el as HTMLInputElement).value = x; el.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  for (const bad of ["", "abc", "-5", "90.55", "1e2", "101"]) {
    await raw(bad);
    await expect(page.locator(".toast", { hasText: "기준 점수는 0~100" }).last(), `'${bad}' 거절`).toBeVisible();
    await expect(cut, `'${bad}' 뒤 칸 값`).toHaveValue("90");
    await expect(total).toHaveText("2");
  }
  await raw("0"); // 0 은 받는다: 특강신청 빼고 모두 3명
  await expect(cut).toHaveValue("0");
  await expect(total).toHaveText("3");
  // 주소에 남음 → 새로 고쳐도 그대로
  await cut.fill("85");
  await cut.press("Tab");
  await expect(page).toHaveURL(/[?&]cut=85(&|$)/);
  await page.reload();
  await expect(main.getByLabel("기준 점수")).toHaveValue("85");
  // 학교별 줄을 누르면 명단만 그 학교로(숫자는 센터 전체 그대로), 다시 누르면 풀림
  const bySchool = main.getByRole("table", { name: "학교별 우수자 수" });
  await bySchool.locator("tbody tr", { hasText: "결과중" }).click();
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await expect(main.getByText("결과중만 · 2명")).toBeVisible();
  await expect(total).toHaveText("3");
  await expect(page).toHaveURL(/[?&]hs=\d+/);
  await shot(page, "82_내신_우수자명단_학교거르기");
  await bySchool.locator("tbody tr", { hasText: "결과중" }).click();
  await expect(list.locator("tbody tr")).toHaveCount(3);
  await expect(page).not.toHaveURL(/[?&]hs=/);
  // 키보드로도(Enter) 거르고, 새로 고쳐도 그대로
  await bySchool.locator("tbody tr", { hasText: "결과고" }).press("Enter");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await page.reload();
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await main.getByRole("button", { name: "모든 학교 보기" }).click();
  await expect(list.locator("tbody tr")).toHaveCount(3);
  // 센터를 바꾸면 기본(90)으로, 돌아와도 90
  const center = page.getByLabel("센터");
  const home = await center.inputValue(); // 센터 이름은 시험 글에 적지 않는다(공개 저장소) — 번호로 오간다
  const other = (await center.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).find((v) => v !== home)!;
  await center.selectOption(other);
  await expect(page).not.toHaveURL(/[?&]cut=/);
  await center.selectOption(home);
  await expect(main.getByLabel("기준 점수")).toHaveValue("90");
  await expect(total).toHaveText("2");
});

test("효과 없는 조건 칸은 숨김: 학교별 점수 변화(학년도·시험 없음) · 학생별 점수 변화(시험·학교급 없음) — 성적 통계에는 모두 있음", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "stats");
  const cond = page.locator(".cond"), nav = page.getByRole("navigation", { name: "내신 화면" });
  for (const l of ["학년도", "학교급", "학교"]) await expect(cond.getByLabel(l, { exact: true })).toHaveCount(1);
  await expect(cond.getByRole("group", { name: "시험", exact: true })).toHaveCount(1);
  await nav.getByRole("link", { name: "학교별 점수 변화", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("학교별 점수 변화");
  await expect(cond.getByLabel("학년도", { exact: true })).toHaveCount(0);
  await expect(cond.getByRole("group", { name: "시험", exact: true })).toHaveCount(0);
  await expect(cond.getByLabel("학교", { exact: true })).toHaveCount(1);
  await nav.getByRole("link", { name: "학생별 점수 변화", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  await expect(cond.getByRole("group", { name: "시험", exact: true })).toHaveCount(0);
  await expect(cond.getByLabel("학교급", { exact: true })).toHaveCount(0);
  await expect(cond.getByLabel("학년도", { exact: true })).toHaveCount(1);
});

test("숨긴 칸의 값은 그 화면에서 쓰지 않음(H-1): 통계에서 고등학교 → 학생별 점수 변화는 학교 목록에 중·고 모두 · 요약·주소에 학교급 없음 · 돌아가면 고등학교 그대로", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "stats");
  const cond = page.locator(".cond"), nav = page.getByRole("navigation", { name: "내신 화면" }), sum = cond.locator(".cond-v");
  const y0 = await cond.getByLabel("학년도", { exact: true }).inputValue();
  await cond.getByLabel("학교급", { exact: true }).selectOption({ label: "고등학교" });
  await expect(page).toHaveURL(/[?&]l=%EA%B3%A0(&|$)|[?&]l=고(&|$)/);
  await expect(sum).toContainText("고등학교 전체");
  await nav.getByRole("link", { name: "학생별 점수 변화", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  const school = cond.getByLabel("학교", { exact: true });
  await expect(school.locator("option", { hasText: "결과중" })).toHaveCount(1);
  await expect(school.locator("option", { hasText: "결과고" })).toHaveCount(1);
  await expect(school.locator("option").first()).toHaveText("전체 학교"); // 숨긴 시험의 건수를 세지 않음
  await expect(sum).not.toContainText("고등학교");
  await expect(page).not.toHaveURL(/[?&](l|e)=/);
  // 학교별 점수 변화: 학년도·시험을 숨김 → 주소에 y·e 없음
  await nav.getByRole("link", { name: "학교별 점수 변화", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("학교별 점수 변화");
  await expect(page).not.toHaveURL(/[?&](y|e)=/);
  await expect(school.locator("option", { hasText: "결과중" })).toHaveCount(0); // 학교급 칸이 있는 화면은 고른 고등학교로 거름
  // 칸이 있는 화면으로 돌아가면 앞서 고른 값이 그대로
  await nav.getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("고");
  await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(y0);
  await expect(page).toHaveURL(/[?&]y=\d{4}/);
});

test("학교를 골랐다 '전체'로 돌리면 학교급은 남고, 학교 고르기 첫 줄은 그 학교급 전체(건수는 적지 않음 — 숫자 카드 응시와 같은 수, 항목 117)", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "input");
  const cond = page.locator(".cond"), school = cond.getByLabel("학교", { exact: true }), rows = page.locator("main tbody tr[data-row]");
  await expect(rows).toHaveCount(4); // 올해 1학기 중간: 결과중 2 · 결과고 2
  await expect(school.locator("option").first()).toHaveText("전체 학교");
  await school.selectOption(await school.locator("option", { hasText: "결과중" }).getAttribute("value") ?? "");
  await expect(rows).toHaveCount(2);
  await school.selectOption("0");
  await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("중"); // 학교급이 남는 것은 그대로(원본도 학교급 칸이 따로)
  await expect(rows).toHaveCount(2);
  await expect(school.locator("option").first(), "첫 줄 글은 그 학교급 전체").toHaveText("중학교 전체");
});

test("숨긴 칸의 값은 새로 고쳐도 남음(#154 확인 검수 L-1): 통계에서 고등학교·2학기 기말 → 학생별 점수 변화에서 새로 고침 → 돌아가면 그대로 · 이 탭 저장이 없으면(주소만 받은 사람) 기본값", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "stats");
  const cond = page.locator(".cond"), nav = page.getByRole("navigation", { name: "내신 화면" });
  const exam = page.getByRole("group", { name: "시험", exact: true });
  await cond.getByLabel("학교급", { exact: true }).selectOption({ label: "고등학교" });
  await exam.getByRole("button", { name: "2학기 기말" }).click();
  await expect(page).toHaveURL(/[?&]e=2-/);
  await nav.getByRole("link", { name: "학생별 점수 변화", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  await expect(page).not.toHaveURL(/[?&](l|e)=/);
  const trendUrl = page.url();
  await page.reload();
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  await expect(page).not.toHaveURL(/[?&](l|e)=/); // 새로 고쳐도 숨긴 값은 주소에 싣지 않음
  await nav.getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("고");
  await expect(exam.getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  // 주소만 받은 사람: 이 탭 저장이 없으니 학교급은 기본값(전체)으로 열림
  await page.goto(trendUrl);
  await page.addInitScript(() => sessionStorage.clear()); // 새로 고친 문서가 읽기 전에 비움(새 탭과 같음 — 화면이 떠 있는 동안 지우면 늦게 온 응답의 다시 그리기가 또 적음)
  await page.reload();
  await expect(page.locator(".main h1")).toHaveText("학생별 점수 변화");
  await nav.getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]l=/);
});

test("시험 칸을 숨긴 추이 화면: '사용 안 함' 학교도 옛 기록이 있으면 학교 목록에 나옴(#154 확인 검수 L-3)", async ({ page, request }) => {
  const cid = S.cid as number;
  const e0 = (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: year - 1, semester: 2, period: "기말", subject: "수학" })).id;
  sql(`insert into org.schools (workspace_id, center_id, name, level, active) values ('weiz', ${cid}, '옛기록고', '고', false), ('weiz', ${cid}, '빈옛고', '고', false)`); // 가상: 옛 기록 있음 · 없음
  sql(`insert into assess.attempts (assessment_id, taker_name, taker_no, center_id, school_id, grade_at, score, status, source)
    values (${e0}, '옛학생', 0, ${cid}, (select id from org.schools where name = '옛기록고'), '고1', 77, '정상', 'legacy')`);
  try {
    await open(page, "nr-adm@test.kr", "student");
    for (const name of ["학생별 점수 변화", "학교별 점수 변화"]) {
      await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name, exact: true }).click();
      await expect(page.locator(".main h1")).toHaveText(name);
      const school = page.locator(".cond").getByLabel("학교", { exact: true });
      await expect(school.locator("option", { hasText: "옛기록고" })).toHaveText("옛기록고 (사용 안 함)");
      await expect(school.locator("option", { hasText: "빈옛고" })).toHaveCount(0); // 기록 없는 사용 안 함 학교는 그대로 빠짐
    }
  } finally {
    sql(`delete from assess.attempts where taker_name = '옛학생'; delete from org.schools where name in ('옛기록고', '빈옛고') and workspace_id = 'weiz'`);
  }
});

test("우수자 명단 600명 · 긴 학교 이름: 숫자·학교별 표가 맞고 본문이 옆으로 넘치지 않음(1440·390)", async ({ page, request }) => {
  const cid = S.c["weiz:송도"];
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: year, semester: 1, period: "기말", subject: "수학" })).id;
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '아주긴이름과학예술영재학교', '고')`);
  sql(`insert into assess.attempts (assessment_id, taker_name, taker_no, center_id, school_id, grade_at, score, status, source)
    select ${ex}, '많은' || i, 0, ${cid}, (select id from org.schools where name = case when i <= 30 then '아주긴이름과학예술영재학교' when i > 560 then '결과중' else '결과고' end), case when i > 560 then '중2' else '고1' end, 90 + (i % 11), '정상', 'legacy'
    from generate_series(1, 600) i`);
  await open(page, "nr-adm@test.kr", "honor");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }).click();
  const main = page.locator(".main"), foot = honorFoot(main);
  await expect(foot.all).toHaveText("600");
  await expect(await foot.of("중2")).toHaveText("40");
  await expect(await foot.of("고등학교")).toHaveText("560");
  const rowOf = (s: string) => main.getByRole("table", { name: "학교별 우수자 수" }).locator("tbody tr", { hasText: s });
  await expect(rowOf("결과고").locator("td").last()).toHaveText("530");
  await expect(rowOf("아주긴이름과학예술영재학교").locator("td").last()).toHaveText("30");
  await expect(main.getByRole("table", { name: "우수자 명단" }).locator("tbody tr")).toHaveCount(600);
  for (const w of [1440, 390]) {
    await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
    const over = await page.locator(".main .content").evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(over, `${w}px 본문 옆 넘침`).toBeLessThanOrEqual(1);
    await shot(page, `86_내신_우수자명단_600명_${w}`);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("서버 오류 때(품질 5-C D2): 알림과 [다시 불러오기]만 — '0명·기록 없음'을 그리지 않음, 다시 불러오면 결과가 나옴", async ({ page }) => {
  let broken = true;
  await page.route("**/api", async (r) => {
    if (!broken || !String(r.request().postData() ?? "").includes("\"naesinQuery\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.", code: "server" } });
  });
  await open(page, "nr-vw@test.kr", "stats");
  // 첫 화면은 기록 있는 가장 최근 시험(600명 시험)으로 열린다(덧붙임 9-8) — 이 시험은 4명 시험(올해 1학기 중간)을 본다
  await page.locator(".cond").getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const main = page.locator(".main");
  const alert = main.getByRole("alert");
  await expect(alert).toContainText("결과를 불러오지 못했습니다.");
  await expect(alert).toContainText("잠시 뒤 다시 시도해 주세요.");
  await expect(main.locator(".kpi-strip")).toHaveCount(0);
  await expect(main).not.toContainText("응시 인원");
  await shot(page, "88_내신_결과_서버오류");
  // 다른 탭(학교별·학생별 점수 변화)도 같은 모양. 탭을 옮기면 원자료를 다시 받으므로 그 응답(실패)을 기다린 뒤 본다
  const queried = () => page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"naesinQuery\""));
  let q = queried();
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "학교별 점수 변화", exact: true }).click();
  await q;
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main).not.toContainText("기록이 없습니다");
  q = queried();
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "학생별 점수 변화", exact: true }).click(); // 들어올 때마다 새로 받는다
  await q;
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main.getByLabel("학생 이름 검색")).toHaveCount(0);
  q = queried();
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "성적 통계", exact: true }).click(); // 고른 학년도로 다시 받음 → 또 실패
  await q;
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main.locator(".kpi-strip")).toHaveCount(0);
  broken = false;
  await main.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(main.getByRole("alert")).toHaveCount(0);
  await expect(main.locator(".kpi-strip")).toContainText("빼고 셈한 학생 1명");
  await page.unroute("**/api");
});

test("사용 안내: 머리의 옛 [사용법 안내]는 없고(항목 117 — 모의고사와 같음) 위 띠 [사용 안내]로 창이 열림", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "stats");
  await expect(page.locator(".head").getByRole("button", { name: "사용법 안내" })).toHaveCount(0);
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  await expect(page.locator("dialog[open][aria-label='사용 안내']")).toBeVisible();
  await shot(page, "85_내신_사용법");
});

test("첫 화면은 기록이 있는 가장 최근 시험(덧붙임 9-8): 주소에 시험이 없으면 2학기 기말(기록 있음)로 열림 · 주소에 시험이 있으면 그 시험", async ({ page, request }) => {
  const cid = S.cid as number;
  const e2 = (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: year, semester: 2, period: "기말", subject: "수학" })).id;
  S.e2 = e2;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name)
    select ${e2}, student_id, center_id, school_id, grade_at, score, status, teacher_name from assess.attempts where assessment_id = (select assessment_id from assess.attempts where score = 93.5 limit 1)`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "nr-adm@test.kr", "nr-adm@test.kr");
  await page.goto(`/#/weiz/naesin/input?c=${cid}`);
  const exam = page.locator(".cond").getByRole("group", { name: "시험", exact: true });
  await expect(exam.getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/e=2-%EA%B8%B0%EB%A7%90/);
  await page.goto(`/#/weiz/naesin/input?c=${cid}&y=${year}&e=1-%EC%A4%91%EA%B0%84`);
  await page.reload();
  await expect(exam.getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true");
  // 390: 시험 고르기는 요약 줄을 열지 않아도 보이고 바로 바뀜(덧붙임 9-10)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(exam).toBeVisible();
  await expect(page.locator(".cond").getByLabel("학년도", { exact: true })).toBeHidden();
  await exam.getByRole("button", { name: "2학기 기말" }).click();
  await expect(exam.getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "83_내신_390_시험칸_접지않음");
});

test("내신 표 정렬: 성적 통계 두 표 · 학생별 점수 · 우수자 명단과 학교별 — 점수는 높은 것부터, 이름은 가나다부터, 빈 값은 맨 아래, [처음 차례로]", async ({ page }) => {
  if (S.e2) sql(`delete from assess.attempts where assessment_id = ${S.e2}`); // 바로 앞 시험이 1학기 중간 점수를 2학기 기말로 똑같이 옮겨 넣은 줄: 두면 '앞 시험보다'가 모두 0 이라 차례를 볼 수 없음
  await page.setViewportSize({ width: 1707, height: 897 });
  await open(page, "nr-adm@test.kr", "stats");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click(); // 앞 시험이 기말에 넣은 600명과 섞이지 않게
  const main = page.locator(".main"), first = (t: Locator) => t.locator("tbody td:first-child").allInnerTexts();
  const head = (t: Locator, n: string) => t.getByRole("columnheader", { name: new RegExp(`^${n.replace(/[()]/g, "\\$&")}`) }); // 앞에서부터 맞춤: "학교" 가 "고등학교" 칸에 걸리지 않게(정렬하면 뒤에 ▲▼ 가 붙음)
  const press = async (t: Locator, n: string, sort: "ascending" | "descending", want: string[]) => {
    await head(t, n).click();
    await expect(head(t, n)).toHaveAttribute("aria-sort", sort);
    await expect(t.locator(".sort-ar"), "화살표는 하나").toHaveCount(1);
    await expect.poll(() => first(t), `${n} ${sort}`).toEqual(want);
  };
  // 성적 통계(올해 1학기 중간): 결과중 중2 평균 92.5(100 · 85), 결과고 고1 평균 93.5(특강신청은 빠짐)
  const card = (n: string) => main.locator(".card").filter({ has: page.locator("h3", { hasText: n }) });
  const sch = card("학교·학년별").locator("table"), org = await first(sch);
  await press(sch, "평균", "descending", ["결과고", "결과중"]);
  await press(sch, "평균", "ascending", ["결과중", "결과고"]);
  await press(sch, "응시(명)", "descending", ["결과중", "결과고"]);
  await press(sch, "학교", "ascending", ["결과고", "결과중"]);
  await shot(page, "79_내신_성적통계_정렬");
  await prPhoto(page, 865, "naesin-stats-sorted");
  await prPhoto(page, 865, "naesin-stats-sorted-1280", 1280);
  await card("학교·학년별").getByRole("button", { name: "처음 차례로" }).click();
  await expect.poll(() => first(sch)).toEqual(org);
  await expect(main.getByRole("button", { name: "처음 차례로" })).toHaveCount(0);
  const tch = card("담당 선생님별").locator("table"), blank = (await first(tch)).filter((x) => x === "(미입력)");
  await press(tch, "담당 선생님", "ascending", ["담당A", "담당B", ...blank]);
  await press(tch, "담당 선생님", "descending", ["담당B", "담당A", ...blank]);
  // 우수자 명단: 가린 동안은 보이는 글자로
  await page.goto("/#/weiz/naesin/honor");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click(); // 우수자 명단은 다른 화면에서 고른 시험을 따라오지 않는다(이 화면에서 고른 것만)
  const list = main.getByRole("table", { name: "우수자 명단" }), bySchool = main.getByRole("table", { name: "학교별 우수자 수" });
  await press(list, "점수", "descending", ["결O가", "결O다"]);
  await press(list, "점수", "ascending", ["결O다", "결O가"]);
  await press(list, "학년", "ascending", ["결O가", "결O다"]); // 중2 → 고1
  await press(bySchool, "학교", "ascending", ["결과고", "결과중"]);
  await press(bySchool, "중2", "descending", ["결과중", "결과고"]);
  await expect(bySchool.locator("tfoot td").first(), "합계 줄은 늘 맨 아래").toHaveText("합계");
  await shot(page, "79_내신_우수자_정렬");
  await prPhoto(page, 865, "naesin-honor-sorted");
  // 학생별 점수 변화(결과중): 결과가 70 → 100(+30), 결과나 90 → 85(-5)
  await page.goto("/#/weiz/naesin/student");
  const sel = page.getByLabel("학교", { exact: true });
  await sel.selectOption((await sel.locator("option", { hasText: "결과중" }).getAttribute("value"))!);
  const stu = main.locator("table.nr-st");
  await expect(stu.locator("tbody")).toContainText("결과가");
  const none = (await first(stu)).filter((x) => x.startsWith("많은")); // 앞 시험이 이 학교 기말에 넣은 학생: 견줄 앞 시험이 없어 어느 쪽 정렬이든 맨 아래(처음 차례 그대로)
  await press(stu, "앞 시험보다", "descending", ["결과가", "결과나", ...none]);
  await press(stu, "앞 시험보다", "ascending", ["결과나", "결과가", ...none]);
  await stu.locator("thead th").nth(2).click(); // 첫 시험(작년 2학기 기말) 점수
  await expect.poll(() => first(stu)).toEqual(["결과나", "결과가", ...none]);
  await shot(page, "79_내신_학생별점수_정렬");
  await prPhoto(page, 865, "naesin-student-sorted");
});
