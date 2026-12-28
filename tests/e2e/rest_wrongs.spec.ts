// 학생 화면 · 입시의 남은 틀림: 영재학교만 넣은 학생의 탭 한 줄 · 점수를 아직 안 넣은 내신 줄과 상세 과목 · 합불 이어 고르기 · 숨긴 학생 표의 학교 · 이름이 같은 학생의 모의면접 고르기.
// 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 rest_wrongs/. AI 는 부르지 않는다.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/rest_wrongs`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "weiz", YR = 2028, LOAD = { timeout: 15_000 };

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, LOAD);
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });

test("준비: 가상 학생(영재학교만 · 고등 상세 과목 · 이름이 같은 둘) · 내신 두 시험 · 입시 등록", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  await db`update core.workspace_areas set ready = true where workspace_id = ${WS} and area in ('admission', 'scores_naesin')`;
  const [c] = await db`select id::int as id, name from org.centers where workspace_id = ${WS} order by id limit 1`;
  S.center = c.id; S.centerName = c.name;
  const add = async (name: string, school: string) => (await call(request, "studentSave", { name, center_id: c.id, school_name: school })).id as string;
  const track = async (sid: string) => {
    await call(request, "studentTrackSave", { student_id: sid, school_year: YR });
    return (await db`select id::int as id from people.student_tracks where student_id = ${sid} and track = 'sci'`)[0].id as number;
  };
  S.g = await add("가상영재만", "가상중"); S.tg = await track(S.g);
  S.w1 = await add("가상쌍둥", "가상첫중"); S.tw1 = await track(S.w1);
  S.w2 = await add("가상쌍둥", "가상둘중"); S.tw2 = await track(S.w2);
  for (const t of [S.tg, S.tw1, S.tw2]) await db`insert into admission.profiles (track_id, gifted_school) values (${t}, '가상영재고') on conflict (track_id) do update set gifted_school = '가상영재고'`;
  // 고등 상세 과목: 1학기 중간은 두 줄 모두 점수, 1학기 기말은 줄만 있고 점수는 아직 없음
  S.h = await add("가상고등", "가상고");
  await call(request, "naesinSubjectSave", { center_id: c.id, name: "수학", layout: "basic" });
  await db`insert into org.schools (workspace_id, center_id, name, level, sort) values (${WS}, ${c.id}, '가상고', '고', 1) on conflict do nothing`;
  const [sc] = await db`select id from org.schools where workspace_id = ${WS} and name = '가상고' limit 1`;
  const ex = async (period: string) => (await call(request, "naesinExamEnsure", { center_id: c.id, school_year: 2026, semester: 1, period, subject: "수학" })).id as number;
  const mid = await ex("중간"), fin = await ex("기말");
  for (const [e, d, s] of [[mid, "수학Ⅰ", 80], [mid, "수학Ⅱ", 90], [fin, "수학Ⅰ", null]] as [number, string, number | null][]) {
    await db`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, detail_subject, score, status) values (${e}, ${S.h}, ${c.id}, ${sc.id}, '고1', ${d}, ${s}, '정상')`;
  }
});

test("학생 화면 탭 한 줄: 영재학교만 넣은 학생은 학교 이름 → 합불을 넣으면 합불", async ({ page }) => {
  await open(page, `/#/${WS}/students/${S.g}`);
  const tab = page.locator(".head .tabs a").filter({ hasText: "지원·합격" });
  await expect(tab.locator("small")).not.toHaveText("", LOAD);
  await shot(page, "1_영재학교만_탭");
  await expect(tab.locator("small")).toHaveText("가상영재고");
  const see = async (v: J, want: string) => {
    await db`update admission.profiles set ${db(v)} where track_id = ${S.tg}`;
    await page.reload();
    await expect(tab.locator("small")).toHaveText(want, LOAD);
  };
  await see({ gifted_1st: "합", gifted_2nd: "대기", gifted_final: "대기" }, "영재학교 1차 합");
  await see({ gifted_2nd: "합" }, "영재학교 2차 합");
  await see({ gifted_final: "합" }, "영재학교 최종 합");
  await see({ gifted_2nd: "불", gifted_final: "불" }, "영재학교 최종 불");
  await db`update admission.profiles set gifted_1st = '', gifted_2nd = '', gifted_final = '' where track_id = ${S.tg}`;
});

test("학생 화면 내신: 점수를 아직 안 넣은 줄은 '-' · 상세 과목이 보임 · 시험 수는 시험으로 셈", async ({ page }) => {
  await open(page, `/#/${WS}/students/${S.h}/naesin`);
  const card = page.getByTestId("stu-naesin");
  await expect(card.locator("table tbody tr")).toHaveCount(3, LOAD);
  await shot(page, "2_내신_상세과목");
  await expect(card.locator("table thead th").filter({ hasText: "상세 과목" })).toHaveCount(1);
  await expect(card.locator("table tbody tr").filter({ hasText: "수학Ⅰ" })).toHaveCount(2);
  await expect(card.locator("table tbody tr").filter({ hasText: "수학Ⅱ" })).toContainText("90");
  await expect(card.locator(".stu-trends")).toContainText(/수학Ⅰ 80.*수학Ⅱ 90.*수학Ⅰ -/);
  await expect(card, "점수 자리에 '정상'이 나오지 않음").not.toContainText("정상");
  await expect(card).toContainText("2회");
  await expect(card).toContainText("점수 있는 시험 1회");
  await expect(card.locator(".stu-trends"), "과목 줄도 시험 수로 셈").toContainText("평균 85 · 1회");
});

test("합격·링크: 앞 저장이 끝나기 전에 다음 합불을 골라도 둘 다 저장 · 앞 저장이 실패하면 뒤 값은 보내지 않고 알림", async ({ page }) => {
  let hold = true, reject = false;
  const sent: string[] = [];
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action !== "admPassSave") return r.continue();
    sent.push(b.key);
    if (reject) { await new Promise((f) => setTimeout(f, 1500)); return r.fulfill({ status: 409, json: { ok: false, error: "다른 분이 먼저 바꿨습니다.", code: "conflict" } }); }
    if (hold) { hold = false; await new Promise((f) => setTimeout(f, 1500)); }
    return r.continue();
  });
  await open(page, `/#/${WS}/apply`);
  await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "영재학교" }).click();
  const a = row(page, "가상영재만");
  await a.getByLabel("가상영재만 영재학교 1차 합불").selectOption("합");
  await a.getByLabel("가상영재만 영재학교 최종 합불").selectOption("합");
  await expect.poll(() => sent.length, LOAD).toBe(2);
  await expect(page.locator(".hsave")).not.toHaveText(/저장 중/, LOAD);
  await shot(page, "3_합불_이어_고르기");
  const saved = async () => (await db`select gifted_1st, gifted_final from admission.profiles where track_id = ${S.tg}`)[0];
  await expect.poll(saved).toEqual({ gifted_1st: "합", gifted_final: "합" });
  await expect(page.locator(".hsave")).toHaveText("저장됨");
  // 앞 저장이 거절되면 뒤의 값도 보내지 않는다
  reject = true; sent.length = 0;
  await a.getByLabel("가상영재만 영재학교 1차 합불").selectOption("대기");
  await a.getByLabel("가상영재만 영재학교 최종 합불").selectOption("불");
  await expect(page.locator(".toast").filter({ hasText: "최종" }).filter({ hasText: "저장하지 않았습니다" })).toBeVisible(LOAD);
  expect(sent, "앞의 하나만 보냄").toEqual(["gifted_1st"]);
  expect(await saved(), "값은 그대로").toEqual({ gifted_1st: "합", gifted_final: "합" });
});

test("생기부 설정의 숨긴 학생 표: 이름이 같은 학생을 학교로 가름", async ({ page, request }) => {
  const rows = (await call(request, "admList")).rows as { track_id: number; ver: number }[];
  for (const t of [S.tw1, S.tw2]) await call(request, "admRecordListHide", { track_id: t, hidden: true, ver: rows.find((r) => r.track_id === t)!.ver });
  await open(page, `/#/${WS}/record/settings`);
  const t = page.getByRole("table", { name: "숨긴 학생 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(2, LOAD);
  await t.scrollIntoViewIfNeeded();
  await shot(page, "4_숨긴_학생_학교");
  await expect(t.locator("thead th").filter({ hasText: /^학교$/ })).toHaveCount(1);
  await expect(t.locator("tbody tr").filter({ hasText: "가상첫중" })).toHaveCount(1);
  await expect(t.locator("tbody tr").filter({ hasText: "가상둘중" })).toHaveCount(1);
});

test("모의면접 일정: 이름이 같은 학생은 고르는 칸에 현재 학교와 센터가 붙음 · 하나뿐인 학생은 그대로", async ({ page, request }) => {
  await call(request, "admMockDaySave", { school_year: YR, kind: "gifted", category: "", day_date: "2027-07-10", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"] });
  await open(page, `/#/${WS}/interview/mock?kind=gifted`);
  const sel = page.locator(".content").getByLabel(/ 09:00 가상면접관 학생$/);
  await expect(sel).toBeVisible(LOAD);
  await sel.selectOption(S.w2);
  await expect.poll(async () => (await db`select student_id::text as id from admission.mock_interview_slots`).map((x) => x.id)).toEqual([S.w2]);
  await expect(sel).toBeEnabled(LOAD);
  await shot(page, "5_모의면접_같은_이름");
  const names = (await sel.locator("option").allInnerTexts()).map((x) => x.trim());
  expect(names).toContain(`가상쌍둥 (가상첫중 · ${S.centerName}) · 가상영재고`);
  expect(names).toContain(`가상쌍둥 (가상둘중 · ${S.centerName}) · 가상영재고`);
  expect(names).toContain("가상영재만 · 가상영재고");
});
