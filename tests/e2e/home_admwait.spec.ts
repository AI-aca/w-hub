// 홈 '진단 전 입시 학생'(항목 117 검수 낮음 5): 두 작업공간에서 숫자 카드(있을 때 — 작업공간 A 원장은 카드 4장 상한에 밀려 없음)와
//   지금 바로 할 일 묶음의 수 = 그 [모두 보기 ›]·카드로 닿은 생기부 목록의 줄 수.
//   닿은 목록은 조건 줄에 '진단 전'이 보이고 [거르기 풀기]로 모두 보기. 작업공간 A = 생기부 파일을 올렸는데 진단이 없는 학생,
//   작업공간 B = 진단이 없는 학생 모두(서버 core/home.ts admission 과 같은 조건). 자료는 모두 가상(이름·학교). 입시 영역은 이 시험 DB 에서만 켠다.
// 검수 Rv162 ①: 생기부 목록에서 고른 그 목록만의 거름(A 반영 학기 · B 진단 상태)은 자소서·면접·지원·합격 목록에 걸리지 않는다(줄 수 = 거르기 전, 주소에도 없음).
//   생기부 목록으로 돌아오면 그 목록의 거름은 그대로(목록마다 따로 기억).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`); // 가짜 AI 키(진단 단추가 켜지게 — 진단 시작은 page.route 가짜 응답)
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id in ('weiz', 'yonsei')`));
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? "test-results/shots"}/home_admwait`;

async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const rows = (page: Page) => page.locator(".content table.t tbody tr").filter({ hasText: "가상대기" });
const card = (page: Page) => page.locator(".home a.kpi", { has: page.locator(".k", { hasText: /^진단 전 입시 학생$/ }) });
const todo = (page: Page) => page.getByRole("region", { name: "진단 전 입시 학생" });

test("준비: 두 작업공간에 가상 입시 학생(A: 파일만 둘 · 파일 없음 하나 · 진단 하나, B: 진단 없음 셋 · 진단 하나)", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "weiz", "me")).centers as J[];
  for (const [ws, n, withFile] of [["weiz", "가상대기가", true], ["weiz", "가상대기나", true], ["weiz", "가상대기다", false],
    ["yonsei", "가상대기라", false], ["yonsei", "가상대기마", false], ["yonsei", "가상대기바", true], ["weiz", "가상대기진", true], ["yonsei", "가상대기진", true]] as [string, string, boolean][]) {
    const cid = centers.find((c) => c.workspace_id === ws).id;
    const id = (await call(request, ws, "studentSave", { name: n, center_id: cid, school_name: "가상대기중학교" })).id;
    await call(request, ws, "studentTrackSave", { student_id: id, school_year: 2028 });
    if (withFile) sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
      values ('${id}', 'C', '${id}/1_C_wait.pdf', '[생기부] 가상.pdf', 1000, '가상 생기부 글자', now(), 'owner@test.kr', now())`);
    if (n === "가상대기진") sql(`insert into admission.diagnoses (student_id, engine, stage, total, gate_status) values ('${id}', '${ws === "weiz" ? "record" : "foreign"}', 'C', 150, '${ws === "weiz" ? "pass" : ""}')`);
  }
});

for (const [ws, want, all] of [["weiz", 2, 4], ["yonsei", 3, 4]] as [string, number, number][]) {
  test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"}: 진단 전 ${want}명 = 홈에서 간 생기부 목록 줄 수 · 조건 줄 '진단 전' · [거르기 풀기]`, async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/home`);
    await expect(todo(page)).toContainText(`${want}명`); // 학생 수 = 위 카드와 같은 세는 말
    if (ws === "yonsei") {
      await expect(card(page).locator(".v")).toContainText(String(want));
      await expect(card(page)).toHaveAttribute("href", `#/${ws}/record?g=none&y=all`);
    } else await expect(card(page), "작업공간 A 원장 홈은 카드 4장 상한에 밀림").toHaveCount(0);
    await todo(page).getByRole("link", { name: "모두 보기 ›" }).click();
    await expect(page).toHaveURL(new RegExp(`#/${ws}/record\\?(?=(.*&)?g=none)(?=(.*&)?y=all)`));
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(rows(page)).toHaveCount(want);
    await expect(page.locator(".cond .cond-v")).toContainText("진단 전");
    await page.locator(".cond").getByRole("button", { name: "거르기 풀기" }).click();
    await expect(rows(page)).toHaveCount(all);
    await expect(page.locator(".cond").getByRole("button", { name: "거르기 풀기" })).toHaveCount(0);
    await expect(page).not.toHaveURL(/g=none/);
  });
}

for (const ws of ["weiz", "yonsei"]) {
  test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"}: 생기부 목록만의 거름은 자소서·면접·지원·합격 줄 수를 바꾸지 않는다(검수 Rv162 ①)`, async ({ page }) => {
    test.setTimeout(90_000);
    await prepare(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/record`);
    const grp = page.locator(".top .menu .mgrp");
    const go = async (name: string) => {
      await grp.getByRole("link", { name, exact: true }).click();
      await expect(grp.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
    };
    const menus = ["자소서", "면접", "지원·합격"];
    const before: Record<string, number> = {};
    for (const m of menus) { await go(m); before[m] = await rows(page).count(); expect(before[m], `${m} 목록에 가상 학생이 있음`).toBeGreaterThan(0); }
    await go("생기부");
    await expect(rows(page)).toHaveCount(4);
    // A = 반영 학기 '2-2까지'(진단한 한 명) · B = 진단 상태 '진단 전'(셋)
    if (ws === "weiz") await page.locator(".cond").getByLabel("반영 학기").selectOption("C");
    else await page.locator(".cond").getByLabel("진단 상태").selectOption("none");
    const narrow = ws === "weiz" ? 1 : 3;
    await expect(rows(page)).toHaveCount(narrow);
    for (const m of menus) {
      await go(m);
      await expect(rows(page), `${m}: 줄 수 = 거르기 전`).toHaveCount(before[m]);
      await expect(page, `${m}: 주소에 생기부 목록 거름 없음`).not.toHaveURL(/[?&](g|t|w)=/);
    }
    await go("생기부");
    await expect(rows(page), "생기부 목록의 거름은 그대로").toHaveCount(narrow);
    await expect(page.locator(".cond .cond-v")).toContainText(ws === "weiz" ? "반영 학기 거름" : "진단 전");
  });
}

test("작업공간 A 생기부 목록: 파일만 있고 진단 전 = 주된 [진단하기](올린 파일로 바로)·보조 [다시 올리기] · 파일 없음 = [생기부 올리기]·'원본 없음' · 학생 화면 머리도 같은 나눔(검수 Rv162 ②⑦)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const started: J[] = [];
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admDiagStart") { started.push(b); return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000003" } }); }
    return r.continue();
  });
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const row = (n: string) => rows(page).filter({ hasText: n });
  // 줄마다 놓이는 단추라 주 단추 색 없음(화면 기준 '주 단추 하나', 다섯째 묶음)
  await expect(row("가상대기가").getByRole("button", { name: "진단하기" })).toBeVisible();
  await expect(row("가상대기가").getByRole("button", { name: "진단하기" })).not.toHaveClass(/\bpri\b/);
  await expect(row("가상대기가").getByRole("button", { name: "다시 올리기" })).not.toHaveClass(/\bpri\b/);
  await expect(row("가상대기가").getByRole("button", { name: "생기부 올리기" })).toHaveCount(0);
  await expect(row("가상대기가").getByRole("link", { name: "생기부 보기" })).toBeVisible();
  await expect(row("가상대기다").getByRole("button", { name: "생기부 올리기" })).toBeVisible();
  await expect(row("가상대기다").getByRole("button", { name: "생기부 올리기" })).not.toHaveClass(/\bpri\b/);
  await expect(row("가상대기다").getByRole("button", { name: "진단하기" })).toHaveCount(0);
  await expect(row("가상대기다")).toContainText("원본 없음");
  await row("가상대기가").getByRole("button", { name: "진단하기" }).click();
  await expect(page.locator("#toasts")).toContainText("진단을 시작했습니다");
  await expect(page).toHaveURL(/#\/weiz\/record\/[0-9a-f-]{36}(\?.*)?$/);
  expect(started.map((b) => [b.diagnose, b.record_file_id > 0])).toEqual([[true, true]]);
  const card = page.locator(".content .card", { hasText: "올린 생기부가 있습니다" });
  await expect(card.getByRole("button", { name: "진단하기" })).toHaveClass(/\bpri\b/);
  await expect(card.getByRole("button", { name: "다시 올리기" })).not.toHaveClass(/\bpri\b/);
});

test("작업공간 A: 390 에서는 입시 학년도가 조건 줄 맨 앞(검수 Rv162 ③) · 지원·합격 '과학고 지원' 칩 옆 짧은 글(⑧)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/apply");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".cond .cond-lead"), "넓은 화면은 왼쪽 위 칸에만").toHaveCount(0);
  await expect(page.locator(".qchips .qc-note")).toHaveText("영재학교 최종 합격 학생은 뺌");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const lead = page.locator(".cond .cond-lead").getByLabel("입시 학년도", { exact: true });
  await expect(lead).toBeVisible();
  await expect(lead).toHaveValue("2028");
  const [l, s] = await Promise.all([page.locator(".cond .cond-lead").boundingBox(), page.locator(".cond .cond-sum").boundingBox()]);
  expect(l!.y <= s!.y && (l!.y < s!.y || l!.x < s!.x), "학년도가 요약 줄 앞").toBe(true);
});

test("작업공간 A [생기부 보기] 큰 창: 원본 PDF 주소를 창 안 object 로 연다 · 새 창 링크(앞 검수 지적 10 — 저장소는 가짜 응답)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
  const url = `${WEB}/__fake_pdf/rec.pdf`;
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: pdf }));
  await page.route(API, async (r: Route) => ((r.request().postDataJSON() as J).action === "admRecordUrl" ? r.fulfill({ json: { ok: true, url } }) : r.continue()));
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await rows(page).filter({ hasText: "가상대기가" }).getByRole("link", { name: "생기부 보기" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.locator("object.bv-frame")).toHaveAttribute("data", url);
  await expect(dlg.locator(".btn", { hasText: "새 창으로 열기" })).toHaveAttribute("href", url); // 머리 단추(창 안 PDF 를 못 그리는 기기의 대신 글에도 같은 링크)
  // 시험 브라우저(헤드리스 크롬)는 PDF 보기가 꺼져 있어 object 가 주소를 부르지 않고 대신 글(새 창으로 열기)을 보인다 — 창 안에 PDF 가 그려지는지는 실제 브라우저에서만 볼 수 있다
  await expect(dlg.getByLabel(/생기부 원본$/).getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", url);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/생기부보기_창_1440.png` });
});

test("작업공간 A: 지난 학년도에 결과를 적지 않은 학생이 있으면 그 해로 열고 조건 줄에 까닭 · 결과를 적으면 최근 해로(확인 검수 Cf162 N2) · 주소에 학년도(N1)", async ({ page, request }) => {
  // 이 시험이 마지막 — 2027 학생을 넣으면 첫 학년도가 바뀌므로 앞 시험과 섞이지 않게 맨 끝에 둔다
  const cid = ((await call(request, "weiz", "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  const id = (await call(request, "weiz", "studentSave", { name: "가상지난해", center_id: cid, school_name: "가상대기중학교" })).id;
  await call(request, "weiz", "studentTrackSave", { student_id: id, school_year: 2027 });
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const yr = page.locator(".side").getByLabel("입시 학년도", { exact: true });
  await expect(yr).toHaveValue("2027");
  await expect(page.locator(".cond .adm-why")).toHaveText("결과를 적지 않은 학생 1명");
  await expect(page, "고른 학년도는 늘 주소에").toHaveURL(/[?&]y=2027(&|$)/);
  sql(`insert into admission.profiles (track_id, work_manage, result_final, created_by, updated_by)
    select t.id, true, '불', 'owner@test.kr', 'owner@test.kr' from people.student_tracks t where t.student_id = '${id}'`);
  await page.goto("/#/weiz/home");
  await page.reload(); // 화면 상태를 새로(주소에 y 가 없는 첫 진입)
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(yr).toHaveValue("2028");
  await expect(page.locator(".cond .adm-why")).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]y=2028(&|$)/);
});
