// 결과 요약의 영역별 현황: 옮겨 온 채점 결과(engine 'sci')도 새 진단처럼 영역 1 · 2 · 3 막대가 나온다(값 = [점수 근거] 항목 점수의 합).
//   합이 저장된 총점과 다르면 총점은 저장된 그대로 두고 한 줄로 알린다 · 근거가 없으면 까닭 한 줄 · 관리 권한이 아니어도 막대는 같고 [점수 근거]의 항목 점수는 안 보인다.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 sci_areas/.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";
import { gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/sci_areas`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const EX = {
  allGrades: ["2-1", "2-2", "3-1"].flatMap((term) => [["수학", term === "2-1" ? "B" : "A"], ["과학", "A"], ["국어", "A"], ["영어", "A"]].map(([subject, grade]) => ({ term, subject, grade }))),
  mathGrades: ["2-1 수학 B (-15점)"], mathSciClubsExtracted: ["2학년 가상 수학 동아리", "3학년 가상 과학 동아리"], mathResearchExtracted: ["2-1 가상 수열 탐구", "2-2 가상 기하 탐구"],
  sciResearchExtracted: ["2-1 가상 빛 탐구"], mathSciBooksExtracted: ["2학년 가상 수학책", "2학년 가상 과학책"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: ["가상 기본"], negativeArr: [] } },
  careerGoalsExtracted: ["2학년 가상 과학자", "3학년 가상 과학자"], interestMentionsExtracted: ["2-1 가상 진로 활동", "2-2 가상 진로 활동"], studyAttitudeExtracted: { "2": { proactiveArr: ["가상 주도적 태도"], sincereArr: [] } },
  groupProjectsExtracted: ["2-1 가상 모둠 활동", "2-2 가상 모둠 활동"], leadershipExtracted: ["2-1 가상 조장"], peerRelationsExtracted: { "2": { altruisticArr: ["가상 배려"], friendlyArr: [] } }, volunteerHoursExtracted: ["32"],
};
const R = scoreByStage(EX, "ALL"), AREAS = R.areaCurrent, TOTAL = R.currentTotal;
const KO = ["영역 1 · 학업역량", "영역 2 · 진로적합성", "영역 3 · 인성"], MAX = [210, 75, 115];

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, k: string) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/weiz/record/${S[k]}`);
  const sum = page.getByLabel("결과 요약");
  await expect(sum.getByText("③ 영역별 현황")).toBeVisible();
  await sum.scrollIntoViewIfNeeded();
  return sum;
}
const bars = async (page: Page, max: string) => { for (const [i, n] of KO.entries()) await expect(page.getByLabel(n, { exact: true })).toContainText(`${AREAS[i]} / ${MAX[i]}점`); await expect(page.getByLabel("전체 합계", { exact: true })).toContainText(max); };

test("준비: 가상 학생 넷(옮겨 온 채점 결과 셋 · 새 진단 하나)", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = (await call(request, "me")).centers.find((c: J) => c.workspace_id === "weiz").id;
  await token(request, "area-vw@test.kr", "영역열람");
  await call(request, "userSave", { email: "area-vw@test.kr", status: "approved", memberships: ["admission", "students"].map((area) => ({ workspace_id: "weiz", area, role: "viewer", center_ids: null })) });
  for (const [k, n] of [["same", "가상영역갑"], ["diff", "가상영역을"], ["none", "가상영역병"], ["rec", "가상영역정"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  for (const [k, total, ex] of [["same", TOTAL, EX], ["diff", TOTAL + 6, EX], ["none", 250, {}]] as [string, number, J][])
    await db`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, report_md) values (${S[k]}, 'sci', 'ALL', ${total}, false, ${db.json(ex)}, ${"# 가상 종합 평가"})`;
  await db`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, scores_json, report_md) values (${S.rec}, 'record', 'ALL', ${TOTAL}, false, ${db.json(EX)}, ${db.json({ ...R, gate: gateByStage(EX, "ALL") } as never)}, ${"가상 총평"})`;
});

test("옮겨 온 채점 결과: 영역 막대 셋이 새 진단과 같은 값으로 나오고 [점수 근거]의 항목 합과 같다", async ({ page }) => {
  await open(page, "owner@test.kr", "same");
  await shot(page, "1_옮겨온것");
  await bars(page, `${TOTAL} / 400점`);
  await expect(page.getByTestId("area-note")).toHaveCount(0);
  const b = await call(page.request, "admSciBasis", { student_id: S.same });
  const sc = (b.basis.cards as { score: number }[]).map((c) => c.score), sum = (x: number, y: number) => sc.slice(x, y).reduce((m, c) => m + c, 0);
  expect([sum(0, 12), sum(12, 18), sum(18, 30)], "[점수 근거] 항목 점수의 합").toEqual(AREAS);
});

test("합이 저장된 총점과 다르면 총점은 그대로 두고 한 줄로 알림 · 근거가 없으면 까닭 한 줄", async ({ page }) => {
  await open(page, "owner@test.kr", "diff");
  await bars(page, `${TOTAL + 6} / 400점`);
  await expect(page.getByTestId("area-note")).toContainText(`영역별 점수의 합(${TOTAL}점)이 전체 합계(${TOTAL + 6}점)와 6점 다릅니다`);
  await shot(page, "2_총점과다름");
  await page.goto(`/#/weiz/record/${S.none}`);
  await expect(page.getByTestId("area-note")).toHaveText("저장된 채점 근거가 없어 영역별 점수를 나눌 수 없습니다.");
  await expect(page.getByLabel(KO[0], { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("전체 합계", { exact: true })).toContainText("250 / 400점");
  await page.getByLabel("결과 요약").scrollIntoViewIfNeeded();
  await shot(page, "3_근거없음");
});

test("새 진단: 같은 근거면 막대 셋이 같은 값(나란히 견줄 것)", async ({ page }) => {
  await open(page, "owner@test.kr", "rec");
  await bars(page, `${TOTAL} / 400점`);
  await expect(page.getByTestId("area-note")).toHaveCount(0);
  await shot(page, "4_새진단");
});

test("관리 권한이 아닌 계정: 막대는 새 진단과 같이 보이고 [점수 근거]에는 항목 점수가 오지 않는다", async ({ page }) => {
  const got: J[] = [];
  page.on("response", async (r) => { const q = r.request().postDataJSON?.() as J | null; if (q?.action === "admSciBasis") got.push(await r.json()); });
  await open(page, "area-vw@test.kr", "same");
  await bars(page, `${TOTAL} / 400점`);
  await shot(page, "5_열람계정");
  await page.goto(`/#/weiz/record/${S.same}/basis`);
  await expect(page.locator(".bs-card")).toHaveCount(30);
  await expect(page.locator(".bs-card .chip")).toHaveCount(0);
  expect(got.length, "점수 근거를 받음").toBeGreaterThan(0);
  for (const g of got) expect(JSON.stringify(g.basis.cards)).not.toMatch(/"(score|max|desc|range)"|소계/);
});
