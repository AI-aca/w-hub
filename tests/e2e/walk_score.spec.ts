// 모의고사·내신·실전특강 둘러보기(항목 117, 처음 보는 선생님 눈) 고침 넷 — 가상 자료(사용 안내 시험 seed, 작업공간·센터 가명)
//   1 모의고사 설정 끝에 '다음 할 일' → 성적 입력(+ 학생 넣기)으로 이어짐
//   2 기출 시험 목록: 학교를 고르기 전에는 목록이 센터 전체 → 범위 칸도 '센터 전체 학교'(앞 둘은 고를 수 없음), 학교를 고르면 '고른 학교·학년'
//   3·4 학생·반편성의 반 칸(1440·390) · 성적 입력의 출결 칸(390)이 글자를 자르지 않을 만큼 넓음
//   5 (D1) 열람 계정은 모의고사·내신 첫 화면이 보는 화면(종합성적·성적 통계), 입력 화면을 열면 입력 방법 대신 '보기 전용' 한 줄. 입력 계정은 그대로
//   6 (D3) 요일 틀이 비어 있으면 [주차 일괄 생성]이 잠기고 옆에 까닭 한 줄(날짜별 회차에서는 요일 틀로 가는 링크)
//   7 (D2) 리포트 차수는 '리포트 n차'(묶음 이름 '리포트 차수'), 실전특강 성적표 회차는 'n회차'
//   8 (독립 둘러보기 12-17) 열람에게 고치는 방법 글을 보이지 않음(시간표 · 날짜별 회차 · 수업 현황 · 출제 통계), 출제 통계 기록 없음은 한 번, 390 성적표 조건 요약 n회차
//   10 (12-17 결정 Q1) 모의 성적 입력 표 머리의 만점 · 평균 줄 첫 칸에 이름(사용 안내 영상 지문도 다시 찍음)
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { NS, OWNER, S, seed, USERS, WS } from "./guide_steps";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);

test("준비: 가상 자료", async ({ request }) => {
  test.setTimeout(180_000);
  await seed(request);
});

const open = async (page: Page, path: string, who = OWNER.email, name = OWNER.name) => { await prepare(page); await page.goto("/"); await loginAs(page, who, name); await page.goto(path); };
const calm = (page: Page) => expect(page.locator("main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
/** 고르기 칸에 지금 보이는 글자가 칸 안에 다 들어가는지(화살표 자리 24px 빼고) */
const fits = (sel: Locator) => sel.evaluate((el: HTMLSelectElement) => {
  const s = getComputedStyle(el), c = document.createElement("canvas").getContext("2d")!;
  c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const text = el.selectedOptions[0]?.textContent ?? "";
  return { text, need: Math.ceil(c.measureText(text).width) + 24, have: Math.floor(el.clientWidth) };
});

test("1 모의고사 설정 끝의 '다음 할 일' → 성적 입력에서 학생 넣기", async ({ page }) => {
  await open(page, `/#/${WS}/mock`);
  await page.locator("aside.side").getByRole("link", { name: "모의고사 설정", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("모의고사 설정");
  const next = page.locator("main p.note", { hasText: "다음 할 일" });
  await expect(next).toBeVisible();
  await next.getByRole("link", { name: "성적 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByRole("button", { name: "+ 학생 넣기" })).toBeVisible();
});

test("2 기출 시험 목록: 학교를 고르기 전에는 범위 칸이 '센터 전체 학교'(보이는 목록과 같음), 고르면 '고른 학교·학년'", async ({ page }) => {
  await open(page, `/#/${WS}/naesin/qlist`);
  await calm(page);
  const scope = page.getByLabel("범위", { exact: true });
  await expect(scope).toHaveValue("all");
  await expect(scope.locator("option[value=school]")).toBeDisabled();
  await expect(scope.locator("option[value=school_all]")).toBeDisabled();
  await expect(page.locator("main table tbody tr")).toHaveCount(1); // 가상중 2학년 1학기 중간(학교를 안 골라도 보임)
  await page.locator(".head .cond select").filter({ has: page.locator("option", { hasText: NS.m1 }) }).first().selectOption({ label: NS.m1 });
  await expect(scope).toHaveValue("school");
  await expect(scope.locator("option[value=school]")).toBeEnabled();
});

test("3·4 학생·반편성 반 칸(1440·390) · 성적 입력 출결 칸(390)이 글자를 자르지 않음", async ({ page }) => {
  await open(page, `/#/${WS}/class`);
  await calm(page);
  await page.locator("aside.side").getByRole("link", { name: "학생·반편성", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("학생·반편성");
  const roster = page.url();
  // 1440: 칸이 글자 폭보다 좁아져 반 이름이 잘려 보이던 곳
  const c0 = await fits(page.getByLabel(/ 반$/).first());
  expect(c0.need, `1440 반 칸 '${c0.text}'`).toBeLessThanOrEqual(c0.have);
  await page.locator("aside.side").getByRole("link", { name: "성적 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  const input = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(roster); await calm(page);
  const cls = page.getByLabel(/ 반$/).first();
  await expect(cls).toBeVisible();
  const a = await fits(cls);
  expect(a.need, `반 칸 '${a.text}'`).toBeLessThanOrEqual(a.have);
  await page.goto(input); await calm(page);
  const att = page.locator("main table select").first();
  await expect(att).toBeVisible();
  const b = await fits(att);
  expect(b.text).toBe("출석");
  expect(b.need, `출결 칸 '${b.text}'`).toBeLessThanOrEqual(b.have);
});

test("5 (D1) 열람 계정: 첫 화면 = 보는 화면 · 입력 화면은 '보기 전용' 한 줄", async ({ page }) => {
  const side = (name: string) => page.locator("aside.side").getByRole("link", { name, exact: true });
  await open(page, `/#/${WS}/mock`, USERS.viewer, USERS.viewer);
  await expect(page.locator("main h1")).toHaveText("종합성적");
  await expect(page).toHaveURL(/\/total$/);
  await side("성적 입력").click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByTestId("view-only")).toHaveText("보기 전용입니다. 점수는 입력 권한이 있는 분이 넣습니다.");
  await expect(page.locator("main")).not.toContainText("엑셀에서 여러 칸을 복사해");
  await page.goto(`/#/${WS}/naesin`); await calm(page); // 읽기가 끝난 뒤 누른다(읽는 중에 누르면 성적 통계에 머문 일이 두 번 — 까닭 미확인, 보고서에 적음)
  await expect(page.locator("main h1")).toHaveText("성적 통계");
  await expect(side("성적 통계")).toHaveAttribute("aria-current", "page");
  await side("성적 입력").click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByTestId("view-only")).toBeVisible();
});

test("5 (D1) 입력 계정: 모의고사·내신 첫 화면은 그대로 성적 입력, '보기 전용' 줄 없음", async ({ page }) => {
  await open(page, `/#/${WS}/mock`, USERS.editor, USERS.editor);
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByTestId("view-only")).toHaveCount(0);
  await page.goto(`/#/${WS}/naesin`);
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByTestId("view-only")).toHaveCount(0);
});

test("6 (D3) 요일 틀이 비면 [주차 일괄 생성] 잠김 + 까닭 한 줄", async ({ page }) => {
  await open(page, `/#/${WS}/class/${S.tA2}/summary`);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("시간표");
  await expect(page.getByRole("button", { name: "주차 일괄 생성" })).toBeDisabled();
  await expect(page.getByTestId("batch-why")).toHaveText("요일 틀에 시간대를 먼저 넣으세요 → [+ 시간대 추가]");
  await page.goto(`/#/${WS}/class/${S.tA2}/detail`); await calm(page);
  await expect(page.getByRole("button", { name: "주차 일괄 생성" })).toBeDisabled();
  await page.getByTestId("batch-why").getByRole("link", { name: "요일 틀" }).click();
  await expect(page).toHaveURL(new RegExp(`/class/${S.tA2}/summary$`));
});

test("7 (D2) 리포트 차수 = '리포트 n차'(묶음 이름 '리포트 차수') · 성적표 회차 = 'n회차'", async ({ page }) => {
  await open(page, `/#/${WS}/class/${S.tA2}/report`);
  await calm(page);
  const g = page.getByRole("tablist", { name: "리포트 차수" });
  await expect(g.getByRole("tab").first()).toHaveText(/^리포트 1차 \(/);
  await expect(page.locator(".cf", { has: g }).locator(".cf-l")).toHaveText("리포트 차수");
  await page.goto(`/#/${WS}/class/${S.tA2}/mock`); await calm(page);
  await expect(page.getByRole("tablist", { name: "회차" }).getByRole("tab").first()).toHaveText(/^1회차/);
});

test("8 (독립 둘러보기 12-17) 열람: 고치는 방법 글은 고칠 수 있는 분에게만 · 출제 통계 기록 없음은 한 번 · 390 성적표 조건 요약도 'n회차'", async ({ page }) => {
  await open(page, `/#/${WS}/class/${S.tA2}/summary`, USERS.viewer, USERS.viewer);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("시간표");
  await expect(page.locator("main .content")).not.toContainText("칸을 누르면 과목·강사를 고칩니다");
  await page.goto(`/#/${WS}/class/${S.tA2}/detail`); await calm(page);
  await expect(page.locator("main .content")).not.toContainText("회차를 고치거나 지웁니다");
  await page.goto(`/#/${WS}/class/${S.tA2}/overview`); await calm(page);
  await expect(page.locator("main .content")).not.toContainText("[날짜별 회차]에서 넣습니다");
  await page.goto(`/#/${WS}/naesin/qstats`); await calm(page);
  await expect(page.locator("main h1")).toHaveText("출제 통계");
  await expect(page.locator("main .empty")).toHaveCount(1); // 그림 칸마다 되풀이하지 않음
  await expect(page.locator("main .empty")).toContainText("기록이 없습니다.");
  await expect(page.locator("main .empty")).not.toContainText("[문항 입력]");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/${WS}/class/${S.tA2}/mock`); await calm(page);
  await expect(page.locator("main .head")).toContainText(/\d+회차 · /);
  await expect(page.locator("main .head")).not.toContainText(/\d+회 · /);
});

test("8-2 원장: 시간표 · 출제 통계 안내 글은 그대로", async ({ page }) => {
  await open(page, `/#/${WS}/class/${S.tA2}/summary`);
  await calm(page);
  await expect(page.locator("main .content")).toContainText("칸을 누르면 과목·강사를 고칩니다");
  await page.goto(`/#/${WS}/naesin/qstats`); await calm(page);
  await expect(page.locator("main .empty")).toHaveCount(1);
  await expect(page.locator("main .empty")).toContainText("문항은 [문항 입력]에서 넣습니다.");
});

test("10 (12-17 결정) Q1 모의 성적 입력 표: 만점 · 평균 줄 첫 칸에 이름", async ({ page }) => {
  await open(page, `/#/${WS}/mock`);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.locator("table.mki thead tr.mx th.rl")).toHaveText("만점");
  await expect(page.locator("table.mki thead tr.av th.rl")).toHaveText("평균");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("table.mki thead tr.mx th.rl")).toBeVisible(); // 왼쪽 고정 칸이라 390 에서도 보임
});
