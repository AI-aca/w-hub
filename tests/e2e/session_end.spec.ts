// 5-B 검수 L-1: 로그아웃·로그인 만료 뒤에는 5초 확인·다시 보내기 같은 주기 작업이 멈추고(401 이 거듭 나지 않음),
// 로그인 화면은 한 번만 그려지며(구글 단추 하나), 만료 알림도 한 번만 뜬다. 다시 로그인해 화면에 들어오면 5초 확인이 다시 돈다.
// 모의고사 입력(지금 운영 화면)과 내신 입력 둘 다 본다(같은 공통 코드: shared/ui/ui.ts stopLoops, main.ts gate).
// 확인 검수(5B2): 로그아웃·만료 때 화면을 다시 불러와 앞 사람 자료가 메모리에 남지 않음(R-2), 추이 화면 10초 확인도 다시 로그인 뒤 다시 돎(L-1′).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 화면이 보내는 서버 요청(액션 이름·응답 상태)을 적어 둔다 */
function record(page: Page): { list: [string, number][] } {
  const r = { list: [] as [string, number][] };
  page.on("response", (res) => {
    if (!res.url().endsWith("/api")) return;
    const a = (res.request().postDataJSON() as J | null)?.action ?? "";
    r.list.push([a, res.status()]);
  });
  return r;
}
const buttons = (page: Page) => page.getByRole("button", { name: "Google 계정으로 로그인" });

test("준비: 모의고사·내신 영역(시험에서만 켬)·입력 계정·시험", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  await token(request, "se-ed@test.kr");
  await call(request, S.owner, "userSave", { email: "se-ed@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "scores_mock", role: "editor" }, { workspace_id: "weiz", area: "scores_naesin", role: "editor", center_ids: [S.c["weiz:송도"]] }] });
  S.mock = (await call(request, S.owner, "mockCreate", { school_year: 2028, round: 1, title: "세션 시험" })).id;
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["weiz:송도"], name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c["weiz:송도"]}, '세션중', '중')`);
  const st = (await call(request, S.owner, "studentSave", { name: "세션가", center_id: S.c["weiz:송도"] })).id;
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.c["weiz:송도"], school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  S.naesin = ex;
  sql(`insert into assess.attempts (assessment_id, center_id, student_id, school_id, school_name_at, grade_at, score) select ${ex}, ${S.c["weiz:송도"]}, '${st}', id, name, '중2', 50 from org.schools where name = '세션중'`);
});

test("로그아웃: 모의고사 입력 화면의 5초 확인이 멈추고 로그인 화면·구글 단추는 하나, 다시 로그인하면 내신 5초 반영이 다시 돎", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  const rec = record(page);
  await page.goto("/");
  await loginAs(page, "se-ed@test.kr", "세션선생");
  await page.goto(`/#/weiz/mock/${S.mock}/input`);
  await expect(page.locator(".main")).toContainText("세션 시험");
  await expect.poll(() => rec.list.filter(([a]) => a === "mockRev").length, { timeout: 12_000 }).toBeGreaterThan(0); // 5초 확인이 도는 중
  await page.evaluate(() => { (window as unknown as { __before: number }).__before = 1; }); // 앞 사람 화면의 메모리 표시
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(buttons(page)).toHaveCount(1);
  // 확인 검수 R-2: 로그아웃하면 화면을 다시 불러와 앞 사람이 보던 자료(모의고사 시험 등)가 메모리에 남지 않음
  expect(await page.evaluate(() => (window as unknown as { __before?: number }).__before)).toBeUndefined();
  const n0 = rec.list.length;
  await page.waitForTimeout(12_000); // 5초 확인 두 번 넘게
  const after = rec.list.slice(n0);
  expect(after, JSON.stringify(after)).toEqual([]); // 로그아웃 뒤 서버 요청 0(401 반복 없음)
  await expect(buttons(page)).toHaveCount(1);
  await expect(page.locator("#toasts")).not.toContainText("로그인이 만료");
  // 다시 로그인 → 내신 입력 → 다른 분 입력이 5초 안팎에 반영(멈춘 확인이 다시 켜짐)
  await loginAs(page, "se-ed@test.kr", "세션선생");
  await page.goto("/#/weiz/naesin");
  await expect(page.getByLabel("세션중 중2 세션가 점수")).toHaveValue("50");
  const r = (await call(request, S.owner, "naesinExamGet", { id: S.naesin })).rows[0];
  await call(request, S.owner, "naesinCell", { id: S.naesin, attempt_id: r.id, field: "score", value: "60", from: 50 });
  await expect(page.getByLabel("세션중 중2 세션가 점수")).toHaveValue("60", { timeout: 15_000 }); // 5초 확인 두 번 안
});

test("로그인 만료: 내신 입력 화면에서 세션이 끊기면 만료 알림·로그인 화면은 한 번, 그 뒤 401 이 거듭 나지 않음", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  const rec = record(page);
  await page.goto("/");
  await loginAs(page, "se-ed@test.kr", "세션선생");
  await page.goto("/#/weiz/naesin");
  await expect(page.getByLabel("세션중 중2 세션가 점수")).toBeVisible();
  sql(`delete from core.sessions where email = 'se-ed@test.kr'`);
  await expect(page.locator("#toasts")).toContainText("로그인이 만료", { timeout: 12_000 }); // 다음 5초 확인이 401
  await expect(buttons(page)).toHaveCount(1);
  const n0 = rec.list.length;
  await page.waitForTimeout(12_000);
  const after = rec.list.slice(n0);
  expect(after.filter(([, s]) => s === 401), JSON.stringify(after)).toEqual([]);
  await expect(buttons(page)).toHaveCount(1);
  await expect(page.locator("#toasts .toast", { hasText: "로그인이 만료" })).toHaveCount(1); // 실패 알림은 [닫기]까지 남되(#156 검수 L-2) 한 번만 — 다시 쌓이지 않음
});

test("확인 검수 L-1′: 모의고사 추이 화면에서 로그아웃 → 같은 화면에서 다시 로그인하면 10초 확인이 다시 돎", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  const rec = record(page);
  await page.goto("/");
  await loginAs(page, "se-ed@test.kr", "세션선생");
  await page.goto(`/#/weiz/mock/${S.mock}/trend`);
  // 성적 추이는 시험 칸이 없다(시험 전체를 본다) → 화면이 다 그려졌는지는 빈 안내로 본다
  await expect(page.locator(".main")).toContainText("2028학년도에 학생이 입력된 시험이 없습니다.");
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(buttons(page)).toHaveCount(1);
  const nIn = rec.list.length;
  await loginAs(page, "se-ed@test.kr", "세션선생");
  await expect(page).toHaveURL(/\/trend$/); // 같은 화면으로 돌아옴
  // 처음 받기가 끝나 화면이 그려질 때까지 기다린 뒤 센다. 처음 받기는 로그인 뒤 수십 ms 안에 끝나므로, URL 만 보고 세기 시작하면
  // 그 받기가 세기 전·후 어느 쪽에 들어가느냐에 따라 결과가 갈렸다(CI 실패 원인, 2026-12-05 조사).
  await expect(page.locator(".main")).toContainText("2028학년도에 학생이 입력된 시험이 없습니다.");
  // 그 뒤의 시험 목록 받기는 10초 확인뿐이다 → 10초 안팎에 한 번 와야 한다(다시 로그인 뒤 확인이 다시 돎)
  const n0 = rec.list.length;
  await expect.poll(() => rec.list.slice(n0).filter(([a]) => a === "mockList").length, { timeout: 13_000 }).toBeGreaterThanOrEqual(1);
  const after = rec.list.slice(nIn);
  expect(after.filter(([a]) => a === "mockTrend"), JSON.stringify(after)).toEqual([["mockTrend", 200]]); // 처음 받기는 한 번(그리는 중 한 번 더 받지 않음)
  expect(after.filter(([, st]) => st !== 200), JSON.stringify(after)).toEqual([]);
});
