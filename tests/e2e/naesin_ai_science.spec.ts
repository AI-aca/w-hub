// 항목 150 걷기(과학, 1707x897): 작업공간 A 에서 고르기 → 맞습니까 → 이미 있음 경고 → 스캔 PDF 올리기 → 시험지 정보가 다름(과목 · 학년 · 학기 · 시험) → 시험지 정보로 바꾸기
//   → 바꾼 시험도 이미 있음 경고 → 검수 → 확정 → 총평 → 문항 리포트 → [홈페이지로 보내기]까지 한 번에.
//   앞의 걷기(naesin_ai · walk150 · walk_b)가 보지 않은 것: 과학 과목, 학교 밖 네 칸의 다름, 바꾼 뒤의 두 번째 '이미 있음' 경고,
//   그리고 보내기를 응답 흉내가 아니라 진짜 서버 함수 → 가짜 홈페이지(tests/local/serve.ts 의 /homepage — 서명 · 멱등 키 검사)로 끝까지.
//   가짜 AI(tests/local/fake_ai.ts) · 가짜 저장소. 자료는 모두 가상. 사진은 SHOTS_DIR 이 있을 때만.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const HOMEPAGE = SIGN.replace(/\/sign$/, "/homepage");
// 중간에 실패해도 끔 — 켜진 채면 '설정 없음' 안내를 보는 homepage_push.spec 이 틀어진다
test.afterAll(async () => {
  await fetch(HOMEPAGE, { method: "DELETE" });
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
});
const shots = process.env.SHOTS_DIR;
/** 사진에서 작업공간 · 센터 이름을 가림(저장소가 공개라 이름을 남기지 않게) */
const hide: [string, string][] = [];
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))); // 창이 다 뜬 뒤에
  await page.evaluate((names) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const [a, b] of names) if (x.nodeValue?.includes(a)) x.nodeValue = x.nodeValue.split(a).join(b); }, hide);
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 가상 PDF 두 쪽(A4) — 스캔본처럼 글자 층 없이 도형만 */
function pdf2(): Buffer {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"];
  for (let i = 0; i < 2; i++) {
    const body = `0 g 60 ${700 - i * 100} 400 10 re f`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objs.length + 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
const UNIT = "[중2] 물질의 특성 (22개정)";
const SUMMARY = "가상 총평: 개념과 계산이 고르게 출제되었습니다.";
// 고른 것 = 1학년 1학기 중간 수학, 시험지 = 2학년 2학기 기말 과학
const PICKED = () => ({ school_id: S.sc, school_year: year, subject: "수학", grade: 1, semester: 1, period: "중간" });
const SHEET = () => ({ school_id: S.sc, school_year: year, subject: "과학", grade: 2, semester: 2, period: "기말" });
const META = JSON.stringify({ school: { text: "가상과학중학교" }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 },
  semester: { text: "2학기", value: 2 }, period: { text: "2학기 기말고사", value: "기말" }, subject: { text: "과학", value: "과학" } });
const PAGES = JSON.stringify({
  "#1": { questions: [{ number: "1", points: "4", blocks: [{ type: "text", text: "가상 과학 1번: 밀도가 가장 큰 물질은?" }] }, { number: "2", points: "4", blocks: [{ type: "text", text: "가상 과학 2번: 끓는점에 대한 설명은?" }] }] },
  "#2": { questions: [{ number: "서답형 1", points: "6", blocks: [{ type: "text", text: "가상 과학 서답형 1: 거르는 까닭을 쓰시오." }] }] },
});
const ANALYZE = JSON.stringify({
  q1: { id: "f1p1#1", content: "가상 밀도 견주기", unit: UNIT, difficulty: "하", note: "가상 안쪽 메모(보내지 않음)" },
  q2: { id: "f1p1#2", content: "가상 끓는점", unit: UNIT, difficulty: "중" },
  q3: { id: "f1p2#1", content: "가상 거르기", unit: UNIT, difficulty: "상", uncertain: false },
});

test("준비: 영역 · 과목(수학 · 과학) · 가상 학교 · 과학 선택 목록 · 고른 시험과 시험지 시험이 모두 저장돼 있음 · AI 키 · 지시문 · 가짜 홈페이지", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const me = await call(request, "me");
  S.cid = (me.centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  hide.push(...(me.workspaces as J[]).map((w, i): [string, string] => [String(w.name), `작업공간 ${"AB"[i] ?? i + 1}`]), ...(me.centers as J[]).map((c, i): [string, string] => [String(c.name), `센터 ${i + 1}`]));
  hide.sort((a, b) => b[0].length - a[0].length);
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "과학", layout: "basic", sort: 20 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상과학중', '중')`);
  S.sc = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상과학중")!.id;
  for (const [kind, names] of [["form", ["객관식", "서답형"]], ["difficulty", ["상", "중", "하"]], ["unit", [UNIT]]] as [string, string[]][]) await call(request, "anaCodesSave", { kind, subject: "과학", level: "중", names });
  const q = { no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "가상 옛 문항", note: "" };
  await call(request, "anaSave", { ...PICKED(), comment: "", questions: [q] });
  await call(request, "anaSave", { ...SHEET(), comment: "가상 옛 총평", questions: [q, { ...q, no: "2" }] });
  // 가짜 저장소는 시험 서버가 켜진 동안 파일을 기억한다 — 분석 번호를 띄워 앞 실행과 겹치지 않게
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const P = [["common", "가상 공통 지시문"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", `<<EX_READ>>${META}<<END>> <<EX_PAGES>>${PAGES}<<END>>`],
    ["analyze_basic", `<<EX_ANALYZE>>${ANALYZE}<<END>>`], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', 'owner@test.kr')`).join(", ")}`);
  expect(await (await request.post(`${HOMEPAGE}?center=${S.cid}`)).json()).toEqual({ on: true });
});

test("걷기(과학): 고르기 → 맞습니까 → 이미 있음 → PDF 올리기 → 시험지 정보가 다름 → 바꾼 시험도 이미 있음 → 검수 → 확정 → 총평 → 리포트 → 홈페이지가 받은 글 · 다시 보내기 · 고친 뒤 보내기", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sc}&g=1&e=${encodeURIComponent("1-중간")}`);
  await page.getByRole("button", { name: "시험지로 AI 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByLabel("학교", { exact: true })).toHaveValue(String(S.sc));
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "가상과학스캔.pdf", mimeType: "application/pdf", buffer: pdf2() });
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2, { timeout: 30_000 });
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toHaveText(`${year}학년도 가상과학중 1학년 1학기 중간 수학, 시험지 2쪽 (PDF 1개 포함) — 맞습니까?`);
  await shot(page, "sci_01_맞습니까");
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  const dup = page.locator("dialog[open]").last();
  await expect(dup.getByRole("heading", { name: "이미 등록된 시험입니다" })).toBeVisible();
  await expect(dup).toContainText("문항 1개");
  await shot(page, "sci_02_이미있음");
  await dup.getByRole("button", { name: "그래도 새로 분석" }).click();
  // 시험지에 적힌 것과 네 칸이 다름. 학교는 '중학교' 를 줄여 같음, 학년도도 같음
  const mm = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(mm).toBeVisible({ timeout: 90_000 });
  const rows = mm.getByRole("table", { name: "시험 정보 대조" }).locator("tbody tr");
  for (const [i, state] of ["같음", "같음", "다름", "다름", "다름", "다름"].entries()) await expect(rows.nth(i).locator("td").last(), `${i + 1}번째 칸`).toHaveText(state);
  await shot(page, "sci_03_시험지정보다름");
  // 바꾼 시험(2학년 2학기 기말 과학)도 이미 있음 → [취소]면 아무것도 바뀌지 않고, 다시 눌러 이어 감
  const toSheet = mm.getByRole("button", { name: "시험지 정보로 바꾸기" });
  const dup2 = page.locator("dialog[open]").filter({ has: page.getByRole("heading", { name: "이미 등록된 시험입니다" }) });
  await toSheet.click();
  await expect(dup2).toContainText(`${year}학년도 가상과학중 2학년 2학기 기말 과학 시험에는 이미 분석 자료가 있습니다(문항 2개).`);
  await shot(page, "sci_04_바꾼시험도이미있음");
  await dup2.getByRole("button", { name: "취소" }).click();
  await expect(dup2).toHaveCount(0);
  await expect(toSheet).toBeEnabled();
  await toSheet.click();
  await dup2.getByRole("button", { name: "그래도 새로 분석" }).click();
  // 검수: 조건 줄도 시험지 시험으로 · AI 가 고른 단원과 난이도
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 90_000 });
  await expect(rv).toContainText("가상과학중 2학년 2학기 기말 과학");
  await expect(page.locator("main .head").getByLabel("과목", { exact: true })).toHaveValue("과학");
  const draft = rv.getByRole("table", { name: "AI 분석 초안" });
  await expect(draft.locator("tbody tr")).toHaveCount(3);
  for (const [i, d] of ["하", "중", "상"].entries()) {
    await expect(draft.getByLabel(`${i + 1}번째 줄 단원`)).toHaveValue(UNIT);
    await expect(draft.getByLabel(`${i + 1}번째 줄 난이도`)).toHaveValue(d);
  }
  await expect(rv).not.toContainText("어느 것인지 이어지지 않음");
  await shot(page, "sci_05_검수");
  // 확정 전에는 저장된 시험이 그대로
  expect((await call(page.request, "anaSheet", SHEET())).questions).toHaveLength(2);
  const box = rv.getByTestId("ai-todo");
  await expect(async () => {
    if (await box.count()) for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await rv.getByRole("button", { name: "확정 저장" }).click();
  const table = page.getByRole("table", { name: "문항 입력 표" });
  await expect(table.getByLabel("1번째 줄 문항 내용")).toHaveValue("가상 밀도 견주기", { timeout: 30_000 });
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue(SUMMARY, { timeout: 60_000 });
  await shot(page, "sci_06_확정뒤");
  // 처음에 잘못 고른 시험은 건드리지 않음
  expect(((await call(page.request, "anaSheet", PICKED())).questions as J[]).map((q) => q.content)).toEqual(["가상 옛 문항"]);
  // 홈페이지로 보내기: 진짜 서버 함수가 조립 · 서명해 가짜 홈페이지로
  const got = async () => await (await page.request.get(HOMEPAGE)).json() as J[];
  const send = async (said: string) => {
    await page.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" }).click();
    const hp = page.locator("dialog[open]");
    await expect(hp).toContainText("3문항");
    await hp.getByRole("button", { name: "보내기", exact: true }).click();
    await expect(hp).toContainText(said);
    return hp;
  };
  const openReport = async () => {
    await page.locator("aside").getByRole("link", { name: "문항 리포트", exact: true }).click();
    await expect(page.locator("main h1")).toHaveText("문항 리포트");
  };
  await openReport();
  expect(await got()).toHaveLength(0); // 누르기 전에는 아무것도 나가지 않음
  const hp = await send("홈페이지 검토 대기로 보냈습니다.");
  await expect(hp.getByRole("link", { name: "홈페이지에서 검토하기" })).toBeVisible();
  await shot(page, "sci_07_홈페이지로보냄");
  await hp.getByRole("button", { name: "닫기", exact: true }).last().click();
  const first = (await got())[0];
  expect(first).toMatchObject({ kind: "exam_analysis", school_name: "가상과학중", grade: "중2", year, semester: "2학기", exam_name: "기말고사", subject: "과학" });
  expect(first.analysis).toMatchObject({ total_questions: 3, overview: SUMMARY });
  expect(first.analysis.unit_weights.map((u: J) => u.weight)).toEqual([100]);
  expect(first.analysis.form_dist.map((f: J) => [f.form, f.count])).toEqual([["객관식", 2], ["서답형", 1]]);
  expect(Object.fromEntries(first.analysis.difficulty_dist.map((d: J) => [d.level, d.count]))).toEqual({ 상: 1, 중: 1, 하: 1 });
  for (const w of ["안쪽 메모", "owner@test.kr", "밀도가 가장 큰"]) expect(JSON.stringify(first), w).not.toContain(w); // 비고 · 계정 · 시험지 원문은 보내지 않음
  // 같은 내용 다시 → 이미 보냄(같은 열쇠)
  await (await send("이미 같은 내용으로 보낸 분석입니다.")).getByRole("button", { name: "닫기", exact: true }).last().click();
  // 문항을 고친 뒤 → 새 글
  await page.locator("aside").getByRole("link", { name: "문항 입력", exact: true }).click();
  const saved = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaCell");
  await table.getByLabel("1번째 줄 난이도").selectOption("중");
  expect((await (await saved).json()).ok).not.toBe(false);
  await openReport();
  await (await send("홈페이지 검토 대기로 보냈습니다.")).getByRole("button", { name: "닫기", exact: true }).last().click();
  const all = await got();
  expect(all).toHaveLength(3);
  expect(all[1].idempotency_key).toBe(first.idempotency_key);
  expect(all[2].idempotency_key).not.toBe(first.idempotency_key);
  expect(Object.fromEntries(all[2].analysis.difficulty_dist.map((d: J) => [d.level, d.count]))).toEqual({ 상: 1, 중: 2 });
});
