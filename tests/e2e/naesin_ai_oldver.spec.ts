// 내신 › 기출 분석 › 시험지로 AI 분석: 쪽 그림 보기 · 원문 고치기 · [고친 기록]의 [이 판 불러오기]를 진짜 서버로 끝까지(기능표 75와).
//   naesin_ai_viewer.spec.ts 는 가짜 답으로 단추만 본다 — 여기서는 시험 서버에 저장된 값(anaAiGet · anaAiPageEdits)까지 본다.
//   ① 그 쪽 그림이 보임 ② 두 번 고쳐 저장 ③ 앞 판을 불러오면 칸에만 들어오고 서버 값은 그대로 ④ 저장하지 않고 다른 쪽으로 가면 물음 · 버리면 그대로
//   ⑤ 불러와 저장하면 그 판과 똑같음, 다른 쪽은 그대로, 기록은 하나 더 ⑥ 새로 열어도 그대로 ⑦ AI 원본으로 되돌린 줄도 불러올 수 있음. 자료는 모두 가상, AI · 저장소는 가짜.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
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
/** 서버에 있는 쪽들의 원문(고친 것이 있으면 고친 것) */
async function stored(rq: APIRequestContext): Promise<{ key: string; now: unknown; edited: boolean }[]> {
  const g = await call(rq, "anaAiGet", { run_id: S.run, with_text: true });
  return (g.pages as J[]).map((p) => ({ key: p.page_key, now: p.transcript_edit ?? p.transcript, edited: !!p.transcript_edit }));
}
const edits = async (rq: APIRequestContext, key: string) => (await call(rq, "anaAiPageEdits", { run_id: S.run, page_key: key })).edits as J[];

test("준비: 과목 · 가상 학교 · 선택 목록 · AI 키 · 지시문(가짜 AI 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상가중', '중')`);
  S.sc = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상가중")!.id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  // 가짜 저장소는 시험 서버가 켜진 동안 파일을 기억한다 — 앞 실행의 파일 위치와 겹치지 않게 분석 번호를 띄운다
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const meta = JSON.stringify({ school: { text: "가상가중" }, year: { text: `${calYear}학년도`, value: calYear }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
    period: { text: "1학기 중간고사", value: "중간" }, subject: { text: "수학", value: "수학" } });
  const P: [string, string][] = [["common", "가상 공통 지시문"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", `<<EX_READ>>${meta}<<END>>`], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', 'owner@test.kr')`).join(", ")}`);
});

const review = (page: Page) => page.getByRole("region", { name: "AI 분석 검수" });
async function openText(page: Page): Promise<Locator> {
  await expect(review(page)).toBeVisible({ timeout: 60_000 });
  await review(page).getByRole("button", { name: "원문 보기·고치기" }).click();
  const tx = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  await expect(tx.getByTestId("tx-q")).toHaveCount(1);
  return tx;
}

test("쪽 그림 → 두 번 고침 → 앞 판 불러오기(저장 전에는 서버 그대로) → 저장 · 다시 열기 → AI 원본 줄 불러오기", async ({ page, request }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const at = `/#/weiz/naesin/qinput?c=${S.cid}&y=${calYear}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sc}&g=2&e=${encodeURIComponent("1-중간")}`;
  await page.goto(at);
  const begun = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiGet" && r.ok());
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }, { name: "p2.png", mimeType: "image/png", buffer: PNG }]);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2);
  await dlg.getByRole("button", { name: "다음" }).click();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  S.run = (await begun).request().postDataJSON().run_id;
  let tx = await openText(page);
  const first = await stored(request), key = first[0].key, other = first[1].key;
  expect(first.map((p) => p.edited), "아직 고치지 않음").toEqual([false, false]);
  const nowOf = async (k: string) => (await stored(request)).find((p) => p.key === k)!;

  // ① 그 쪽 그림이 정말로 그려짐
  const img = tx.getByRole("img", { name: "1쪽 그림" });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth), { message: "쪽 그림" }).toBeGreaterThan(0);

  // ② 두 번 고쳐 저장
  const box = () => tx.getByLabel("1번 문항 1번째 글"), save = () => tx.getByRole("button", { name: "이 쪽 원문 저장" });
  const write = async (s: string) => { await box().fill(s); await save().click(); await expect.poll(async () => JSON.stringify((await nowOf(key)).now)).toContain(s); await expect(save()).toBeDisabled(); await expect(box()).toBeEnabled(); };
  const origin = await box().inputValue();
  await write("가상 첫째 고침");
  const one = (await nowOf(key)).now;
  await write("가상 둘째 고침");
  const two = (await nowOf(key)).now;
  expect((await edits(request, key)).length).toBe(2);

  // ③ 앞 판 불러오기: 칸에만 들어오고 서버 값은 그대로
  const rows = tx.getByRole("table", { name: "원문 고친 기록" }).locator("tbody tr");
  const load = async (i: number, n: number) => {
    await tx.getByRole("button", { name: "고친 기록" }).click();
    await expect(rows).toHaveCount(n);
    if (n === 2) await shot(page, "oldver_1_list");
    await rows.nth(i).getByRole("button", { name: "이 판 불러오기" }).click();
    await expect(rows).toHaveCount(0);
  };
  await load(1, 2); // 최근 판부터 — 둘째 줄이 첫째 고침
  await expect(box()).toHaveValue("가상 첫째 고침");
  await expect(save()).toBeEnabled();
  await expect(page.locator("#toasts")).toContainText("[이 쪽 원문 저장]을 눌러야 반영됩니다");
  await shot(page, "oldver_2_loaded");
  expect((await nowOf(key)).now, "저장하기 전에는 서버가 그대로").toEqual(two);

  // ④ 저장하지 않고 다른 쪽으로: 물음 → 돌아가기는 그대로, 버리고 가면 서버 값으로
  const pick = tx.getByLabel("원문 쪽"), q = page.getByRole("dialog", { name: "저장하지 않은 고침" });
  await pick.selectOption("1");
  await q.getByRole("button", { name: "돌아가기" }).click();
  await expect(box()).toHaveValue("가상 첫째 고침");
  await expect(pick).toHaveValue("0");
  await pick.selectOption("1");
  await q.getByRole("button", { name: "버리고 가기" }).click();
  await expect(tx.getByRole("img", { name: "2쪽 그림" })).toBeVisible();
  await pick.selectOption("0");
  await expect(box()).toHaveValue("가상 둘째 고침");
  expect((await edits(request, key)).length, "버린 것은 기록에 남지 않음").toBe(2);

  // ⑤ 다시 불러와 저장: 그 판과 똑같고, 다른 쪽은 그대로, 기록은 하나 더
  await load(1, 2);
  await save().click();
  await expect(page.locator("#toasts")).toContainText("원문을 저장했습니다.");
  await expect.poll(async () => (await nowOf(key)).now).toEqual(one);
  expect(await nowOf(other), "다른 쪽은 그대로").toEqual(first[1]);
  expect((await edits(request, key)).length).toBe(3);

  // ⑥ 화면을 새로 열어도 그대로
  await tx.getByRole("button", { name: "닫기" }).first().click();
  await expect(tx).toHaveCount(0);
  await page.reload();
  tx = await openText(page);
  await expect(box()).toHaveValue("가상 첫째 고침");

  // ⑦ AI 원본으로 되돌린 뒤 둘째 고침을 불러와 저장 → 다시 'AI 원본으로 되돌림' 줄을 불러오면 AI 가 읽은 글
  await tx.getByRole("button", { name: "AI 원본으로" }).click();
  await page.getByRole("dialog", { name: "AI 원본으로" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(box()).toHaveValue(origin);
  expect((await nowOf(key)).now).toEqual(first[0].now);
  await load(2, 4); // 되돌림 · 첫째(다시) · 둘째 · 첫째
  await expect(box()).toHaveValue("가상 둘째 고침");
  await save().click();
  await expect.poll(async () => (await nowOf(key)).now).toEqual(two);
  await expect(box()).toBeEnabled();
  await tx.getByRole("button", { name: "고친 기록" }).click();
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(1)).toContainText("AI 원본으로 되돌림");
  await rows.nth(1).getByRole("button", { name: "이 판 불러오기" }).click();
  await expect(box()).toHaveValue(origin);
  await save().click();
  await expect.poll(async () => (await nowOf(key)).now, { message: "AI 가 읽은 글과 똑같음" }).toEqual(first[0].now);
});
