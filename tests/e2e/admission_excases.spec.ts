// 항목 169 화면 시험: 입시 › 생기부 › 합격 사례(보기 전용, 관리) · 올리기·진단 기록(입력 이상).
//   왼쪽 목록: '합격 사례 올리기' 없음 → '합격 사례'(관리) · '올리기·진단 기록'(입력 이상).
//   합격 사례: 제목 옆 '전체 센터' · 최종 합격인데 사례 없는 학생(생기부 없음 / 채우기 대상) · [원본 보기]는 창 안에 PDF 를 그림 · [이미 합격한 학생 채우기]는 몇 명인지 먼저 묻고 등록.
//   AI 키가 없는 시험 DB 라 뽑기는 걸리지 않고 '뽑기 대기'(뽑기 시작 단추는 잠기고 까닭 한 줄). 서버 쪽 흐름은 tests/server/admission_exauto_test.ts.
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 생기부 글). 합격은 시험 서버(admPassSave)로 넣어 자동 등록이 실제로 돈다. 원본 PDF 만 가짜 응답(fake_pdf).
// 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_excases/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { fakePdf } from "./fake_pdf";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_excases`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const DOC = "가상 학교생활기록부 학교명 가상별중학교 " + "가상 탐구 문장 ".repeat(40);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 너비마다 화면 기준 위반 0건을 기다린 뒤 사진(원장님 화면 1707 포함) */
async function widths(page: Page, where: string, name: string) {
  for (const [w, h] of [[1707, 960], [1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${where} ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await shot(page, `${name}_${w}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const tabs = (page: Page) => page.locator("nav[aria-label='입시 화면'] a");
const ADM = ["생기부 진단", "여러 명 한 번에", "합격한 학생 목록", "지난 작업 보기", "생기부 설정"];

test("준비: 입시 영역 켜기(시험 DB 만, AI 키 없음)·계정(입력·관리)·처음 넣어 둔 학생 하나·가상 학생 셋 · 합격은 시험 서버로(자동 등록)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const [e, r, n] of [["cs-ed@test.kr", "editor", "사례입력"], ["cs-ad@test.kr", "admin", "사례관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m(r)] });
    S[e] = await token(request, e, n);
  }
  const [lf] = await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, legacy_key, created_by)
    values ('weiz', 'gifted_final', '가상초기', '가상중', 'exemplars', 'legacy-test-1.pdf', 1000, 'done', ${DOC}, 'test.legacy:1', 'owner@test.kr') returning id::int as id`;
  await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', ${lf.id}, 'sci_research', 'text', 'gifted_final', '가상 초기 문장', 'owner@test.kr')`;
  for (const [k, n, rec] of [["A", "가상합격가", true], ["B", "가상합격나", false], ["C", "가상합격다", true]] as [string, string, boolean][]) {
    const [s] = await db`insert into people.students (workspace_id, name, school_name) values ('weiz', ${n}, '가상별중') returning id::text as id`;
    S[k] = s.id;
    S["t" + k] = (await db`insert into people.student_tracks (student_id, track, school_year) values (${s.id}, 'sci', 2028) returning id::int as id`)[0].id;
    if (rec) await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${s.id}, 'ALL', ${s.id + "/ALL.pdf"}, '[생기부] 가상.pdf', ${`${n} ${DOC}`})`;
  }
  // 가: 최종 합(시험 서버 → 자동 등록) · 나: 최종 합인데 생기부 없음 · 다: 이 기능 전에 적힌 합격(채우기 대상 — DB 에 바로)
  // 합불은 그 구분의 지원학교가 있어야 고를 수 있다
  await db`insert into admission.targets (track_id, school_name) values (${S.tA}, '가상과고')`;
  let ver = 0;
  for (const key of ["result_1st", "result_2nd", "result_final"]) ver = (await call(request, "admPassSave", { track_id: S.tA, key, value: "합", ver }, S["cs-ad@test.kr"])).ver;
  expect((await db`select count(*)::int as n from admission.exemplar_files where track_id = ${S.tA} and source = 'auto'`)[0].n).toBe(1);
  ver = (await db`insert into admission.profiles (track_id, gifted_school) values (${S.tB}, '가상영재고') returning ver::int as ver`)[0].ver;
  for (const key of ["gifted_1st", "gifted_2nd", "gifted_final"]) ver = (await call(request, "admPassSave", { track_id: S.tB, key, value: "합", ver }, S["cs-ad@test.kr"])).ver;
  await db`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${S.tC}, '합', '합', '합')`;
});

test("입력: 왼쪽 목록에 합격 사례 없음 · 올리기·진단 기록 있음 · 합격 사례 주소는 막힘", async ({ page }) => {
  await open(page, "cs-ed@test.kr", "/#/weiz/record/cases");
  await expect(tabs(page)).toHaveText(["생기부 진단", "여러 명 한 번에", "지난 작업 보기"]);
  await expect(page.getByTestId("denied")).toContainText("‘합격한 학생 목록’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다.");
});

test("합격 사례(관리): 제목 옆 전체 센터 · 사례 없는 합격생(생기부 없음 / 목록에 넣을 수 있음) · 문장 모으기 전(AI 키 없음 → 잠김과 까닭) · 올리기 단추 없음", async ({ page }) => {
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  await expect(tabs(page)).toHaveText(ADM);
  await expect(tabs(page).filter({ hasText: /^합격한 학생 목록$/ })).toHaveClass(/on/);
  // 틀(항목 117 화면 점수표): 머리 알약 없음(누르지 않는 채운 알약 — 총괄 msg_fc97057afaa7) · 센터는 제목 옆 이름만 · 주된 단추 없음(보기 전용 목록)
  await expect(page.locator(".head .hchips .chip")).toHaveCount(0);
  await expect(page.locator(".head .hchips .hfacts")).toHaveText("최종 합격이면 자동 등록"); // 머리 옆 한 마디만(표 위아래 긴 안내 없앰 — 총괄 msg_5dd1c7a93bf0 4)
  await expect(page.locator(".side .adm-yr"), "보기 전용 목록은 왼쪽 위 입시 학년도 · 학생 등록 칸 없음(msg_5dd1c7a93bf0 3)").toHaveCount(0);
  await expect(page.locator(".head .hctr")).toHaveText("전체 센터");
  await expect(page.locator(".head .btn.pri")).toHaveCount(0);
  // 빠른 거름 칩(생기부 진단 목록과 같은 부품): 전체 4 = 사례 2 + 등록 전 2 · 뽑기 대기 1
  const qc = page.getByRole("group", { name: "빠른 거름" });
  await expect(qc.getByRole("button")).toHaveText(["전체4", "등록 전2", "문장 모으기 전1"]);
  // 최종 합격인데 사례가 아직 없는 학생 = 같은 표의 등록 전 줄(원본·뽑기 단추 없음)
  const list = page.getByRole("table", { name: "합격한 학생 목록" });
  await expect(list.getByRole("row", { name: /가상합격나/ })).toContainText("생기부 없음");
  await expect(list.getByRole("row", { name: /가상합격다/ })).toContainText("목록에 넣을 수 있음");
  // 파일은 있는데 글이 짧으면(200자 미만) '생기부 없음'이 아니라 '생기부 글이 짧음(다시 올리기)'(원장님 12-22 13번). 짧은 파일을 지우면 다시 생기부 없음
  const [short] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${S.B}, 'ALL', ${S.B + "/ALL.pdf"}, '[생기부] 가상짧음.pdf', '가상합격나 가상별중 짧은 글') returning id::int as id`;
  await page.reload();
  await expect(list.getByRole("row", { name: /가상합격나/ })).toContainText("생기부 글이 짧음(다시 올리기)");
  await expect(qc.getByRole("button")).toHaveText(["전체4", "등록 전2", "문장 모으기 전1"]);
  await db`delete from admission.record_files where id = ${short.id}`;
  await page.reload();
  await expect(list.getByRole("row", { name: /가상합격나/ })).toContainText("생기부 없음");
  await expect(list.getByRole("row", { name: /가상합격다/ }).getByRole("button")).toHaveCount(0);
  const auto = list.getByRole("row", { name: /가상합격가/ });
  await expect(auto).toContainText("과학고 최종 합격");
  await expect(auto).toContainText("문장 모으기 전");
  await expect(list.getByRole("button", { name: "문장 모으기 시작" }), "문장 모으기 칸은 '문장 모으기 전' 칩을 켰을 때만").toHaveCount(0);
  await expect(list.getByRole("row", { name: /가상초기/ })).toContainText("문장 1개");
  await expect(list.locator("thead"), "등록 방식 칸 없음").not.toContainText("등록 방식");
  await expect(page.getByRole("button", { name: /올리기/ })).toHaveCount(0);
  await widths(page, "합격한 학생 목록", "01_합격사례");
  await qc.getByRole("button", { name: /문장 모으기 전/ }).click();
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await expect(auto.getByRole("button", { name: "문장 모으기 시작" })).toBeDisabled();
});

test("합격 사례: 문장 모으기가 실패한 사례는 칩을 켜지 않아도 까닭과 [다시 하기]가 보임 · 누르면 다시 모으기를 부름", async ({ page }) => {
  const [f] = await db`select id::int as id from admission.exemplar_files where track_id = ${S.tA} and source = 'auto'`;
  const [j] = await db`insert into core.jobs (workspace_id, area, kind, target, status, message, error, created_by) values ('weiz', 'admission', 'ex_extract', ${db.json({ exemplar_file_id: f.id })}, 'failed', '', '가상 AI 응답 없음', 'owner@test.kr') returning id::text as id`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`;
  for (const k of ["common", "area1", "area2", "area3"]) await db`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 9999, '가상 지시')`; // 지시문이 없으면 단추가 잠긴다
  try {
    await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
    const auto = page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격가/ });
    await expect(auto).toContainText("문장 모으기 실패");
    await expect(auto).toContainText("가상 AI 응답 없음");
    await expect(page.getByRole("group", { name: "빠른 거름" }).getByRole("button", { name: /^문장 모으기 실패/ })).toContainText("1");
    await widths(page, "문장 모으기 실패", "01b_합격사례_문장 모으기실패");
    let sent: J | null = null;
    await page.route(API, async (r: Route) => { const b = r.request().postDataJSON() as J; if (b.action !== "admExExtractStart") return r.continue(); sent = b; return r.fulfill({ json: { ok: true, job_id: "x" } }); });
    await auto.getByRole("button", { name: /문장 모으기 다시 하기$/ }).click();
    await page.getByRole("dialog", { name: "문장 모으기 시작" }).locator(".btn.pri").click();
    await expect.poll(() => [sent?.file_id, sent?.redo]).toEqual([f.id, true]);
  } finally {
    await db`delete from core.jobs where id = ${j.id}`;
    await db`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
    await db`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and version = 9999`;
  }
});

test("합격 사례 [원본 보기]: 학생 생기부를 창 안에 그림(브라우저 PDF 보기 설정과 상관없이)", async ({ page }) => {
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  const url = `${WEB}/__fake_pdf/case.pdf`;
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(2), headers: { "x-frame-options": "DENY", "access-control-allow-origin": "*" } }));
  await page.route(API, async (r: Route) => ((r.request().postDataJSON() as J).action === "admExFileUrl" ? r.fulfill({ json: { ok: true, url, seconds: 600 } }) : r.continue()));
  await page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격가/ }).getByRole("button", { name: "원본 보기" }).click();
  const dlg = page.getByRole("dialog", { name: "합격한 학생 생기부 원본 — 과학고 최종 합격" });
  const doc = dlg.getByRole("document", { name: "합격한 학생 생기부 원본" });
  await expect(doc).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(doc.getByRole("img")).toHaveCount(2);
  await expect(doc.getByRole("img", { name: "1쪽 / 2쪽" })).toHaveAttribute("data-drawn", "1");
  await expect(dlg.getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", url);
  // [내려받기]: 누를 때 이름 붙인 주소를 따로 받아 그 주소로 받는다(받는 이름은 서버가 정함 — admission_exemplar_test)
  await page.route(`${WEB}/__fake_pdf/case.pdf?download=1`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(1), headers: { "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent("[생기부] 가상합격가 가상중 과학고 최종 합격.pdf") } }));
  await page.route(API, async (r: Route) => { const b = r.request().postDataJSON() as J; return b.action === "admExFileUrl" && b.download === true ? r.fulfill({ json: { ok: true, url: `${url}?download=1`, seconds: 600 } }) : r.fallback(); });
  const got = page.waitForEvent("download");
  await dlg.getByRole("button", { name: "내려받기" }).click();
  expect((await got).suggestedFilename().normalize("NFC")).toMatch(/생기부. 가상합격가 가상중 과학고 최종 합격\.pdf$/);
  await expect(dlg, "창은 그대로").toBeVisible();
  await widths(page, "합격한 학생 생기부 원본", "02_합격사례_원본");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
});

test("합격 사례 [원본 보기]: 그리지 못하면 쉬운 글과 [새 창으로 열기]만(영어 오류 글은 보이지 않음)", async ({ page }) => {
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  const url = `${WEB}/__fake_pdf/broken.pdf`;
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: "PDF 가 아닌 가상 글", headers: { "access-control-allow-origin": "*" } }));
  await page.route(API, async (r: Route) => ((r.request().postDataJSON() as J).action === "admExFileUrl" ? r.fulfill({ json: { ok: true, url, seconds: 600 } }) : r.continue()));
  await page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격가/ }).getByRole("button", { name: "원본 보기" }).click();
  const dlg = page.getByRole("dialog", { name: "합격한 학생 생기부 원본 — 과학고 최종 합격" });
  const doc = dlg.getByRole("document", { name: "합격한 학생 생기부 원본" });
  await expect(doc).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(doc.getByRole("alert")).toHaveText("원본을 창 안에 그리지 못했습니다. 새 창으로 열기");
  await expect(doc.getByRole("alert").getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", url);
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
});

// 읽기를 기다린 뒤 창을 여는 단추를 빨리 두 번 누르면 같은 창이 두 번 열려 겹쳤다(PR 389 보고 흠 1). 읽기는 다시 누름을 막지 않으므로(net.ts)
//   같은 제목의 창이 이미 열려 있으면 공용 창(dialog.ts mount)이 또 열지 않는다. 원본 주소 읽기를 붙잡아 두 번 누른 뒤 풀어 늘 같은 결과로 본다
test("합격 사례 [원본 보기]: 원본 주소를 받는 동안 두 번 누르면 창은 하나(같은 창 두 번 열림 막기 — 공용 창)", async ({ page }) => {
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  const url = `${WEB}/__fake_pdf/case.pdf`;
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(1), headers: { "access-control-allow-origin": "*" } }));
  let release!: () => void;
  const gate = new Promise<void>((ok) => { release = ok; });
  let asked = 0;
  await page.route(API, async (r: Route) => {
    if ((r.request().postDataJSON() as J).action !== "admExFileUrl") return r.continue();
    asked++;
    await gate;
    return r.fulfill({ json: { ok: true, url, seconds: 600 } });
  });
  const btn = page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격가/ }).getByRole("button", { name: "원본 보기" });
  await btn.click();
  await btn.click();
  await expect.poll(() => asked).toBeGreaterThan(0);
  release();
  const dlg = page.getByRole("dialog", { name: "합격한 학생 생기부 원본 — 과학고 최종 합격" });
  await expect(dlg).toHaveCount(1);
  await page.waitForTimeout(800); // 두 번째 누름의 응답까지 받은 뒤에도 하나
  await expect(dlg).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0); // 겹친 창이 남지 않음
});

test("[합격한 학생 목록에 넣기]: 몇 명인지 먼저 묻고 등록 → 자동 사례가 늘고 단추는 사라짐(채울 학생 0명) · 등록 전 줄에는 생기부 없는 학생만", async ({ page }) => {
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  await page.getByRole("button", { name: "합격한 학생 목록에 넣기" }).click();
  const ask = page.getByRole("dialog", { name: "합격한 학생 목록에 넣기" });
  await expect(ask).toContainText("이 목록에 없는 학생 1명을 합격한 학생 목록에 등록합니다.");
  await expect(ask).toContainText("생기부가 없는 1명은 생기부를 올리면 자동으로 등록됩니다.");
  await ask.getByRole("button", { name: "등록" }).click();
  await expect(page.locator("#toasts")).toContainText("1명을 합격한 학생 목록에 등록했습니다.");
  await expect(page.getByRole("group", { name: "빠른 거름" }).getByRole("button")).toHaveText(["전체4", "등록 전1", "문장 모으기 전2"]);
  await expect(page.getByRole("button", { name: "합격한 학생 목록에 넣기" }), "채울 학생이 0명이면 단추를 그리지 않음").toHaveCount(0);
  await expect(page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격나/ })).toContainText("생기부 없음");
  await expect(page.getByRole("table", { name: "합격한 학생 목록" }).getByRole("row", { name: /가상합격다/ })).toContainText("문장 모으기 전");
});

test("올리기·진단 기록(입력): 올린 생기부 줄 · 학생 이름 찾기 · 실패만 · 기간", async ({ page }) => {
  await open(page, "cs-ed@test.kr", "/#/weiz/record/reclog");
  await expect(tabs(page).filter({ hasText: "지난 작업 보기" })).toHaveClass(/on/);
  const t = page.getByRole("table", { name: "지난 작업 보기" });
  await expect(t.getByRole("row", { name: /가상합격가/ })).toContainText("올림");
  // 학생 이름은 글(링크 아님) — 줄을 누르면 그 학생 화면(생기부 진단 · 합격 사례 목록과 같은 꼴, 항목 169)
  await expect(t.getByRole("link", { name: "가상합격가" })).toHaveCount(0);
  await t.getByRole("row", { name: /가상합격가/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/record/${S.A}(\\?.*)?$`));
  await page.goBack();
  await expect(t.getByRole("row", { name: /가상합격가/ }).first()).toBeVisible();
  await page.getByLabel("학생 이름 검색").fill("가상합격다");
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("학생 이름 검색").fill("");
  await widths(page, "지난 작업 보기", "03_올리기진단기록");
  await page.getByLabel("실패만").check();
  await expect(t).toContainText("이 기간에 실패한 기록이 없습니다.");
  await page.getByLabel("기간").selectOption("7");
  await expect(t).toContainText("이 기간에 실패한 기록이 없습니다.");
});

test("올리기·진단 기록(센터 하나만 맡은 입력): 그 센터 학생 줄만 보임 · 1707·390 사진(총괄 사진 판정 27·28번용)", async ({ page, request }) => {
  const cens = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz").map((c) => Number(c.id));
  expect(cens.length, "작업공간 A 의 센터 둘 이상(센터 범위 시험)").toBeGreaterThanOrEqual(2);
  // 가상합격가 = 첫 센터, 가상합격다 = 둘째 센터(시험 DB 의 가상 학생만)
  await db`update people.students set center_id = ${cens[0]} where id = ${S.A}`;
  await db`update people.students set center_id = ${cens[1]} where id = ${S.C}`;
  const e = "cs-c1@test.kr";
  await token(request, e, "센터입력");
  await call(request, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "editor", center_ids: [cens[0]] }] });
  await open(page, e, "/#/weiz/record/reclog");
  const t = page.getByRole("table", { name: "지난 작업 보기" });
  await expect(t.getByRole("row", { name: /가상합격가/ })).toContainText("올림");
  await expect(t.getByRole("row", { name: /가상합격다/ }), "다른 센터 학생 줄은 안 보임").toHaveCount(0);
  await widths(page, "올리기·진단 기록(센터 제한)", "04_올리기진단기록_센터제한");
});

test("다시 들어오면 새로 읽음: 합격 사례를 본 뒤 지원·합격에서 최종 합격을 고르고 메뉴로 돌아오면 그 학생 자동 사례 줄이 보임(새로 고치지 않아도)", async ({ page }) => {
  const [s] = await db`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상합격라', '가상별중') returning id::text as id`;
  const [t] = await db`insert into people.student_tracks (student_id, track, school_year) values (${s.id}, 'sci', 2028) returning id`;
  await db`insert into admission.targets (track_id, school_name) values (${t.id}, '가상과고')`;
  await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${s.id}, 'ALL', ${s.id + "/ALL.pdf"}, '[생기부] 가상.pdf', ${`가상합격라 ${DOC}`})`;
  await open(page, "cs-ad@test.kr", "/#/weiz/record/cases");
  const list = page.getByRole("table", { name: "합격한 학생 목록" });
  await expect(list.getByRole("row", { name: /가상합격가/ })).toBeVisible();
  await expect(list.getByRole("row", { name: /가상합격라/ })).toHaveCount(0);
  await page.goto("/#/weiz/apply");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "과학고" }).click(); // 영재학교 지원 학생이 있어 처음 탭은 영재학교
  for (const [k, col] of [["1차", "result_1st"], ["2차", "result_2nd"], ["최종", "result_final"]]) {
    await page.getByLabel(`가상합격라 과학고 ${k} 합불`).selectOption("합");
    // 한 칸씩 서버 저장을 기다린 뒤 다음 칸(바로 이어 고르면 같은 줄 ver 가 겹쳐 409)
    await expect.poll(async () => (await db`select p.${db(col)} as v from admission.profiles p join people.student_tracks t on t.id = p.track_id where t.student_id = ${s.id}`)[0]?.v, { message: `${k} 저장` }).toBe("합");
  }
  await expect.poll(async () => (await db`select count(*)::int as n from admission.exemplar_files f join people.student_tracks t on t.id = f.track_id where t.student_id = ${s.id} and f.source = 'auto'`)[0].n, { message: "최종 합격 저장 → 자동 등록(서버)" }).toBe(1);
  await page.goto("/#/weiz/record/cases"); // 같은 문서 안 주소 바꿈(메뉴를 누른 것과 같음 — 새로 고침 아님)
  await expect(list.getByRole("row", { name: /가상합격라/ })).toContainText("과학고 최종 합격");
});
