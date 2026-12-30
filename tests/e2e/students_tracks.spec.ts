// 4-A 화면 시험: 학생 탭 '구분' 고르기(작업공간 A). 처음 열면 구분은 '전체'(구분 없는 학생도 보이게 — 총괄 결정 12-23), 고른 구분은 기억.
//   실서버와 같은 모양(54명 모두 실전특강 수강)에서 처음 화면이 '전체 54'로 열리는지, 겹치는 학생·구분 없는 학생·지난 학생,
//   영재학교·과학고 등록/끝냄(관리), 400명 넘는 경우의 처음 화면, 작업공간 B(구분·센터 고르기 없음)를 본다.
//   연도 고르기(설계 60번): 처음에는 전체 연도(총괄 결정 12-23 — 새해 첫날 올해가 비어 학생이 가려지지 않게), 고르면 그 해 · 연도 없음.
//   화면 말(검수 M-2): 다닌 해는 'N년', 입시 학년도는 '입시 N학년도'. 구분은 명단·표·상세 머리·카드 머리 모두 고른 연도 기준(M-3).
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
/** 알림(5초)이 머리 표시를 가리지 않게 사라진 뒤 찍는다 */
const cleanShot = async (page: Page, name: string) => { if (!shots) return; await expect(page.locator("#toasts .toast")).toHaveCount(0, { timeout: 10_000 }); await shot(page, name); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// 학생 목록은 화면 하나라 왼쪽이 없다: 고른 조건·건수는 머리 칩(what), 명단은 본문 표(rows). 한 학생을 열면 왼쪽 = 같은 조건의 명단(side)
const side = (page: Page) => page.getByLabel("학생 명단");
const what = (page: Page) => page.getByTestId("stu-what");
const rows = (page: Page) => page.locator(".main table tbody tr");
const row = (page: Page, name: string) => page.locator(".main table tbody tr", { hasText: name });
const pick = (page: Page) => page.getByRole("combobox", { name: "구분", exact: true });
const yearSel = (page: Page) => page.getByRole("combobox", { name: "연도" });
/** 올해(한국 시간 1월 기준). 시험 자료의 입시 학년도는 이것에 맞춰 정한다(날짜가 바뀌어도 같은 결과) */
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));

/** 실전특강 과정 하나에 n명(이름 '실전001'…)을 수강 등록. 센터는 우리 센터 다섯 곳에 돌려 가며. */
function seedSpecial(from: number, n: number): void {
  sql(`insert into class.courses (workspace_id, name) values ('weiz', '2028 영재학교반') on conflict do nothing;
    with c as (select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort),
         s as (insert into people.students (workspace_id, name, center_id, created_by)
               select 'weiz', '실전' || lpad(g::text, 3, '0'), (select id from c offset (g % 5) limit 1), 'seed'
               from generate_series(${from}, ${from + n - 1}) g returning id)
    insert into class.enrollments (course_id, student_id) select (select id from class.courses where workspace_id = 'weiz' and name = '2028 영재학교반'), id from s;`);
}

test("실서버와 같은 모양(54명 모두 실전특강): 처음 화면은 '전체 54'", async ({ page }) => {
  seedSpecial(1, 54);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/students");
  await expect(pick(page)).toHaveValue("all");
  await expect(pick(page).locator("option:checked")).toHaveText("모든 구분 · 54명");
  await expect(what(page)).toContainText("모든 구분 54명");
  await expect(pick(page).locator("option[value=special]")).toHaveText("실전특강 · 54명");
  await expect(rows(page)).toHaveCount(54);
  await expect(rows(page).first()).toContainText("실전");
  await expect(page.locator(".main table")).toContainText("구분");
  await expect(page.locator(".main")).not.toContainText("주말반");
  await shot(page, "41_학생_구분_처음화면_실전특강54");
});

test("연도·구분: 처음에는 전체 연도, 올해·지난 해·연도 없음은 고를 때, 관리가 영재학교·과학고 등록/끝냄, 상세 머리 구분 = 명단 구분", async ({ page }) => {
  // 영과만: 입시 Y+2학년도 관리(→ Y·Y+1년, 실전특강 안 들음) / 지난학생: 입시 Y−1학년도 끝냄(→ Y−3·Y−2년) / 새학생: 자료 없음(연도 없음)
  sql(`insert into people.students (workspace_id, name, center_id) select 'weiz', n, (select id from org.centers where workspace_id = 'weiz' and name = '송도')
         from unnest(array['영과만', '지난학생', '새학생']) n;
       insert into people.student_tracks (student_id, track, school_year, status)
         select id, 'sci', case name when '영과만' then ${Y + 2} else ${Y - 1} end, case name when '영과만' then 'active' else 'done' end
         from people.students where name in ('영과만', '지난학생');`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  // 처음: 모든 연도(실전 54 + 영과만 + 지난학생 + 새학생), 구분은 전체. 올해는 고를 때
  await expect(yearSel(page)).toHaveValue("all");
  await expect(yearSel(page).locator("option:checked")).toHaveText("모든 연도 · 57명");
  await expect(pick(page)).toHaveValue("all");
  await expect(what(page)).toContainText("모든 연도 · 모든 구분 57명");
  await expect(yearSel(page).locator(`option[value="${Y}"]`)).toHaveText(`${Y}년(올해) · 55명`);
  await yearSel(page).selectOption(String(Y));
  await expect(what(page)).toContainText(`${Y}년 · 모든 구분 55명`);
  await expect(page.locator(".cond")).not.toContainText("학년도"); // 조건 줄에는 '학년도'가 없다(한 화면 한 뜻)
  await pick(page).selectOption("special");
  await expect(what(page)).toContainText("실전특강 54명");
  await expect(page.locator(".main table")).not.toContainText("지난학생");
  await expect(page.locator(".main table")).not.toContainText("새학생");
  // 관리: 실전001 을 영재학교·과학고 입시 Y+2학년도로 등록 → 겹치는 학생
  await row(page, "실전001").click();
  const card = page.getByLabel("학생 구분");
  await expect(card).toContainText("반 등록: 2028 영재학교반");
  await expect(card).toContainText("내신 성적 자료가 들어오면 보입니다");
  await card.getByRole("button", { name: "입시 등록", exact: true }).click(); // 구분 카드 [입시 등록] → 작은 창(항목 117 뼈대 9절)
  const tdg = page.getByRole("dialog", { name: "입시 등록" });
  await tdg.getByLabel("영재학교·과학고 입시 학년도").selectOption(String(Y + 2));
  await tdg.getByRole("button", { name: "입시 등록", exact: true }).click();
  await expect(tdg).toHaveCount(0);
  await expect(card).toContainText("관리 중");
  await expect(card).toContainText(`입시 ${Y + 2}학년도`);
  await expect(card).toContainText(`${Y}년·${Y + 1}년 학생`);
  await expect(card).toContainText(`${Y + 1}년(입시 관리) · ${Y}년(입시 관리·실전특강)`);
  await expect(card).toContainText(new RegExp(`반 등록: 2028 영재학교반\\s*수강 중\\s*${Y}년 학생`));
  // 구분은 칩이 아니라 학생 정보 탭의 구분 카드 머리에(뼈대 확정 3절 — 화면 머리의 칩은 상태에만)
  await expect(card.locator(".ch")).toContainText("입시 관리");
  await expect(card.locator(".ch")).toContainText("실전특강");
  await expect(page.locator(".head .chip")).toHaveCount(0);
  await cleanShot(page, "42_학생상세_구분_겹침");
  // 한 명 화면에는 목록용 조건 줄이 없다(미리 훑기 ③): 목록으로 돌아가 구분을 고른 뒤 다시 연다
  await page.locator(".side").getByRole("link", { name: "← 학생 목록" }).click();
  await pick(page).selectOption("manage");
  await row(page, "실전001").click();
  await expect(side(page)).toContainText("입시 관리 2명");
  await expect(side(page).locator(".item")).toHaveCount(2);
  // 왼쪽 명단은 한 줄, 칩 없음(뼈대 확정 3절 · 차례 4-2) — 구분은 학생 정보 탭의 구분 카드에
  await expect(side(page).locator(".chip")).toHaveCount(0);
  await page.goto("/#/weiz/students");
  await shot(page, "43_학생_구분_영재학교과학고_겹침");
  // 지난 해: 고르면 그 해 학생(지난학생 = Y−2년 영재학교·과학고)
  await yearSel(page).selectOption(String(Y - 2));
  await expect(what(page)).toContainText(`${Y - 2}년 · 입시 관리 1명`);
  await expect(page.locator(".main table")).toContainText("지난학생");
  await cleanShot(page, "44_학생_지난연도");
  // 연도 없음(자료 없는 새학생)·전체는 고를 때만
  await yearSel(page).selectOption("none");
  await pick(page).selectOption("none");
  await expect(what(page)).toContainText("연도 없음 · 구분 없음 1명");
  await expect(page.locator(".main table")).toContainText("구분 없음");
  await expect(page.locator(".main table")).not.toContainText("지금 구분 없음");
  await expect(page.locator(".main table")).toContainText("새학생");
  await shot(page, "44_학생_연도없음");
  await yearSel(page).selectOption("all");
  await pick(page).selectOption("all");
  await expect(what(page)).toContainText("모든 연도 · 모든 구분 57명");
  await shot(page, "44_학생_전체연도");
  // 검색은 연도·구분과 상관없이 전체에서, 가장 최근 해를 'N년'으로 함께 표시
  await yearSel(page).selectOption(String(Y));
  await pick(page).selectOption("special");
  await page.getByLabel("학생 검색").fill("지난");
  await expect(what(page)).toContainText("검색 결과 1명");
  await expect(row(page, "지난학생")).toContainText(`${Y - 2}년`);
  await page.getByLabel("학생 검색").fill("영과만");
  await expect(row(page, "영과만")).toContainText(`${Y}년`); // 입시 준비 해 Y·Y+1 중 올해까지의 가장 최근(앞으로의 해 Y+1 이 아님)
  await page.getByLabel("학생 검색").fill("새학");
  await expect(row(page, "새학생").locator("td").nth(5), "최근 연도 칸: 자료가 없으면 -").toHaveText("-");
  await shot(page, "44_학생_검색_지난학생");
  await page.getByLabel("학생 검색").fill("");
  // 끝냄 → 바뀐 내역에 남음. 그 해 입시 관리 학생이었으므로 그 해 명단·상세 머리(같은 기준)에는 남는다(검수 M-3)
  await row(page, "실전001").click();
  await card.getByRole("button", { name: "끝냄" }).click();
  await page.getByRole("dialog", { name: "입시 관리 끝내기" }).getByRole("button", { name: "끝내기" }).click(); // 확인 창(학생 링크가 닫힘 — #220 검수 4)
  await expect(card).toContainText("끝냄");
  await expect(card.locator(".ch")).toContainText(new RegExp(`${Y}년\\s*입시 관리\\s*실전특강`));
  await expect(side(page).getByRole("link", { name: /실전001/ })).toBeVisible(); // 명단에는 남음(칩 없이 한 줄)
  // 한 명 화면에는 연도 고르기가 없고(미리 훑기 ③) 목록에서 고른 연도가 주소(?y=)로 와 머리를 정한다 — 다른 해 주소면 머리도 그 해 기준
  const one = page.url();
  await page.goto(one.replace(/([?&]y=)[^&]*/, `$1${Y - 2}`));
  await expect(card.locator(".ch")).toContainText(new RegExp(`${Y - 2}년\\s*구분 없음`));
  await page.goto(one);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click(); // 바뀐 내역은 머리 보조 단추로 여는 옆 창
  const hrow = page.getByRole("dialog", { name: "바뀐 내역" }).locator("tbody tr", { hasText: "영재학교·과학고" }).first();
  await expect(hrow).toContainText(`입시 ${Y + 2}학년도 관리 중 → 입시 ${Y + 2}학년도 끝냄`);
  await page.keyboard.press("Escape");
  await shot(page, "45_학생_구분_변경기록");
});

test("고른 구분은 다시 열어도 기억(전체·구분 없음 포함), 열람 계정은 등록 단추 없음", async ({ page }) => {
  sql(`insert into core.users (email, name, status) values ('vw@test.kr', '열람', 'approved') on conflict do nothing;
       insert into core.memberships (email, workspace_id, area, role) values ('vw@test.kr', 'weiz', 'students', 'viewer') on conflict do nothing;`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "vw@test.kr");
  await page.goto("/#/weiz/students");
  await expect(pick(page)).toHaveValue("all"); // 기억한 구분이 없으면 전체
  await expect(what(page)).toContainText("모든 연도 · 모든 구분 57명");
  await yearSel(page).selectOption(String(Y));
  await pick(page).selectOption("manage");
  await expect(what(page)).toContainText("입시 관리 2명");
  await pick(page).selectOption("special");
  await page.goto("about:blank"); await page.goto("/#/weiz/students"); // 조건 없는 주소(메뉴로 새로 열기)
  await expect(pick(page)).toHaveValue("special");
  await expect(what(page)).toContainText("실전특강 54명");
  // '전체'도 기억한다(총괄 결정 12-23). 새로 고침은 주소 조건 그대로(화면_기준 3-0)
  await pick(page).selectOption("all");
  await expect(what(page)).toContainText("모든 연도 · 모든 구분 57명"); // 연도는 기억하지 않는다(새로 열면 전체 연도)
  await page.reload();
  await expect(pick(page)).toHaveValue("all");
  await page.goto("about:blank"); await page.goto("/#/weiz/students"); // 조건 없는 주소로 새로 열기
  await expect(pick(page)).toHaveValue("all");
  await pick(page).selectOption("manage");
  await row(page, "영과만").click();
  await expect(page.getByLabel("학생 구분")).toContainText(`입시 ${Y + 2}학년도`);
  await expect(page.getByRole("button", { name: "입시 등록", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "끝냄" })).toHaveCount(0);
});

test("400명 넘는 경우: 처음 화면은 고른 구분의 앞 400명 + 검색 안내", async ({ page }) => {
  seedSpecial(55, 420);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await expect(pick(page).locator("option:checked")).toHaveText("실전특강 · 474명");
  await expect(what(page)).toContainText("실전특강 474명");
  await expect(rows(page)).toHaveCount(474); // 목록 표는 모두
  await expect(page.locator(".main .head")).toContainText("474명");
  await rows(page).first().click(); // 한 학생을 열면 왼쪽 명단은 앞 400명 + 찾기 안내
  await expect(side(page).locator(".item")).toHaveCount(400);
  await expect(side(page)).toContainText("앞의 400명만 보입니다. 검색으로 좁혀 주세요.");
  await expect(side(page)).not.toContainText("새학생");
  await shot(page, "46_학생_400명넘음_처음화면");
});

test("새로 등록한 학생은 바로 보임: 명단이 이번만 '연도 없음'으로 넘어가고 안내('전체' 연도면 '구분 없음')", async ({ page }) => {
  test.setTimeout(60_000); // 등록 두 번 + 다시 열기(걷기 (가)) — 30초 기본에 CI 에서 끝 단계가 잘림(run 50877010367 · 50877241882 · redesign 50880239146 · PR 339 50883502607)
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await yearSel(page).selectOption(String(Y)); // 한 해를 고른 채 등록하면 이번만 '연도 없음'으로
  // [+ 학생 등록] = 목록 위 창(항목 117 뼈대 9절). 등록 뒤 화면을 옮기지 않고 보던 목록에 새 줄 — 새 학생이 보이게 명단이 이번만 넘어가고 조건 줄에 알림
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await reg.getByLabel("1번째 줄 이름", { exact: true }).fill("새로온");
  await reg.getByLabel("센터", { exact: true }).selectOption({ label: "송도" });
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "'연도 없음'에 있어 명단을 바꿨습니다" })).toBeVisible();
  await expect(page).toHaveURL(/[?&]y=none/);
  await expect(page).toHaveURL(/[?&]k=none/);
  await expect(page.locator(".main table tbody tr", { hasText: "새로온" })).toBeVisible();
  await shot(page, "48_새학생_등록직후_연도없음");
  // 위 띠 [학생]을 다시 누르면 이번만 넘어간 명단이 기본(기억한 구분·전체 연도)으로 — 같은 페이지 안에서도(걷기 (가) 흠 1)
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true }).click();
  await expect(pick(page)).toHaveValue("special");
  await expect(yearSel(page)).toHaveValue("all");
  await expect(page).not.toHaveURL(/[?&]y=none/);
  await expect(page.getByRole("status").filter({ hasText: "명단을 바꿨습니다" })).toHaveCount(0);
  await page.goto("about:blank"); await page.goto("/#/weiz/students"); // 이번만 넘어간 명단: 메뉴로 새로 열면 기억한 구분·전체 연도로
  await expect(pick(page)).toHaveValue("special", { timeout: 10_000 });
  await expect(yearSel(page)).toHaveValue("all");
  // '전체' 연도를 고른 채 등록하면 연도는 그대로, 구분만 '구분 없음'으로(옛 '수강' 말 없음, 검수 L-3)
  await yearSel(page).selectOption("all");
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await reg.getByLabel("1번째 줄 이름", { exact: true }).fill("또새로");
  await reg.getByLabel("센터", { exact: true }).selectOption({ label: "송도" });
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "구분이 없어 명단을 '구분 없음'으로 바꿨습니다" })).toBeVisible();
  await expect(page.locator(".main table tbody tr", { hasText: "또새로" })).toBeVisible();
  await expect(page.locator("#toasts")).not.toContainText("수강");
  await expect(page).toHaveURL(/[?&]y=all/);
  await expect(page).toHaveURL(/[?&]k=none/);
});

test("해가 바뀐 직후(2027-01-01 · 2027-03-02 처럼): 처음은 전체 연도라 빈 화면이 아니고, 올해 칸은 0명으로 보임", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  // 화면 시계만 Y+5년 1월 1일로(서버 자료는 그대로): 그 해 학생 0명이어도 처음 화면은 전체 연도(총괄 결정 12-23 — 옛 '자료가 있는 가장 최근 해 + 알림'을 바꿈)
  await page.clock.setFixedTime(new Date(`${Y + 5}-01-01T09:00:00+09:00`));
  await page.goto("/#/weiz/students");
  await expect(yearSel(page)).toHaveValue("all");
  await expect(page.getByRole("status").filter({ hasText: "자료가 아직 없어" })).toHaveCount(0);
  await expect(yearSel(page).locator(`option[value="${Y + 5}"]`)).toHaveText(`${Y + 5}년(올해) · 0명`);
  await expect(rows(page).first()).toBeVisible();
  await shot(page, "49_학생_새해_전체연도");
});

test("작업공간 B: 구분 고르기·센터 고르기 없음(센터 하나), 등록 창도 센터 고정", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/yonsei/students");
  await expect(what(page)).toContainText("학생 0명");
  await expect(pick(page)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "센터" })).toHaveCount(0);
  await shot(page, "47_작업공간 B_학생_고르기없음");
  // [+ 학생 등록] = 목록 위 창(항목 117 뼈대 9절). 센터는 고르기 없이 보여 주기만
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByRole("combobox", { name: /센터/ })).toHaveCount(0);
  await expect(reg.getByLabel("센터", { exact: true })).toHaveValue("세종");
  await reg.getByLabel("1번째 줄 이름", { exact: true }).fill("B학생");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0);
  await page.locator(".main table tbody tr", { hasText: "B학생" }).click();
  await expect(page.getByRole("heading", { name: "B학생" })).toBeVisible();
  await expect(page.locator(".head .chip", { hasText: "세종" }), "작업공간 B 는 센터 1곳이라 머리에 센터 칩 없음(7단계 마감 E3)").toHaveCount(0);
  await expect(page.getByTestId("stu-facts"), "사실 한 줄에도 센터 없음 — 학교·학년도 없는 B 학생은 한 줄이 비어 그리지 않음").toHaveCount(0); // 경로는 목록으로 가는 "학생"
  await expect(page.getByLabel("학생 구분")).toHaveCount(0);
  // 구분이 없는 작업공간도 학생 상세에 연도 한 줄(검수 L-5)
  await expect(page.getByLabel("학생 연도")).toContainText("연도 없음");
});

test("미리 훑기 ③④: 학생 한 명 화면에는 목록용 조건 줄이 없고, 목록으로 돌아가면 고른 조건 그대로 · 등록은 목록 위 창이라 조건 줄·목록이 그대로", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await page.locator(".main table tbody tr").first().click();
  await expect(page).toHaveURL(/students\/[^/?]+\?.*k=special/);
  await expect(page.locator(".head .cond")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "학생 명단" })).toBeVisible();
  await page.locator(".side").getByRole("link", { name: "← 학생 목록" }).click();
  await expect(pick(page)).toHaveValue("special");
  // 등록은 화면이 아니라 목록 위 창(항목 117 뼈대 9절): 닫으면 고른 조건 그대로 목록
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg).toBeVisible();
  await expect(page.getByRole("navigation", { name: "학생 명단" })).toHaveCount(0);
  await reg.getByRole("button", { name: "닫기" }).first().click();
  await expect(reg).toHaveCount(0);
  await expect(pick(page)).toHaveValue("special");
});
