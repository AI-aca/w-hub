// 모의고사·내신·실전특강 둘러보기(항목 117, 처음 보는 선생님 눈) 고침 넷 — 가상 자료(사용 안내 시험 seed, 작업공간·센터 가명)
//   1 모의고사 설정 끝에 '다음 할 일' → 성적 입력(+ 학생 넣기)으로 이어짐
//   2 기출 시험 목록: 학교를 고르기 전에는 목록이 센터 전체 → 범위 칸도 '센터 전체 학교'(앞 둘은 고를 수 없음), 학교를 고르면 '고른 학교·학년'
//   3·4 학생·반편성의 반 칸(1440·390) · 주간 기록의 출결 칸(390)이 글자를 자르지 않을 만큼 넓음
//   5 (D1) 열람 계정은 모의고사·내신 첫 화면이 보는 화면(종합성적·성적 통계), 입력 화면을 열면 입력 방법 대신 '보기 전용' 한 줄. 입력 계정은 그대로
//   6 (D3) 요일 틀이 비어 있으면 [주차 일괄 생성]이 잠기고 까닭 한 줄(날짜별 회차에서는 요일 틀로 가는 링크) — 12-17 결정 Q2 로 머리 단추 줄 밖 본문 맨 위
//   7 (D2) 리포트 차수는 '리포트 n차'(묶음 이름 '리포트 차수'), 실전특강 성적표 회차는 'n회차'
//   8 (독립 둘러보기 12-17) 열람에게 고치는 방법 글을 보이지 않음(시간표 · 날짜별 회차 · 수업 현황 · 출제 통계), 출제 통계 기록 없음은 한 번, 390 성적표 조건 요약 n회차
//   9 (12-17 결정 Q2~Q5, Q1 만점·평균 줄 이름은 사용 안내 영상을 다시 찍어야 해 #243 뒤 따로) 시간표 잠금 까닭은 본문 맨 위 · 출제 통계 첫 시험 = 기록 있는 마지막 시험 ·
//     표 위 안내는 390 에서 세 줄 이하(옮긴 글은 사용 안내의 실전특강 사용법 글에) · 390 모의 접힌 요약에 시험 이름 없음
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

test("3·4 학생·반편성 반 칸(1440·390) · 주간 기록 출결 칸(390)이 글자를 자르지 않음", async ({ page }) => {
  await open(page, `/#/${WS}/class`);
  await calm(page);
  await page.locator("aside.side").getByRole("link", { name: "학생·반편성", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("학생·반편성");
  const roster = page.url();
  // 1440: 칸이 글자 폭보다 좁아져 반 이름이 잘려 보이던 곳
  const c0 = await fits(page.getByLabel(/ 반$/).first());
  expect(c0.need, `1440 반 칸 '${c0.text}'`).toBeLessThanOrEqual(c0.have);
  await page.locator("aside.side").getByRole("link", { name: "주간 기록", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("주간 기록");
  await calm(page);
  const input = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(roster); await calm(page);
  const cls = page.getByLabel(/ 반$/).first();
  await expect(cls).toBeVisible();
  const a = await fits(cls);
  expect(a.need, `반 칸 '${a.text}'`).toBeLessThanOrEqual(a.have);
  await page.goto(input); await calm(page);
  // 390 은 학생 한 명씩 카드(칸마다 이름 + 고르기). 출결 칸 = 빈 칸 '—' 또는 출석 · 지각 · 결석
  const att = page.locator("main select[aria-label$=' 출결']").first();
  await expect(att).toBeVisible();
  const b = await fits(att);
  expect(["—", "출석", "지각", "결석"]).toContain(b.text);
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
  // 읽기가 끝나기를 기다리지 않고 누른다: 들어오자마자 보내던 '함께 보는 중' 신호(저장 동작)가 방금 누른 왼쪽 링크(모의 [성적 입력]과 같은 <a>)를
  //   '바쁨(다시 누름 막음)'으로 만들어 [성적 입력] 누름이 버려졌다(고치기 전 8번 중 1 · 10번 중 5 · 6번 중 3 실패 → 신호를 배경 요청으로, 12번 모두 통과)
  await page.goto(`/#/${WS}/naesin`);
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
  await expect(page.getByTestId("batch-why")).toHaveText("[주차 일괄 생성]이 잠겨 있습니다: 요일 틀에 시간대를 먼저 넣으세요 → [+ 시간대 추가]");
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

/** 본문(표·칸) 위 안내 글 줄 수(390) — 줄 높이로 나눈 값의 합 */
const linesAbove = (page: Page) => page.evaluate(() => {
  const c = document.querySelector("main .content")!;
  const body = c.querySelector("table, .tbox, .gridwrap");
  const bt = body ? body.getBoundingClientRect().top : Infinity;
  return [...c.querySelectorAll(".note, p, .callout")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom <= bt + 1 && !e.closest("table, .head") && !e.parentElement?.closest(".note, p, .callout"); })
    .reduce((n, e) => n + Math.round(e.getBoundingClientRect().height / (parseFloat(getComputedStyle(e).lineHeight) || 20)), 0);
});

test("9 (12-17 결정) Q5 390 접힌 요약에 시험 이름 없음", async ({ page }) => {
  await open(page, `/#/${WS}/mock`);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("시험", { exact: true })).toBeVisible();
  await expect(page.locator("main .cond-sum")).toBeVisible();
  await expect(page.locator("main .cond-sum")).not.toContainText(/\d+차 · /);
  await expect(page.locator("main .cond-sum")).toContainText("학년도");
});

test("9 (12-17 결정) Q2 시간표 잠금 까닭은 머리 밖 본문 맨 위 — 390 에서 끝까지 보임", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/#/${WS}/class/${S.tA2}/summary`);
  await calm(page);
  const why = page.getByTestId("batch-why");
  await expect(why).toBeVisible();
  await expect(page.locator("main .content [data-testid=batch-why]")).toHaveCount(1);
  await expect(page.locator("main .head [data-testid=batch-why]")).toHaveCount(0);
  const b = (await why.boundingBox())!;
  expect(b.x >= 0 && b.x + b.width <= 390, "가로로 밀지 않아도 끝까지").toBe(true);
  await expect(page.getByRole("button", { name: "주차 일괄 생성" })).toBeDisabled();
});

test("9 (12-17 결정) Q3 출제 통계 첫 시험 = 기록 있는 마지막 시험, 사람이 고르면 그대로", async ({ page }) => {
  const side = (name: string) => page.locator("aside.side").getByRole("link", { name, exact: true });
  await open(page, `/#/${WS}/naesin`, USERS.viewer, USERS.viewer);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("성적 통계");
  await side("출제 통계").click(); await calm(page);
  await expect(page.locator("main h1")).toHaveText("출제 통계");
  const exam = page.getByRole("group", { name: "시험" });
  await expect(exam.getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main .an-charts")).toBeVisible();
  await expect(page).toHaveURL(/e=1-/);
  await exam.getByRole("button", { name: "2학기 중간" }).click(); await calm(page);
  await expect(exam.getByRole("button", { name: "2학기 중간" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main .empty")).toHaveCount(1);
});

test("9 (12-17 결정) Q4 표 위 안내는 390 에서 세 줄 이하 · 옮긴 글은 사용 안내 › 실전특강 사용법 글에", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/#/${WS}/class/${S.tA2}/input`);
  await calm(page);
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  const note = page.locator("main .content .note").filter({ hasText: "시험을 안 본 학생은" });
  await expect(note).toContainText("출결을 ‘결석’으로 고르면 그 과목이 ‘안 봄’이 됩니다.");
  await expect(note.locator(".chip")).toHaveText(/만점 (\d+점|미정)/);
  await expect(page.locator("main .content")).not.toContainText("원점수 ÷ 만점");
  expect(await linesAbove(page), "성적 입력").toBeLessThanOrEqual(3);
  for (const k of ["focus", "alerts"]) {
    await page.goto(`/#/${WS}/class/${S.tA2}/${k}`); await calm(page);
    expect(await linesAbove(page), k).toBeLessThanOrEqual(3);
  }
  await page.setViewportSize({ width: 1440, height: 900 }); // 390 에서는 왼쪽 목록이 접혀 있어 넓게 열고 고른 뒤 다시 좁힌다
  await page.goto(`/#/${WS}/mock`); await calm(page);
  await page.locator("aside.side").getByRole("link", { name: "성적표", exact: true }).click(); await calm(page);
  await expect(page.locator("main h1")).toHaveText("성적표");
  await page.setViewportSize({ width: 390, height: 844 });
  // 좁히면 왼쪽 목록은 화면 너비 바뀜 알림(matchMedia change) 뒤 다시 그릴 때 접힌다 — 접히기 전에 재면 본문이 252px 좁아 줄 수가 부풀어 보인다(PR #256 CI 7줄)
  await expect(page.locator("main .sidebtn")).toBeVisible();
  await expect(page.locator("aside.side")).toBeHidden();
  expect(await linesAbove(page), "모의 성적표").toBeLessThanOrEqual(3);
  await page.goto(`/#/${WS}/class/${S.tA2}/input`); await calm(page);
  await page.getByRole("button", { name: "사용 안내" }).first().click();
  const old = page.getByRole("region", { name: "실전특강 사용법 글" });
  for (const t of ["원점수 ÷ 만점 × 100", "모의고사 점수는 여기가 아니라 모의고사에서 넣습니다", "‘입력 전’으로 보고", "사후관리 기록을 한곳에서 확인합니다", "기한 경과로 바뀝니다"]) await expect(old).toContainText(t);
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
