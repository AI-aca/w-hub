// 항목 116 끝까지 해 보는 시험 — 화면에서 누른 것이 진짜 서버 함수까지 가고, AI·파일 저장소만 시험 서버 안의 가짜(tests/local/fake_ai.ts · fake_storage.ts)가 받는다.
//   묶음 1(AI 줄기): 지원학교 조합이 다른 가상 학생 넷(과학고만 둘·영재학교만·둘 다)이 반영 학기 네 가지(1-2·2-1·2-2·3-1까지)를 하나씩 골라 [생기부 올리기] → 서버가 글자 바꾸기·근거 뽑기·조언을
//   가짜 AI 로 돌림 → 목록 점수 = 6-2 계산 → 학부모용·선생님용 진단 결과표와 점수 근거가 그 학기로 나옴 → 학부모용 인쇄 미리 보기.
//   (진단이 있는 줄에는 목록에 [생기부 올리기]가 없고 다시 올리기는 학생 한 명 화면에서 한다 — 그 화면은 학생 화면 PR 이 고치는 중이라 학생마다 한 번씩)
//   (원장님 기준: 어떤 학기를 골라 돌리든 학부모용·선생님용 점수와 산정 근거가 나와야 한다 · 과학고만 지원한 학생도 생기부 진단 결과표가 나와야 한다)
// 자료는 모두 가상. 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣는다. 사진은 SHOTS_DIR 아래 adm_chain/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { DEFAULT_SCORING, scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag";
import { makeExtract, rng } from "../server/wadmission/gen";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_chain`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const SCH = "가상줄기과학고", GIFT = "가상줄기영재학교";
/** 가짜 AI 가 내는 근거(fake_ai.ts 와 같은 씨앗) — 점수는 6-2 계산으로 미리 구해 화면과 맞춘다 */
const FULL = mergeExtract([makeExtract(rng(63), true)]); // 진단이 저장하는 꼴(봉사활동 학년별 칸을 채움)
/** fake_ai.ts FAKE_PROMPTS 와 같은 표지(화면 시험은 Deno 파일을 가져오지 않아 같은 글을 여기 둔다) */
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
const AI_CALLS = SIGN.replace(/\/sign$/, "/ai-calls");

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = String(S.owner)): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
/** 생기부 목록 그 학생 줄의 점수 칸('생기부 점수' 열) — 줄 전체의 부분 일치가 아니라 그 칸 글자만 본다(PR #195 검수 11) */
const scoreCell = async (page: Page, name: string) => {
  const hs = await page.locator(".content table.t thead th").allTextContents();
  const i = hs.findIndex((h) => h.trim().startsWith("생기부 점수"));
  expect(i, "점수 열").toBeGreaterThanOrEqual(0);
  return page.locator(".content table.t tbody tr").filter({ hasText: name }).locator("td").nth(i);
};

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const vals = Object.entries(PROMPTS).map(([k, v]) => `('weiz', 'admission', '${k}', 1000, '${v}')`).join(", ");
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${vals}`);
});
test.afterAll(() => {
  sql(`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and version = 1000`);
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});

const RUNS: { stage: Stage; label: string; name: string; sci: boolean; gifted: boolean }[] = [
  { stage: "A", label: "중1 2학기까지", name: "가상줄기일", sci: true, gifted: false },
  { stage: "B", label: "중2 1학기까지", name: "가상줄기이", sci: false, gifted: true },
  { stage: "C", label: "중2 2학기까지", name: "가상줄기삼", sci: true, gifted: true },
  { stage: "ALL", label: "중3 1학기까지", name: "가상줄기사", sci: true, gifted: false },
];

test("준비: 지원학교 조합이 다른 가상 학생 넷(과학고만 둘 · 영재학교만 · 둘 다)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const r of RUNS) {
    const sid = (await call(request, "studentSave", { name: r.name, center_id: cid, school_name: "가상줄기중학교" })).id as number;
    await call(request, "studentTrackSave", { student_id: sid, school_year: 2028 });
    const t = ((await call(request, "admList")).rows as { student_id: number; track_id: number; ver: number }[]).find((x) => x.student_id === sid)!;
    await call(request, "admProfileSave", { track_id: t.track_id, ver: t.ver, ...(r.sci ? { target_school: SCH } : {}), ...(r.gifted ? { gifted_school: GIFT } : {}) });
  }
});
for (const [i, run] of RUNS.entries()) {
  test(`AI 줄기 ${i + 1}. ${run.sci && run.gifted ? "영재학교·과학고" : run.sci ? "과학고만" : "영재학교만"} 학생 · 반영 학기 ${run.label}: 화면에서 올리기 → 서버가 가짜 AI 로 진단 → 목록 점수 = 6-2 계산 → 학부모용·선생님용·점수 근거 → 인쇄 미리 보기`, async ({ page, request }) => {
    test.setTimeout(180_000);
    const NAME = run.name;
    const want = scoreByStage(FULL, run.stage, DEFAULT_SCORING).currentTotal;
    await request.delete(AI_CALLS);
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto("/#/weiz/record");
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    // 목록 줄의 [생기부 올리기]는 '생기부 없음' 알약을 켰을 때만(항목 117 공용 틀 — 칸 이름 = 하는 일). 올린 뒤 점수를 보려 '전체'로 되돌림
    await page.locator(".qchips [data-chip=nofile]").click();
    // 줄의 [생기부 올리기] = 바로 PDF 고르기 → 고른 파일이 든 창(docs/화면짜임/생기부_누름수.md · 총괄 msg_5cc91d41c578 2)
    const [fc] = await Promise.all([page.waitForEvent("filechooser"), row(page, NAME).getByRole("button", { name: "생기부 올리기" }).click()]);
    await fc.setFiles({ name: `가상_${run.stage}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 가상 생기부 ${NAME} 가상줄기중 ${run.stage}`) });
    const up = page.getByRole("dialog", { name: `${NAME} 생기부 올리기` });
    await up.getByLabel("반영 학기").selectOption(run.stage);
    await up.getByRole("button", { name: "올리고 진단하기" }).click();
    await expect(up).toHaveCount(0, { timeout: 30_000 });
    await page.locator(".qchips [data-chip=all]").click();
    // 진단은 서버 작업 단계(글자 바꾸기 → 근거·채점 → 조언)를 화면의 진행 확인(3초마다)이 차례로 돌린다
    await expect(await scoreCell(page, NAME), "목록 점수 = 6-2 계산").toHaveText(String(want), { timeout: 90_000 });
    const kinds = ((await (await request.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind);
    expect(kinds.filter((k) => k !== "advice").sort(), "가짜 AI 를 실제로 거침(PDF 1 · 근거 넷)").toEqual(["A1", "A2", "A3", "GATE", "pdf"]);
    await shot(page, `${i + 1}_${run.stage}_목록`);

    await row(page, NAME).getByRole("link", { name: "결과표 보기" }).click();
    const rep = page.getByRole("dialog", { name: "진단 결과표" });
    await expect(rep.locator(".bv-t")).toContainText(NAME);
    await expect(rep.locator(".dg-ring .c b").first(), "학부모용 점수(점수 링)").toHaveText(String(want));
    await shot(page, `${i + 1}_${run.stage}_학부모용`);
    await rep.getByRole("tab", { name: "선생님용" }).click();
    await expect(rep.getByRole("tab", { name: "선생님용" })).toHaveAttribute("aria-selected", "true");
    await expect(rep.locator(".dg-ring .c b").first(), "선생님용 점수(점수 링)").toHaveText(String(want));
    await shot(page, `${i + 1}_${run.stage}_선생님용`);
    await rep.getByRole("tab", { name: "점수 근거" }).click();
    const basis = page.getByRole("dialog", { name: "점수 근거" });
    await expect(basis.locator(".bv-t")).toContainText(NAME);
    await expect(basis, "점수 근거의 반영 학기").toContainText(`반영 학기 ${run.label}`);
    // 머리 '지원:' = 과학고 지원학교 + '영재 ○○'(영재학교만 지원한 학생도 '미정'이 아님 — 항목 116, shared/ui/adm_school.ts)
    const want지원 = [run.sci ? SCH : "", run.gifted ? `영재 ${GIFT}` : ""].filter(Boolean).join(" · ");
    await expect(basis.getByLabel("진단 요약"), "점수 근거 머리의 지원학교").toContainText(`지원: ${want지원}`);
    await shot(page, `${i + 1}_${run.stage}_점수근거`);

    await basis.getByRole("tab", { name: "학부모용" }).click();
    await page.evaluate(() => { const w = window as unknown as { __printed: number }; w.__printed = 0; window.print = () => { w.__printed++; }; });
    await rep.getByRole("button", { name: "인쇄" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
    await page.emulateMedia({ media: "print" });
    await shot(page, `${i + 1}_${run.stage}_인쇄미리보기`);
    await page.emulateMedia({ media: "screen" });
  });
}

test("조언 다시 만들기(끝까지 — 항목 116 남은 줄): [조언 다시 만들기] → 진짜 서버 작업 → 가짜 AI 조언 한 번 → 새 조언이 저장돼 결과표에(새로 열어도)", async ({ page, request }) => {
  test.setTimeout(120_000);
  const NAME = RUNS[0].name;
  const sid = String(((await call(request, "admList")).rows as { student_id: string; name: string }[]).find((r) => r.name === NAME)!.student_id);
  const did = Number(((await call(request, "admStudent", { student_id: sid })).diagnoses as { id: number }[])[0].id);
  // 저장된 조언을 옛 글로 바꿔 둔다(시험 DB 만) — 다시 만들면 가짜 AI 조언(fake_ai.ts ADVICE '가상 종합 의견')으로 바뀌어야 한다
  sql(`update admission.diagnoses set advice_json = '{"summary":"가상 옛 조언","itemAdvice":[],"plan":[],"finalChecks":[],"penaltyWarnings":[]}'::jsonb where id = ${did}`);
  await request.delete(AI_CALLS);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const url = `/#/weiz/record/${sid}/report/${did}/admin`;
  await page.goto(url);
  await expect(page.locator(".dg-sum").first()).toHaveText("가상 옛 조언", { timeout: 15_000 });
  await page.getByRole("button", { name: "조언 다시 만들기" }).click();
  await expect(page.getByRole("dialog")).toContainText("조언(보완 방법·실행 계획)만 새로 만듭니다. 점수는 바뀌지 않습니다.");
  await page.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click();
  await expect(page.locator("#toasts")).toContainText("조언을 새로 만들었습니다.", { timeout: 60_000 });
  await expect(page.locator(".dg-sum").first(), "끝나면 새 조언을 다시 읽어 보임").toHaveText("가상 종합 의견");
  await expect(page.getByRole("button", { name: "조언 다시 만들기" })).toBeEnabled();
  const kinds = ((await (await request.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind);
  expect(kinds, "가짜 AI 에는 조언 한 번만(점수 근거는 다시 뽑지 않음)").toEqual(["advice"]);
  await page.goto("/#/weiz/record");
  await page.goto(url);
  await expect(page.locator(".dg-sum").first(), "새로 열어도 저장된 새 조언").toHaveText("가상 종합 의견", { timeout: 15_000 });
  await shot(page, "9_조언다시만들기_끝");
});
