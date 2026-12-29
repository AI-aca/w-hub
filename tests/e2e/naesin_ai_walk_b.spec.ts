// 항목 150 걷기 B(1707, 총괄 지시 12-22): 작업공간 B(영어)에서 [시험지 사진·PDF 올려 분석]을 원장님 말씀 차례로 끝까지 — A 의 naesin_ai_walk150 과 같은 방법.
//   영어에만 있는 것: 칸(번호 · 형태 · 출처 · 유형 · 난이도 · 문항 내용 · 비고 — 단원 없음), 공통 지문(지문 하나에 문항 둘), 듣기 문항(출처 '듣기').
//   볼 곳: 검수 표 · 확정 뒤 문항 입력 표 · 총평 · 한글 내려받기(.hwpx 에 공통 지문 · 듣기 문항 글) · 문항 리포트([홈페이지로 보내기]는 작업공간 A 만).
//   가짜 AI(tests/local/fake_ai.ts 표지 — <<EX_PAGES>> 로 쪽마다 원문, <<EX_ANALYZE>>{…} 로 문항 칸) · 가짜 저장소. 자료는 모두 가상. 사진은 SHOTS_DIR 이 있을 때만.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "yonsei";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 가상 PDF 세 쪽(A4) — 스캔본처럼 글자 층 없이 도형만 */
function pdf3(): Buffer {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>"];
  for (let i = 0; i < 3; i++) {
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
const meta = (school: string) => JSON.stringify({ school: { text: school }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 },
  semester: { text: "1학기", value: 1 }, period: { text: "1학기 기말고사", value: "기말" }, subject: { text: "영어", value: "영어" } });
const setPrompt = (key: string, content: string) =>
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('${WS}', 'exam_analysis', '${key}', (select coalesce(max(version), 0) + 1 from ai.prompts where workspace_id = '${WS}' and area = 'exam_analysis' and key = '${key}'), '${content.replace(/'/g, "''")}', 'owner@test.kr')`);
// ② 원문(쪽마다): 1쪽 = 공통 지문(1~2번) + 1번, 2쪽 = 2번, 3쪽 = 3번 듣기
const PASSAGE = "Tom planted a small tree in the school garden. Every morning he watered it before class.";
const PAGES = {
  "#1": { questions: [{ number: "1", points: "3", blocks: [{ type: "text", text: "가상 1번: 글의 주제로 알맞은 것은?" }, { type: "choices", labels: ["①", "②", "③"], items: ["friendship", "a tree", "a garden test"] }] }],
    shared: [{ applies_to: "[1~2] 다음 글을 읽고 물음에 답하시오.", blocks: [{ type: "text", text: PASSAGE }] }] },
  "#2": { questions: [{ number: "2", points: "4", blocks: [{ type: "text", text: "가상 2번: 빈칸에 들어갈 말로 알맞은 것은?" }] }] },
  "#3": { questions: [{ number: "3", points: "3", blocks: [{ type: "text", text: "가상 3번 듣기: 대화를 듣고 남자가 할 일을 고르시오." }] }] },
};
// ③ 문항 칸(영어 칸 이름 source · qtype · variant 그대로 — lib/exam_ai.ts analyzeOf). id 는 ② 문항 열쇠(쪽#차례)
const ANALYZE = {
  q1: { id: "f1p1#1", number: "1", question_format: "객관식", source: "교과서 3과", qtype: "주제", difficulty: "중", content: "가상 지문 주제 찾기", category: "", note: "가상 AI 비고: 1~2번 공통 지문", uncertain: false },
  q2: { id: "f1p2#1", number: "2", question_format: "객관식", source: "교과서 3과", qtype: "빈칸", difficulty: "상", content: "가상 빈칸 추론", category: "", note: "", uncertain: false },
  q3: { id: "f1p3#1", number: "3", question_format: "객관식", source: "듣기", qtype: "대화 이해", difficulty: "하", content: "가상 듣기 대화 이해", category: "", note: "가상 AI 비고: 듣기 대본 없음", uncertain: false },
};

test("준비: 작업공간 B 영역 · 과목(영어 · 수학) · 가상 학교 둘 · 영어 선택 목록 · 저장된 시험(중복용) · AI 키 · 지시문(가짜 AI 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS)[0].id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "영어", layout: "english", sort: 10 });
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 20 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${S.cid}, '가상영걷중', '중'), ('${WS}', ${S.cid}, '가상영옆중', '중')`);
  const boot = await call(request, "naesinPick", { area: "analysis" });
  S.sc = (boot.schools as J[]).find((s) => s.name === "가상영걷중")!.id;
  S.sc2 = (boot.schools as J[]).find((s) => s.name === "가상영옆중")!.id;
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["source", ["교과서 3과", "외부 지문", "듣기"]], ["qtype", ["주제", "빈칸", "어법", "대화 이해"]],
    ["difficulty", ["상", "중", "하"]], ["variant", ["원문", "변형"]]] as [string, string[]][]) await call(request, "anaCodesSave", { kind, subject: "영어", level: "중", names });
  const q = { no: "1", form: "객관식", source: "교과서 3과", qtype: "주제", unit: "", difficulty: "중", variant: "", content: "가상 기존 영어 문항", note: "" };
  await call(request, "anaSave", { school_id: S.sc, school_year: year, subject: "영어", grade: 2, semester: 1, period: "기말", comment: "", questions: [q] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  // ① 둘째 쪽 90°(선생님 확인에서 멈춤) · ② 시험 정보(학교는 옆 학교 — 미스매칭) + 쪽마다 원문 · ③ 처음에는 표지 없음(가짜 AI 400 → 실패) · ④ 총평
  for (const [k, c] of [["common", "가상 공통 지시문"], ["orient", `<<EX_ORIENT>>{"#2":90}<<END>>`], ["read", `<<EX_READ>>${meta("가상영옆중")}<<END>> <<EX_PAGES>>${JSON.stringify(PAGES)}<<END>>`],
    ["analyze_english", "가상 영어 분석 지시문(표지 없음)"], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]]) setPrompt(k, c);
});

test("걷기 B(영어): 메뉴 → 문항 입력 → 시작 창 · 수학은 대상 아님 · 30MB · 스캔 PDF 세 쪽 → 맞습니까 → 중복 → 갔다 와도 이어 보임 → 미스매칭 → ③ 실패 · 다시 하기 → 검수 → 확정 → 표 · 총평 → 한글 → 리포트", async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/naesin`);
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "내신", exact: true }).click();
  await page.locator("aside").getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("문항 입력");
  expect(page.url()).toContain(`#/${WS}/`);
  // 말씀 1: 학교 · 학년 · 학기 · 중간/기말 고른 뒤 올리기
  const head = page.locator("main .head");
  if (await head.getByLabel("센터", { exact: true }).count()) await head.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
  await head.getByLabel("학교", { exact: true }).selectOption(String(S.sc));
  await head.getByLabel("학년", { exact: true }).selectOption("2");
  await head.getByRole("button", { name: "1학기 기말", exact: true }).click();
  await head.getByLabel("과목", { exact: true }).selectOption("영어");
  await expect(page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "wb_01_조건줄_영어");
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  for (const l of ["학교", "학년도", "학년", "학기", "시험", "과목"]) await expect(dlg.getByLabel(l, { exact: true })).toBeVisible();
  // 말씀 2 · 6: 과목 고르기 — 작업공간 B 는 영어만 대상
  await dlg.getByLabel("과목", { exact: true }).selectOption("수학");
  await expect(dlg).toContainText("AI 분석 대상 과목은 영어");
  await shot(page, "wb_02_수학은대상아님");
  await dlg.getByLabel("과목", { exact: true }).selectOption("영어");
  await expect(dlg).not.toContainText("AI 분석 대상 과목은");
  // 말씀 12: 30MB 넘는 파일
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "큰파일.png", mimeType: "image/png", buffer: Buffer.alloc(31 * 1024 * 1024, 1) });
  await expect(dlg.getByRole("alert")).toContainText("파일 한 개는 30MB 까지입니다");
  await expect(dlg.getByRole("list", { name: "올릴 쪽" })).toHaveCount(0);
  // 말씀 10: 스캔 PDF(글자 층 없음) → 쪽 그림 세 쪽
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "가상영어스캔.pdf", mimeType: "application/pdf", buffer: pdf3() });
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(3, { timeout: 30_000 });
  await shot(page, "wb_03_PDF세쪽");
  // 말씀 3: 맞습니까
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toHaveText(`${year}학년도 가상영걷중 2학년 1학기 기말 영어, 시험지 3쪽 (PDF 1개 포함) — 맞습니까?`);
  await shot(page, "wb_04_맞습니까");
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  // 말씀 4: 중복 경고
  const dup = page.locator("dialog[open]").last();
  await expect(dup.getByRole("heading", { name: "이미 등록된 시험입니다" })).toBeVisible();
  await expect(dup).toContainText("문항 1개");
  await shot(page, "wb_05_중복경고");
  await dup.getByRole("button", { name: "그래도 새로 분석" }).click();
  // 말씀 13: 쪽 방향 확인에서 멈춘 채로 다른 화면 → 돌아옴 · 새로 고침 → 이어 보임
  const rot = page.getByRole("region", { name: "쪽 방향 확인" });
  await expect(rot).toBeVisible({ timeout: 60_000 });
  await expect(rot.getByLabel("2쪽 돌릴 각도")).toHaveValue("90");
  await page.locator("aside").getByRole("link", { name: "출제 통계", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("출제 통계");
  await page.locator("aside").getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(rot).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByRole("region", { name: "쪽 방향 확인" })).toBeVisible({ timeout: 30_000 });
  await shot(page, "wb_06_갔다와도이어보임");
  await page.getByRole("region", { name: "쪽 방향 확인" }).getByRole("button", { name: "이 방향으로 읽기" }).click();
  // 말씀 5: 시험지 정보가 다르면 경고 · 시험지 정보가 우선
  const mm = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(mm).toBeVisible({ timeout: 60_000 });
  await expect(mm.getByRole("table", { name: "시험 정보 대조" })).toContainText("가상영옆중");
  await shot(page, "wb_07_미스매칭");
  await mm.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  // 말씀 14: ③ 실패 → [다시 하기]
  const prog = page.getByRole("region", { name: "AI 분석 진행" });
  await expect(prog.getByRole("alert")).toBeVisible({ timeout: 90_000 });
  await shot(page, "wb_08_분석실패");
  setPrompt("analyze_english", `<<EX_ANALYZE>>${JSON.stringify(ANALYZE)}<<END>>`);
  await prog.getByRole("button", { name: /다시/ }).first().click();
  const ok = page.locator("dialog[open]").filter({ hasText: "다시" });
  if (await ok.count()) await ok.getByRole("button", { name: "다시 하기" }).click();
  // 말씀 7 · 8: 검수 표 — 영어 칸(출처 · 유형 · 난이도, 단원 없음)에 AI 값
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 90_000 });
  const dt = rv.getByRole("table", { name: "AI 분석 초안" });
  await expect(dt.locator("tbody tr")).toHaveCount(3);
  S.rvHead = (await dt.locator("thead th").allTextContents()).map((s) => s.trim());
  expect(S.rvHead).toEqual(expect.arrayContaining(["번호", "형태", "출처", "유형", "난이도", "문항 내용", "비고"]));
  expect(S.rvHead).not.toContain("단원");
  // 범주(수학·과학 지시문 값)는 영어 검수 표에 두지 않음(12-22)
  expect(S.rvHead).not.toContain("범주");
  await expect(dt.getByLabel("1번째 줄 범주")).toHaveCount(0);
  for (const [i, q] of Object.values(ANALYZE).entries()) {
    await expect(dt.getByLabel(`${i + 1}번째 줄 출처`)).toHaveValue(q.source);
    await expect(dt.getByLabel(`${i + 1}번째 줄 유형`)).toHaveValue(q.qtype);
    await expect(dt.getByLabel(`${i + 1}번째 줄 난이도`)).toHaveValue(q.difficulty);
  }
  await expect(rv).not.toContainText("어느 것인지 이어지지 않음"); // ③ id 가 ② 문항 열쇠와 이어짐
  await shot(page, "wb_09_검수_영어칸");
  // 확정
  const box = rv.getByTestId("ai-todo");
  await expect(async () => {
    if (await box.count()) for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await rv.getByRole("button", { name: "확정 저장" }).click();
  // 말씀 8: 문항 입력 표(시험지 정보로 바꾼 옆 학교) · 총평 · 총평 작성자
  const table = page.getByRole("table", { name: "문항 입력 표" });
  await expect(table.getByLabel("1번째 줄 문항 내용")).toHaveValue("가상 지문 주제 찾기", { timeout: 30_000 });
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.", { timeout: 60_000 });
  S.qHead = (await table.locator("thead th").allTextContents()).map((s) => s.trim());
  for (const [i, q] of Object.values(ANALYZE).entries()) {
    await expect(table.getByLabel(`${i + 1}번째 줄 번호`)).toHaveValue(q.number);
    await expect(table.getByLabel(`${i + 1}번째 줄 형태`)).toHaveValue(q.question_format);
    await expect(table.getByLabel(`${i + 1}번째 줄 출처`)).toHaveValue(q.source);
    await expect(table.getByLabel(`${i + 1}번째 줄 유형`)).toHaveValue(q.qtype);
    await expect(table.getByLabel(`${i + 1}번째 줄 난이도`)).toHaveValue(q.difficulty);
    await expect(table.getByLabel(`${i + 1}번째 줄 비고`)).toHaveValue(q.note);
  }
  await expect(page.getByLabel("총평 작성자", { exact: true })).not.toHaveValue("");
  const sheet = await call(page.request, "anaSheet", { school_id: S.sc2, school_year: year, subject: "영어", grade: 2, semester: 1, period: "기말" });
  S.saved = (sheet.questions as J[]).map((q) => ({ no: q.no, form: q.form, source: q.source, qtype: q.qtype, difficulty: q.difficulty, variant: q.variant, unit: q.unit, note: q.note, category: q.category ?? "(칸 없음)" }));
  S.author = sheet.paper?.author;
  console.log("B_TABLE", JSON.stringify({ rvHead: S.rvHead, qHead: S.qHead, saved: S.saved, author: S.author }));
  await shot(page, "wb_10_확정뒤_표와총평");
  // 한글 내려받기: 공통 지문 · 1~3번 원문(듣기 포함)
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "한글 내려받기" }).click();
  const hx = page.getByRole("dialog", { name: "한글 파일 확인" });
  const first = await Promise.race([dl.then(() => "dl"), hx.waitFor().then(() => "ask")]);
  if (first === "ask") { S.hxNotes = await hx.getByTestId("hwpx-notes").textContent().catch(() => ""); await shot(page, "wb_11_한글알림"); await hx.getByRole("button", { name: "그래도 내려받기" }).click(); }
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/가상영옆중 2학년 1학기 기말 영어\.hwpx$/);
  const path = info.outputPath("english.hwpx");
  await d.saveAs(path);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  S.hwpx = Object.fromEntries([PASSAGE, "가상 1번: 글의 주제로 알맞은 것은?", "가상 2번: 빈칸에 들어갈 말로 알맞은 것은?", "가상 3번 듣기: 대화를 듣고 남자가 할 일을 고르시오.", "a garden test"]
    .map((t) => [t, bytes.includes(Buffer.from(t))]));
  console.log("B_HWPX", JSON.stringify({ notes: S.hxNotes ?? "", has: S.hwpx }));
  for (const [t, has] of Object.entries(S.hwpx)) expect(has, t).toBe(true);
  // 공통 지문은 한 번만(1번 앞)
  expect(bytes.toString("utf8").split(PASSAGE).length - 1).toBe(1);
  // 말씀 9: 문항 리포트 — 작업공간 B 에는 [홈페이지로 보내기]가 없음(지금 규칙: 작업공간 A · 관리 · 수학·과학)
  await page.locator("aside").getByRole("link", { name: "문항 리포트", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("문항 리포트");
  await expect(page.locator("main")).toContainText("출처", { timeout: 30_000 });
  await expect(page.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" })).toHaveCount(0);
  await shot(page, "wb_12_리포트_홈페이지없음");
  // 서버도 막음(작업공간 B 403)
  const push = await (await page.request.post(API, { headers: { origin: WEB }, data: { action: "anaPushHomepage", token: S.owner, ws: WS, school_id: S.sc2, school_year: year, subject: "영어", grade: 2, semester: 1, period: "기말" } })).json();
  console.log("B_PUSH", JSON.stringify(push));
  expect(push.ok).toBe(false);
});

// 고등 영어: 난이도 대신 '변형 유무' 칸 · 시험지를 JPG 여러 장으로(휴대폰 사진처럼) — 앞 보고 '확인 못 한 것' 두 가지
const META_H = JSON.stringify({ school: { text: "가상영고" }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 },
  semester: { text: "1학기", value: 1 }, period: { text: "1학기 기말고사", value: "기말" }, subject: { text: "영어", value: "영어" } });
const PAGES_H = {
  "#1": { questions: [{ number: "1", points: "3", blocks: [{ type: "text", text: "가상 고등 1번: 다음 글의 요지로 알맞은 것은?" }] }],
    shared: [{ applies_to: "[1] 다음 글을 읽고 물음에 답하시오.", blocks: [{ type: "text", text: "The river near the village was cleaned by students last spring." }] }] },
  "#2": { questions: [{ number: "2", points: "4", blocks: [{ type: "text", text: "가상 고등 2번: 어법상 틀린 것은?" }] }] },
};
const ANALYZE_H = {
  q1: { id: "f1p1#1", number: "1", question_format: "객관식", source: "교과서 3과", qtype: "주제", variant: "무", difficulty: "", content: "가상 고등 요지 찾기", category: "", note: "", uncertain: false },
  q2: { id: "f2p1#1", number: "2", question_format: "객관식", source: "외부 지문", qtype: "어법", variant: "유(변형)", difficulty: "", content: "가상 고등 어법", category: "", note: "가상 AI 비고: 변형 지문", uncertain: false },
};

test("고등 영어(변형 유무) · JPG 두 장: 시작 창 → 맞습니까 → 검수(변형 유무 칸, 난이도 · 범주 없음) → 확정 → 표 · 리포트 · 한글", async ({ page }, info) => {
  test.setTimeout(240_000);
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${S.cid}, '가상영고', '고')`);
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["source", ["교과서 3과", "외부 지문"]], ["qtype", ["주제", "어법"]], ["variant", ["유", "무", "유(변형)"]], ["difficulty", ["상", "중", "하"]]] as [string, string[]][])
    await call(page.request, "anaCodesSave", { kind, subject: "영어", level: "고", names });
  S.hs = ((await call(page.request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상영고")!.id;
  setPrompt("orient", "<<EX_ORIENT>>{}<<END>>");
  setPrompt("read", `<<EX_READ>>${META_H}<<END>> <<EX_PAGES>>${JSON.stringify(PAGES_H)}<<END>>`);
  setPrompt("analyze_english", `<<EX_ANALYZE>>${JSON.stringify(ANALYZE_H)}<<END>>`);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("영어")}&l=${encodeURIComponent("고")}&sc=${S.hs}&g=2&e=${encodeURIComponent("1-기말")}`);
  // 빈 시험의 문항 입력 표: 고등 영어 칸(변형 유무, 난이도 없음)
  const table = page.getByRole("table", { name: "문항 입력 표" });
  await expect(table.locator("thead th")).toHaveText(["순서", "번호", "형태", "출처", "유형", "변형 유무", "문항 내용", "비고", "올리기", "내리기", "삭제"], { timeout: 30_000 });
  // 휴대폰 사진 같은 JPG 두 장(브라우저 canvas 로 만든 가상 그림)
  const jpg = async (n: number) => Buffer.from((await page.evaluate((n) => { const c = document.createElement("canvas"); c.width = 300; c.height = 420; const x = c.getContext("2d")!;
    x.fillStyle = "#fff"; x.fillRect(0, 0, 300, 420); x.fillStyle = "#000"; for (let i = 0; i < n + 3; i++) x.fillRect(20, 30 + i * 40, 260, 6); return c.toDataURL("image/jpeg", 0.9); }, n)).split(",")[1], "base64");
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByLabel("학교", { exact: true })).toHaveValue(String(S.hs));
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "사진1.jpg", mimeType: "image/jpeg", buffer: await jpg(1) }, { name: "사진2.jpg", mimeType: "image/jpeg", buffer: await jpg(2) }]);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2);
  await shot(page, "wb_20_고등_JPG두장");
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toHaveText(`${year}학년도 가상영고 2학년 1학기 기말 영어, 시험지 2쪽 — 맞습니까?`);
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  // 미스매칭 없음(시험지 정보 = 고른 값) → ③ → 검수
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 90_000 });
  const dt = rv.getByRole("table", { name: "AI 분석 초안" });
  // 가짜 AI 는 문항을 늘 셋 냄(셋째는 원문에 없는 문항) → 선생님이 검수에서 셋째 줄을 지움
  await expect(dt.locator("tbody tr")).toHaveCount(3);
  await dt.getByRole("button", { name: "3번째 줄 삭제" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "삭제", exact: true }).click();
  await expect(dt.locator("tbody tr")).toHaveCount(2);
  const head = (await dt.locator("thead th").allTextContents()).map((x) => x.trim());
  expect(head).toEqual(expect.arrayContaining(["번호", "형태", "출처", "유형", "변형 유무", "문항 내용", "비고"]));
  for (const no of ["난이도", "범주", "단원"]) expect(head).not.toContain(no);
  for (const [i, q] of Object.values(ANALYZE_H).entries()) {
    await expect(dt.getByLabel(`${i + 1}번째 줄 출처`)).toHaveValue(q.source);
    await expect(dt.getByLabel(`${i + 1}번째 줄 유형`)).toHaveValue(q.qtype);
    await expect(dt.getByLabel(`${i + 1}번째 줄 변형 유무`)).toHaveValue(q.variant);
  }
  // 서버 점검 글은 화면에서 선생님 말로(AI 응답 칸 이름 · 문항 표시 'q3' · 쪽 열쇠 f1p1 없이). 셋째 결과(id q3 · 형태 '서답형')가 그 예
  const notes = (await rv.getByTestId("ai-check").allTextContents()).join(" ");
  expect(notes).toContain("AI 분석 결과 점검(고를 수 있는 값이 아닌 칸 등)");
  expect(notes).toContain("읽은 시험지 문항 가운데 어느 것인지 이어지지 않음");
  expect(notes).toContain("형태 '서답형' 은 고를 수 있는 값이 아님(고를 수 있는 값: ");
  const todoTxt = (await rv.getByTestId("ai-todo").textContent()) ?? "";
  expect(todoTxt).toMatch(/AI 분석 결과 점검 \d+건\(위 빨간 줄 'AI 분석 결과 점검'\)/);
  const all = (await rv.textContent()) ?? "";
  for (const w of ["question_format", "id '", "'q3'", "응답 점검", "키·자료형", "허용값", "총괄", "지시문 순서"]) expect(all, w).not.toContain(w);
  expect(all).not.toMatch(/\bf\d+p\d+\b/);
  await shot(page, "wb_21_고등_검수_변형유무");
  const box = rv.getByTestId("ai-todo");
  // 줄을 지운 초안이 자동 저장되면 '초안 문항 3개 ≠ 원문 2개' 가 사라져 셋이 된다(저장 전에 세면 없어진 칸을 기다린다). 셋째는 '틀린 것' 에 밑줄이 없는 2번
  await expect(box.getByRole("checkbox")).toHaveCount(3, { timeout: 20_000 });
  await expect(box).toContainText("밑줄: 2번");
  await expect(async () => {
    if (await box.count()) for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await rv.getByRole("button", { name: "확정 저장" }).click();
  await expect(table.getByLabel("1번째 줄 문항 내용")).toHaveValue("가상 고등 요지 찾기", { timeout: 30_000 });
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.", { timeout: 60_000 });
  for (const [i, q] of Object.values(ANALYZE_H).entries()) {
    await expect(table.getByLabel(`${i + 1}번째 줄 변형 유무`)).toHaveValue(q.variant);
    await expect(table.getByLabel(`${i + 1}번째 줄 비고`)).toHaveValue(q.note);
  }
  await shot(page, "wb_22_고등_확정뒤_표");
  // 한글 파일: 공통 지문 · 두 문항 원문(JPG 쪽에서 읽은 것)
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "한글 내려받기" }).click();
  const hx = page.getByRole("dialog", { name: "한글 파일 확인" });
  const first = await Promise.race([dl.then(() => "dl"), hx.waitFor().then(() => "ask")]);
  if (first === "ask") await hx.getByRole("button", { name: "그래도 내려받기" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/가상영고 2학년 1학기 기말 영어\.hwpx$/);
  const path = info.outputPath("english_h.hwpx");
  await d.saveAs(path);
  const bytes = readFileSync(path);
  for (const t of ["The river near the village was cleaned by students last spring.", "가상 고등 1번: 다음 글의 요지로 알맞은 것은?", "가상 고등 2번: 어법상 틀린 것은?"]) expect(bytes.includes(Buffer.from(t)), t).toBe(true);
  // 문항 리포트: 변형 유무 분포
  await page.locator("aside").getByRole("link", { name: "문항 리포트", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("문항 리포트");
  await expect(page.locator("main")).toContainText("변형", { timeout: 30_000 });
  // 변형 문항 비율 = 변형 값이 '유'로 시작하는 문항(원본 규칙 — paper_calc.ts) → 2문항 중 1
  await expect(page.locator("main dl > div").filter({ hasText: "변형 문항 비율" })).toHaveText("변형 문항 비율50% (1문항)");
  await shot(page, "wb_23_고등_리포트");
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area in ('analysis', 'scores_naesin')`);
});
