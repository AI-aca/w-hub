// 생기부 이름 확인(틀49): 다른 학생의 생기부가 경고 없이 진단되지 않게.
//   한 명 올리기에서도 학생 이름이 글 어디에도 없으면 진단하지 않고 멈춤 → 다시 열어도 '확인 필요'가 남음(읽은 이름 / 학생 이름 나란히) → [맞음, 그대로 사용] → 진단 → 결과지.
//   이 기능 앞에 이미 진단된 파일은 결과를 그대로 두고 목록 · 학생 화면 · 결과표 · 점수 근거에 표시만. 진짜 시험 서버 + 가짜 AI(tests/local/fake_ai.ts — PDF 글자를 그대로 돌려줌).
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 record_owner/. BEFORE=1 이면 고치기 전 화면에서 같은 순서로 사진만 찍는다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { checkCol } from "./check_col";
import { loginAs, prepare, resetDb } from "./fixtures";
import { highFirst } from "./high_first";
import { prShot } from "./pr_shot";
import { API, SIGN, WEB } from "./urls";
import { DEFAULT_SCORING, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag";
import { makeExtract, rng } from "../server/wadmission/gen";

test.describe.configure({ mode: "serial" });
const BEFORE = !!process.env.BEFORE;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/record_owner${BEFORE ? "/고치기전" : ""}`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1);
  await page.evaluate(() => Promise.race([Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)), new Promise((r) => setTimeout(r, 2000))])); // 창이 다 뜬 뒤
  await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
/** ME = 새로 올릴 학생(글에는 가운데 글자만 다른 이름) · OLD = 이미 진단된 학생(글에 이름이 아예 없음) · FO = 작업공간 B */
const ME = "가민준", WRONG = "가빈준", OLD = "나서연", FO = "다하람";
/** 이름은 맞고 학교만 다른 학생: TWIN = 작업공간 A · TWB = 작업공간 B(등록 학교 숲속중학교, 글에는 가상중학교) */
const TWIN = "라온유", TWB = "마루솔", NOSCH = "학생 학교 숲속중 — 생기부 글에 없음";
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
const FULL = mergeExtract([makeExtract(rng(63), true)]); // 진단이 저장하는 꼴(봉사활동 학년별 칸을 채움)
const WANT = String(scoreByStage(FULL, "A", DEFAULT_SCORING).currentTotal);

async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false && body.want !== j.code) throw new Error(`${action}: ${j.error}`);
  return j;
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
async function open(page: Page, path: string, width = 1707) {
  await prepare(page);
  await page.setViewportSize({ width, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await idle(page);
}
const fits = async (l: Locator) => expect(await l.evaluate((e) => e.scrollWidth - e.clientWidth), "옆으로 넘치지 않음").toBeLessThanOrEqual(1);
/** 같은 줄을 두 폭에서(글 · 넘침 보고 사진) */
async function both(page: Page, row: Locator, name: string, text: string | false) {
  if (text) await expect(row).toContainText(text);
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await fits(row.locator("xpath=ancestor::table/.."));
    await row.scrollIntoViewIfNeeded();
    await shot(page, `${name}_${w}`);
  }
}
async function confirm(page: Page, row: Locator, name: string) {
  await row.locator('[data-act="record-own"]').click();
  const ask = dlg(page, "이 학생의 생기부가 맞나요?");
  await expect(ask).toContainText(NOSCH);
  await shot(page, name);
  await ask.getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await expect(row).toContainText("확인(맞음)", { timeout: 30_000 });
}
const files = (page: Page) => page.getByLabel("올린 생기부");

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${["weiz", "yonsei"].flatMap((ws) => Object.entries(PROMPTS).map(([k, v]) => `('${ws}', 'admission', '${k}', 1000, '${v}')`)).join(", ")}`);
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "me")).centers as { workspace_id: string; id: number }[];
  for (const [n, ws] of [[ME, "weiz"], [OLD, "weiz"], [FO, "yonsei"], [TWIN, "weiz"], [TWB, "yonsei"]]) {
    S[n] = (await call(request, "studentSave", { name: n, center_id: centers.find((c) => c.workspace_id === ws)!.id, school_name: [TWIN, TWB].includes(n) ? "숲속중학교" : "가상중학교" }, ws)).id as string;
    await call(request, "studentTrackSave", { student_id: S[n], school_year: 2028 }, ws);
  }
  // 이미 있던 자료(이 기능 앞): 다른 학생의 글로 진단까지 끝난 파일 하나씩. 확인 칸은 빈 채로
  const sc = JSON.stringify(scoreByStage(FULL, "A", DEFAULT_SCORING)).replace(/'/g, "''");
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by) values
      ('${S[OLD]}', 'A', '${S[OLD]}/old.pdf', '[생기부] ${OLD} 가상중 1학년 2학기까지.pdf', 1000, '학교생활기록부 1학년 가상중학교 담임 성명 라온유 ' || repeat('가상 탐구 문장. ', 40), now(), 'owner@test.kr'),
      ('${S[FO]}', 'ALL', '${S[FO]}/old.pdf', '[생기부] ${FO} 가상중 전 학기.pdf', 1000, '학교생활기록부 가상중학교 성명 마루한 ' || repeat('가상 탐구 문장. ', 40), now(), 'owner@test.kr')`);
  sql(`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role)
      select '${S[OLD]}', id, 'record', 'A', ${WANT}, 'pass', '{}'::jsonb, '${sc}'::jsonb, '{"summary":"가상 종합 의견입니다."}'::jsonb, 'test-model', 'owner@test.kr', 'admin' from admission.record_files where student_id = '${S[OLD]}'`);
});
test.afterAll(() => {
  sql(`delete from ai.prompts where area = 'admission' and version = 1000`);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});

test("한 명 올리기: 다른 이름의 생기부는 진단하지 않고 멈춤 → 다시 열어도 남음 → 맞음 → 진단 → 결과지", async ({ page, request }) => {
  test.setTimeout(300_000);
  await open(page, `/#/weiz/record/${S[ME]}`);
  await page.getByRole("button", { name: /^(생기부 올리기|첫 생기부 올리기)$/ }).first().click();
  const up = page.getByLabel("생기부 올리기", { exact: true }).last();
  await up.getByLabel("반영 학기").selectOption("A");
  await up.getByLabel("생기부 PDF").setInputFiles({ name: "스캔_0412.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 학교생활기록부\n1학년 성명 ${WRONG} 성별 남\n가상중학교 ${"가상 탐구 문장. ".repeat(20)}`) });
  await shot(page, "01_올리기");
  await up.getByRole("button", { name: "올리고 진단하기" }).click();
  if (BEFORE) {
    await expect(page.getByLabel("진단 기록").locator("tbody tr"), "고치기 전: 경고 없이 진단됨").toHaveCount(1, { timeout: 120_000 });
    await files(page).scrollIntoViewIfNeeded();
    await shot(page, "02_올린뒤");
    return;
  }
  const job = page.getByLabel("작업 진행");
  await expect(job).toContainText("확인 필요", { timeout: 90_000 });
  await expect(job).toContainText("진단은 시작하지 않았습니다");
  await shot(page, "02_올린뒤");
  // 창을 닫았다 다시 열어도 그대로(서버에 남음)
  await page.reload();
  await idle(page);
  const row = files(page).locator("tbody tr").filter({ hasText: "스캔_0412.pdf" });
  await expect(row).toContainText("확인 필요");
  await expect(row).toContainText(`생기부에서 읽은 이름 ${WRONG} / 학생 이름 ${ME}`);
  await expect(row.locator(".own-x"), "다른 글자만 짚음").toHaveText(["빈", "민"]);
  await expect(row.locator('[data-act="record-diag"]')).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "03_다시열기");
  await page.setViewportSize({ width: 1280, height: 897 });
  await fits(files(page).locator("table").first().locator(".."));
  await row.scrollIntoViewIfNeeded();
  await shot(page, "03_다시열기_1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  // 화면을 거치지 않아도 서버가 막음
  const f = ((await call(request, "admStudent", { student_id: S[ME] })).files as J[])[0];
  for (const redo of [false, true]) expect((await call(request, "admDiagStart", { record_file_id: f.id, redo, want: "name_check" })).code).toBe("name_check");
  // 일괄 화면의 ② 목록에도 남아 있고 고를 수 없음
  await page.goto("/#/weiz/record/bulk");
  await idle(page);
  const dc = page.getByLabel("올린 생기부 진단"), br = dc.locator("tbody tr").filter({ hasText: ME });
  await expect(br).toContainText("확인 필요", { timeout: 30_000 });
  await expect(br.getByRole("checkbox")).toBeDisabled();
  await br.scrollIntoViewIfNeeded();
  await shot(page, "04_일괄화면");
  await page.goto(`/#/weiz/record/${S[ME]}`);
  await idle(page);
  await row.locator('[data-act="record-own"]').click();
  const ask = dlg(page, "이 학생의 생기부가 맞나요?");
  await expect(ask).toContainText(`생기부에서 읽은 이름 ${WRONG} / 학생 이름 ${ME}`);
  await shot(page, "05_맞음_묻기");
  await ask.getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await expect(row).toContainText("원장 확인(맞음)", { timeout: 30_000 });
  await shot(page, "06_맞음_뒤");
  await row.locator('[data-act="record-diag"]').click();
  await expect(page.getByLabel("진단 기록").locator("tbody tr")).toHaveCount(1, { timeout: 120_000 });
  await expect(page.locator('[data-act="owner-ask"]')).toHaveCount(0);
  await page.goto("/#/weiz/record");
  await idle(page);
  await page.locator(".content table.t tbody tr").filter({ hasText: ME }).getByRole("link", { name: "결과표 보기" }).click();
  const rep = dlg(page, "진단 결과표");
  await expect(rep.locator(".dg-ring .c b").first()).toHaveText(WANT, { timeout: 30_000 });
  await expect(rep.getByRole("note", { name: "생기부 이름 확인" })).toHaveCount(0);
  await shot(page, "07_결과지");
});

test("이미 진단된 파일: 점수 · 결과는 그대로, 목록 · 학생 화면 · 결과표 · 점수 근거에 표시만 · 다시 진단은 막힘", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "/#/weiz/record");
  const row = page.locator(".content table.t tbody tr").filter({ hasText: OLD });
  await expect(row).toContainText(WANT);
  if (!BEFORE) await expect(row.locator('[data-act="owner-ask"]')).toBeVisible();
  if (!BEFORE) await checkCol(page, row, /^생기부 점수/, "확인 필요");
  await shot(page, "11_목록");
  await page.setViewportSize({ width: 1280, height: 897 });
  if (!BEFORE) await checkCol(page, row, /^생기부 점수/, "확인 필요");
  await shot(page, "11_목록_1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  await row.getByRole("link", { name: "결과표 보기" }).click();
  const rep = dlg(page, "진단 결과표"), note = page.getByRole("note", { name: "생기부 이름 확인" });
  await expect(rep.locator(".dg-ring .c b").first(), "점수는 그대로").toHaveText(WANT, { timeout: 30_000 });
  if (!BEFORE) await expect(rep.locator('[aria-label="생기부 이름 확인"]')).toBeVisible();
  await shot(page, "12_결과표");
  if (!BEFORE) {
    await page.emulateMedia({ media: "print" });
    await expect(note, "인쇄에는 안 나옴").toBeHidden();
    await page.emulateMedia({ media: "screen" });
  }
  await rep.getByRole("tab", { name: "점수 근거" }).click();
  await expect(dlg(page, "점수 근거").getByLabel("진단 요약")).toBeVisible();
  if (!BEFORE) await expect(dlg(page, "점수 근거").locator('[aria-label="생기부 이름 확인"]')).toBeVisible();
  await shot(page, "13_점수근거");
  await page.goto(`/#/weiz/record/${S[OLD]}`);
  await page.reload();
  await idle(page);
  await expect(page.getByLabel("진단 기록").locator("tbody tr"), "진단은 지우지 않음").toHaveCount(1);
  if (!BEFORE) {
    await expect(page.getByLabel("진단 기록").locator('[data-act="owner-ask"]')).toBeVisible();
    await expect(files(page).locator("tbody tr")).toContainText(`생기부에서 읽은 이름 못 읽음 / 학생 이름 ${OLD}`);
    await expect(files(page).locator('[data-act="record-diag"]')).toHaveCount(0);
  }
  await shot(page, "14_학생화면");
  await files(page).scrollIntoViewIfNeeded();
  await shot(page, "15_올린생기부");
});

test("작업공간 B: 같은 규칙", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `/#/yonsei/record/${S[FO]}`);
  const f = page.getByLabel("올린 생기부").first();
  await expect(f).toContainText(`${FO} 가상중 전 학기.pdf`);
  if (!BEFORE) {
    await expect(f).toContainText(`생기부에서 읽은 이름 마루한 / 학생 이름 ${FO}`);
    await expect(f.locator('[data-act="record-own"]')).toBeVisible();
    await expect(f.locator('[data-act="record-diag"]')).toHaveCount(0);
  }
  await f.scrollIntoViewIfNeeded();
  await shot(page, "21_작업공간B");
});

/** 점수 칸 머리를 처음 누르면 높은 것부터: 같은 점수 · 0점 · 점수 없는 줄(add)을 더한 표에서(누른 모습을 사진으로) */
async function blankZeroSame(page: Page, who: string, card: string, name: string, add: string[]) {
  for (const [i, v] of add.entries()) sql(`insert into admission.diagnoses (student_id, engine, stage, total, gate_status, extracted_json, scores_json, model, created_by, created_by_role, tb_string, created_at)
      select student_id, engine, stage, ${v}, gate_status, extracted_json, scores_json, model, created_by, created_by_role, tb_string, created_at - interval '${41 + i} days' from admission.diagnoses where student_id = '${S[who]}' order by created_at desc limit 1`);
  const root = page.getByLabel(card, { exact: true }), n = await root.locator("tbody tr").count();
  await page.reload();
  await expect(root.locator("tbody tr")).toHaveCount(n + add.length, { timeout: 30_000 });
  await page.setViewportSize({ width: 1707, height: 897 });
  const got = await highFirst(root, "점수", async () => { await root.evaluate((e) => e.scrollIntoView({ block: "center" })); await prShot(page, 936, name); });
  expect(got.slice(1 - add.length), "0점은 점수, 점수 없는 줄은 그 아래").toEqual(add.slice(1).map((v) => (v === "null" ? null : Number(v))));
  expect(new Set(got).size, "같은 점수가 섞여 있음").toBeLessThan(got.length);
}

/** 점수가 빈 줄의 점수 칸에는 글자가 없음 */
async function blankCell(page: Page, card: string) {
  const root = page.getByLabel(card, { exact: true }), i = (await root.locator("thead th").allInnerTexts()).findIndex((t) => t.trim().startsWith("점수"));
  await expect(root.locator("tbody tr").last().locator("td").nth(i)).toHaveText("");
}

/** 학생 화면의 지난 점수 표: 목록처럼 점수 칸에는 점수만, 표시는 뒤의 확인 칸들에(없으면 빈칸). want = 위 줄부터 그 칸들의 글 */
async function history(page: Page, card: string, want: string[], name: string) {
  const root = page.getByLabel(card, { exact: true }), tr = root.locator("tbody tr");
  await expect(tr).toHaveCount(want.length, { timeout: 30_000 });
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    if (!BEFORE) for (const [i, x] of want.entries()) await checkCol(page, tr.nth(i), "점수", x, root);
    await root.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await shot(page, `${name}_${w}`);
  }
}

test("학생 화면 진단 기록: 점수 칸에는 점수만 · 표시는 '확인' 칸에(작업공간 A)", async ({ page }) => {
  test.setTimeout(180_000);
  // 생기부 파일과 이어지지 않은 지난 진단 하나 — 표시가 없는 줄
  sql(`insert into admission.diagnoses (student_id, engine, stage, total, gate_status, extracted_json, scores_json, model, created_by, created_by_role, created_at)
      select student_id, engine, stage, total - 12, gate_status, extracted_json, scores_json, model, created_by, created_by_role, created_at - interval '40 days' from admission.diagnoses where student_id = '${S[OLD]}'`);
  await open(page, `/#/weiz/record/${S[OLD]}`);
  await history(page, "진단 기록", ["확인 필요", ""], "41_진단기록_A");
  await blankZeroSame(page, OLD, "진단 기록", "blank-history-a", ["total", "0", "null"]);
  // 점수가 빈 줄: 글자가 하나도 없는 빈칸('점'만 남지 않음). 표의 맨 아래 줄 = 빈 점수(blankZeroSame 이 봄)
  await blankCell(page, "진단 기록");
});

test("학생 화면 점수 기록: 점수 칸에는 점수만 · 표시는 '생기부 확인' · '성적 주의' 칸에(작업공간 B)", async ({ page, request }) => {
  test.setTimeout(180_000);
  const [file] = (await call(request, "admStudent", { student_id: S[FO] }, "yonsei")).files as J[];
  for (const [en, record_file_id] of [["A", null], ["B", null], ["A", file.id], ["B", file.id]]) {
    const g = { "2-1": "A", "2-2": "A", "3-1": en };
    await call(request, "admForeignSave", { student_id: S[FO], record_file_id, basis: { englishGrades: g, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" }, attendance: {}, schoolViolence: "" } }, "yonsei");
  }
  await open(page, `/#/yonsei/record/${S[FO]}`);
  await history(page, "점수 기록", ["확인 필요 주의", "확인 필요", "주의", ""], "42_점수기록_B");
  await blankZeroSame(page, FO, "점수 기록", "blank-history-b", ["total", "0", "null"]);
  await blankCell(page, "점수 기록");
  // 가장 최근 기록의 점수가 비어도 화면이 그려지고, 없는 점수를 160점으로 지어내지 않음. 총평과 지난 기록은 그대로
  sql(`insert into admission.diagnoses (student_id, engine, stage, total, report_md, created_at) values ('${S[FO]}', 'foreign', 'ALL', null, '가상 옛 총평입니다.', now() + interval '1 second')`);
  await page.reload();
  const top = page.getByLabel("지금 점수", { exact: true });
  await expect(top).toContainText("생기부 점수 없음", { timeout: 30_000 });
  await expect(top).not.toContainText("160점 ·");
  await expect(page.getByLabel("점수 근거 카드", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("총평", { exact: true }).first()).toContainText("가상 옛 총평입니다.");
  await prShot(page, 936, "blank-top-b");
  await page.getByLabel("점수 기록", { exact: true }).locator('[data-act="fo-hist"]').nth(1).click();
  await expect(top).toContainText(/생기부 점수 \d+점/);
  await expect(page.getByLabel("점수 근거 카드", { exact: true })).toHaveCount(1);
});

test("점수가 빈 기록(옮겨 온 것)은 어디서나 '점수 없음' — '0점' · '-점' · '진단 전'이 아님: 결과 요약 · 점수 근거(작업공간 A) · 목록(작업공간 B)", async ({ page }) => {
  test.setTimeout(180_000);
  const add = (who: string, engine: string) => sql(`insert into admission.diagnoses (student_id, engine, stage, total, report_md, created_at) values ('${S[who]}', '${engine}', 'ALL', null, '가상 옛 총평입니다.', now() + interval '2 seconds')`);
  add(OLD, "sci"); add(FO, "foreign");
  const none = async (l: Locator) => { await expect(l).toContainText("점수 없음", { timeout: 30_000 }); await expect(l).not.toContainText(/(^|[^\d.])0점|-점|\/ 400점/); };
  await open(page, `/#/weiz/record/${S[OLD]}`);
  await none(page.getByRole("heading", { name: /^현재 반영 학기/ }));
  const sum = page.getByLabel("결과 요약", { exact: true });
  await none(sum.locator(".kpi", { hasText: "현재 점수" }));
  await expect(sum.getByLabel("전체 합계", { exact: true }), "없는 점수로 막대를 그리지 않음").toHaveCount(0);
  await sum.scrollIntoViewIfNeeded();
  await prShot(page, 936, "blank-summary-a");
  await page.goto(`/#/weiz/record/${S[OLD]}/basis`);
  const top = page.getByLabel("진단 요약", { exact: true });
  await none(top.locator("b").last());
  await expect(top.getByLabel("채점 결과 고르기").locator("option").first()).toContainText("옮겨 온 채점 결과 · 점수 없음");
  const cards = page.getByLabel("30개 세부 항목별 채점 주요 근거", { exact: true }), NO = "저장된 채점 근거가 없어 항목별 근거를 보일 수 없습니다.";
  await expect(cards).toContainText(NO);
  await expect(cards.locator(".bs-card"), "빈 근거로 다시 셈한 만점(40/40) 카드를 보이지 않음").toHaveCount(0);
  await expect(page.locator(".content")).not.toContainText(/\d+ ?\/ ?\d+ ?점|만점\)/);
  await cards.scrollIntoViewIfNeeded();
  for (const w of [1707, 1280] as const) await prShot(page, 936, w === 1707 ? "no-basis-a" : "no-basis-a-1280", w);
  await page.goto(`/#/yonsei/record/${S[FO]}`);
  await expect(page.locator(".content")).toContainText(NO, { timeout: 30_000 });
  await expect(page.getByLabel("점수 근거 카드", { exact: true })).toHaveCount(0);
  await prShot(page, 936, "no-basis-b");
  await page.goto("/#/yonsei/record");
  const row = page.locator("tbody tr", { hasText: FO });
  await none(row);
  await expect(row).not.toContainText("진단 전");
  await expect(page.locator("tbody tr", { hasText: TWB }), "기록이 아예 없으면 그대로 '진단 전'").toContainText("진단 전");
  await prShot(page, 936, "blank-list-b");
  sql(`delete from admission.diagnoses where total is null and report_md = '가상 옛 총평입니다.' and student_id in ('${S[OLD]}', '${S[FO]}')`);
});

test("학교만 다름(이름이 같은 다른 학생): 일괄 올리기에서도 멈춤 → 등록한 학교 이름이 보임 → 맞음 한 번에 풀림", async ({ page, request }) => {
  test.setTimeout(240_000);
  await open(page, "/#/weiz/record/bulk");
  const card = page.getByLabel("생기부 일괄 올리기", { exact: true });
  await card.getByLabel("반영 학기").selectOption("A");
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles([
    { name: `[생기부] ${TWIN}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 학교생활기록부\n1학년 성명 ${TWIN} 성별 남\n가상중학교 ${"가상 탐구 문장. ".repeat(20)}`) }]);
  await card.getByRole("button", { name: "올리기 시작" }).click();
  await dlg(page, "일괄 올리기").getByRole("button", { name: "확인" }).click();
  await dlg(page, "올리기 끝").getByRole("button", { name: "확인" }).click({ timeout: 90_000 });
  const up = card.locator("tbody tr").filter({ hasText: TWIN });
  const dc = page.getByLabel("올린 생기부 진단"), br = dc.locator("tbody tr").filter({ hasText: TWIN });
  await expect(br).toHaveCount(1, { timeout: 30_000 });
  if (!BEFORE) {
    await expect(up).toContainText(NOSCH);
    await expect(br).toContainText(NOSCH);
    await expect(br, "이름은 있으므로 이름 까닭은 안 보임").not.toContainText("읽은 이름");
    await expect(br.getByRole("checkbox")).toBeDisabled();
  }
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    if (await card.locator("tbody tr").count()) { await card.locator("tbody").scrollIntoViewIfNeeded(); await shot(page, `31_학교_일괄올린뒤_${w}`); } // 고치기 전에는 다 끝나 목록이 비워짐
    await br.scrollIntoViewIfNeeded();
    await fits(dc.locator(".tbox"));
    await shot(page, `32_학교_일괄표_${w}`);
  }
  await page.goto(`/#/weiz/record/${S[TWIN]}`);
  await idle(page);
  const row = files(page).locator("tbody tr").filter({ hasText: TWIN });
  await both(page, row, "33_학교_학생화면", !BEFORE && NOSCH);
  if (BEFORE) return;
  // 아직 [맞음]을 누르지 않고 돌아오면 올리기 표의 줄은 그대로 '다시 해야 함'
  await page.goto("/#/weiz/record/bulk");
  await idle(page);
  await expect(br).toHaveCount(1, { timeout: 30_000 });
  await expect(up).toContainText("다시 해야 함");
  await expect(up.getByRole("button", { name: "이 학생 것이 맞음" })).toBeVisible();
  // 다시 열 때 부른 자료의 답을 [맞음] 뒤까지 늦춤: 늦게 온 앞 답이 '확인 필요'로 되돌리지 않는다
  let go = () => {}, held = 0;
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if (held || !(r.request().postData() ?? "").includes('"action":"admStudent"')) return r.fallback();
    held++; const x = await r.fetch(); await gate; await r.fulfill({ response: x });
  });
  await page.goto(`/#/weiz/record/${S[TWIN]}`);
  await expect.poll(() => held).toBe(1);
  await expect(row.locator('[data-act="record-own"]')).toBeVisible();
  await expect(row.locator('[data-act="record-diag"]')).toHaveCount(0);
  await confirm(page, row, "34_학교_맞음묻기");
  await Promise.all([page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"action":"admStudent"')), go()]);
  await page.waitForTimeout(500);
  await expect(row, "늦게 온 앞 답이 되돌리지 않음").toContainText("확인(맞음)");
  await page.unrouteAll({ behavior: "wait" });
  await expect(row.locator('[data-act="record-diag"]')).toBeVisible();
  await both(page, row, "35_학교_맞음뒤", "확인(맞음)");
  await page.goto("/#/weiz/record/bulk");
  await idle(page);
  await expect(br.getByRole("checkbox"), "일괄 표에서도 고를 수 있음").toBeEnabled({ timeout: 30_000 });
  await br.scrollIntoViewIfNeeded();
  await shot(page, "36_학교_맞음뒤_일괄표");
  await expect(br, "아래 진단 표에도 누른 사람의 이름").toContainText("원장 확인(맞음)");
  // 위 올리기 표의 줄도 풀려 있음(단추 없음, 세는 글도 맞음)
  await expect(up).toContainText("원장 확인(맞음)");
  await expect(up).toContainText("끝남");
  await expect(up.getByRole("button", { name: "이 학생 것이 맞음" })).toHaveCount(0);
  await expect(card).toContainText("다시 해야 함 0");
  // [맞음] 뒤에 등록 학교를 글에 있는 학교로 고치면 '글에 없음'이라고 적지 않는다(틀77). 글에 없는 학교면 그 이름으로 그대로 적는다
  for (const [school, n] of [["가상중", "37_학교_고친뒤"], ["바람중", "38_없는학교로_고친뒤"]] as const) {
    sql(`update people.students set school_name = '${school}' where id = '${S[TWIN]}'`);
    await page.goto(`/#/weiz/record/${S[TWIN]}`);
    await page.reload();
    await idle(page);
    await expect(row).toContainText("확인(맞음)");
    await both(page, row, n, false);
    if (school === "바람중") await expect(row).toContainText("학생 학교 바람중 — 생기부 글에 없음");
    else await expect(row).not.toContainText("생기부 글에 없음");
    await expect(row.locator('[data-act="record-diag"]'), "맞다고 한 파일은 계속 쓸 수 있음").toBeVisible();
    expect(((await call(request, "admStudent", { student_id: S[TWIN] })).files as J[])[0].check).toBe("yes");
  }
});

test("작업공간 B: 학교만 다른 생기부도 올린 뒤 멈춤 → 맞음", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, `/#/yonsei/record/${S[TWB]}`);
  const f = page.getByLabel("올린 생기부").first(), pdf = { name: "스캔_0413.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 학교생활기록부\n성명 ${TWB} 성별 여\n가상중학교 ${"가상 탐구 문장. ".repeat(20)}`) };
  await f.getByRole("button", { name: "생기부 올리기", exact: true }).click();
  const up = page.getByLabel("생기부 올리기", { exact: true }).last();
  await up.locator('input[type="file"]').setInputFiles(pdf);
  await up.getByRole("button", { name: "올리기", exact: true }).click();
  const row = f.locator("tbody tr").filter({ hasText: "스캔_0413.pdf" });
  await expect(row).toHaveCount(1, { timeout: 60_000 });
  if (!BEFORE) await expect(row).toContainText(NOSCH, { timeout: 90_000 });
  else await expect(row.locator('[data-act="record-diag"]')).toBeVisible({ timeout: 90_000 });
  await both(page, row, "41_학교B_올린뒤", !BEFORE && NOSCH);
  if (BEFORE) return;
  await expect(row.locator('[data-act="record-diag"]')).toHaveCount(0);
  await confirm(page, row, "42_학교B_맞음묻기");
  await expect(row.locator('[data-act="record-diag"]')).toBeVisible();
  await both(page, row, "43_학교B_맞음뒤", "확인(맞음)");
});
