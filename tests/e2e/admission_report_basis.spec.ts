// 진단 결과표(학부모용 · 선생님용 · 관리자용)에는 산정 근거 쪽이 없다(원장님 12-29) — 화면 · PDF · 서버 응답 모두. 30개 항목의 탐색 범위 · 생기부 문장은 [점수 근거] 탭에서만 본다.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 report_basis/.
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";
import { gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/report_basis`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
/** 생기부에서 뽑은 문장(가상) — 결과표 응답 어디에도 없어야 한다 */
const Q = ["가상문장 수열 탐구", "가상문장 빛 탐구", "가상문장 모둠 활동"];
const EX = {
  allGrades: ["2-1", "2-2", "3-1"].flatMap((term) => [["수학", "A"], ["과학", "A"], ["국어", term === "2-1" ? "B" : "A"]].map(([subject, grade]) => ({ term, subject, grade }))),
  mathGrades: ["2-1 수학 A", "2-2 수학 A", "3-1 수학 A"], sciGrades: ["2-1 과학 A", "2-2 과학 A", "3-1 과학 A"], gradeDropsExtracted: { korEng: ["2-1 국어 B"] },
  mathResearchExtracted: [Q[0]], sciResearchExtracted: [Q[1]], groupProjectsExtracted: [Q[2]], mathSeteukExtracted: { "2-1": { deepArr: ["가상문장 깊은 탐구"], basicArr: [], negativeArr: [] } },
};
const ADV = { summary: "가상 요약입니다.", itemAdvice: [{ no: 9, title: "수/과학 독서활동", advice: "가상 도서 조언입니다.", examples: [] }], roadmap: [{ what: "가상 독서 기록 남기기", term: "2-2", how: "가상 방법입니다.", why: "" }], finalChecks: ["가상 점검입니다."] };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test("준비: 근거가 저장된 가상 진단 하나(2-1까지)", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = (await call(request, "me")).centers.find((c: J) => c.workspace_id === "weiz").id;
  S.sid = (await call(request, "studentSave", { name: "가상근거", center_id: cid, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 });
  const sc = scoreByStage(EX, "B"), gate = gateByStage(EX, "B");
  const [d] = await db`insert into admission.diagnoses (student_id, engine, stage, total, gate_status, extracted_json, scores_json, advice_json, report_md)
    values (${S.sid}, 'record', 'B', ${sc.currentTotal}, ${gate.status}, ${db.json(EX)}, ${db.json({ ...sc, gate } as never)}, ${db.json(ADV)}, ${"학업역량은 가상 총평입니다. [종합 총평] 가상 결론입니다."}) returning id::int as id`;
  S.did = d.id;
});

for (const [mode, ko, last] of [["parent", "학부모용", "⑤"], ["teacher", "선생님용", "⑥"], ["admin", "관리자용", "⑥"]]) {
  test(`${ko} 결과표: 마지막 쪽은 실행 계획 · 산정 근거 쪽과 생기부 문장이 없음${mode === "parent" ? " · PDF 쪽 수 = 화면 쪽 수" : ""}`, async ({ page }) => {
    await page.setViewportSize({ width: 1707, height: 897 });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/weiz/record/${S.sid}/report/${S.did}/${mode}`);
    const pages = page.locator(".dg .dg-page");
    await expect(pages.first()).toBeVisible();
    await pages.last().scrollIntoViewIfNeeded();
    await shot(page, `${ko}_마지막쪽`);
    const n = await pages.count();
    if (mode === "parent") {
      await page.getByRole("button", { name: "PDF로 저장" }).click();
      const dl = page.waitForEvent("download");
      await page.getByRole("dialog").getByRole("button", { name: "PDF로 저장" }).click();
      const pdf = readFileSync((await (await dl).path())!).toString("latin1").split("/Type /Page ").length - 1;
      console.log(`${ko}: 화면 ${n}쪽 · PDF ${pdf}쪽`);
      expect(pdf, "PDF 쪽 수").toBe(3);
    } else console.log(`${ko}: 화면 ${n}쪽`);
    expect(n, "쪽 수").toBe(mode === "parent" ? 3 : 4);
    await expect(pages.last().locator(".dg-sec").first()).toContainText(`${last} 남은 학기 실행 계획`);
    await expect(page.locator(".dg")).not.toContainText("산정 근거");
    await expect(page.locator(".dg"), "그대로 두는 것").toContainText("영역별 총평");
    const r = JSON.stringify(await call(page.request, "admReport", { diagnosis_id: S.did, mode }));
    for (const q of [...Q, "탐색 범위", "교과학습발달상황"]) expect(r.includes(q), `응답에 '${q}'`).toBe(false);
  });
}

test("[점수 근거]: 영역 셋으로 나눈 30개 항목마다 탐색 범위 · 생기부 문장, 관리 권한은 점수 · 배점 · 채점 기준까지", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/record/${S.sid}/basis/${S.did}`);
  const cards = page.locator(".bs-card");
  await expect(cards).toHaveCount(30);
  await cards.first().scrollIntoViewIfNeeded();
  await shot(page, "점수근거");
  await expect(page.locator(".bs-area")).toHaveText(["영역 1 · 학업역량", "영역 2 · 진로적합성", "영역 3 · 인성"]);
  await expect(cards.locator(".bs-range")).toHaveCount(30);
  await expect(cards.locator(".bs-desc")).toHaveCount(30);
  await expect(cards.locator(".chip.info")).toHaveCount(30);
  for (const q of Q) await expect(cards.filter({ hasText: q })).toHaveCount(1);
});
