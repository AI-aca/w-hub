// 고른 입시 학년도에 학생이 0명이고 다른 학년도에 학생이 있을 때(총괄 결정 12-25): 학년도를 몰래 바꾸지 않고 빈 자리에 글과 [n학년도 n명 보기] 단추 하나.
//   자료 꼴은 실제와 같게: 작업공간 A 2028 = 생기부 진단만 학생, 2027 = 과학고 지원 · 최종 합불이 모두 정해진 학생. 그래서 자소서 · 면접 · 지원·합격이 2028 로 열린다.
//   홈 할 일: 최종 결과가 있는 학생 · 끝낸 학생은 첨삭 대기 · 답 확인 대기에 세지 않고, 그 학생 화면에는 그대로. 자료는 모두 가상(이름·학교).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => { resetDb(); sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id in ('weiz', 'yonsei')`));
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = { tr: {}, id: {} };
const OUT = `${process.env.SHOTS_DIR ?? "test-results/shots"}/adm_empty_year`;
const Q = `[{"qNum":"1","mainCategory":"가상대","subCategory":"가상중","subTitle":"가상소","mainQuestion":"가상 질문","intention":"가상 의도","tailQuestions":[]}]`, QT = "📝 Q1. [가상대 - 가상중] 가상소";

async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const rows = (page: Page) => page.locator(".content table.t tbody tr").filter({ hasText: "가상빈해" });
const box = (page: Page) => page.getByTestId("year-empty");
const year = (page: Page) => page.getByLabel("입시 학년도", { exact: true });
const todo = (page: Page, name: string) => page.getByRole("region", { name });
/** fresh = 새로 연 창처럼 화면을 다시 받음(기억한 학년도는 부르는 쪽이 비움) */
async function open(page: Page, path: string, fresh = false) {
  if (fresh) await page.goto("about:blank");
  await page.goto(`/#/${path}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: `${OUT}/${name}_1707.png` }); }
async function start(page: Page) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}

test("준비: A 2028 진단만 둘 · 2027 과학고 최종 결과 셋 + 끝낸 학생 하나, B 2027 둘", async ({ request }) => {
  test.setTimeout(90_000); // 학생 여덟 · 자료 줄마다 SQL 한 번
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "weiz", "me")).centers as J[];
  for (const [ws, n, y] of [["weiz", "가상빈해가", 2028], ["weiz", "가상빈해나", 2028], ["weiz", "가상빈해다", 2027], ["weiz", "가상빈해라", 2027], ["weiz", "가상빈해마", 2027], ["weiz", "가상빈해끝", 2027],
    ["yonsei", "가상빈해바", 2027], ["yonsei", "가상빈해사", 2027]] as [string, string, number][]) {
    const id = (await call(request, ws, "studentSave", { name: n, center_id: centers.find((c) => c.workspace_id === ws).id, school_name: "가상빈해중학교" })).id;
    await call(request, ws, "studentTrackSave", { student_id: id, school_year: y });
    S.id[n] = id;
  }
  for (const ws of ["weiz", "yonsei"]) for (const r of (await call(request, ws, "admList")).rows as J[]) S.tr[r.name] = r.track_id;
  for (const n of ["가상빈해가", "가상빈해나"]) sql(`insert into admission.profiles (track_id, work_manage) values (${S.tr[n]}, false)`);
  // 자소서 최종제출 + 학생 글 · 면접 답이 있고 선생님 손은 없음 = 고치기 앞이라면 모두 '대기'
  for (const [n, fin] of [["가상빈해다", "합"], ["가상빈해라", "불"], ["가상빈해마", "합"], ["가상빈해끝", ""]]) {
    const t = S.tr[n];
    sql(`insert into admission.profiles (track_id, essay_status, result_final) values (${t}, '최종제출', '${fin}')`);
    sql(`insert into admission.targets (track_id, school_name) values (${t}, '가상과고')`);
    sql(`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${t}, '가상과고', '가상 문항', '가상 학생 글', '학생')`);
    sql(`insert into admission.interviews (track_id, kind, questions_json) values (${t}, 'record', '${Q}'::jsonb)`);
    sql(`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${t}, 'record', '${QT}', '가상 답')`);
  }
  sql(`update people.student_tracks set status = 'done' where id = ${S.tr["가상빈해끝"]}`);
});

test("작업공간 A: 자소서 · 면접 · 지원·합격을 처음 열면 2028 그대로 · 글과 단추 하나 · 누르면 2027 세 명", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  for (const [path, name, btn] of [["apply", "지원합격", "2027학년도 3명 보기"], ["essay", "자소서", ""], ["interview", "면접", ""]]) {
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("whub.admission.year.")) localStorage.removeItem(k); });
    await open(page, `weiz/${path}`, true);
    await expect(year(page), `${name}: 학년도를 몰래 바꾸지 않음`).toHaveValue("2028");
    await expect(box(page), name).toContainText("2028학년도에는 아직 학생이 없습니다.");
    await expect(box(page).getByRole("button")).toHaveCount(1);
    await expect(box(page).getByRole("button")).toHaveText(btn || /^2027학년도 (과학고 )?3명 보기$/);
    await shot(page, `A_${name}_빈해`);
    await box(page).getByRole("button").click();
    await expect(rows(page), `${name}: 단추의 수 = 줄 수`).toHaveCount(3);
    await expect(year(page)).toHaveValue("2027");
    await expect(page).toHaveURL(/[?&]y=2027/);
    await shot(page, `A_${name}_누른뒤`);
  }
});

test("작업공간 A: [영재학교 자소서]에서도 과학고 목록으로 함께 감 · 생기부 · 모의면접 일정 · 거르기가 걸려 있어도 수가 맞음", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  for (const path of ["essay/gifted", "essay"]) { // 두 목록 모두 2028 에는 학생이 없음
    await open(page, `weiz/${path}?y=2028`);
    await expect(box(page), path).toContainText("2028학년도에는 아직 학생이 없습니다.");
    await box(page).getByRole("button").click();
    await expect(rows(page)).toHaveCount(3);
  }
  await open(page, "weiz/interview?y=2028&kind=gifted");
  await expect(box(page).getByRole("button")).toHaveText("2027학년도 과학고 3명 보기");
  await box(page).getByRole("button").click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page).toHaveURL(/kind=sci/);
  await open(page, `weiz/apply?y=2028&q=${encodeURIComponent("없는이름")}`);
  await box(page).getByRole("button").click();
  await expect(rows(page)).toHaveCount(3);
  await open(page, "weiz/record?y=2025");
  await expect(box(page)).toContainText("2025학년도에는 학생이 없습니다.");
  await expect(box(page).getByRole("button"), "가장 가까운 학년도 하나").toHaveText("2027학년도 3명 보기");
  await shot(page, "A_생기부_빈해");
  await open(page, "weiz/interview/mock?y=2028");
  await expect(box(page).getByRole("button")).toHaveText("2027학년도 3명 보기");
  await shot(page, "A_모의면접일정_빈해");
  await box(page).getByRole("button").click();
  await expect(year(page)).toHaveValue("2027");
  await expect(page.locator(".content .empty")).toContainText("모의면접 날짜가 없습니다");
});

test("작업공간 B: 네 목록 · 공통과제도 같은 안내", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  for (const path of ["record", "essay", "interview", "apply"]) {
    await open(page, `yonsei/${path}?y=2028`);
    await expect(box(page), path).toContainText("2028학년도에는 아직 학생이 없습니다.");
    if (path === "apply") await shot(page, "B_지원합격_빈해");
    await box(page).getByRole("button", { name: "2027학년도 2명 보기" }).click();
    await expect(rows(page), path).toHaveCount(2);
  }
  await open(page, "yonsei/interview/assign?y=2028");
  await expect(box(page).getByRole("button"), "공통과제").toHaveText("2027학년도 2명 보기");
  await box(page).getByRole("button").click();
  await expect(page.locator(".content")).toContainText("2027학년도 입시 공통과제가 없습니다");
  await open(page, "yonsei/apply?y=2028"); await year(page).selectOption({ index: 0 }); // 전체 학년도면 안내 없음
  await expect(box(page)).toHaveCount(0);
});

test("홈 할 일: 최종 결과가 있는 학생 · 끝낸 학생은 빠지고, 결과를 지우면 다시 나옴 · 그 학생 화면에는 글과 답이 그대로", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  await open(page, "weiz/home");
  await expect(page.locator(".home-todo")).toBeVisible();
  for (const n of ["자소서 · 첨삭 대기", "면접 · 내가 볼 답이 있는 학생"]) await expect(todo(page, n), n).toHaveCount(0);
  await shot(page, "홈_고친뒤");
  await open(page, "weiz/essay?y=all&done=1");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator(".qchips button.qc", { hasText: "첨삭 대기" }).locator("b"), "끝낸 학생도 보기를 켜도 칩에 세지 않음").toHaveText("0");
  await open(page, `weiz/interview/${S.id["가상빈해다"]}/${S.tr["가상빈해다"]}`);
  await expect(page.locator(".main, main").first()).toContainText("가상 답");
  // 결과가 아직인 학생은 그대로 할 일
  sql(`update admission.profiles set result_final = '' where track_id = ${S.tr["가상빈해다"]}`);
  await open(page, "weiz/home");
  for (const n of ["자소서 · 첨삭 대기", "면접 · 내가 볼 답이 있는 학생"]) await expect(todo(page, n).locator(".ht-list a"), n).toHaveCount(1);
  sql(`update admission.profiles set result_final = '합' where track_id = ${S.tr["가상빈해다"]}`);
});
