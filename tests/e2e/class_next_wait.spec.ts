// 실전특강 '새 학기 반 예정이 아직 적용 전' 알림 한 줄(총괄 지시 12-31): 시작일 전 = 안 보임 · 시작일이 지나고 적용 전 = 두 자리에 보임(새 학기 반 나누기 · 주간 기록) ·
// [적용하러 가기]로 앞 학기에서 적용 → 두 자리 모두 사라짐. 관리 권한이 없으면 단추 대신 안내. 자료는 모두 가상(날짜는 돌리는 날에 맞춤). 사진은 SHOTS_DIR 아래 class_next_wait/.
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_next_wait`;
const LOAD = { timeout: 20_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const line = (page: Page) => page.getByTestId("next-wait-line");
async function shots(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch,.top .chip.wsname{visibility:hidden}" });
  for (const width of [1707, 1280]) {
    await page.setViewportSize({ width, height: 897 });
    await page.mouse.move(1, 1);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}_${width}.png` });
  }
}
/** 새로 연 화면으로(학기 자료를 다시 받게) */
async function open(page: Page, path: string, seen: string): Promise<void> {
  await page.goto(`/#/weiz/${path}`);
  await page.reload();
  await expect(page.getByText(seen, { exact: false }).first()).toBeVisible(LOAD);
}

test("새 학기 반 예정 알림: 시작일 전 안 보임 · 시작한 뒤 적용 전 두 자리에 보임 · 적용하면 사라짐", async ({ page, request }) => {
  test.setTimeout(90_000); // 두 사람 로그인 · 여섯 화면을 차례로 연다(이 PC 에서 30초를 넘김)
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'students')`);
  const cred = async (email: string) => await (await request.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: await cred("owner@test.kr") } })).json()).token;
  await call(request, "userSave", { email: "nw1@test.kr", name: "가상수업샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }, { workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call(request, "classSetup", { kind: "course", name: "가상과정" });
  const course_id = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id, name: "가상 앞학기", starts_on: plus(-60), ends_on: plus(-3) });
  await call(request, "classSetup", { kind: "term", course_id, name: "가상 새학기", starts_on: plus(2), ends_on: plus(90) });
  await call(request, "classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  for (const name of ["가1반", "가2반"]) await call(request, "classSetup", { kind: "class", course_id, name });
  const m = await call(request, "classMeta"), t1 = m.terms.find((x: J) => x.name === "가상 앞학기").id, nt = m.terms.find((x: J) => x.name === "가상 새학기"), t2 = nt.id;
  const [k1, k2] = ["가1반", "가2반"].map((n) => m.classes.find((x: J) => x.name === n).id), subject_id = m.subjects[0].id;
  await call(request, "sessionSave", { term_id: t2, on_date: plus(3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [k1, k2].map((class_id) => ({ class_id, subject_id, staff_id: null })) });
  const ids: string[] = [];
  for (const name of ["가상학생가", "가상학생나", "가상학생다"]) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id, student_id: s.id, field: "class_id", value: k1 });
    ids.push(s.id);
  }
  // 예정: 가 · 나는 가2반으로 바뀜, 다는 그대로(세지 않는다)
  await call(request, "nextPlace", { term_id: t1, next_term_id: t2, from: (await call(request, "classBoard", { term_id: t1, view: "next", next_term_id: t2 })).from,
    rows: [{ student_id: ids[0], class_id: k2 }, { student_id: ids[1], class_id: k2 }, { student_id: ids[2], class_id: k1 }] });

  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  const roster = `class/${t2}/roster/next`, week = `class/${t2}/week/now/${k1}/${subject_id}`;

  // 1) 시작일 전 — 두 자리 모두 없음
  await open(page, roster, "이번 학기보다 뒤에 시작하는 학기가 없습니다");
  await expect(line(page)).toHaveCount(0);
  await open(page, week, "가상학생다");
  await expect(line(page)).toHaveCount(0);

  // 2) 학기가 시작했는데 적용 전
  sql(`update class.terms set starts_on = '${plus(-2)}' where id = ${Number(t2)}`);
  sql(`update class.sessions set on_date = '${plus(-1)}' where term_id = ${Number(t2)}`);
  await open(page, roster, "이번 학기보다 뒤에 시작하는 학기가 없습니다");
  await expect(line(page)).toContainText("이 학기의 반 예정이 아직 적용 전입니다(바뀌는 학생 2명)");
  await shots(page, "1_새학기반나누기");
  await open(page, week, "가상학생다");
  await expect(line(page)).toContainText("새 학기 반 예정이 아직 적용 전입니다(바뀌는 학생 2명). 적용 전에 넣은 기록은 반이 바뀌는 학생이면 적용 뒤 이 표에서 보이지 않습니다.");
  await shots(page, "2_주간기록");

  // 관리 권한이 없으면 단추 대신 안내
  const b = await (await page.context().browser()!.newContext()).newPage();
  await prepare(b);
  await b.goto("/");
  await loginAs(b, "nw1@test.kr", "가상수업샘");
  await expect(b.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await b.goto(`/#/weiz/${week}`);
  await expect(line(b)).toContainText("관리 권한이 있는 분께 알려 주세요", LOAD);
  await expect(line(b).getByRole("link")).toHaveCount(0);
  await b.context().close();

  // 3) 알림에서 앞 학기로 가 적용 → 두 자리 모두 사라짐
  await line(page).getByRole("link", { name: "적용하러 가기" }).click();
  await expect.poll(() => page.evaluate(() => location.hash), LOAD).toBe(`#/weiz/class/${t1}/roster/next/${t2}`);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "적용", exact: true }).click(LOAD);
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await page.goto(`/#/weiz/${week}`);
  await expect(page.getByText("가상학생다").first()).toBeVisible(LOAD);
  await expect(line(page)).toHaveCount(0);
  await open(page, roster, "이번 학기보다 뒤에 시작하는 학기가 없습니다");
  await expect(line(page)).toHaveCount(0);
});
