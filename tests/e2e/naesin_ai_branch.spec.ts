// 항목 150 갈림길(1707x897): 시험지 사진·PDF 올려 분석에서 곧은 길이 아닌 단추를 화면에서 눌러 봄 — 앞의 걷기(naesin_ai · walk150 · walk_b · science)는 [그래도 새로 분석] · [시험지 정보로 바꾸기]만 눌렀다.
//   ① 이미 있음 → [기존 것 열기] ② 시험지 학교가 명부에 없음: 안내 · 바꾸기 단추 꺼짐 ③ 다른 분이 같은 시험을 시작 → [그 분석 보기] → [같은 학교가 맞음] → 검수
//   ④ 명부에 학교를 넣은 뒤 다시 비교 → 시험지 정보로 바꾸기(화면이 새 학교를 앎) ⑤ 쪽마다 다르게 읽힘: 바꾸기 단추 꺼짐 · 빈 칸이면 막음 → 적고 다시 비교 → 검수
//   ⑥ 시험지 학교가 다른 센터 학교 → 센터까지 옮겨 검수
//   가짜 AI(tests/local/fake_ai.ts) · 가짜 저장소. 자료는 모두 가상. 사진은 SHOTS_DIR 이 있을 때만.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { failShown } from "./toast_kit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`));
const shots = process.env.SHOTS_DIR;
/** 사진에서 작업공간 · 센터 이름을 가림(저장소가 공개라 이름을 남기지 않게) */
const hide: [string, string][] = [];
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.waitForTimeout(400); // 창이 다 뜬 뒤에
  await page.evaluate((names) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const [a, b] of names) if (x.nodeValue?.includes(a)) x.nodeValue = x.nodeValue.split(a).join(b); }, hide);
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
};
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
type Exam = "1-중간" | "1-기말" | "2-중간" | "2-기말";
const keyOf = (e: Exam) => ({ school_id: S.sc, school_year: year, subject: "수학", grade: 2, semester: Number(e[0]), period: e.slice(2) });
/** ② 가 쪽마다 돌려줄 시험 정보(첫 쪽 = 0번) */
const meta = (school: string, e: Exam, grade = 2) => ({ school: { text: school }, year: { text: `${year}학년도`, value: year }, grade: { text: `${grade}학년`, value: grade },
  semester: { text: `${e[0]}학기`, value: Number(e[0]) }, period: { text: `${e.slice(2)}고사`, value: e.slice(2) }, subject: { text: "수학", value: "수학" } });
const paper = (metas: J[]) => {
  const pages = Object.fromEntries(metas.map((m, i) => [`#${i + 1}`, { questions: [{ number: String(i + 1), points: "4", blocks: [{ type: "text", text: `가상 문항 글 ${i + 1}` }] }], detected_meta: m }]));
  const c = `<<EX_READ>>{}<<END>> <<EX_PAGES>>${JSON.stringify(pages)}<<END>>`;
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'exam_analysis', 'read', (select coalesce(max(version), 0) + 1 from ai.prompts where workspace_id = 'weiz' and area = 'exam_analysis' and key = 'read'), '${c.replace(/'/g, "''")}', 'owner@test.kr')`);
};
async function open(page: Page, email: string, e: Exam) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email === "owner@test.kr" ? "원장" : email);
  await page.goto(`/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sc}&g=2&e=${encodeURIComponent(e)}`);
}
/** 시작 창에서 시험을 고르고(조건 줄과 달라도 됨) 사진 n장을 올린다 */
async function startOf(page: Page, e: Exam, n = 1) {
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("학기", { exact: true }).selectOption(e[0]);
  await dlg.getByLabel("시험", { exact: true }).selectOption(e.slice(2));
  await dlg.getByLabel("시험지 그림 파일").setInputFiles(Array.from({ length: n }, (_, i) => ({ name: `p${i + 1}.png`, mimeType: "image/png", buffer: PNG })));
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(n);
  await dlg.getByRole("button", { name: "다음" }).click();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
}
const box = (page: Page, title: string) => page.locator("dialog[open]").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const examBtn = (page: Page, name: string) => page.locator("main .head").getByRole("button", { name, exact: true });
const cancel = async (rq: APIRequestContext, e: Exam) => { const r = (await call(rq, "anaAiCheck", keyOf(e))).open_run; if (r) await call(rq, "anaAiCancel", { run_id: r.id }); };

test("준비: 영역 · 과목 · 가상 학교 · 입력 권한 선생님 · 저장된 시험 하나 · AI 키 · 지시문", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const me = await call(request, "me");
  S.cid = (me.centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  hide.push(...(me.workspaces as J[]).map((w, i): [string, string] => [String(w.name), `작업공간 ${"AB"[i] ?? i + 1}`]), ...(me.centers as J[]).map((c, i): [string, string] => [String(c.name), `센터 ${i + 1}`]));
  hide.sort((a, b) => b[0].length - a[0].length);
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상길중', '중')`);
  S.sc = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상길중")!.id;
  await token(request, "br-ed@test.kr");
  await call(request, "userSave", { email: "br-ed@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "analysis", role: "editor", center_ids: null }] });
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하", "특상"] });
  await call(request, "anaSave", { ...keyOf("1-기말"), comment: "", questions: [{ no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: "가상 저장된 문항", note: "" }] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${[["common", "가상 공통"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]]
    .map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c}', 'owner@test.kr')`).join(", ")}`);
  paper([meta("가상길중학교", "1-기말")]);
});

test("① 이미 있음 → [기존 것 열기]: 창이 닫히고 그 시험이 열림 · 분석은 시작되지 않음", async ({ page, request }) => {
  await open(page, "owner@test.kr", "1-중간");
  await startOf(page, "1-기말");
  await box(page, "이미 등록된 시험입니다").getByRole("button", { name: "기존 것 열기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(examBtn(page, "1학기 기말")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table", { name: "문항 입력 표" }).getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 저장된 문항");
  await expect(page.locator(".ai-card")).toHaveCount(0);
  expect((await call(request, "anaAiCheck", keyOf("1-기말"))).open_run).toBeNull();
});

test("② 시험지 학교가 명부에 없음: 안내 · [시험지 정보로 바꾸기] 꺼짐 · 창을 닫아도 [시험 정보 확인]으로 다시 열림", async ({ page }) => {
  test.setTimeout(120_000);
  paper([meta("가상큰길중학교", "2-중간")]);
  await open(page, "owner@test.kr", "2-중간");
  await startOf(page, "2-중간");
  const mm = box(page, "시험 정보가 다릅니다");
  await expect(mm).toBeVisible({ timeout: 60_000 });
  await expect(mm.getByRole("table", { name: "시험 정보 대조" })).toContainText("명부에 없음");
  await expect(mm).toContainText("시험지의 학교가 학교 명부에 없습니다");
  await expect(mm.getByRole("button", { name: "시험지 정보로 바꾸기" })).toBeDisabled();
  await shot(page, "br_01_명부에없음");
  await mm.getByRole("button", { name: "닫기" }).first().click();
  await expect(mm).toHaveCount(0);
  await page.getByRole("region", { name: "AI 분석 진행" }).getByRole("button", { name: "시험 정보 확인" }).click();
  await expect(mm).toBeVisible();
});

test("③ 같은 시험을 다른 선생님이 시작 → [닫기]는 그대로 · [그 분석 보기]는 그 시험으로 → [같은 학교가 맞음] → 검수", async ({ page, request }) => {
  test.setTimeout(120_000);
  await open(page, "br-ed@test.kr", "1-중간");
  await startOf(page, "2-중간");
  const busy = box(page, "이미 분석 중인 시험입니다");
  await expect(busy).toContainText("가상길중 2학년 2학기 중간 수학");
  await shot(page, "br_02_이미분석중");
  await busy.getByRole("button", { name: "닫기", exact: true }).last().click();
  const dlg = box(page, "시험지 사진·PDF 올려 분석");
  await expect(dlg).toBeVisible();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  await busy.getByRole("button", { name: "그 분석 보기" }).click();
  const mm = box(page, "시험 정보가 다릅니다");
  await expect(mm).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("dialog[open]")).toHaveCount(1); // 시작 창은 닫힘
  await expect(examBtn(page, "2학기 중간")).toHaveAttribute("aria-pressed", "true");
  await mm.getByRole("button", { name: "같은 학교가 맞음" }).click();
  const sure = box(page, "같은 학교가 맞습니까?");
  await expect(sure).toContainText("시험지에는 '가상큰길중학교', 고른 학교는 '가상길중'");
  await shot(page, "br_03_같은학교확인");
  await sure.getByRole("button", { name: /^같은 학교/ }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv).toContainText("가상길중 2학년 2학기 중간 수학");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await cancel(request, "2-중간");
});

test("④ 명부에 학교를 넣은 뒤 다시 비교 → [시험지 정보로 바꾸기]가 켜지고, 화면이 새 학교로 옮겨 검수까지", async ({ page, request }) => {
  test.setTimeout(120_000);
  paper([meta("가상새길중학교", "2-중간")]);
  await open(page, "owner@test.kr", "2-중간");
  await startOf(page, "2-중간");
  const mm = box(page, "시험 정보가 다릅니다");
  await expect(mm).toBeVisible({ timeout: 60_000 });
  // 다른 창에서 원장이 학교를 넣은 것
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상새길중', '중')`);
  await mm.getByRole("button", { name: "시험지 정보 고치고 다시 비교" }).click();
  await expect(mm.getByLabel("시험지의 학교")).toHaveValue("가상새길중학교");
  await mm.getByRole("button", { name: "고친 정보로 다시 비교" }).click();
  await expect(mm.getByRole("table", { name: "시험 정보 대조" })).not.toContainText("명부에 없음", { timeout: 30_000 });
  await mm.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv).toContainText("가상새길중 2학년 2학기 중간 수학");
  await expect(page.locator("main .head").getByLabel("학교", { exact: true }).locator("option:checked")).toHaveText(/가상새길중/);
  await shot(page, "br_04_새학교로_검수");
  const id = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상새길중")!.id;
  const run = (await call(request, "anaAiCheck", { ...keyOf("2-중간"), school_id: id })).open_run;
  await call(request, "anaAiCancel", { run_id: run.id });
});

test("⑤ 쪽마다 학년이 다르게 읽힘: 어느 값인지 정하지 못함 안내 · 바꾸기 꺼짐 → 빈 칸이면 막고, 적으면 검수까지", async ({ page, request }) => {
  test.setTimeout(120_000);
  paper([meta("가상길중학교", "2-기말", 2), meta("가상길중학교", "2-기말", 3)]);
  await open(page, "owner@test.kr", "2-기말");
  await startOf(page, "2-기말", 2);
  const mm = box(page, "시험 정보가 다릅니다");
  await expect(mm).toBeVisible({ timeout: 60_000 });
  await expect(mm).toContainText("2학년 / 3학년");
  await expect(mm).not.toContainText("학년학년");
  await expect(mm.getByTestId("meta-split")).toContainText("시험지의 학년이 쪽마다 다르게 읽혀");
  await expect(mm.getByRole("button", { name: "시험지 정보로 바꾸기" })).toBeDisabled();
  await shot(page, "br_05_쪽마다다름");
  await mm.getByRole("button", { name: "시험지 정보 고치고 다시 비교" }).click();
  await expect(mm.getByLabel("시험지의 학년", { exact: true })).toHaveValue("");
  await mm.getByRole("button", { name: "고친 정보로 다시 비교" }).click();
  await expect(failShown(page).filter({ hasText: "시험지에서 읽은 칸은 비울 수 없습니다(학년)" })).toHaveCount(1);
  await mm.getByLabel("시험지의 학년", { exact: true }).fill("2학년");
  await mm.getByRole("button", { name: "고친 정보로 다시 비교" }).click();
  await expect(page.getByRole("region", { name: "AI 분석 검수" })).toContainText("가상길중 2학년 2학기 기말 수학", { timeout: 60_000 });
  await expect(mm).toHaveCount(0);
  await cancel(request, "2-기말");
});

test("⑥ 시험지 학교가 다른 센터의 학교: [시험지 정보로 바꾸기]면 센터 칸까지 옮겨 검수", async ({ page, request }) => {
  test.setTimeout(120_000);
  const other = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[1].id;
  await call(request, "naesinSubjectSave", { center_id: other, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${other}, '가상옆센터중', '중')`);
  paper([meta("가상옆센터중학교", "2-기말")]);
  await open(page, "owner@test.kr", "2-기말");
  await startOf(page, "2-기말");
  const mm = box(page, "시험 정보가 다릅니다");
  await expect(mm).toBeVisible({ timeout: 60_000 });
  await mm.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  await expect(page.getByRole("region", { name: "AI 분석 검수" })).toContainText("가상옆센터중 2학년 2학기 기말 수학", { timeout: 60_000 });
  await expect(page.locator("main .head").getByLabel("센터", { exact: true })).toHaveValue(String(other));
  await shot(page, "br_06_다른센터로_검수");
});
