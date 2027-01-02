// 생기부 진단 26번 봉사활동 시간 충족도: 해마다 더함(원장님 2027-01-03, 할 일 목록 168번). 새 진단은 학년마다 세고, 그 전에 저장된 진단과 옮겨 온 진단은 점수 · 근거가 저장된 그대로인지. 자료는 모두 가상.
import { expect as base, request as rqNew, test } from "@playwright/test";
import { scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_vol_year");
const GR = { mathGrades: ["2-1학기 A", "2-2학기 A"], sciGrades: ["2-1학기 A", "2-2학기 A"] }, OLD = { ...GR, volunteerHoursExtracted: [30, 30] };
const NEW = mergeExtract([GR, {}, { volunteerHoursExtracted: [30, 30], volunteerHoursByYear: { 1: 30, 2: 30 } }]) as J;
const HALF = mergeExtract([{ mathGrades: ["2-1학기 A"], sciGrades: ["2-1학기 A"] }, {}, { volunteerHoursExtracted: [10, 20], volunteerHoursByYear: { 1: 10, 2: 20 } }]) as J;
const PART = mergeExtract([GR, {}, { volunteerHoursExtracted: [20, 30], volunteerHoursByYear: { 1: 20, 2: 30 }, itemTerms: { volunteerHoursExtracted: ["1", "2-1"] } }]) as J;
const CASES = [
  { ko: "새 진단(3-1까지)", engine: "record", stage: "ALL", ex: NEW, score: 10, quote: ["1학년 30시간", "2학년 30시간"] },
  { ko: "새 진단(1-2까지)", engine: "record", stage: "A", ex: NEW, score: 5, quote: ["1학년 30시간"] },
  { ko: "전에 저장된 진단", engine: "record", stage: "ALL", ex: OLD, score: 5, quote: ["30시간"] },
  { ko: "옮겨 온 진단", engine: "sci", stage: "ALL", ex: OLD, score: 5, quote: ["30시간"] },
  { ko: "새 진단(2-1까지)", engine: "record", stage: "B", ex: HALF, score: 4, quote: ["1학년 10시간", "2학년 20시간"], rem: 2 }, // 171번: 2학년 20시간(3점)이 이미 셈에 있어 남은 것은 2점
  { ko: "새 진단(2-1까지, 2-2까지 쓰인 생기부)", engine: "record", stage: "B", ex: PART, score: 8, quote: ["1학년 20시간", "2학년 30시간"] }, // 2-1 에 적힌 것은 남음
];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const [i, c] of CASES.entries()) {
    const id = S[i] = (await apiCall(rq, "studentSave", { name: `가상봉사${i + 1}`, school_name: "가상중학교" }, tk, "weiz")).id; await apiCall(rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, "weiz");
    const r = scoreByStage(c.ex, c.stage as Stage); S[`t${i}`] = r.currentTotal;
    await db`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, scores_json, report_md) values (${id}, ${c.engine}, ${c.stage}, ${r.currentTotal}, false, ${db.json(c.ex as never)}, ${db.json((c.engine === "sci" ? {} : r) as never)}, ${"가상 총평"})`;
  }
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

for (const [i, c] of CASES.entries()) test(`${c.ko}: 점수 근거 26번은 ${c.score}점이고 저장된 총점과 맞음${c.rem ? ` · 남은 학기 최대 +${c.rem}점` : ""}`, async ({ page: p }) => {
  await openAs(p, OWNER, "/#/weiz/record", 60_000); const got = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === "admSciBasis");
  await p.getByRole("row").filter({ hasText: `가상봉사${i + 1}` }).getByRole("link", { name: /결과표 보기|점수 근거/ }).first().click(); await expect(p.getByRole("dialog").first()).toBeVisible();
  if (c.engine === "record") await p.getByRole("tab", { name: "점수 근거" }).click(); // 옮겨 온 진단은 처음부터 점수 근거로 열림
  const b = (await (await got).json()).basis as J, card = p.getByRole("dialog").last().getByText("26. 봉사활동 시간 충족도").first();
  expect([b.cards[25].score, b.cards[25].quote], "26번").toEqual([c.score, c.quote]); expect((b.cards as J[]).reduce((n, x) => n + x.score, 0), "카드 점수의 합 = 저장된 총점").toBe(S[`t${i}`]);
  await card.scrollIntoViewIfNeeded(); await expect(card).toBeVisible(); if (c.rem) await expect(p.locator(".bs-card").filter({ hasText: "26. 봉사활동" }).locator(".bs-rem")).toHaveText(`남은 학기 최대 +${c.rem}점`); for (const q of c.quote) await expect(p.getByRole("dialog").last().getByText(q).first()).toBeVisible(); await p.waitForTimeout(400); await shot(p, `${i + 1}_${c.ko}`);
  await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(400); await card.scrollIntoViewIfNeeded(); await shot(p, `${i + 1}_${c.ko}_1280`);
});
