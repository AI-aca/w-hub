// 홈 '생기부 · 진단할 학생'(항목 117 검수 낮음 5): 두 작업공간에서 숫자 카드(있을 때 — 작업공간 A 원장은 카드 4장 상한에 밀려 없음)와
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
import { addPromptsSql, PROMPTS_A } from "./ai_prompts";
import { fakePdf } from "./fake_pdf";
import { gradeYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`); // 가짜 AI 키(진단 단추가 켜지게 — 진단 시작은 page.route 가짜 응답)
  sql(addPromptsSql("weiz", PROMPTS_A)); // AI 잠금(키 + 지시문)을 푸는 지어낸 지시문 — 다른 시험 파일에 기대지 않게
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
const todo = (page: Page) => page.getByRole("region", { name: "생기부 · 진단할 학생" });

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
      values ('${id}', 'C', '${id}/1_C_wait.pdf', '[생기부] 가상.pdf', 1000, '가상 생기부 글자 ${n} 가상대기중', now(), 'owner@test.kr', now())`);
    if (n === "가상대기진") sql(`insert into admission.diagnoses (student_id, engine, stage, total, gate_status) values ('${id}', '${ws === "weiz" ? "record" : "foreign"}', 'C', 150, '${ws === "weiz" ? "pass" : ""}')`);
  }
});

for (const [ws, want, all] of [["weiz", 2, 4], ["yonsei", 3, 4]] as [string, number, number][]) {
  test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"}: 진단 전 ${want}명 = 홈에서 간 생기부 목록 줄 수 · 조건 줄 '진단 전' · [거르기 풀기]`, async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/home`);
    await expect(todo(page).locator(".ht-n")).toHaveText(`${want}명`); // 묶음 머리의 수 = 그 묶음의 전체 학생 수
    // 같은 곳으로 가는 숫자 카드는 두지 않음(항목 117 공용 틀 — 그 목록으로 가는 길은 묶음 하나). '모두 보기'는 다 못 보인 줄이 있을 때만, 아니면 같은 주소로 바로
    await expect(page.locator(".hm-prog a.pg-one", { hasText: "진단 전" })).toHaveCount(0);
    const more = todo(page).locator("a.ht-more");
    if (want > await todo(page).locator(".ht-list li:not([hidden])").count()) await more.click();
    else { await expect(more).toHaveCount(0); await page.goto(`/#/${ws}/record?g=none&y=all`); }
    await expect(page).toHaveURL(new RegExp(`#/${ws}/record\\?(?=(.*&)?g=none)(?=(.*&)?y=all)`));
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(rows(page)).toHaveCount(want);
    await expect(page.locator(".cond .cond-v")).toContainText("진단할 학생");
    await page.locator(".cond").getByRole("button", { name: "조건 풀기" }).click();
    await expect(rows(page)).toHaveCount(all);
    await expect(page.locator(".cond").getByRole("button", { name: "조건 풀기" })).toHaveCount(0);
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
    if (ws === "weiz") { // 반영 학기는 '조건 더 고르기' 안(항목 117 — 접혀 있어도 고른 값은 걸림)
      const more = page.locator(".cond button.adm-more");
      if ((await more.getAttribute("aria-expanded")) === "false") await more.click();
      await page.locator(".cond").getByLabel("반영 학기").selectOption("C");
    }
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
    await expect(page.locator(".cond .cond-v")).toContainText(ws === "weiz" ? "중2 2학기까지" : "진단할 학생");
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
  // 칸은 거름과 상관없이 같음 — [생기부 올리기] · [진단하기] 칸, 못 하는 줄은 '-'(총괄 msg_8a37a6466e00 1). 다시 올리기는 학생 화면에만
  await expect(row("가상대기가").locator('[data-act="record-diag"]')).toBeVisible();
  await expect(row("가상대기가").locator('[data-act="record-diag"]')).not.toHaveClass(/\bpri\b/);
  await expect(row("가상대기가").locator('[data-act="record-up"]')).toHaveCount(0);
  await expect(row("가상대기가").locator('[data-act="record-file"]')).toBeVisible();
  await expect(row("가상대기다").locator('[data-act="record-up"]')).toBeVisible();
  await expect(row("가상대기다").locator('[data-act="record-up"]')).not.toHaveClass(/\bpri\b/);
  await expect(row("가상대기다").locator('[data-act="record-diag"]')).toHaveCount(0);
  await expect(row("가상대기다").locator('[data-act="record-file"]')).toHaveCount(0);
  await row("가상대기가").locator('[data-act="record-diag"]').click();
  await expect(page.locator("#toasts")).toContainText("진단을 시작했습니다");
  await expect(page).toHaveURL(/#\/weiz\/record\/[0-9a-f-]{36}(\?.*)?$/);
  expect(started.map((b) => [b.diagnose, b.record_file_id > 0])).toEqual([[true, true]]);
  const card = page.locator(".content .card", { hasText: "올린 생기부가 있습니다" });
  await expect(card.getByRole("button", { name: "진단하기" })).toHaveClass(/\bpri\b/);
  await expect(card.getByRole("button", { name: "다시 올리기" })).not.toHaveClass(/\bpri\b/); // 학생 화면 머리(student.ts — 이름은 그 파일 담당이 고침)
});

test("작업공간 A: 390 에서는 입시 학년도가 접은 조건 줄 안 · 요약에 고른 학년도(총괄 판정 msg_2925fc00eb13 2 — 앞: 조건 줄 맨 앞 따로 한 줄, 검수 Rv162 ③) · 지원·합격 '과학고 지원' 칩 옆 짧은 글(⑧)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/apply");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".cond .cond-lead"), "넓은 화면은 왼쪽 위 칸에만").toHaveCount(0);
  await expect(page.locator(".qchips .qc-note")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  // 앞 값: 학년도 고르기가 .cond-lead(접지 않는 첫 칸)에 따로 보임. 새 값: 접은 줄 안(.cond-f) — 요약 글에 "2028학년도 입시". 까닭: 내신 390 과 같은 꼴(같은 것은 같은 모양)
  await expect(page.locator(".cond .cond-lead")).toHaveCount(0);
  await expect(page.locator(".cond .cond-v")).toContainText("2028학년도 입시");
  await page.locator(".cond .cond-sum").click();
  await expect(page.locator(".cond .cond-f").getByLabel("입시 학년도", { exact: true })).toHaveValue("2028");
});

test("작업공간 A [생기부 보기] 큰 창: 원본 PDF 를 창 안에 쪽마다 그린다(pdf.js) · 새 창 링크(앞 검수 지적 10 — 저장소는 가짜 응답)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const url = `${WEB}/__fake_pdf/rec.pdf`;
  const DOWN = "[생기부] 가상대기가(가상중).pdf";
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(1),
    headers: r.request().url().includes("download=") ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(DOWN)}` } : {} }));
  await page.route(API, async (r: Route) => { const b = r.request().postDataJSON() as J; return b.action === "admRecordUrl" ? r.fulfill({ json: { ok: true, url: b.download ? `${url}?download=1` : url } }) : r.continue(); });
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await rows(page).filter({ hasText: "가상대기가" }).locator('[data-act="record-file"]').click();
  const dlg = page.getByRole("dialog");
  // 브라우저의 PDF 보기 설정과 상관없이 창 안에 그림(시험 브라우저는 PDF 보기가 꺼져 있어도 그려져야 함) · 대체 글 없음 · 머리 [새 창으로 열기]
  const doc = dlg.getByRole("document", { name: /생기부 원본$/ });
  await expect(doc).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(doc.getByRole("img", { name: "1쪽 / 1쪽" })).toHaveAttribute("data-drawn", "1");
  await expect(dlg).not.toContainText("이 기기");
  await expect(dlg.getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", url);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/생기부보기_창_1440.png` });
  // [내려받기]: 누를 때 주소를 새로 받고(download) 받는 이름은 서버가 붙인 것
  const [got] = await Promise.all([page.waitForEvent("download"), dlg.getByRole("button", { name: "내려받기", exact: true }).click()]);
  expect(got.suggestedFilename()).toBe(DOWN);
  await expect(dlg, "받은 뒤에도 창은 그대로").toBeVisible();
  for (const [w, h] of [[1707, 897], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(dlg.getByRole("button", { name: "내려받기", exact: true })).toBeVisible();
    await page.screenshot({ path: `${OUT}/생기부보기_내려받기_${w}.png` });
  }
});

// 항목 117 E8: 줄 끝 단추·합불 고르기가 그 줄의 주된 일인 목록은 좁은 폭(767 아래)에서 학생 바로 뒤에(그리는 차례 자체 — Tab 차례도 같음). 넓은 화면은 그대로
test("390 좁은 폭 차례: 생기부 목록 [진단 결과표]·지원 결과 합불·연락처 연락처가 학생 바로 뒤 · 1440 은 그대로", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const ths = async () => (await page.locator(".content table.t thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
  const ready = () => expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.goto("/#/weiz/record");
  await ready();
  await expect.poll(async () => (await ths()).at(-1)).toBe("생기부 원본");
  await expect.poll(async () => (await ths()).slice(1, 4)).toEqual(["진단 결과표", "센터", "학교"]); // 결과표는 넓은 화면에서도 학생 바로 뒤(원장님 12-22 6번)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await ths()).slice(0, 4)).toEqual(["학생", "생기부 올리기", "진단하기", "진단 결과표"]);
  await expect(rows(page).filter({ hasText: "가상대기진" }).locator("td").nth(3).getByRole("link", { name: "결과표 보기" })).toBeVisible();
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/좁은폭차례_생기부_390.png` });
  await page.goto("/#/yonsei/apply");
  await ready();
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "지원 결과" }).click();
  await expect.poll(async () => (await ths()).slice(0, 3)).toEqual(["학생", "서류 전형", "최종 합격"]);
  await page.screenshot({ path: `${OUT}/좁은폭차례_합격링크_390.png` });
  // [연락처·담당]: 학생 → 연락처 둘 → [입시 정보](담당 강사·지원학교 등은 그 뒤)
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "연락처" }).click();
  await expect.poll(async () => (await ths()).slice(0, 4)).toEqual(["학생", "학부모 연락처", "학생 연락처", "지원학교 · 담당"]);
  await page.screenshot({ path: `${OUT}/좁은폭차례_연락처담당_390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await ths()).at(-1)).toBe("지원학교 · 담당");
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "지원 결과" }).click();
  await expect.poll(async () => (await ths()).indexOf("서류 전형")).toBeGreaterThan(2);
});

/** 올해 입시 학년도(3월 기준, 한국 시간) — 공용 고르기 범위의 처음 */
const GY = gradeYear;
// 항목 117 E5 · 총괄 msg_4e09e65cf885 4: 작업공간 B 면접 › 모의면접 일정·공통과제는 목록 화면과 같은 자리(조건 줄)의 입시 학년도 하나를 따른다. 왼쪽 목록에는 학년도 칸이 없다
test("작업공간 B 모의면접 일정·공통과제: 조건 줄 입시 학년도를 따름 · '관리 중 전체'면 가장 최근 학년도 글 · 고친 공통과제가 있으면 바꾸기 전에 물음", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const far = String(GY + 3), one = page.getByTestId("one-year");
  const yr = page.locator(".cond").getByLabel("입시 학년도", { exact: true });
  await page.goto("/#/yonsei/interview/mock");
  await expect(yr).toHaveValue("2028");
  await expect(one, "학년도를 고르면 따로 글 없음").toHaveCount(0);
  await expect(page.locator(".side").getByRole("button", { name: "+ 학생 등록" }), "왼쪽 목록에 학년도 · 학생 등록 없음").toHaveCount(0);
  await expect(page.locator(".side select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "+ 학생 등록" }), "일정 화면의 주된 단추는 [+ 날짜 추가]").toHaveCount(0);
  // 고르기가 화면 안 고르기가 고르던 학년도(올해 학년도 ~ 3년 뒤 + 자료가 있는 해)를 모두 가짐
  const vals = await yr.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(vals).toEqual(expect.arrayContaining(["", "2028", ...[0, 1, 2, 3].map((i) => String(GY + i))]));
  await yr.selectOption(far);
  await expect(page.locator(".content")).toContainText(`${far}학년도 모의면접 날짜가 없습니다`);
  await yr.selectOption("");
  await expect(one).toHaveText("입시가 안 끝난 학생 모두 — 가장 최근 2028학년도 입시를 봅니다");
  await yr.selectOption("2028");
  await page.goto("/#/yonsei/interview/assign");
  const asg = page.locator("main").getByLabel("공통과제", { exact: true }); // 왼쪽 목록 줄도 같은 이름표(aria-label)라 본문 안에서
  await expect(asg.getByRole("button", { name: "+ 과제 추가" })).toBeVisible();
  await expect(yr).toHaveValue("2028");
  await expect(asg.getByLabel("공통과제 학년도")).toHaveCount(0);
  await asg.getByRole("button", { name: "+ 과제 추가" }).click();
  await yr.selectOption(far);
  const d = page.getByRole("dialog", { name: "학년도 바꾸기" });
  await expect(d).toContainText("저장하지 않은 공통과제가 있습니다");
  await d.getByRole("button", { name: "취소" }).click();
  await expect(yr).toHaveValue("2028");
  await expect(asg.getByLabel("1번째 과제 이름")).toHaveValue("공통과제 1");
  await yr.selectOption(far);
  await d.getByRole("button", { name: "확인" }).click();
  await expect(yr).toHaveValue(far);
  await expect(asg).toContainText(`${far}학년도 입시 공통과제가 없습니다`);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".cond .cond-sum"), "좁은 화면은 목록처럼 접은 조건 줄 요약에 학년도").toContainText(`${far}학년도 입시`);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/공통과제_학년도_390.png` });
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
  const yr = page.locator(".cond").getByLabel("입시 학년도", { exact: true });
  await expect(yr).toHaveValue("2027");
  await expect(page.locator(".cond .adm-why")).toHaveText("합격 여부를 아직 안 넣은 학생 1명이 있어 이 학년도를 열었습니다");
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

for (const ws of ["weiz", "yonsei"]) {
  const A = ws === "weiz", w = A ? "작업공간 A" : "작업공간 B";
  test(`${w}: 거르기 차례는 생기부 · 지원·합격이 같음(학년도 → 지원학교 → 학급 → 그 목록만의 상태) · 진단 권한이 없으면 '진단하기' 칸 없음 · 올리기 창 주된 단추(총괄 결정 12-24)`, async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const ed = "wait-ed@test.kr";
    await request.get(`${SIGN}?email=${encodeURIComponent(ed)}&name=${encodeURIComponent("가상편집쌤")}`).then(async (r) => request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: await r.text() } }));
    await call(request, ws, "userSave", { email: ed, name: "가상편집쌤", status: "approved", memberships: [{ workspace_id: ws, area: "admission", role: "editor", center_ids: null }] });
    const open = async (p: Page, email: string, path: string) => {
      await p.setViewportSize({ width: 1707, height: 897 });
      if (!p.url().includes("#/")) { await prepare(p); await p.goto("/"); await loginAs(p, email, email); }
      await p.goto(`/#/${ws}/${path}`);
      await expect(p.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 30_000 });
      await expect(p.locator(".cond").getByLabel("지원학교")).toBeVisible();
    };
    const picks = (p: Page) => p.locator(".cond select:visible").evaluateAll((x) => x.map((e) => e.getAttribute("aria-label") ?? ""));
    const heads = async (p: Page) => (await p.locator(".content table.t thead th").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    await open(page, "owner@test.kr", "record");
    const rec = await picks(page);
    expect((await heads(page)).some((h) => h.startsWith("진단하기")), "원장은 그대로").toBe(true);
    await open(page, "owner@test.kr", "apply");
    const app = await picks(page), at = app.findIndex((x) => x === "지원학교");
    expect(at).toBeGreaterThan(0);
    expect(rec.slice(0, app.length), "두 목록의 거르기 차례").toEqual(app);
    if (!A) expect(rec.slice(at)).toEqual(["지원학교", "학급", "진단 상태"]);
    const p2 = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(p2, ed, "record");
    const hs = await heads(p2);
    expect(hs.some((h) => h.startsWith("생기부 올리기"))).toBe(true);
    expect(hs.some((h) => h.startsWith("진단하기")), "진단 권한 없음 → 칸 없음").toBe(false);
    expect(await p2.locator(".content table.t tbody tr").first().locator("td").count(), "머리와 줄의 칸 수").toBe(hs.length);
    // 작업공간 A 는 PDF 고르기가 먼저 — 고르면 그 파일이 든 올리기 창
    const chooser = A ? p2.waitForEvent("filechooser") : null;
    await p2.locator('.content [data-act="record-up"]').first().click();
    if (chooser) await (await chooser).setFiles({ name: "가상생기부.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
    await expect(p2.locator("dialog[open]").getByRole("button", { name: "올리기", exact: true })).toHaveClass(/\bpri\b/, { timeout: 15_000 });
    if (!A) { // 사진: 작업공간 이름은 가리고, 창이 다 열린 뒤에
      await p2.addStyleTag({ content: ".top .ws-switch, .top .chip.wsname { visibility: hidden }" });
      await p2.waitForTimeout(800);
      mkdirSync(OUT, { recursive: true });
      await p2.screenshot({ path: `${OUT}/편집_올리기창_B.png` });
    }
    await p2.context().close();
  });
}
