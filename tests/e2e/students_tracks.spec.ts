// 4-A 화면 시험: 학생 탭 '구분' 고르기(와이즈만). 기준 57번 5절 — 처음 열면 고른 구분의 지금 학생만, 나머지는 찾을 때만.
//   실서버와 같은 모양(54명 모두 실전특강 수강)에서 처음 화면이 '실전특강 54'로 열리는지, 겹치는 학생·구분 없는 학생·지난 학생,
//   영재학교·과학고 등록/끝냄(관리), 400명 넘는 경우의 처음 화면, 연세국제(구분·센터 고르기 없음)를 본다.
//   0015: 수강 중/수강 안 함(표에서 여러 명 골라 바꾸기·상세에서 한 명·찾을 때만 보기)을 두 작업공간에서 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const side = (page: Page) => page.getByLabel("학생 명단");
const pick = (page: Page) => page.getByRole("combobox", { name: "구분" });

/** 실전특강 과정 하나에 n명(이름 '실전001'…)을 수강 등록. 센터는 우리 센터 다섯 곳에 돌려 가며. */
function seedSpecial(from: number, n: number): void {
  sql(`insert into class.courses (workspace_id, name) values ('weiz', '2028 영재학교반') on conflict do nothing;
    with c as (select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort),
         s as (insert into people.students (workspace_id, name, center_id, created_by)
               select 'weiz', '실전' || lpad(g::text, 3, '0'), (select id from c offset (g % 5) limit 1), 'seed'
               from generate_series(${from}, ${from + n - 1}) g returning id)
    insert into class.enrollments (course_id, student_id) select (select id from class.courses where workspace_id = 'weiz' and name = '2028 영재학교반'), id from s;`);
}

test("실서버와 같은 모양(54명 모두 실전특강): 처음 화면은 '실전특강 54'", async ({ page }) => {
  seedSpecial(1, 54);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/students");
  await expect(pick(page)).toHaveValue("special");
  await expect(pick(page).locator("option:checked")).toHaveText("실전특강 54");
  await expect(side(page)).toContainText("실전특강 54명");
  await expect(side(page).locator(".item")).toHaveCount(54);
  await expect(side(page).locator(".item").first()).toContainText("실전");
  await expect(page.locator(".main table")).toContainText("구분");
  await expect(page.locator(".main")).not.toContainText("주말반");
  await shot(page, "41_학생_구분_처음화면_실전특강54");
});

test("겹치는 학생·구분 없는 학생·지난 학생: 고를 때·찾을 때만 보임, 관리가 영재학교·과학고 등록/끝냄", async ({ page }) => {
  // 영과만: 영재학교·과학고 등록만(실전특강 안 들음) / 지난학생: 2027 끝냄 / 새학생: 구분 없음
  sql(`insert into people.students (workspace_id, name, center_id) select 'weiz', n, (select id from org.centers where workspace_id = 'weiz' and name = '송도')
         from unnest(array['영과만', '지난학생', '새학생']) n;
       insert into people.student_tracks (student_id, track, school_year, status)
         select id, 'sci', case name when '영과만' then 2028 else 2027 end, case name when '영과만' then 'active' else 'done' end
         from people.students where name in ('영과만', '지난학생');`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  // 처음 쓰는 사람은 학생이 있는 첫 구분(영재학교·과학고 → 실전특강 → 내신 순)
  await expect(pick(page)).toHaveValue("sci");
  await expect(side(page)).toContainText("영재학교·과학고 1명");
  await pick(page).selectOption("special");
  await expect(side(page)).toContainText("실전특강 54명");
  await expect(side(page)).not.toContainText("지난학생");
  await expect(side(page)).not.toContainText("새학생");
  // 관리: 실전001 을 영재학교·과학고 2028 로 등록 → 겹치는 학생
  await side(page).getByRole("link", { name: /실전001/ }).click();
  const card = page.getByLabel("학생 구분");
  await expect(card).toContainText("반 등록: 2028 영재학교반");
  await expect(card).toContainText("5단계(내신) 자료가 들어오면 보입니다");
  await card.getByLabel("영재학교·과학고 학년도").fill("2028");
  await card.getByRole("button", { name: "입시 관리 대상으로 등록" }).click();
  await expect(card).toContainText("관리 중");
  await expect(page.locator(".head")).toContainText("영재학교·과학고");
  await expect(page.locator(".head")).toContainText("실전특강");
  await shot(page, "42_학생상세_구분_겹침");
  await pick(page).selectOption("sci");
  await expect(side(page)).toContainText("영재학교·과학고 2명");
  await expect(side(page).locator(".item")).toHaveCount(2);
  const both = side(page).getByRole("link", { name: /실전001/ });
  await expect(both.getByLabel("영재학교·과학고")).toBeVisible();
  await expect(both.getByLabel("실전특강")).toBeVisible();
  await expect(side(page).getByRole("link", { name: /영과만/ }).getByLabel("실전특강")).toHaveCount(0);
  await page.goto("/#/weiz/students");
  await shot(page, "43_학생_구분_영재학교과학고_겹침");
  // 구분 없음·전체는 고를 때만
  await pick(page).selectOption("none");
  await expect(side(page)).toContainText("구분 없음 2명");
  await expect(side(page)).toContainText("지난학생");
  await expect(side(page)).toContainText("새학생");
  await pick(page).selectOption("all");
  await expect(side(page)).toContainText("전체 57명");
  // 검색은 구분과 상관없이 전체에서, '지금 구분 없음' 표시
  await pick(page).selectOption("special");
  await page.getByLabel("학생 검색").fill("지난");
  await expect(side(page)).toContainText("검색 결과 1명");
  await expect(side(page).getByRole("link", { name: /지난학생/ })).toContainText("지금 구분 없음");
  await shot(page, "44_학생_검색_지난학생");
  await page.getByLabel("학생 검색").fill("");
  // 끝냄 → 지금 구분에서 빠지고 변경 기록에 남음
  await side(page).getByRole("link", { name: /실전001/ }).click();
  await card.getByRole("button", { name: "끝냄" }).click();
  await expect(card).toContainText("끝냄");
  await expect(page.locator(".head")).not.toContainText("영재학교·과학고");
  await page.getByRole("tab", { name: "변경 기록" }).click();
  await expect(page.locator(".tl")).toContainText("영재학교·과학고: 2028학년도 관리 중 → 2028학년도 끝냄");
  await shot(page, "45_학생_구분_변경기록");
});

test("고른 구분은 다시 열어도 기억(세 구분만), 열람 계정은 등록 단추 없음", async ({ page }) => {
  sql(`insert into core.users (email, name, status) values ('vw@test.kr', '열람', 'approved') on conflict do nothing;
       insert into core.memberships (email, workspace_id, area, role) values ('vw@test.kr', 'weiz', 'students', 'viewer') on conflict do nothing;`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "vw@test.kr");
  await page.goto("/#/weiz/students");
  await expect(pick(page)).toHaveValue("sci");
  await expect(side(page)).toContainText("영재학교·과학고 1명");
  await pick(page).selectOption("special");
  await page.reload();
  await expect(pick(page)).toHaveValue("special");
  await expect(side(page)).toContainText("실전특강 54명");
  // '전체'는 기억하지 않는다(다시 열면 고른 구분의 지금 학생만)
  await pick(page).selectOption("all");
  await expect(side(page)).toContainText("전체 57명");
  await page.reload();
  await expect(pick(page)).toHaveValue("special");
  await pick(page).selectOption("sci");
  await side(page).getByRole("link", { name: /영과만/ }).click();
  await expect(page.getByLabel("학생 구분")).toContainText("2028학년도");
  await expect(page.getByRole("button", { name: "입시 관리 대상으로 등록" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "끝냄" })).toHaveCount(0);
});

test("400명 넘는 경우: 처음 화면은 고른 구분의 앞 400명 + 검색 안내", async ({ page }) => {
  seedSpecial(55, 420);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await expect(pick(page).locator("option:checked")).toHaveText("실전특강 474");
  await expect(side(page)).toContainText("실전특강 474명");
  await expect(side(page).locator(".item")).toHaveCount(400);
  await expect(side(page)).toContainText("앞의 400명만 보입니다. 검색으로 좁혀 주세요.");
  await expect(side(page)).not.toContainText("새학생");
  await expect(page.locator(".main .head")).toContainText("474명");
  await shot(page, "46_학생_400명넘음_처음화면");
});

test("새로 등록한 학생은 바로 보임: 명단이 이번만 '구분 없음'으로 넘어가고 안내", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await page.getByRole("link", { name: "+ 학생 등록" }).click();
  await page.locator('input[name="name"]').fill("새로온");
  await page.locator('select[name="center_id"]').selectOption({ label: "송도" });
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("heading", { name: "새로온" })).toBeVisible();
  await expect(page.locator(".toast").first()).toContainText("'구분 없음'으로 바꿨습니다");
  await expect(pick(page)).toHaveValue("none");
  await expect(side(page)).toContainText("새로온");
  await shot(page, "48_새학생_등록직후_구분없음");
  await page.reload();
  await expect(pick(page)).toHaveValue("special", { timeout: 10_000 });
});

test("수강 중(0015): 표에서 여러 명 골라 수강 끝냄 → 처음 화면에서 빠지고 '수강 안 함'에서 찾음, 상세에서 다시 수강", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await expect(side(page)).toContainText("실전특강 474명");
  const bar = page.getByLabel("여러 명 한꺼번에");
  await expect(bar).toContainText("0명 고름");
  await page.getByRole("checkbox", { name: "실전001 고르기" }).check();
  await page.getByRole("checkbox", { name: "실전002 고르기" }).check();
  await expect(bar).toContainText("2명 고름");
  await shot(page, "49_학생_여러명_고름");
  await bar.getByRole("button", { name: "수강 끝냄" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "수강 끝냄" }).click();
  await expect(page.locator(".toast", { hasText: "수강 안 함으로 2명 바꿨습니다" })).toBeVisible();
  await expect(side(page)).toContainText("실전특강 472명");
  await expect(side(page)).not.toContainText("실전001");
  await expect(bar).toContainText("0명 고름");
  // 찾을 때만: '수강 안 함' 고르기·검색
  await pick(page).selectOption("left");
  await expect(pick(page).locator("option:checked")).toHaveText("수강 안 함(지난 학생) 2");
  await expect(side(page)).toContainText("수강 안 함 2명");
  await expect(side(page).getByRole("link", { name: /실전001/ })).toContainText("수강 안 함");
  await shot(page, "50_학생_수강안함_명단");
  await pick(page).selectOption("special");
  await page.getByLabel("학생 검색").fill("실전002");
  await expect(side(page)).toContainText("검색 결과 1명");
  await page.getByLabel("학생 검색").fill("");
  // 한 명: 상세에서 다시 수강(구분 근거 = 수강 등록은 그대로라 바로 실전특강으로 돌아옴)
  await pick(page).selectOption("left");
  await side(page).getByRole("link", { name: /실전001/ }).click();
  await expect(page.locator(".head")).toContainText("수강 안 함");
  await expect(page.getByLabel("학생 구분")).toContainText("수강 안 함 학생이라 처음 화면의 구분 명단에 보이지 않습니다");
  await expect(page.getByLabel("학생 구분")).toContainText("반 등록: 2028 영재학교반");   // 검수 낮음 1: 반 등록은 '수강 중'과 다른 말로
  await expect(page.getByLabel("학생 구분")).not.toContainText("수강 중:");
  await shot(page, "51_학생상세_수강안함");
  await page.locator(".head").getByRole("button", { name: "다시 수강" }).click();
  await expect(page.locator(".toast", { hasText: "수강 중으로 1명 바꿨습니다" })).toBeVisible();
  await expect(page.locator(".head").getByRole("button", { name: "수강 끝냄" })).toBeVisible();
  await expect(page.locator(".head")).toContainText("실전특강");
  await page.getByRole("tab", { name: "변경 기록" }).click();
  await expect(page.locator(".tl")).toContainText("수강: 수강 안 함 → 수강 중");
  await expect(page.locator(".tl")).toContainText("수강: 수강 중 → 수강 안 함");
  await page.goto("/#/weiz/students");
  await pick(page).selectOption("special");
  await expect(side(page)).toContainText("실전특강 473명");
});

test("연세국제: 구분 고르기·센터 고르기 없음(센터 하나), 등록 화면도 센터 고정, 수강 고르기는 와이즈만과 같은 방식", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/yonsei/students");
  await expect(side(page)).toContainText("수강 중 0명");
  await expect(page.getByRole("combobox", { name: "수강" })).toHaveValue("cur");
  await expect(pick(page)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "센터" })).toHaveCount(0);
  await shot(page, "47_연세국제_학생_고르기없음");
  await page.getByRole("link", { name: "+ 학생 등록" }).click();
  await expect(page.locator('select[name="center_id"]')).toHaveCount(0);
  await expect(page.getByLabel("센터")).toHaveValue("세종");
  await page.locator('input[name="name"]').fill("연세학생");
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("heading", { name: "연세학생" })).toBeVisible();
  await expect(page.locator(".crumb")).toContainText("세종");
  await expect(page.getByLabel("학생 구분")).toHaveCount(0);
  await expect(side(page)).toContainText("수강 중 1명");
  await page.locator(".head").getByRole("button", { name: "수강 끝냄" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "수강 끝냄" }).click();
  await expect(page.locator(".toast", { hasText: "수강 안 함으로 1명 바꿨습니다" })).toBeVisible();
  await expect(side(page)).toContainText("수강 중 0명");
  await page.getByRole("combobox", { name: "수강" }).selectOption("left");
  await expect(side(page)).toContainText("수강 안 함 1명");
  await expect(side(page).getByRole("link", { name: /연세학생/ })).toContainText("수강 안 함");
  await shot(page, "52_연세국제_수강안함");
});
