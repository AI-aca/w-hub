// 항목 150 화면 시험: 내신 기출 › 문항 입력 [시험지로 AI 분석] 끝까지(가짜 AI tests/local/fake_ai.ts · 가짜 저장소 · 홈페이지 보내기는 응답 흉내).
//   고르기·확인("맞습니까?") → 중복 경고(이미 등록된 시험입니다 → 그래도 새로 분석) → 올리기(PDF·그림 섞기 안내, PNG 두 장, 한 장 손으로 돌림)
//   → 진행 카드(① 쪽 방향: 가짜 AI 가 둘째 쪽 90° → 브라우저가 돌린 그림을 올림 → ② 글자 읽기) → 미스매칭 경고(시험지의 학교가 다름 → 시험지 정보로 바꾸기)
//   → ③④ → 검수(목록 밖 난이도 경고 → 고르기, 총평 고치기, 초안 자동 저장) → 확정(writePaper) → 문항 입력 표 · [한글 파일로 내려받기](.hwpx)
//   → 문항 리포트 · [홈페이지로 보내기](보내는 열쇠 확인). 내신 설정의 AI 지시문 카드(새 버전 저장). 1440·390 캡처와 가로 넘침 0.
//   자료는 모두 가상(가상 학교 가상가중·가상나중, 가상 시험지 그림 1×1). 실제 AI·저장소·홈페이지는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page, type Route } from "@playwright/test";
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
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 가로 넘침 없음(문서 전체 폭이 화면 폭 안) */
async function noOverflow(page: Page) {
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw).toBeLessThanOrEqual(w + 1);
}
async function fits(page: Page) {
  const w = page.viewportSize()!.width, box = (await page.locator("dialog[open]").last().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(w + 1);
}
/** 검수 중인 가장 최근 분석의 쪽 하나 원문(사람이 고친 원문)에 1번 문항 그림 자리(figure box, 0~1000)를 넣는다 — 가짜 AI 원문에는 그림이 없어서. 확정할 때 q_map 으로 이어진다 */
const figureOn = (pageKey: string) => {
  const t = JSON.stringify({ page_id: pageKey, kind: "시험문항", questions: [{ number: "1", blocks: [{ type: "text", text: "가상 문항 글" }, { type: "figure", box: [100, 100, 900, 900] }] }] });
  sql(`update exam_analysis.ai_pages set transcript_edit = '${t}'::jsonb where run_id = (select id from exam_analysis.ai_runs where status = 'review' order by id desc limit 1) and page_key = '${pageKey}'`);
};
/** .hwpx(ZIP) 안 BinData/ 그림 파일 이름(로컬 파일 머리 기준) */
const binFiles = (b: Buffer) => [...b.toString("latin1").matchAll(/PK\x03\x04[\s\S]{26}(BinData\/[\w.]+)/g)].map((m) => m[1]);
const qinput = (school: number) => `/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${school}&g=2&e=${encodeURIComponent("1-중간")}`;

/** 확정 전 확인 칸을 모두 누름(목록은 초안 저장 뒤 다시 받으므로 다 그려질 때까지 기다림) */
async function ackAll(rv: Locator): Promise<void> {
  const box = rv.getByTestId("ai-todo");
  await expect(box).toBeVisible();
  await expect(async () => {
    for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test("준비: 영역 켜기·과목·가상 학교 둘·선택 목록·저장된 시험(중복용)·AI 키·시험지 분석 지시문(가짜 AI 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, S.owner, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상가중', '중'), ('weiz', ${S.cid}, '가상나중', '중')`);
  const boot = await call(request, S.owner, "naesinPick", { area: "analysis" });
  S.ga = (boot.schools as J[]).find((s) => s.name === "가상가중")!.id;
  S.na = (boot.schools as J[]).find((s) => s.name === "가상나중")!.id;
  await call(request, S.owner, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  await call(request, S.owner, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  const q = { no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: "가상 기존 문항", note: "" };
  await call(request, S.owner, "anaSave", { school_id: S.ga, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간", comment: "", questions: [q] });
  // 첫 시험은 AI 창에서 학년도를 다음 해로 바꿔 올린다(시험지에 적힌 학년도와 달라 경고) — 그 해에도 저장된 시험을 두어 중복 경고가 뜨게
  await call(request, S.owner, "anaSave", { school_id: S.ga, school_year: year + 1, subject: "수학", grade: 2, semester: 1, period: "중간", comment: "", questions: [q] });
  // 가짜 저장소는 시험 서버가 켜진 동안 파일을 기억한다(DB 를 되돌려도) — 분석 번호를 띄워 앞 실행의 파일 위치와 겹치지 않게
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const meta = JSON.stringify({ school: { text: "가상나중" }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
    period: { text: "1학기 중간고사", value: "중간" }, subject: { text: "수학", value: "수학" } });
  const P: [string, string][] = [["common", "가상 공통 지시문"], ["orient", `<<EX_ORIENT>>{"f2p1":90}<<END>>`], ["read", `<<EX_READ>>${meta}<<END>>`],
    ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', 'owner@test.kr')`).join(", ")}`);
});

test("고르기·확인 → 중복 경고 → 올리기 → 진행(회전 보정) → 미스매칭(시험지 정보로 바꾸기) → 검수 → 확정 → 한글 파일 → 리포트·홈페이지", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(qinput(S.ga));
  const aiBtn = page.getByRole("button", { name: "시험지로 AI 분석" });
  await expect(aiBtn).toBeEnabled();
  await aiBtn.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByLabel("학교", { exact: true })).toHaveValue(String(S.ga));
  // 학년도 칸: 처음 값은 조건 줄 값 → 다음 해로 바꿈(시험지에는 올해 — 아래 미스매칭에서 학년도도 다름)
  await expect(dlg.getByLabel("학년도", { exact: true })).toHaveValue(String(year));
  await dlg.getByLabel("학년도", { exact: true }).selectOption(String(year + 1));
  // PDF 와 그림은 섞지 않음(PDF 를 고른 뒤 그림을 고르면 안내) → PDF 빼고 그림으로
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "가상.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  await expect(dlg.getByRole("list", { name: "올릴 PDF" }).locator("li")).toHaveCount(1);
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "p0.png", mimeType: "image/png", buffer: PNG });
  await expect(dlg.getByRole("alert")).toContainText("PDF 와 JPG·PNG 그림은 함께 올릴 수 없습니다");
  await dlg.getByRole("button", { name: "가상.pdf 빼기" }).click();
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }, { name: "p2.png", mimeType: "image/png", buffer: PNG }]);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2);
  await dlg.getByRole("button", { name: "1쪽 오른쪽으로 돌리기" }).click();
  await fits(page); await noOverflow(page);
  await shot(page, "ai_01_고르기_1440");
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toHaveText(`${year + 1}학년도 가상가중 2학년 1학기 중간 수학, 시험지 2쪽 — 맞습니까?`);
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  // 중복 경고
  const dup = page.locator("dialog[open]").last();
  await expect(dup.getByRole("heading", { name: "이미 등록된 시험입니다" })).toBeVisible();
  await expect(dup).toContainText("문항 1개");
  await shot(page, "ai_02_중복경고_1440");
  await dup.getByRole("button", { name: "그래도 새로 분석" }).click();
  // 쪽 방향 확인: AI 가 돌리자는 쪽이 있으면 멈추고 선생님이 각도를 본 뒤 [이 방향으로 읽기](자동으로 돌리지 않음 — 독립 점검 Rvk98 꼭 8)
  const rot = page.getByRole("region", { name: "쪽 방향 확인" });
  await expect(rot).toBeVisible({ timeout: 60_000 });
  await expect(rot.getByTestId("ai-rot-page")).toHaveCount(2);
  await expect(rot.getByLabel("2쪽 돌릴 각도")).toHaveValue("90");
  await expect(rot.getByLabel("1쪽 돌릴 각도")).toHaveValue("0");
  await noOverflow(page);
  await shot(page, "ai_02b_쪽방향확인_1440");
  await rot.getByRole("button", { name: "이 방향으로 읽기" }).click();
  // 진행 → 미스매칭 창(시험지의 학교 = 가상나중)
  const meta = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(meta).toBeVisible({ timeout: 60_000 });
  await expect(meta.getByRole("table", { name: "시험 정보 대조" })).toContainText("가상나중");
  await expect(meta.getByRole("table", { name: "시험 정보 대조" }).locator("tr").filter({ hasText: "학년도" })).toContainText("다름");
  await expect(page.getByRole("region", { name: "AI 분석 진행" })).toContainText("① 쪽 방향 확인");
  await expect(page.getByRole("region", { name: "AI 분석 진행" }).getByRole("timer")).toContainText(/걸린 시간 \d+(분 \d+)?초 · 시험 정보 확인을 기다립니다/);
  await fits(page);
  await shot(page, "ai_03_미스매칭_1440");
  await meta.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  // ③④ → 검수(조건 줄도 가상나중으로)
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv).toContainText("가상나중 2학년 1학기 중간 수학");
  await expect(page.getByLabel("학교", { exact: true })).toHaveValue(String(S.na));
  const grid = rv.getByRole("table", { name: "AI 분석 초안" });
  await expect(grid.locator("tbody tr")).toHaveCount(3);
  await expect(rv.getByRole("alert").filter({ hasText: "선택 목록에 없는 값" })).toContainText("선택 목록에 없는 값 1칸");
  // 앱 점검: 원문 문항(쪽마다 1번 — 앞 쪽에서 이어진 1번으로 합침)과 분석 결과 번호가 맞지 않음을 빨간 줄로
  await expect(rv.getByRole("alert").filter({ hasText: "시험지 원문에 없는 문항 번호" })).toContainText("2, 서답형 1");
  await expect(rv.getByLabel("초안 문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.");
  // 검수 중에는 아래 문항 입력 표를 접고 한 줄만
  await expect(page.getByRole("table", { name: "문항 입력 표" })).toHaveCount(0);
  await expect(page.locator(".an-folded")).toHaveText("확정하면 여기로 들어갑니다.");
  await noOverflow(page);
  await shot(page, "ai_04_검수_1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await shot(page, "ai_05_검수_390");
  await page.setViewportSize({ width: 1440, height: 900 });
  const saved = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiDraft");
  await grid.getByLabel("3번째 줄 난이도").selectOption("상");
  await saved;
  await expect(rv.getByRole("alert").filter({ hasText: "선택 목록에 없는 값" })).toHaveCount(0);
  const saved2 = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiDraft");
  await rv.getByLabel("초안 문항 분석 총평").fill("가상 총평(검수함): 개념과 계산이 고르게 출제되었습니다.");
  await rv.getByLabel("초안 총평 작성자").click();
  await saved2;
  // 한글 파일 그림 준비: 1번 문항 원문에 그림 자리(확정 때 저장된 1번 줄과 내용 지문으로 이어짐)
  // 확정 전 확인: 남은 것을 하나씩 눌러야 [확정 저장]이 켜짐(AI 확인 필요 줄 · 원문과 맞지 않는 번호 · 총평 뒤 표 고침 등)
  await expect(rv.getByRole("button", { name: "확정 저장" })).toBeDisabled();
  const todo = rv.getByTestId("ai-todo");
  await expect(todo).toContainText("서답형 1: AI 가 확인 필요라고 함");
  await expect(todo).toContainText("총평을 쓴 뒤에 문항 표를 고쳤는데");
  await expect(todo).toContainText("AI 의 확인 요청·앱이 번호로 이은 곳 1건");
  await shot(page, "ai_05c_확정전확인_1440");
  // 원문 보기·고치기: 쪽 그림 옆에 그 쪽 원문(② 전사)
  await rv.getByRole("button", { name: "원문 보기·고치기" }).click();
  const tx = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  await expect(tx.getByTestId("tx-q")).toHaveCount(1);
  await expect(tx.getByLabel("1번 문항 1번째 글")).toHaveValue("가상 문항 글");
  await expect(tx.getByRole("button", { name: "이 쪽 원문 저장" })).toBeDisabled();
  await shot(page, "ai_05b_원문보기_1440");
  await tx.getByRole("button", { name: "닫기" }).first().click();
  await expect(tx).toHaveCount(0);
  await ackAll(rv);
  figureOn("f1p1");
  await rv.getByRole("button", { name: "확정 저장" }).click();
  await expect(page.getByText("확정했습니다(문항 3개).")).toBeVisible();
  await expect(rv).toHaveCount(0);
  const table = page.getByRole("table", { name: "문항 입력 표" });
  await expect(table.getByLabel("3번째 줄 문항 내용")).toHaveValue("가상 확률 서술");
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상 총평(검수함): 개념과 계산이 고르게 출제되었습니다.");
  await shot(page, "ai_06_확정뒤_입력표_1440");
  // 한글 파일: 1번 문항은 원문(② 전사) 본문 + 원문의 그림 자리 → 첫 쪽 그림(PNG 쪽)에서 잘라 BinData 에 PNG 로 들어감.
  //   2번·서답형 1 은 원문(이 시험의 가짜 원문은 쪽마다 1번뿐)과 잇지 못해 저장된 문항 내용으로 — 내려받기 전에 창으로 알리고 [그래도 내려받기]를 눌러야 내려받는다(독립 점검 Rvk98 좋은 7)
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "한글 파일로 내려받기" }).click();
  const hx = page.getByRole("dialog", { name: "한글 파일 확인" });
  await expect(hx.getByTestId("hwpx-notes")).toContainText("시험지 원문과 잇지 못해 저장된 문항 내용(분석표의 문항 내용)으로 넣은 문항: 2, 서답형 1.");
  await shot(page, "ai_06b_한글파일_알림_1440");
  await hx.getByRole("button", { name: "그래도 내려받기" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/가상나중 2학년 1학기 중간 수학\.hwpx$/);
  const path = info.outputPath("exam.hwpx");
  await d.saveAs(path);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.subarray(30, 38).toString()).toBe("mimetype");
  expect(bytes.includes(Buffer.from("application/hwp+zip"))).toBe(true);
  expect(bytes.includes(Buffer.from("가상 확률 서술"))).toBe(true);
  expect(bytes.includes(Buffer.from("가상 문항 글"))).toBe(true); // 1번 본문 = 원문
  expect(binFiles(bytes)).toEqual(["BinData/image1.png"]);
  expect(bytes.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true); // PNG 머리
  expect(bytes.includes(Buffer.from("<hp:pic"))).toBe(true);
  await expect(page.locator("#toasts")).toContainText("한글 파일을 내려받았습니다. 알린 것 1가지는 한글에서 확인해 주세요.");
  await expect(page.locator("#toasts")).not.toContainText("문항 그림");
  // 문항 리포트 → 홈페이지로 보내기(보내기 응답은 흉내 — 시험 서버에는 홈페이지 설정이 없음)
  await page.getByRole("link", { name: "문항 리포트", exact: true }).first().click();
  const tools = page.locator(".main .an-tools");
  await expect(tools.getByRole("button", { name: "홈페이지로 보내기" })).toBeEnabled();
  const sent: J[] = [];
  await page.route(API, async (r: Route) => {
    const b = r.request().method() === "POST" ? r.request().postDataJSON() as J : null;
    if (b?.action !== "anaPushHomepage") return r.fallback();
    sent.push(b);
    await r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": WEB }, body: JSON.stringify({ ok: true, deduplicated: false, post_id: "p-1", review_url: "https://example.com/review/p-1" }) });
  });
  await tools.getByRole("button", { name: "홈페이지로 보내기" }).click();
  const hp = page.locator("dialog[open]");
  await expect(hp).toContainText("3문항");
  await hp.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(hp).toContainText("홈페이지 검토 대기로 보냈습니다.");
  expect(sent.at(-1)).toMatchObject({ school_id: S.na, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
});

test("확정 결과: 서버의 시험(3문항, 검수에서 고친 난이도)", async ({ request }) => {
  const sheet = await call(request, S.owner, "anaSheet", { school_id: S.na, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
  expect((sheet.questions as J[]).map((q) => [q.no, q.difficulty])).toEqual([["1", "중"], ["2", "상"], ["서답형 1", "상"]]);
});

test("내신 설정: AI 지시문 카드 — 목록·새 버전 저장, 1440·390", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/qsettings?c=${S.cid}`);
  const t = page.getByRole("table", { name: "AI 지시문 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(6);
  await expect(t.locator("tbody tr").filter({ hasText: "④ 총평" })).toContainText("1판");
  await t.locator("tbody tr").filter({ hasText: "④ 총평" }).getByRole("button", { name: "고치기" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("지시문 글").fill("<<EX_SUMMARY>> 가상 총평 지시문 2판");
  await fits(page);
  await shot(page, "ai_07_지시문_1440");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("저장했습니다(2판).")).toBeVisible();
  await expect(t.locator("tbody tr").filter({ hasText: "④ 총평" })).toContainText("2판");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await shot(page, "ai_08_지시문_390");
});

// ---- 검수 Rv267 회귀: 회전 보정 실패(알림 한 번·[다시 하기]) · 재판정(칸 비우기 막기 → 고친 정보로 같음) · 확정 때 초안 번호 충돌(덮어쓰기 창 없이 새 초안) ----
test("회전 보정 실패 → 멈춤·다시 하기 → 시험지 정보 고치고 다시 비교(칸 비우기 막기) → 확정 때 초안 충돌은 새 초안 불러오기", async ({ page, request }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 첫 회전 보정은 돌린 그림을 올린 뒤 [done] 에서 끊김 → [다시 하기]는 같은 자리에 다시 올림 → 실제 저장소처럼 400 + 본문 statusCode 409(Duplicate)로 거절(이미 올라간 것으로 넘어가야 함)
  let signs = 0, failDone = true, dups = 0;
  const seen = new Set<string>();
  await page.route("**/*", async (r: Route) => {
    if (r.request().method() !== "PUT") return r.fallback();
    const path = new URL(r.request().url()).pathname;
    if (!seen.has(path)) { seen.add(path); return r.fallback(); }
    dups++;
    return r.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } });
  });
  await page.route(API, async (r: Route) => {
    const b = r.request().method() === "POST" ? r.request().postDataJSON() as J : null;
    if (b?.action !== "anaAiRotate") return r.fallback();
    if (b.step === "sign") signs++;
    if (b.step === "done" && failDone) { failDone = false; return r.abort(); }
    return r.fallback();
  });
  await page.goto(qinput(S.ga));
  await page.getByRole("button", { name: "시험지로 AI 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }, { name: "p2.png", mimeType: "image/png", buffer: PNG }]);
  await dlg.getByRole("button", { name: "다음" }).click();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "그래도 새로 분석" }).click();
  await page.getByRole("region", { name: "쪽 방향 확인" }).getByRole("button", { name: "이 방향으로 읽기" }).click({ timeout: 60_000 });
  // 회전 보정 실패: 진행 카드에 까닭과 [다시 하기], 3초 확인이 멈춰 다시 시도·알림이 되풀이되지 않음
  const card = page.getByRole("region", { name: "AI 분석 진행" });
  await expect(card.getByRole("alert")).toContainText("돌린 쪽 그림을 올리지 못했습니다", { timeout: 60_000 });
  await page.waitForTimeout(7_000);
  expect(signs).toBe(1);
  await expect(page.locator("#toasts .toast").filter({ hasText: "돌린 쪽 그림을 올리지 못했습니다" })).toHaveCount(1);
  await card.getByRole("button", { name: "다시 하기" }).click();
  // 미스매칭(시험지 학교 가상나중) → 시험지 정보 고치고 다시 비교
  const meta = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(meta).toBeVisible({ timeout: 60_000 });
  expect(signs).toBe(2);
  expect(dups).toBeGreaterThan(0);
  await meta.getByRole("button", { name: "시험지 정보 고치고 다시 비교" }).click();
  await expect(meta.getByLabel("시험지의 학교")).toHaveValue("가상나중");
  await meta.getByLabel("시험지의 학교").fill("");
  await meta.getByRole("button", { name: "고친 정보로 다시 비교" }).click();
  await expect(page.locator("#toasts").getByText("시험지에서 읽은 칸은 비울 수 없습니다(학교)")).toBeVisible();
  await expect(meta).toBeVisible();
  await meta.getByLabel("시험지의 학교").fill("가상가중");
  await meta.getByRole("button", { name: "고친 정보로 다시 비교" }).click();
  await expect(page.locator("#toasts").getByText("시험 정보가 맞습니다. 문항 분석을 시작합니다.")).toBeVisible();
  await expect(meta).toHaveCount(0);
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv).toContainText("가상가중 2학년 1학기 중간 수학");
  // 목록 밖 값이 있으면 확정 단추가 꺼짐 → 고르면 켜짐
  await expect(rv.getByRole("button", { name: "확정 저장" })).toBeDisabled();
  const saved = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiDraft");
  await rv.getByRole("table", { name: "AI 분석 초안" }).getByLabel("3번째 줄 난이도").selectOption("상");
  await saved;
  await expect(rv.getByRole("button", { name: "확정 저장" })).toBeDisabled(); // 확정 전 확인이 남음
  await ackAll(rv);
  await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled();
  // 다른 분이 초안을 먼저 고침(서버로 직접) → 확정하면 덮어쓰기 창 없이 새 초안을 불러옴
  const key = { school_id: S.ga, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  const runId = (await call(request, S.owner, "anaAiCheck", key)).open_run.id as number;
  const got = await call(request, S.owner, "anaAiGet", { run_id: runId });
  await call(request, S.owner, "anaAiDraft", { run_id: runId, draft_ver: got.run.draft_ver, ...got.run.draft, comment: "가상 총평(다른 분이 고침)" });
  await rv.getByRole("button", { name: "확정 저장" }).click();
  await expect(page.locator("#toasts").getByText("다른 분이 먼저 고친 초안을 불러왔습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "다른 분이 먼저 저장했습니다" })).toHaveCount(0);
  await expect(rv.getByLabel("초안 문항 분석 총평")).toHaveValue("가상 총평(다른 분이 고침)");
  await rv.getByRole("button", { name: "확정 저장" }).click();
  // 성공 알림은 앞의 실패 알림 셋에 밀려 '외 n건'으로 숨을 수 있어 화면 상태로 본다
  await expect(rv).toHaveCount(0);
  await expect(page.locator("#toasts .toast").filter({ hasText: "확정했습니다(문항 3개)." })).toHaveCount(1);
  const sheet = await call(request, S.owner, "anaSheet", key);
  expect(sheet.paper.comment).toBe("가상 총평(다른 분이 고침)");
  expect((sheet.questions as J[]).length).toBe(3);
});

// ---- 검수 Rv267 회귀: 올리기 중간 실패 → 다시 누르면 같은 요청 열쇠로 같은 분석에 이어 올림('다른 분이 분석 중' 창 없음) ----
test("올리기 중간 실패 → 같은 요청 열쇠로 이어 올리기", async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 셋째 올리기는 중복이 아닌 400(본문 statusCode 403)으로 실패 → 멈춤. 다시 누르면 이미 올라간 자리는 실제 저장소처럼 400 + 본문 statusCode 409(Duplicate) → 넘어감
  let puts = 0, dups = 0;
  const seen = new Set<string>(), cors = { "access-control-allow-origin": "*" };
  await page.route("**/*", async (r: Route) => {
    if (r.request().method() !== "PUT") return r.fallback();
    puts++;
    const path = new URL(r.request().url()).pathname;
    if (puts === 3) return r.fulfill({ status: 400, headers: cors, json: { statusCode: "403", error: "Unauthorized", message: "가상 거절" } });
    if (seen.has(path)) { dups++; return r.fulfill({ status: 400, headers: cors, json: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } }); }
    seen.add(path);
    return r.fallback();
  });
  const starts: J[] = [];
  page.on("response", async (r) => {
    if (r.url() !== API || r.request().method() !== "POST") return;
    const b = r.request().postDataJSON() as J;
    if (b?.action === "anaAiStart") starts.push({ key: b.client_key, res: await r.json() });
  });
  await page.goto(`/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.na}&g=2&e=${encodeURIComponent("2-기말")}`);
  await page.getByRole("button", { name: "시험지로 AI 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }]);
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg).toContainText(`${year}학년도 가상나중 2학년 2학기 기말 수학, 시험지 1쪽 — 맞습니까?`);
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  await expect(dlg).toContainText("올리기가 중간에 멈췄습니다. [맞습니다, 올리기]를 다시 누르면 이어서 올립니다.");
  await expect(page.locator("#toasts").getByText("파일을 올리지 못했습니다(400). 다시 올려 주세요.")).toBeVisible();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  await expect(page.locator("#toasts").getByText("시험지를 올렸습니다. AI 분석이 진행됩니다.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "다른 분이 분석 중" })).toHaveCount(0);
  expect(starts.length).toBe(2);
  expect(starts[1].key).toBe(starts[0].key);
  expect(starts[1].res.run_id).toBe(starts[0].res.run_id);
  expect(starts[1].res.again).toBe(true);
  expect(puts).toBe(6);
  expect(dups).toBe(2); // 첫째·둘째 자리는 이미 있음(400 Duplicate)으로 넘어가고 셋째만 새로 올림
  // 뒷정리: 이 가상 분석은 취소
  await call(request, S.owner, "anaAiCancel", { run_id: starts[0].res.run_id });
});

// ---- 스캔 PDF 바로 분석(PR #268 서버): PDF 원본만 올림(쪽 그림 없음) → ① 쪽 방향 건너뜀 → ② PDF 한 번에 쪽 둘 → 미스매칭(시험지 정보로, 중복이라 그래도 새로) → 검수(쪽 그림 = PDF 원본 링크) → 확정 → 한글 파일 ----
test("스캔 PDF 올리기 → 방향 건너뜀 → 미스매칭 → 검수·확정 → 한글 파일", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const AI_CALLS = SIGN.replace(/\/sign$/, "/ai-calls");
  await request.delete(AI_CALLS);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.ga}&g=2&e=${encodeURIComponent("2-기말")}`);
  await page.getByRole("button", { name: "시험지로 AI 분석" }).click();
  const dlg = page.locator("dialog[open]");
  // 18MB 넘는 PDF 는 고르지 않음
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "큰가상.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(18 * 1024 * 1024)]) });
  await expect(dlg.getByRole("alert")).toContainText("PDF 는 한 개 18MB 까지");
  await expect(dlg.getByRole("list", { name: "올릴 PDF" })).toHaveCount(0);
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "가상시험지.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n가상 스캔 시험지") });
  await expect(dlg.getByRole("list", { name: "올릴 PDF" }).locator("li")).toHaveCount(1);
  await fits(page); await noOverflow(page);
  await shot(page, "ai_09_PDF고르기_1440");
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg).toContainText(`${year}학년도 가상가중 2학년 2학기 기말 수학, 시험지 PDF 1개 — 맞습니까?`);
  const start = page.waitForRequest((r) => r.url() === API && r.method() === "POST" && r.postDataJSON()?.action === "anaAiStart");
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  const sb = (await start).postDataJSON() as J;
  expect([sb.files, sb.pages]).toEqual([[{ kind: "pdf", size: Buffer.from("%PDF-1.4\n가상 스캔 시험지").length }], undefined]);
  await expect(page.locator("#toasts").getByText("시험지를 올렸습니다. AI 분석이 진행됩니다.")).toBeVisible();
  // ② 끝 → 미스매칭(시험지 = 가상나중 1학기 중간)
  const meta = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(meta).toBeVisible({ timeout: 60_000 });
  const kinds = ((await (await request.get(AI_CALLS)).json()) as J[]).map((c) => c.kind as string).filter((k) => k.startsWith("exam_"));
  expect(kinds).toEqual(["exam_read"]);
  const runId = (await call(request, S.owner, "anaAiCheck", { school_id: S.ga, school_year: year, subject: "수학", grade: 2, semester: 2, period: "기말" })).open_run.id as number;
  const g = await call(request, S.owner, "anaAiGet", { run_id: runId });
  expect((g.pages as J[]).map((p) => [p.page_key, p.status, p.rotate_cw])).toEqual([["f1p1", "read", null], ["f1p2", "read", null]]);
  await meta.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  await page.locator("dialog[open]").filter({ hasText: "이미 등록된 시험입니다" }).getByRole("button", { name: "그래도 새로 분석" }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv).toContainText("가상나중 2학년 1학기 중간 수학");
  // 쪽 그림 보기: 쪽 그림이 없어 PDF 원본의 그 쪽을 여는 링크(깨진 그림 없음)
  await rv.getByRole("button", { name: "쪽 그림 보기" }).click();
  const pv = page.locator("dialog[open]").filter({ hasText: "쪽 그림" });
  const link2 = pv.getByRole("link", { name: "PDF 원본에서 2쪽 열기" });
  await expect(link2).toHaveAttribute("href", /\/src\/1\.pdf.*#page=2$/);
  await expect(pv.getByRole("link", { name: "PDF 원본에서 1쪽 열기" })).toBeVisible();
  await expect(pv.locator("img")).toHaveCount(0);
  await shot(page, "ai_10_PDF쪽보기_1440");
  await pv.getByRole("button", { name: "닫기" }).first().click();
  await expect(pv).toHaveCount(0);
  // 쪽 번호를 믿을 수 없는 PDF(옛 판 지시문 응답처럼 쪽 번호 없음): 쪽을 정하지 않는 링크 + 경고(둘러보기 Wk150). 확인 뒤 쪽 번호를 되돌림
  const lastRun = "(select id from exam_analysis.ai_runs where status = 'review' order by id desc limit 1)";
  sql(`update exam_analysis.ai_pages set transcript = (transcript - 'pdf_page') || jsonb_build_object('pdf_page_bak', transcript->'pdf_page') where run_id = ${lastRun}`);
  await page.reload();
  await expect(rv.getByRole("alert").filter({ hasText: "쪽 번호를 바르게 적지 않아" })).toBeVisible({ timeout: 30_000 });
  await rv.getByRole("button", { name: "쪽 그림 보기" }).click();
  await expect(pv.getByRole("link", { name: "PDF 원본 열기" })).toHaveCount(2);
  await expect(pv.getByRole("link", { name: "PDF 원본 열기" }).first()).not.toHaveAttribute("href", /#page=/);
  await expect(pv).toContainText("AI 가 2번째로 읽은 쪽(실제 쪽 번호는 확인하지 못함)");
  await pv.getByRole("button", { name: "닫기" }).first().click();
  sql(`update exam_analysis.ai_pages set transcript = (transcript - 'pdf_page_bak') || jsonb_build_object('pdf_page', transcript->'pdf_page_bak') where run_id = ${lastRun}`);
  await page.reload();
  await expect(rv).toBeVisible({ timeout: 30_000 });
  await expect(rv.getByRole("alert").filter({ hasText: "쪽 번호를 바르게 적지 않아" })).toHaveCount(0);
  // 목록에 없는 값(특상)은 정말 빨간 칸으로 보임(투명 배경 아님 — 둘러보기 Wk150)
  const outSel = rv.getByRole("table", { name: "AI 분석 초안" }).getByLabel("3번째 줄 난이도");
  expect(await outSel.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  const saved = page.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiDraft");
  await outSel.selectOption("상");
  await saved;
  await ackAll(rv);
  figureOn("f1p1"); // PDF 쪽(쪽 그림 없음): 화면이 PDF 를 pdf.js 로 그려 자름 — 이 시험의 가상 PDF 는 그릴 수 없는 글자라 그림만 빠지고 까닭·개수를 알림(좌표 틀은 naesin_ai_pdfpage.spec.ts)
  await rv.getByRole("button", { name: "확정 저장" }).click();
  await expect(rv).toHaveCount(0);
  await expect(page.locator("#toasts .toast").filter({ hasText: "확정했습니다(문항 3개)." })).toHaveCount(1);
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "한글 파일로 내려받기" }).click();
  const hx = page.getByRole("dialog", { name: "한글 파일 확인" });
  await expect(hx.getByTestId("hwpx-notes")).toContainText("문항 그림 1개 중 0개를 넣었습니다(못 넣음: 스캔 PDF 쪽을 그리지 못함 1개).");
  await hx.getByRole("button", { name: "그래도 내려받기" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/가상나중 2학년 1학기 중간 수학\.hwpx$/);
  const path = info.outputPath("exam_pdf.hwpx");
  await d.saveAs(path);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.includes(Buffer.from("가상 확률 서술"))).toBe(true);
  expect(binFiles(bytes)).toEqual([]);
  await expect(page.locator("#toasts")).toContainText("한글 파일을 내려받았습니다. 알린 것 2가지는 한글에서 확인해 주세요.");
  const sheet = await call(request, S.owner, "anaSheet", { school_id: S.na, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
  expect((sheet.questions as J[]).map((q) => q.no)).toEqual(["1", "2", "서답형 1"]);
});
