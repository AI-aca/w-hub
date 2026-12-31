// 항목 116 (나) 화면 시험(작업공간 A): 생기부 기반 예상질문의 기준(영재학교용 = 2학년 2학기까지 생기부 · 과학고용 = 3학년 1학기까지 생기부).
//   · 선생님 예상질문 탭: 한 번에 한 묶음만 · 묶음이 둘이면 기준 고르기(열람도) · 하나면 열람은 고르기 없이 기준만 알림 · 관리는 만들 기준 고르기
//     · 그 기준의 생기부가 없으면 무엇이 없는지 안내 · 학생 답·초기화 단추가 묶음을 따름
//   · 목록 [예상질문] 칸: 기준마다 한 줄 → [답 확인]이 그 기준으로 엶
//   · 학생 링크: 기준마다 [연습하기] → 그 묶음만 · 옛 과학고에서 옮긴 질문(과학고용)도 그대로
//   · PR #151: 두 학교(영재학교·과학고) 학생의 자소서 기반도 같은 기준 고르기로 학교마다 — 영재학교 자소서만 최종 제출이면 영재학교용만 만들 수 있고 과학고용은 까닭
//     · 고른 기준은 두 종류(자소서·생기부 기반)가 같이 씀(학교를 두 번 고르지 않음) · 390 에서 종류 단추가 화면 안에 여백을 두고 들어감(#153 검수 낮음 3)
//   사진: 1440 · 390 · 150%(960 폭 × 배율 1.5). 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다(묶음은 시험 DB 에 넣음).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_iqbasis`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const Y = calYear;
const js = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const qq = (n: number, sub: string) => ({ qNum: n, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: sub, mainQuestion: `가상 면접 질문 ${sub}`, intention: "가상 의도", tailQuestions: [] });
const title = (x: J) => `📝 Q${x.qNum}. [${x.mainCategory} - ${x.subCategory}] ${x.subTitle}`;
const OLD = [qq(1, "옛 과학고 하나"), qq(2, "옛 과학고 둘")], GIF = [qq(1, "영재 하나"), qq(2, "영재 둘"), qq(3, "영재 셋")];

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
async function open(page: Page, path: string, email = "owner@test.kr") {
  if ((page.viewportSize()?.width ?? 0) > 1000) await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
async function openStu(page: Page, link: string) {
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const iqUrl = (k: string) => `/#/weiz/interview/${S[k]}/${S["t" + k]}`;
const basisTabs = (page: Page) => page.getByRole("tablist", { name: "질문을 쓸 학교" });
const kindTab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name });
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });

test("준비: 영역 켜기(시험 DB 만)·열람 계정·가상 학생 셋(둘 다 지원 = 두 묶음 · 과학고만 = 옮겨 온 묶음 하나 · 영재학교만 = 묶음 없음, 3-1 생기부 없음)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_record', 1, '가상 지시문') on conflict do nothing`);
  S.owner = await token(request, "owner@test.kr", "원장");
  await token(request, "bvw@test.kr", "기준열람");
  await call(request, "userSave", { email: "bvw@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "viewer", center_ids: null }] });
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id; // 작업공간 A 의 첫 센터(이름은 쓰지 않음)
  for (const [k, n] of [["D", "가상기준둘다"], ["C", "가상기준과고"], ["G", "가상기준영재"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: Y + 1 });
  }
  const regs = (await call(request, "admList", {})).rows as J[];
  for (const k of ["D", "C", "G"]) S["t" + k] = regs.find((r) => r.student_id === S[k]).track_id;
  sql(`insert into admission.profiles (track_id, gifted_school) values (${S.tD}, '가상영재고'), (${S.tC}, ''), (${S.tG}, '가상영재고');
       insert into admission.targets (track_id, school_name) values (${S.tD}, '가상과고'), (${S.tC}, '가상과고');
       insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values ('${S.D}', 'C', '가상 2-2 생기부 가상기준둘다 가상중', now(), 'g.pdf'), ('${S.D}', 'ALL', '가상 3-1 생기부 가상기준둘다 가상중', now(), 'a.pdf'),
         ('${S.C}', 'ALL', '가상 3-1 생기부 가상기준과고 가상중', now(), 'a.pdf'), ('${S.G}', 'C', '가상 2-2 생기부 가상기준영재 가상중', now(), 'g.pdf');
       insert into admission.interviews (track_id, kind, basis, questions_json, base_version, model, created_by) values
         (${S.tD}, 'record', 'gifted', ${js(GIF)}, '생기부 분석 기준(영재학교용)', 'test-model', 'owner@test.kr'),
         (${S.tD}, 'record', '', ${js(OLD)}, '생기부 분석 기준', '', 'migration sci'),
         (${S.tC}, 'record', '', ${js(OLD)}, '생기부 분석 기준', '', 'migration sci');
       insert into admission.interview_answers (track_id, kind, basis, question_title, answer) values
         (${S.tD}, 'record', 'gifted', '${title(GIF[0])}', '가상 영재 답'), (${S.tD}, 'record', '', '${title(OLD[0])}', '가상 옛 과학고 답'),
         (${S.tC}, 'record', '', '${title(OLD[1])}', '가상 옮겨 온 답');`);
  S.linkD = (await call(request, "admLink", { track_id: S.tD })).token;
  S.linkC = (await call(request, "admLink", { track_id: S.tC })).token;
});

test("두 묶음(열람): 기준 고르기 → 한 번에 한 묶음만 · 답도 그 묶음 것 · 종류 단추에 두 묶음 개수", async ({ page }) => {
  await open(page, iqUrl("D"), "bvw@test.kr");
  await kindTab(page, /생기부로 만든/).click();
  await expect(kindTab(page, /생기부로 만든/)).toContainText("영재학교용 3개 · 과학고용 2개");
  const tabs = basisTabs(page);
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  // 처음 = 지원학교 기준 기본(둘 다 지원 → 과학고용)
  await expect(tabs.getByRole("tab", { selected: true })).toContainText("과학고용");
  await expect(page.getByLabel("질문 목록")).toContainText("옛 과학고 하나");
  await expect(page.getByLabel("질문 목록")).not.toContainText("영재 하나");
  await expect(page.getByLabel("고른 질문")).toContainText("가상 옛 과학고 답");
  // 기준 설명은 긴 문장 대신 탭에 올리면 보이는 글(항목 170)
  await expect(tabs.getByRole("tab", { name: /과학고용/ })).toHaveAttribute("title", "과학고용 = 3학년 1학기까지 생기부로 만든 예상질문");
  await tabs.getByRole("tab", { name: /영재학교용/ }).click();
  await expect(page.getByLabel("질문 목록")).toContainText("영재 하나");
  await expect(page.getByLabel("질문 목록")).not.toContainText("옛 과학고 하나");
  await expect(page.getByLabel("고른 질문")).toContainText("가상 영재 답");
  await expect(tabs.getByRole("tab", { name: /영재학교용/ })).toHaveAttribute("title", "영재학교용 = 2학년 2학기까지 생기부로 만든 예상질문");
  await expect(page.getByRole("button", { name: /질문과 답 삭제/ })).toHaveCount(0);
  await clean(page, "두 묶음 열람");
  await shot(page, "01_두묶음_영재학교용_1440");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390 에서 옆으로 밀리지 않음").toBe(true);
  await shot(page, "01_두묶음_영재학교용_390");
});

test("한 묶음(열람): 고르기 없이 기준만 알림 · 옮겨 온 옛 과학고 질문·답이 그대로", async ({ page }) => {
  await open(page, iqUrl("C"), "bvw@test.kr");
  await kindTab(page, /생기부로 만든/).click();
  await expect(basisTabs(page)).toHaveCount(0);
  await expect(page.locator(".ps-top .note[title='과학고용 = 3학년 1학기까지 생기부로 만든 예상질문']")).toHaveText("과학고용");
  await expect(page.getByLabel("질문 목록")).toContainText("옛 과학고 둘");
  await page.getByLabel("질문 목록").getByRole("button", { name: /옛 과학고 둘/ }).click();
  await expect(page.getByLabel("고른 질문")).toContainText("가상 옮겨 온 답");
  await shot(page, "02_한묶음_열람");
});

test("관리: 만들 기준 고르기 · 그 기준 생기부가 없으면 무엇이 없는지 · 지우기 단추 이름에 기준", async ({ page }) => {
  await open(page, iqUrl("G"));
  await kindTab(page, /생기부로 만든/).click();
  const tabs = basisTabs(page);
  // 영재학교만 지원 → 기본 영재학교용, 만들 수 있음
  await expect(tabs.getByRole("tab", { selected: true })).toContainText("영재학교용");
  await expect(tabs.getByRole("tab", { name: /영재학교용/ })).toContainText("아직 없음 · 지원");
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeEnabled();
  await expect(page.getByText("아직 만든 생기부(영재학교용) 예상질문이 없습니다")).toBeVisible();
  // 과학고용 = 3학년 1학기까지 생기부가 없어 무엇이 없는지 안내 · 단추 꺼짐
  await tabs.getByRole("tab", { name: /과학고용/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "읽어 둔 '3학년 1학기까지' 생기부가 없습니다" })).toBeVisible();
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeDisabled();
  await clean(page, "관리 기준 고르기");
  await shot(page, "03_관리_과학고용_생기부없음");
  await page.goto(iqUrl("D"));
  await kindTab(page, /생기부로 만든/).click();
  await basisTabs(page).getByRole("tab", { name: /영재학교용/ }).click();
  await expect(page.getByRole("button", { name: "생기부(영재학교용) 질문과 답 삭제" })).toBeVisible();
  await page.getByRole("button", { name: "생기부(영재학교용) 질문과 답 삭제" }).click();
  const d = page.getByRole("dialog", { name: "생기부(영재학교용) 질문과 답 삭제" });
  await expect(d).toContainText("질문 3개 · 학생 답 1개");
  await d.getByRole("button", { name: "취소" }).click();
});

test("목록 [예상질문] 칸: 위 탭 [영재학교 | 과학고]마다 그 기준 한 묶음(항목 170) → [답 확인]이 그 기준으로 엶 · 학교 하나만 지원한 학생은 그 탭에만", async ({ page }) => {
  await open(page, "/#/weiz/interview", "bvw@test.kr");
  // 영재학교 탭(처음): 영재학교용 묶음만 · 과학고만 지원한 학생은 없음
  await expect(page.locator(".head .tabs").getByRole("tab", { selected: true })).toHaveText("영재학교");
  // 열람: [질문] 칸은 단추 없이 '만듦' · '아직 없음'(찾기 시험 A32) · [답] 칸은 묶음이 있을 때만 [답 확인](총괄 msg_4dddd61655c8). 어느 기준 묶음인지는 아래 [답 확인]이 여는 기준으로 본다
  const ans = (who: string) => row(page, who).locator("td").last(); // [학생 답] = 끝 칸
  // 칸 번호 대신 표 머리 이름으로 찾는다(수학 · 과학 선생님 칸이 나뉘어 번호가 밀렸다)
  const colOf = async (who: string, head: RegExp) => row(page, who).locator("td").nth((await page.locator(".content table.t thead th").allTextContents()).findIndex((h) => head.test(h.trim())));
  await expect(await colOf("가상기준둘다", /질문(?! 수)/)).toHaveText("만듦"); // 열람: 단추 대신 뜻(찾기 시험 A32)
  await expect(ans("가상기준둘다").locator('[data-act="iq-answers"]')).toBeVisible();
  await expect(ans("가상기준영재"), "영재학교용 묶음 없음").toHaveText("");
  await expect(row(page, "가상기준과고")).toHaveCount(0);
  await shot(page, "04_목록_두묶음");
  // 과학고 탭: 과학고용 묶음만 · 영재학교만 지원한 학생은 없음
  await page.locator(".head .tabs").getByRole("tab", { name: "과학고" }).click();
  await expect(ans("가상기준과고").locator('[data-act="iq-answers"]')).toBeVisible();
  await expect(row(page, "가상기준영재")).toHaveCount(0);
  await ans("가상기준둘다").locator('[data-act="iq-answers"]').click();
  await expect(page).toHaveURL(new RegExp(`/interview/${S.D}/${S.tD}(\\?.*)?$`));
  await expect(basisTabs(page).getByRole("tab", { selected: true })).toContainText("과학고용");
  // 영재학교 탭의 [답 확인] = 영재학교용(이미 연 학생 — 바로 바뀜)
  await page.goto("/#/weiz/interview?kind=gifted");
  await ans("가상기준둘다").locator('[data-act="iq-answers"]').click();
  await expect(page).toHaveURL(new RegExp(`/interview/${S.D}/${S.tD}(\\?.*)?$`));
  await expect(basisTabs(page).getByRole("tab", { selected: true })).toContainText("영재학교용");
});

test("학생 링크: 기준마다 [연습하기] → 그 묶음만 · 저장도 그 묶음 · 옮겨 온 질문도 그대로", async ({ page }) => {
  await openStu(page, S.linkD);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "예상질문 연습", exact: true }).click();
  const card = page.getByLabel("내 예상질문 연습");
  await expect(card.getByRole("button", { name: "연습하기" })).toHaveCount(2);
  await expect(card).toContainText("영재학교용 3문항");
  await expect(card).toContainText("과학고용 2문항");
  await shot(page, "05_학생_두묶음");
  await card.getByRole("button", { name: "연습하기" }).first().click();
  await expect(page.getByRole("heading", { name: /^생기부\(영재학교용\) 예상 질문 연습$/ })).toBeVisible();
  await expect(page.getByLabel("질문 목록")).toContainText("영재 셋");
  await expect(page.getByLabel("질문 목록")).not.toContainText("옛 과학고");
  await page.getByLabel("질문 목록").getByRole("button", { name: /영재 둘/ }).click();
  await page.getByLabel("내 답").fill("가상 영재 둘 답");
  await page.getByRole("button", { name: "답 저장" }).click();
  await page.getByRole("dialog", { name: "답 저장" }).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts")).toContainText("저장했습니다");
  await shot(page, "06_학생_영재학교용_연습");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390 에서 옆으로 밀리지 않음").toBe(true);
  await shot(page, "06_학생_영재학교용_연습_390");
  // 과학고용 묶음 답은 그대로(같은 열쇠로 섞이지 않음)
  const ans = ((await call(page.request, "admIqGet", { track_id: S.tD })).answers as J[]).map((x) => `${x.basis}:${x.answer}`).sort();
  expect(ans).toEqual([":가상 옛 과학고 답", "gifted:가상 영재 답", "gifted:가상 영재 둘 답"]);
  // 과학고만(옮겨 온 묶음 하나): [연습하기] 하나 · 옛 답이 보임
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStu(page, S.linkC);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "예상질문 연습", exact: true }).click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  await expect(page.getByRole("heading", { name: /생기부\(과학고용\)/ })).toBeVisible();
  await page.getByLabel("질문 목록").getByRole("button", { name: /옛 과학고 둘/ }).click();
  await expect(page.getByLabel("내 답")).toHaveValue("가상 옮겨 온 답");
});

test("150%: 예상질문 탭 두 묶음(1440 화면을 1.5배)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1.5, locale: "ko-KR", baseURL: `${WEB}/` });
  const page = await ctx.newPage();
  await open(page, iqUrl("D"), "bvw@test.kr");
  await kindTab(page, /생기부로 만든/).click();
  await expect(basisTabs(page).getByRole("tab")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, "07_두묶음_150");
  await ctx.close();
});

// PR #151: 자소서 기반 '최종 제출이어야 만듦'이 고른 학교를 본다 — 기준 고르기 하나(생기부 기반과 같이 씀)
const psTabs = (page: Page) => page.getByRole("tablist", { name: "질문을 쓸 학교" });
test("두 학교 자소서 기반: 영재학교 자소서만 최종 제출 → 영재학교용만 만들 수 있음 · 과학고용은 까닭 · 기준 고르기 하나 · 390 종류 단추 여백", async ({ page }) => {
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_ps', 1, '가상 지시문') on conflict do nothing;
       update admission.profiles set essay_status = '작성중', gifted_essay_status = '최종제출' where track_id = ${S.tD};`);
  await open(page, iqUrl("D"));
  await kindTab(page, /자소서로 만든/).click();
  const tabs = psTabs(page);
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await expect(tabs.getByRole("tab", { name: /영재학교용/ })).toContainText("아직 없음 · 최종 제출");
  await expect(tabs.getByRole("tab", { name: /과학고용/ })).toContainText("아직 없음 · 작성중");
  // 과학고용: 과학고 자소서가 제출 전 → 까닭 · [만들기] 꺼짐
  await tabs.getByRole("tab", { name: /과학고용/ }).click();
  await expect(tabs.getByRole("tab", { name: /과학고용/ })).toHaveAttribute("title", "과학고용 = 가상과고 자소서로 만든 예상질문");
  await expect(page.getByRole("status").filter({ hasText: "가상과고 자소서가 최종 제출 전입니다(지금 작성중). [자소서] 탭에서 최종 제출해 주세요." })).toBeVisible();
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeDisabled();
  await shot(page, "08_두학교_자소서기반_과학고용_까닭");
  // 영재학교용: 영재학교 자소서가 최종 제출 → 만들 수 있음(까닭 없음)
  await tabs.getByRole("tab", { name: /영재학교용/ }).click();
  await expect(tabs.getByRole("tab", { name: /영재학교용/ })).toHaveAttribute("title", "영재학교용 = 가상영재고 자소서로 만든 예상질문");
  await expect(page.getByRole("status").filter({ hasText: "최종 제출 전입니다" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeEnabled();
  await expect(page.getByText("아직 만든 자소서(영재학교용) 예상질문이 없습니다")).toBeVisible();
  await clean(page, "두 학교 자소서 기반");
  await shot(page, "09_두학교_자소서기반_영재학교용_1440");
  // 기준 고르기는 하나: 생기부 기반으로 가도 영재학교용 그대로
  await kindTab(page, /생기부로 만든/).click();
  await expect(basisTabs(page).getByRole("tab", { selected: true })).toContainText("영재학교용");
  // 만든 뒤(가상 묶음을 DB 에 넣음): 종류 단추에 두 기준 개수 · 390 에서 종류 단추가 화면 안(오른쪽 여백)
  sql(`insert into admission.interviews (track_id, kind, basis, questions_json, base_version, model, created_by) values (${S.tD}, 'ps', 'gifted', ${js(GIF)}, '자소서 최신버전(영재학교용)', 'test-model', 'owner@test.kr');
       insert into admission.interviews (track_id, kind, basis, questions_json, base_version, model, created_by) values (${S.tD}, 'ps', '', ${js(OLD)}, '자소서 최신버전', 'test-model', 'owner@test.kr');`);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(kindTab(page, /자소서로 만든/)).toContainText("영재학교용 3개 · 과학고용 2개");
  await page.setViewportSize({ width: 390, height: 844 });
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  const edge = await kinds.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, w: window.innerWidth }; });
  expect(edge.right, `390 종류 단추 오른쪽 끝 ${JSON.stringify(edge)}`).toBeLessThanOrEqual(edge.w - 8);
  expect(edge.left).toBeGreaterThanOrEqual(8);
  for (const t of await kinds.getByRole("tab").all()) {
    expect(await t.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "단추 글이 단추 밖으로 넘치지 않음").toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390 에서 옆으로 밀리지 않음").toBe(true);
  await shot(page, "10_두학교_종류단추_390");
  // 학생 링크: 자소서 기반도 기준마다 [연습하기](영재학교용 먼저)
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStu(page, S.linkD);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "예상질문 연습", exact: true }).click();
  const card = page.getByLabel("내 예상질문 연습");
  await expect(card.getByRole("button", { name: "연습하기" })).toHaveCount(4);
  await card.getByRole("button", { name: "연습하기" }).nth(2).click();
  await expect(page.getByRole("heading", { name: /^자소서\(영재학교용\) 예상 질문 연습$/ })).toBeVisible();
  await expect(page.getByLabel("질문 목록")).toContainText("영재 하나");
  await page.getByLabel("내 답").fill("가상 영재 자소서 답");
  await page.getByRole("button", { name: "답 저장" }).click();
  await page.getByRole("dialog", { name: "답 저장" }).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts")).toContainText("저장했습니다");
  const ans = ((await call(page.request, "admIqGet", { track_id: S.tD })).answers as J[]).filter((x) => x.kind === "ps").map((x) => `${x.basis}:${x.answer}`);
  expect(ans).toEqual(["gifted:가상 영재 자소서 답"]);
  await shot(page, "11_학생_자소서기반_영재학교용");
});
