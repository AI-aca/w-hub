// 4-B 화면 시험: 성적 › 모의고사 — 시험 만들기 → 설정 → 성적 입력(자동 저장·만점 초과·붙여넣기·다른 분 입력 반영) → 종합성적 → 순위,
// 권한별 화면(입력은 설정 탭 없음, 열람은 칸 잠김), 과거 자료용 센터 보기, 실전특강 연결(실전특강 입력표의 모의 칸이 읽기 전용·같은 값).
// scores_mock 영역은 운영에서 아직 꺼져 있다(ready=false). 이 시험에서만 켜고, 꺼져 있으면 메뉴에 안 보이는 것도 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const NAMES = ["모의가", "모의나", "모의다", "모의라", "모의마"];

test("영역이 꺼져 있으면(운영 그대로) 성적 메뉴가 안 보임", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr");
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.locator("nav.menu")).toContainText("학생");
  await expect(page.locator("nav.menu")).not.toContainText("성적");
});

test("준비: 영역 켜기(시험에서만)·계정·영재학교·과학고 학생 5명", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  for (const [e, role] of [["mk-ed@test.kr", "editor"], ["mk-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role }] });
  }
  S.ed = await token(request, "mk-ed@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  for (const [i, n] of NAMES.entries()) {
    const s = await call(request, S.owner, "studentSave", { name: n, center_id: cid(i < 3 ? "송도" : "청라") });
    S[n] = s.id;
    await call(request, S.owner, "studentTrackSave", { student_id: s.id, school_year: 2028 });
  }
});

test("관리: 시험 만들기 → 시험 설정(문항·배점·커트라인·시행일) 저장", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/scores");
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).click();
  const dlg = page.locator("dialog");
  await dlg.getByLabel("학년도").fill("2028");
  await dlg.getByLabel("시험 이름").fill("와이즈만 11.07 모의고사");
  await dlg.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.getByRole("tab", { name: "시험 설정" })).toHaveClass(/on/);
  await expect(page.locator(".main")).not.toContainText("주말반");
  // 수학 4문항(대수 10·10, 기하 5·5), 과학 2문항(물리 10, 화학 10)
  const card = (t: string) => page.locator(".card", { has: page.locator("h3", { hasText: t }) });
  await card("수학 문항").getByRole("button", { name: "+1문항" }).click();
  await card("수학 문항").getByRole("button", { name: "+1문항" }).click();
  await card("수학 문항").getByRole("button", { name: "+1문항" }).click();
  await card("수학 문항").getByRole("button", { name: "+1문항" }).click();
  for (const [no, area, max] of [["1", "대수", "10"], ["2", "대수", "10"], ["3", "기하", "5"], ["4", "기하", "5"]]) {
    await page.getByLabel(`수학 ${no} 영역`).selectOption(area);
    await page.getByLabel(`수학 ${no} 배점`).fill(max); await page.getByLabel(`수학 ${no} 배점`).blur();
  }
  await card("과학 문항").getByRole("button", { name: "+1문항" }).click();
  await card("과학 문항").getByRole("button", { name: "+1문항" }).click();
  for (const [no, area] of [["1", "물리"], ["2", "화학"]]) {
    await page.getByLabel(`과학 ${no} 영역`).selectOption(area);
    await page.getByLabel(`과학 ${no} 배점`).fill("10"); await page.getByLabel(`과학 ${no} 배점`).blur();
  }
  await page.getByLabel("시행일").fill("2026-11-07");
  await page.getByLabel("커트라인 1 수학").fill("24"); await page.getByLabel("커트라인 1 수학").blur();
  await page.getByLabel("커트라인 1 과학").fill("12"); await page.getByLabel("커트라인 1 과학").blur();
  await page.getByLabel("커트라인 1 그룹").selectOption({ label: "서울·경기·한과영" });
  await expect(page.locator(".main")).toContainText("환산 만점: 수학 36 + 과학 13.3 = 49.3");
  await page.getByRole("button", { name: "시험 설정 저장" }).click();
  await expect(page.locator("#toasts")).toContainText("시험 설정을 저장했습니다");
  await expect(card("수학 문항")).toContainText("4문항 · 만점 30");
  await expect(page.locator(".chip", { hasText: "시행 2026-11-07" })).toBeVisible();
  await shot(page, "51_모의_시험설정");
});

test("입력: 학생 넣기 → 칸마다 자동 저장, 만점 초과 거절, 붙여넣기, 다른 분 입력이 화면에 반영", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto("/#/weiz/scores");
  await expect(page.getByRole("tab", { name: "성적 입력" })).toHaveClass(/on/);
  await expect(page.getByRole("tab", { name: "시험 설정" })).toHaveCount(0); // 입력 권한은 설정 탭 없음(Q-03)
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  await expect(page.locator("dialog")).toContainText("모의가");
  await page.locator("dialog").getByText("모두 고르기").click();
  await page.locator("dialog").getByRole("button", { name: "5명 넣기" }).click();
  await expect(page.locator("table.mk tbody tr")).toHaveCount(5);
  const cell = (n: string, s: string, no: string) => page.getByLabel(`${n} ${s} ${no}번`);
  await cell("모의가", "수학", "1").fill("9"); await cell("모의가", "수학", "1").press("Enter");
  await expect(cell("모의나", "수학", "1")).toBeFocused(); // Enter = 아래 칸
  await expect(page.locator(".mk-st")).toContainText("자동 저장됨");
  // 만점 초과: 저장하지 않고 알림, 칸은 저장된 값(빈칸)으로
  await cell("모의나", "수학", "1").fill("11"); await cell("모의나", "수학", "1").blur();
  await expect(page.locator("#toasts")).toContainText("만점(10) 초과");
  await expect(cell("모의나", "수학", "1")).toHaveValue("");
  // 엑셀 붙여넣기: 모의나 수학 1번부터 3줄 × 4칸
  await cell("모의나", "수학", "1").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "8\t7\t5\t4\n6\t6\t3\t2\n10\t10\t5\t5\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator(".mk-st")).toContainText("12칸 붙여넣음");
  await expect(cell("모의라", "수학", "4")).toHaveValue("5");
  // 다른 분(관리)이 API 로 과학 칸을 넣으면 5초 안팎에 화면에 반영(내 칸은 그대로)
  const sh = await call(request, S.owner, "mockGet", { id: Number(page.url().split("/scores/")[1].split("/")[0]) });
  S.exam = sh.exam.id;
  const t = sh.takers.find((x: J) => x.name === "모의가");
  await call(request, S.owner, "mockCell", { id: S.exam, attempt_id: t.id, item_id: sh.items.sci[0].id, value: 7, from: null });
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await expect(cell("모의가", "과학", "1")).toHaveValue("7", { timeout: 15000 });
  await expect(cell("모의가", "수학", "1")).toHaveValue("9");
  await expect(page.locator("table.mk thead")).toContainText("대수");
  await shot(page, "52_모의_성적입력");
});

test("종합성적·순위별 정리: 계산 파일 결과, 백분위 설명, 과거 자료용 센터는 켤 때만", async ({ page }) => {
  // 보존용 기록(다른 센터 과거 응시자) 하나: 석차 계산에는 들어가고 화면에는 켤 때만
  sql(`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past');
       insert into assess.attempts (assessment_id, center_id, taker_name) values (${S.exam}, (select id from org.centers where name = '대치'), '옛응시자');`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "mk-vw@test.kr", "열람선생");
  await page.goto(`/#/weiz/scores/${S.exam}/input`);
  await expect(page.getByLabel("모의가 수학 1번")).toBeDisabled(); // 열람은 칸이 잠김
  await page.getByRole("tab", { name: "종합성적" }).click();
  const tb = page.locator("table.res tbody");
  await expect(tb.locator("tr")).toHaveCount(5);
  await expect(tb).not.toContainText("보존용");
  // 모의라: 수학 10+10+5+5 = 30 → 수학 계 1등
  await expect(tb.locator("tr", { hasText: "모의라" })).toContainText("30.0");
  await expect(page.locator(".main")).toContainText("백분위는 석차 ÷ 응시자 수");
  await expect(page.locator(".card", { hasText: "백분위 구간별 환산 점수 평균" })).toBeVisible();
  await shot(page, "53_모의_종합성적");
  await page.getByText("과거 자료용 센터 보기").first().click();
  await expect(tb.locator("tr")).toHaveCount(6);
  await expect(tb).toContainText("대치");
  await expect(tb).not.toContainText("옛응시자"); // 열람에게는 옛 이름을 보내지 않음
  await page.getByRole("tab", { name: "순위별 정리" }).click();
  await page.getByLabel("기준").selectOption("mt");
  await expect(page.locator("table.res tbody tr").first()).toContainText("모의라");
  await shot(page, "54_모의_순위별정리");
});

test("실전특강 연결: 관리가 시험 설정에서 모의 회차를 이으면 실전특강 입력표의 모의 칸은 읽기 전용·같은 값", async ({ page, request }) => {
  const o = S.owner;
  await call(request, o, "classSetup", { kind: "course", name: "2028 영재학교반" });
  const c = (await call(request, o, "classMeta")).courses[0].id;
  await call(request, o, "classSetup", { kind: "term", course_id: c, name: "[시험] 11월", starts_on: "2026-11-01", ends_on: "2026-11-30" });
  await call(request, o, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  await call(request, o, "classSetup", { kind: "class", course_id: c, name: "W1반" });
  const m = await call(request, o, "classMeta");
  const term = m.terms[0].id, cls = m.classes[0].id, sub = m.subjects[0].id;
  await call(request, o, "sessionSave", { term_id: term, on_date: "2026-11-07", start_t: "09:00", end_t: "12:00", mock: true, week_label: "11월 1주", cells: [{ class_id: cls, subject_id: sub }] });
  await call(request, o, "rosterAdd", { course_id: c, student_ids: [S.모의가, S.모의라] });
  for (const n of ["모의가", "모의라"]) {
    const r = (await call(request, o, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === S[n]);
    await call(request, o, "rosterSave", { course_id: c, student_id: S[n], ver: r.ver, class_id: cls });
  }
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/scores/${S.exam}/settings`);
  await page.getByLabel("실전특강 모의 회차").selectOption({ index: 1 });
  await page.getByRole("button", { name: "시험 설정 저장" }).click();
  await expect(page.locator("#toasts")).toContainText("시험 설정을 저장했습니다");
  await expect(page.locator(".chip", { hasText: "실전특강 연결" })).toBeVisible();
  await page.goto(`/#/weiz/class/${term}/input`);
  await expect(page.locator(".main")).toContainText("모의고사에서 가져옴");
  const row = (n: string) => page.locator("table.wk tbody tr", { hasText: n });
  await expect(row("모의가").locator("td").last()).toHaveText("9"); // 대수 1번 9 + 2번 빈칸
  await expect(row("모의라").locator("td").last()).toHaveText("20");
  await expect(row("모의가").locator("input[aria-label=mock]")).toHaveCount(0); // 고칠 칸이 없음
  await expect(page.locator(".main")).toContainText("만점(20)");
  await expect(page.locator(".main")).not.toContainText("주말반");
  await shot(page, "55_실전특강_모의칸_모의고사에서가져옴");
});
