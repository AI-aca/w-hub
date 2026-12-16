// 5회차 PR 5-A 화면 시험 → 차례 4-1(뼈대 확정 3절): 학생 한 명 화면 탭 = 위 띠와 같은 이름·차례 [학생 정보]·[모의고사]·[내신]·[실전특강]·〔입시: [생기부]·[자소서]·[면접]·[지원·합격]〕 (docs/학생화면_탭_조회.md).
//   권한 조합별 탭 숨김/표시(위 띠에 없거나 묶음 null = 숨김) · 기록 없는 탭은 자리를 지키고 흐리게(기록 없음·대상 아님) · 옛 탭 주소(scores·admission·history) → 새 탭 ·
//   모의고사·내신 줄 → 그 화면 이동 · 실전특강 평가 요약 · 입시 학년도 카드(탭마다 그 일의 줄) · 머리 [바뀐 내역] 옆 창의 반 이동(A1반 → A2반)과 과정 이름 ·
//   모르는 탭 주소 안내 · 학생 정보 자동 저장 · 동시 수정(409) 고르기 · 보관 때 실전특강 반에서 함께 빼기.
//   자료는 모두 가상(이름·학교·반). 센터는 이름 대신 작업공간 A 의 첫 운영 센터 번호를 쓴다(공개 저장소).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Locator } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const WS = "weiz";
const I: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = I.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const m = (area: string, role: string) => ({ workspace_id: WS, area, role, center_ids: null });
/** 권한 조합: 학생만 / 학생 + 내신 / 학생 + 수업 */
const ACCTS: [string, string, J[]][] = [
  ["tab-v@test.kr", "학생만", [m("students", "viewer")]],
  ["tab-n@test.kr", "내신만", [m("students", "viewer"), m("scores_naesin", "viewer")]],
  ["tab-c@test.kr", "수업만", [m("students", "viewer"), m("class", "viewer")]],
];
const tabs = (page: Page) => page.locator(".head .tabs a");
/** [바뀐 내역] 옆 창(공용 history_drawer — 머리 보조 단추, 항목 117 뼈대 9절) */
const hist = (page: Page) => page.getByRole("dialog", { name: "바뀐 내역" });
/** 탭 이름만(아래 작은 한 줄 — 지금 상태·'기록 없음'·'대상 아님' — 을 뺀 글자). 작은 한 줄은 탭마다 small 로 따로 단언한다(#185·#186 검수 L5) */
const labels = (l: Locator) => l.evaluateAll((as) => as.map((a) => { const t = a.textContent ?? "", s = a.querySelector("small")?.textContent ?? ""; return (s && t.endsWith(s) ? t.slice(0, -s.length) : t).trim(); }));
/** 학생 화면이 부른 서버 동작 이름(탭 묶음을 그 탭을 열 때만 부르는지 보기) */
function calls(page: Page): string[] {
  const out: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api")) { try { out.push(String((r.postDataJSON() as J).action)); } catch { /* 몸 없음 */ } } });
  return out;
}
const BUNDLES = ["studentScores", "studentClass", "studentAdmission"];
const tabOf = (page: Page, k: string) => page.locator(`.head .tabs a[data-tab=${k}]`);
const ALL = ["학생 정보", "모의고사", "내신", "실전특강", "생기부", "자소서", "면접", "지원·합격"];
const open = async (page: Page, email: string, path: string) => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const one = (id: string, tab = "") => `/#/${WS}/students/${id}${tab ? `/${tab}` : ""}`;

test("준비: 영역 켜기 · 가상 학생 · 실전특강 과정(반 이동) · 모의고사 · 내신 · 입시 등록 · 권한 조합 계정", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('scores_mock', 'scores_naesin', 'class', 'scores_weekly', 'admission')`);
  I.center = (await call(request, "me")).centers.find((c: J) => c.workspace_id === WS).id;
  for (const n of ["탭가", "탭나", "탭다"]) I[n] = (await call(request, "studentSave", { name: n, center_id: I.center, school_name: "가상중" })).id;
  // 실전특강: 과정 · 올해 학기 · 반 둘. 탭가를 A1반에 넣었다가 A2반으로 옮긴다(바뀐 내역: 반 이동)
  await call(request, "classSetup", { kind: "course", name: "가상 실전특강반" });
  let meta = await call(request, "classMeta");
  I.course = meta.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: I.course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  for (const name of ["A1반", "A2반"]) await call(request, "classSetup", { kind: "class", course_id: I.course, name });
  meta = await call(request, "classMeta");
  I.term = meta.terms[0].id;
  const cls = (n: string) => meta.classes.find((c: J) => c.name === n).id;
  await call(request, "rosterAdd", { course_id: I.course, student_ids: [I.탭가, I.탭다] });
  for (const k of ["A1반", "A2반"]) {
    const e = (await call(request, "rosterList", { course_id: I.course })).rows.find((r: J) => r.student_id === I.탭가);
    await call(request, "rosterSave", { course_id: I.course, student_id: I.탭가, ver: e.ver, class_id: cls(k), scores: e.scores, note: e.note, status: e.status });
  }
  // 모의고사 하나에 응시, 내신 수학 두 시험(88 → 91)
  I.mock = (await call(request, "mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id;
  await call(request, "mockTakerAdd", { id: I.mock, student_ids: [I.탭가] });
  await call(request, "naesinSubjectSave", { center_id: I.center, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${WS}', ${I.center}, '가상중', '중', 1) on conflict do nothing`);
  const ex = async (sem: number, per: string) => (await call(request, "naesinExamEnsure", { center_id: I.center, school_year: Y, semester: sem, period: per, subject: "수학" })).id;
  I.n1 = await ex(1, "중간"); I.n2 = await ex(1, "기말");
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status)
       select a, '${I.탭가}', ${I.center}, (select id from org.schools where workspace_id = '${WS}' and name = '가상중' limit 1), '중2', s, '정상'
       from (values (${I.n1}, 88), (${I.n2}, 91)) v(a, s)`);
  // 입시: 영재학교·과학고 입시 Y+2학년도 등록
  await call(request, "studentTrackSave", { student_id: I.탭가, school_year: Y + 2 });
  for (const [email, name, ms] of ACCTS) {
    await token(request, email, name);
    await call(request, "userSave", { email, status: "approved", memberships: ms });
  }
});

test("원장: 탭 여덟(위 띠 이름·차례, 입시 넷은 상자) · 모의고사 · 내신 · 실전특강 · 입시 넷 · 학생 정보 안 바뀐 내역의 반 이동과 과정 이름 · 기록 없는 탭은 흐리게", async ({ page }) => {
  const sent = calls(page);
  await open(page, "owner@test.kr", one(I.탭가));
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect.poll(() => labels(tabs(page))).toEqual(ALL);
  // 머리: 이름 + 사실 한 줄(학년 | 학교 | 센터)을 글자로 — 학년을 모르면 뺌. 구분 칩 없음(칩은 상태에만)
  await expect(page.getByTestId("stu-facts")).toHaveText(/^가상중 \| \S+$/);
  await expect(page.locator(".head .hrow .chip")).toHaveCount(0);
  // 탭 이름 아래 한 줄 = 그 일의 지금 상태(학생 기본 응답 studentGet 의 요약 하나로)
  await expect(tabOf(page, "mock").locator("small")).toHaveText("1회 응시");
  await expect(tabOf(page, "naesin").locator("small")).toHaveText(`${Y} 1학기 기말`);
  await expect(tabOf(page, "class").locator("small")).toHaveText("가상 실전특강반 · A2반");
  // 학생 정보 탭으로 열면 탭 묶음 셋을 부르지 않는다(원장님 결정 — 요약은 studentGet 에)
  expect(sent.filter((a) => BUNDLES.includes(a)), "학생 정보만 열었을 때 탭 묶음 조회 없음").toEqual([]);
  await expect.poll(() => labels(page.locator(".head .tabs .tgrp a"))).toEqual(["생기부", "자소서", "면접", "지원·합격"]); // 입시 넷은 한 상자
  await expect(page.locator(".head .tabs .tgrp .tgl")).toHaveText("입시");
  // 탭가: 입시 등록만(생기부 파일·자소서·면접·결과 없음) → 입시 넷은 자리를 지키고 흐리게 '기록 없음', 기록 있는 탭은 흐리지 않음
  for (const k of ["record", "essay", "interview", "apply"]) { await expect(tabOf(page, k)).toHaveClass(/\bdim\b/); await expect(tabOf(page, k).locator("small")).toHaveText("기록 없음"); }
  for (const k of ["info", "mock", "naesin", "class"]) await expect(tabOf(page, k)).not.toHaveClass(/\bdim\b/);
  // 학생 정보: 읽는 모양(칸 없음) + [정보 고치기](뼈대 확정 3절)
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" })).toBeVisible();
  await expect(page.getByTestId("stu-last")).toContainText("마지막 수정");
  await shot(page, "5a_01_기본정보_1440");
  await tabOf(page, "mock").click();
  await expect(page.getByTestId("stu-mock")).toContainText(`${Y + 2}학년도 1차`);
  expect(sent.filter((a) => BUNDLES.includes(a)), "모의고사 탭을 열면 그 묶음만").toEqual(["studentScores"]);
  await expect(page.getByTestId("stu-naesin"), "모의고사 탭에는 모의고사만").toHaveCount(0);
  await shot(page, "5a_02_모의고사_1440");
  await tabOf(page, "naesin").click();
  const nae = page.getByTestId("stu-naesin");
  await expect(nae).toContainText("2회");
  await expect(nae.locator(".kpi", { hasText: "평균 점수" })).toContainText("89.5");
  await expect(nae).toContainText("88");
  await expect(nae).toContainText("91");
  await shot(page, "5a_02_내신_1440");
  // 내신 줄 → 내신 성적 입력(센터·학년도·과목·시험 조건이 주소에)
  await nae.locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/naesin/input\\?.*c=${I.center}.*e=1-`));
  // 옛 [성적] 주소는 [모의고사] 탭으로 바꿔 적음
  await page.goto(one(I.탭가, "scores"));
  await expect(page).toHaveURL(new RegExp(`/mock/${I.탭가}(\\?[^?]*)?$`));
  await page.getByTestId("stu-mock").locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/mock/${I.mock}/input`));
  // 실전특강
  await page.goto(one(I.탭가, "class"));
  const c = page.getByTestId("stu-course");
  await expect(c).toContainText("가상 실전특강반");
  await expect(c).toContainText("A2반");
  await expect(c.locator(".chip.ok")).toHaveText("수강 중");
  await expect(c.getByRole("link", { name: "실전특강 화면에서 보기" })).toHaveAttribute("href", `#/${WS}/class/${I.term}/roster`);
  await shot(page, "5a_03_실전특강_1440");
  // 입시 넷: [생기부] 탭 = 입시 화면의 생기부 진단 본문(학생 화면은 사이트에 하나, 차례 4-2) — 머리에 입시 등록 칩·입시 관리 켜기
  await tabOf(page, "record").click();
  await expect(page.getByLabel("업로드한 생기부")).toBeVisible();
  await expect(page.getByLabel("진단 이력")).toBeVisible();
  await expect(page.locator(".head .hrow")).toContainText(`${Y + 2}학년도 입시`);
  await expect(page.locator(".head .hrow").getByRole("checkbox", { name: /입시 관리/ })).toBeChecked();
  await shot(page, "5a_04_생기부_1440");
  // 나머지 셋: 학년도 카드에 그 일의 줄만
  const adm = page.getByTestId("stu-adm-track");
  await tabOf(page, "apply").click();
  await expect(adm).toContainText(`${Y + 2}학년도 입시`);
  await expect(adm).toContainText("관리 중");
  await expect(adm).toContainText("지원·합격");
  await expect(adm).not.toContainText("자소서");
  await tabOf(page, "essay").click();
  await expect(adm).toContainText("자소서");
  await tabOf(page, "interview").click();
  await expect(adm).toContainText("면접");
  // 바뀐 내역(머리 보조 단추 → 옆 창): 실전특강 줄은 대상 '실전특강 · 과정 이름' + 반 A1반 → A2반, 거르기로 학생 정보 줄과 갈림
  await tabOf(page, "info").click();
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const h = hist(page);
  const move = h.locator("tbody tr", { hasText: "반 이동" }).first();
  await expect(move).toContainText("실전특강 · 가상 실전특강반");
  await expect(move).toContainText("A1반 → A2반");
  await expect(move.locator("td").nth(4)).toHaveText("반");
  await shot(page, "5a_05_바뀐내역_1440");
  await h.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "학생 정보" }).click();
  await expect(h.locator("tbody tr", { hasText: "반 이동" })).toHaveCount(0);
  await expect(h.locator("tbody tr").first()).toContainText("학생 정보");
  await page.keyboard.press("Escape");
  await expect(h).toHaveCount(0);
  await expect(page.locator(".head").getByRole("button", { name: "바뀐 내역" })).toBeFocused(); // 닫으면 연 단추로 커서
  // 기록이 없는 학생: 탭은 자리를 지키고 흐리게(모의고사·내신·실전특강 '기록 없음', 입시 넷 '대상 아님') · 본문은 빈 안내, 입시는 미등록 안내
  await page.goto(one(I.탭나, "mock"));
  await expect(page.getByTestId("stu-mock")).toContainText("아직 모의고사 기록이 없습니다.");
  await expect.poll(() => labels(tabs(page))).toEqual(ALL);
  for (const k of ["mock", "naesin", "class"]) await expect(tabOf(page, k).locator("small")).toHaveText("기록 없음");
  for (const k of ["record", "essay", "interview", "apply"]) await expect(tabOf(page, k).locator("small")).toHaveText("대상 아님");
  await expect(tabOf(page, "mock")).toHaveClass(/\bon\b/); // 흐린 탭도 열 수 있음
  await shot(page, "5a_05b_기록없음_흐린탭_1440");
  await page.goto(one(I.탭나, "naesin"));
  await expect(page.getByTestId("stu-naesin")).toContainText("아직 내신 기록이 없습니다.");
  await page.goto(one(I.탭나, "class"));
  await expect(page.locator(".main")).toContainText("아직 실전특강 수강 기록이 없습니다.");
  await page.goto(one(I.탭나, "admission"));
  await expect(page).toHaveURL(new RegExp(`/record/${I.탭나}(\\?[^?]*)?$`));
  await expect(page.getByTestId("stu-adm-none")).toContainText("입시 관리에 등록되지 않았습니다");
});

test("권한 조합(학생만): 볼 수 없는 영역의 탭은 숨김(흐리게 두지 않음), 주소로 들어오면 안내", async ({ page }) => {
  await open(page, "tab-v@test.kr", one(I.탭가));
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보"]);
  await expect(page.locator(".main")).not.toContainText("준비 중");
  await page.goto(one(I.탭가, "mock"));
  await expect(page.getByTestId("stu-tab-hidden")).toContainText("모의고사 기록을 볼 수 없습니다");
  await page.goto(one(I.탭가, "record"));
  await expect(page.getByTestId("stu-tab-hidden")).toContainText("기록을 볼 수 없습니다");
  // 수업 권한이 없으면 바뀐 내역에 실전특강 줄이 없다
  await page.goto(one(I.탭가, "history"));
  await expect(hist(page).locator("tbody tr").first()).toContainText("학생 정보");
  await expect(hist(page).locator("tbody tr", { hasText: "실전특강" })).toHaveCount(0);
});

test("권한 조합(학생 + 내신): [내신] 탭만 · 옛 [성적] 주소는 모의고사가 없으니 내신으로", async ({ page }) => {
  await open(page, "tab-n@test.kr", one(I.탭가));
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보", "내신"]);
  await tabOf(page, "naesin").click();
  await expect(page.getByTestId("stu-naesin")).toBeVisible();
  await expect(page.getByTestId("stu-mock")).toHaveCount(0);
  await page.goto(one(I.탭가, "scores"));
  await expect(page).toHaveURL(new RegExp(`/naesin/${I.탭가}(\\?[^?]*)?$`));
  await expect(page.getByTestId("stu-naesin")).toBeVisible();
});

test("권한 조합(학생 + 수업): [실전특강] 탭과 학생 정보 안 바뀐 내역의 반 이동", async ({ page }) => {
  await open(page, "tab-c@test.kr", one(I.탭가));
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보", "실전특강"]);
  // 옛 [바뀐 내역] 주소 → 학생 정보 탭, 바뀐 내역 옆 창을 연 채
  await page.goto(one(I.탭가, "history"));
  await expect(page).toHaveURL(new RegExp(`/students/${I.탭가}(\\?[^?]*)?// 5회차 PR 5-A 화면 시험 → 차례 4-1(뼈대 확정 3절): 학생 한 명 화면 탭 = 위 띠와 같은 이름·차례 [학생 정보]·[모의고사]·[내신]·[실전특강]·〔입시: [생기부]·[자소서]·[면접]·[지원·합격]〕 (docs/학생화면_탭_조회.md).
//   권한 조합별 탭 숨김/표시(위 띠에 없거나 묶음 null = 숨김) · 기록 없는 탭은 자리를 지키고 흐리게(기록 없음·대상 아님) · 옛 탭 주소(scores·admission·history) → 새 탭 ·
//   모의고사·내신 줄 → 그 화면 이동 · 실전특강 평가 요약 · 입시 학년도 카드(탭마다 그 일의 줄) · 학생 정보 안 [바뀐 내역] 펼침의 반 이동(A1반 → A2반)과 과정 이름 ·
//   모르는 탭 주소 안내 · 학생 정보 자동 저장 · 동시 수정(409) 고르기 · 보관 때 실전특강 반에서 함께 빼기.
//   자료는 모두 가상(이름·학교·반). 센터는 이름 대신 작업공간 A 의 첫 운영 센터 번호를 쓴다(공개 저장소).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Locator } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const WS = "weiz";
const I: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = I.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const m = (area: string, role: string) => ({ workspace_id: WS, area, role, center_ids: null });
/** 권한 조합: 학생만 / 학생 + 내신 / 학생 + 수업 */
const ACCTS: [string, string, J[]][] = [
  ["tab-v@test.kr", "학생만", [m("students", "viewer")]],
  ["tab-n@test.kr", "내신만", [m("students", "viewer"), m("scores_naesin", "viewer")]],
  ["tab-c@test.kr", "수업만", [m("students", "viewer"), m("class", "viewer")]],
];
const tabs = (page: Page) => page.locator(".head .tabs a");
/** [바뀐 내역] 옆 창(공용 history_drawer — 머리 보조 단추, 항목 117 뼈대 9절) */
const hist = (page: Page) => page.getByRole("dialog", { name: "바뀐 내역" });
/** 탭 이름만(아래 작은 한 줄 — 지금 상태·'기록 없음'·'대상 아님' — 을 뺀 글자). 작은 한 줄은 탭마다 small 로 따로 단언한다(#185·#186 검수 L5) */
const labels = (l: Locator) => l.evaluateAll((as) => as.map((a) => { const t = a.textContent ?? "", s = a.querySelector("small")?.textContent ?? ""; return (s && t.endsWith(s) ? t.slice(0, -s.length) : t).trim(); }));
/** 학생 화면이 부른 서버 동작 이름(탭 묶음을 그 탭을 열 때만 부르는지 보기) */
function calls(page: Page): string[] {
  const out: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api")) { try { out.push(String((r.postDataJSON() as J).action)); } catch { /* 몸 없음 */ } } });
  return out;
}
const BUNDLES = ["studentScores", "studentClass", "studentAdmission"];
const tabOf = (page: Page, k: string) => page.locator(`.head .tabs a[data-tab=${k}]`);
const ALL = ["학생 정보", "모의고사", "내신", "실전특강", "생기부", "자소서", "면접", "지원·합격"];
const open = async (page: Page, email: string, path: string) => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const one = (id: string, tab = "") => `/#/${WS}/students/${id}${tab ? `/${tab}` : ""}`;

test("준비: 영역 켜기 · 가상 학생 · 실전특강 과정(반 이동) · 모의고사 · 내신 · 입시 등록 · 권한 조합 계정", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('scores_mock', 'scores_naesin', 'class', 'scores_weekly', 'admission')`);
  I.center = (await call(request, "me")).centers.find((c: J) => c.workspace_id === WS).id;
  for (const n of ["탭가", "탭나", "탭다"]) I[n] = (await call(request, "studentSave", { name: n, center_id: I.center, school_name: "가상중" })).id;
  // 실전특강: 과정 · 올해 학기 · 반 둘. 탭가를 A1반에 넣었다가 A2반으로 옮긴다(바뀐 내역: 반 이동)
  await call(request, "classSetup", { kind: "course", name: "가상 실전특강반" });
  let meta = await call(request, "classMeta");
  I.course = meta.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: I.course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  for (const name of ["A1반", "A2반"]) await call(request, "classSetup", { kind: "class", course_id: I.course, name });
  meta = await call(request, "classMeta");
  I.term = meta.terms[0].id;
  const cls = (n: string) => meta.classes.find((c: J) => c.name === n).id;
  await call(request, "rosterAdd", { course_id: I.course, student_ids: [I.탭가, I.탭다] });
  for (const k of ["A1반", "A2반"]) {
    const e = (await call(request, "rosterList", { course_id: I.course })).rows.find((r: J) => r.student_id === I.탭가);
    await call(request, "rosterSave", { course_id: I.course, student_id: I.탭가, ver: e.ver, class_id: cls(k), scores: e.scores, note: e.note, status: e.status });
  }
  // 모의고사 하나에 응시, 내신 수학 두 시험(88 → 91)
  I.mock = (await call(request, "mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id;
  await call(request, "mockTakerAdd", { id: I.mock, student_ids: [I.탭가] });
  await call(request, "naesinSubjectSave", { center_id: I.center, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${WS}', ${I.center}, '가상중', '중', 1) on conflict do nothing`);
  const ex = async (sem: number, per: string) => (await call(request, "naesinExamEnsure", { center_id: I.center, school_year: Y, semester: sem, period: per, subject: "수학" })).id;
  I.n1 = await ex(1, "중간"); I.n2 = await ex(1, "기말");
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status)
       select a, '${I.탭가}', ${I.center}, (select id from org.schools where workspace_id = '${WS}' and name = '가상중' limit 1), '중2', s, '정상'
       from (values (${I.n1}, 88), (${I.n2}, 91)) v(a, s)`);
  // 입시: 영재학교·과학고 입시 Y+2학년도 등록
  await call(request, "studentTrackSave", { student_id: I.탭가, school_year: Y + 2 });
  for (const [email, name, ms] of ACCTS) {
    await token(request, email, name);
    await call(request, "userSave", { email, status: "approved", memberships: ms });
  }
});

test("원장: 탭 여덟(위 띠 이름·차례, 입시 넷은 상자) · 모의고사 · 내신 · 실전특강 · 입시 넷 · 학생 정보 안 바뀐 내역의 반 이동과 과정 이름 · 기록 없는 탭은 흐리게", async ({ page }) => {
  const sent = calls(page);
  await open(page, "owner@test.kr", one(I.탭가));
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect.poll(() => labels(tabs(page))).toEqual(ALL);
  // 머리: 이름 + 사실 한 줄(학년 | 학교 | 센터)을 글자로 — 학년을 모르면 뺌. 구분 칩 없음(칩은 상태에만)
  await expect(page.getByTestId("stu-facts")).toHaveText(/^가상중 \| \S+$/);
  await expect(page.locator(".head .hrow .chip")).toHaveCount(0);
  // 탭 이름 아래 한 줄 = 그 일의 지금 상태(학생 기본 응답 studentGet 의 요약 하나로)
  await expect(tabOf(page, "mock").locator("small")).toHaveText("1회 응시");
  await expect(tabOf(page, "naesin").locator("small")).toHaveText(`${Y} 1학기 기말`);
  await expect(tabOf(page, "class").locator("small")).toHaveText("가상 실전특강반 · A2반");
  // 학생 정보 탭으로 열면 탭 묶음 셋을 부르지 않는다(원장님 결정 — 요약은 studentGet 에)
  expect(sent.filter((a) => BUNDLES.includes(a)), "학생 정보만 열었을 때 탭 묶음 조회 없음").toEqual([]);
  await expect.poll(() => labels(page.locator(".head .tabs .tgrp a"))).toEqual(["생기부", "자소서", "면접", "지원·합격"]); // 입시 넷은 한 상자
  await expect(page.locator(".head .tabs .tgrp .tgl")).toHaveText("입시");
  // 탭가: 입시 등록만(생기부 파일·자소서·면접·결과 없음) → 입시 넷은 자리를 지키고 흐리게 '기록 없음', 기록 있는 탭은 흐리지 않음
  for (const k of ["record", "essay", "interview", "apply"]) { await expect(tabOf(page, k)).toHaveClass(/\bdim\b/); await expect(tabOf(page, k).locator("small")).toHaveText("기록 없음"); }
  for (const k of ["info", "mock", "naesin", "class"]) await expect(tabOf(page, k)).not.toHaveClass(/\bdim\b/);
  // 학생 정보: 읽는 모양(칸 없음) + [정보 고치기](뼈대 확정 3절)
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" })).toBeVisible();
  await expect(page.getByTestId("stu-last")).toContainText("마지막 수정");
  await shot(page, "5a_01_기본정보_1440");
  await tabOf(page, "mock").click();
  await expect(page.getByTestId("stu-mock")).toContainText(`${Y + 2}학년도 1차`);
  expect(sent.filter((a) => BUNDLES.includes(a)), "모의고사 탭을 열면 그 묶음만").toEqual(["studentScores"]);
  await expect(page.getByTestId("stu-naesin"), "모의고사 탭에는 모의고사만").toHaveCount(0);
  await shot(page, "5a_02_모의고사_1440");
  await tabOf(page, "naesin").click();
  const nae = page.getByTestId("stu-naesin");
  await expect(nae).toContainText("2회");
  await expect(nae.locator(".kpi", { hasText: "평균 점수" })).toContainText("89.5");
  await expect(nae).toContainText("88");
  await expect(nae).toContainText("91");
  await shot(page, "5a_02_내신_1440");
  // 내신 줄 → 내신 성적 입력(센터·학년도·과목·시험 조건이 주소에)
  await nae.locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/naesin/input\\?.*c=${I.center}.*e=1-`));
  // 옛 [성적] 주소는 [모의고사] 탭으로 바꿔 적음
  await page.goto(one(I.탭가, "scores"));
  await expect(page).toHaveURL(new RegExp(`/mock/${I.탭가}(\\?[^?]*)?$`));
  await page.getByTestId("stu-mock").locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/mock/${I.mock}/input`));
  // 실전특강
  await page.goto(one(I.탭가, "class"));
  const c = page.getByTestId("stu-course");
  await expect(c).toContainText("가상 실전특강반");
  await expect(c).toContainText("A2반");
  await expect(c.locator(".chip.ok")).toHaveText("수강 중");
  await expect(c.getByRole("link", { name: "실전특강 화면에서 보기" })).toHaveAttribute("href", `#/${WS}/class/${I.term}/roster`);
  await shot(page, "5a_03_실전특강_1440");
  // 입시 넷: [생기부] 탭 = 입시 화면의 생기부 진단 본문(학생 화면은 사이트에 하나, 차례 4-2) — 머리에 입시 등록 칩·입시 관리 켜기
  await tabOf(page, "record").click();
  await expect(page.getByLabel("업로드한 생기부")).toBeVisible();
  await expect(page.getByLabel("진단 이력")).toBeVisible();
  await expect(page.locator(".head .hrow")).toContainText(`${Y + 2}학년도 입시`);
  await expect(page.locator(".head .hrow").getByRole("checkbox", { name: /입시 관리/ })).toBeChecked();
  await shot(page, "5a_04_생기부_1440");
  // 나머지 셋: 학년도 카드에 그 일의 줄만
  const adm = page.getByTestId("stu-adm-track");
  await tabOf(page, "apply").click();
  await expect(adm).toContainText(`${Y + 2}학년도 입시`);
  await expect(adm).toContainText("관리 중");
  await expect(adm).toContainText("지원·합격");
  await expect(adm).not.toContainText("자소서");
  await tabOf(page, "essay").click();
  await expect(adm).toContainText("자소서");
  await tabOf(page, "interview").click();
  await expect(adm).toContainText("면접");
  // 바뀐 내역(머리 보조 단추 → 옆 창): 실전특강 줄은 대상 '실전특강 · 과정 이름' + 반 A1반 → A2반, 거르기로 학생 정보 줄과 갈림
  await tabOf(page, "info").click();
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const h = hist(page);
  const move = h.locator("tbody tr", { hasText: "반 이동" }).first();
  await expect(move).toContainText("실전특강 · 가상 실전특강반");
  await expect(move).toContainText("A1반 → A2반");
  await expect(move.locator("td").nth(4)).toHaveText("반");
  await shot(page, "5a_05_바뀐내역_1440");
  await h.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "학생 정보" }).click();
  await expect(h.locator("tbody tr", { hasText: "반 이동" })).toHaveCount(0);
  await expect(h.locator("tbody tr").first()).toContainText("학생 정보");
  await page.keyboard.press("Escape");
  await expect(h).toHaveCount(0);
  await expect(page.locator(".head").getByRole("button", { name: "바뀐 내역" })).toBeFocused(); // 닫으면 연 단추로 커서
  // 기록이 없는 학생: 탭은 자리를 지키고 흐리게(모의고사·내신·실전특강 '기록 없음', 입시 넷 '대상 아님') · 본문은 빈 안내, 입시는 미등록 안내
  await page.goto(one(I.탭나, "mock"));
  await expect(page.getByTestId("stu-mock")).toContainText("아직 모의고사 기록이 없습니다.");
  await expect.poll(() => labels(tabs(page))).toEqual(ALL);
  for (const k of ["mock", "naesin", "class"]) await expect(tabOf(page, k).locator("small")).toHaveText("기록 없음");
  for (const k of ["record", "essay", "interview", "apply"]) await expect(tabOf(page, k).locator("small")).toHaveText("대상 아님");
  await expect(tabOf(page, "mock")).toHaveClass(/\bon\b/); // 흐린 탭도 열 수 있음
  await shot(page, "5a_05b_기록없음_흐린탭_1440");
  await page.goto(one(I.탭나, "naesin"));
  await expect(page.getByTestId("stu-naesin")).toContainText("아직 내신 기록이 없습니다.");
  await page.goto(one(I.탭나, "class"));
  await expect(page.locator(".main")).toContainText("아직 실전특강 수강 기록이 없습니다.");
  await page.goto(one(I.탭나, "admission"));
  await expect(page).toHaveURL(new RegExp(`/record/${I.탭나}(\\?[^?]*)?$`));
  await expect(page.getByTestId("stu-adm-none")).toContainText("입시 관리에 등록되지 않았습니다");
});

test("권한 조합(학생만): 볼 수 없는 영역의 탭은 숨김(흐리게 두지 않음), 주소로 들어오면 안내", async ({ page }) => {
  await open(page, "tab-v@test.kr", one(I.탭가));
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보"]);
  await expect(page.locator(".main")).not.toContainText("준비 중");
  await page.goto(one(I.탭가, "mock"));
  await expect(page.getByTestId("stu-tab-hidden")).toContainText("모의고사 기록을 볼 수 없습니다");
  await page.goto(one(I.탭가, "record"));
  await expect(page.getByTestId("stu-tab-hidden")).toContainText("기록을 볼 수 없습니다");
  // 수업 권한이 없으면 바뀐 내역에 실전특강 줄이 없다
  await page.goto(one(I.탭가, "history"));
  await expect(hist(page).locator("tbody tr").first()).toContainText("학생 정보");
  await expect(hist(page).locator("tbody tr", { hasText: "실전특강" })).toHaveCount(0);
});

test("권한 조합(학생 + 내신): [내신] 탭만 · 옛 [성적] 주소는 모의고사가 없으니 내신으로", async ({ page }) => {
  await open(page, "tab-n@test.kr", one(I.탭가));
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보", "내신"]);
  await tabOf(page, "naesin").click();
  await expect(page.getByTestId("stu-naesin")).toBeVisible();
  await expect(page.getByTestId("stu-mock")).toHaveCount(0);
  await page.goto(one(I.탭가, "scores"));
  await expect(page).toHaveURL(new RegExp(`/naesin/${I.탭가}(\\?[^?]*)?$`));
  await expect(page.getByTestId("stu-naesin")).toBeVisible();
});

test("권한 조합(학생 + 수업): [실전특강] 탭과 학생 정보 안 바뀐 내역의 반 이동", async ({ page }) => {
  await open(page, "tab-c@test.kr", one(I.탭가));
  await expect.poll(() => labels(tabs(page))).toEqual(["학생 정보", "실전특강"]);
));
  await expect(hist(page).locator("tbody tr", { hasText: "반 이동" }).first()).toContainText("A1반 → A2반");
  await expect(page.getByTestId("stu-info")).toBeVisible(); // 뒤 학생 정보 탭이 그대로 보임
});

test("모르는 탭 주소는 말없이 바꾸지 않고 공용 안내", async ({ page }) => {
  await open(page, "owner@test.kr", one(I.탭가, "nope"));
  const d = page.getByTestId("denied");
  await expect(d).toHaveAttribute("data-kind", "missing");
  await expect(d).toContainText("‘학생’에 그런 화면이 없습니다");
  await shot(page, "5a_06_모르는탭_안내"); // 안내 화면을 찍은 뒤 탭으로 간다
  await d.getByRole("link", { name: "‘학생 정보’ 탭으로 가기" }).click();
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
});

test("실전특강 평가 요약(최종·등수·평균·약한 과목·집중관리·리포트 차수)", async ({ page }) => {
  await prepare(page);
  // 평가 값 계산은 서버 시험(student_records_test)이 평가 화면과 같은지 본다. 여기서는 받은 값을 빠짐없이 보이는지만(응답에 값을 얹음)
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "studentClass") return r.continue();
    const res = await r.fetch();
    const j = await res.json() as J;
    if (j.courses?.[0]) {
      j.see_eval = true;
      j.courses[0].hope1 = "가상과학고"; j.courses[0].hope2 = "";
      j.courses[0].weekly = {
        eval: { final: 82.4, rank: 3, n: 12, avg: 75.1, math: 80, sci: 85, mock_recent: 70, weak: 2, weak_name: "기하" },
        focus: { k: 2, label: "2차", in_focus: true }, report_ks: [{ k: 1, label: "1차" }, { k: 2, label: "2차" }],
        reports: [{ term_id: I.term, term: "올해 학기", k: 1, updated_at: `${Y}-03-02T09:00:00Z` }],
      };
    }
    await r.fulfill({ response: res, json: j });
  });
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto(one(I.탭가, "class"));
  const c = page.getByTestId("stu-course");
  await expect(c.locator(".kpi", { hasText: "최종 점수" })).toContainText("82.4");
  await expect(c.locator(".kpi", { hasText: "반 등수" })).toContainText("3 / 12");
  await expect(c.locator(".kpi", { hasText: "반 평균" })).toContainText("75.1");
  await expect(c.locator(".kpi", { hasText: "약한 과목" })).toContainText("기하");
  await expect(page.getByTestId("stu-focus")).toHaveText("2차 집중관리 대상");
  await expect(c).toContainText("1지망 가상과학고");
  await expect(c.getByRole("link", { name: "2차" })).toHaveAttribute("href", new RegExp(`#/${WS}/class/${I.term}/report/\\d+/2$`));
  await shot(page, "5a_07_실전특강_평가요약_1440");
});

test("학생 정보는 읽는 모양 · [정보 고치기] 창 [저장] · 동시 수정(409): 창 안에서 [내 내용 유지] / [최신 불러오기]", async ({ page, request }) => {
  await open(page, "owner@test.kr", one(I.탭나));
  await expect(page.getByRole("heading", { name: "탭나" })).toBeVisible();
  const info = page.getByTestId("stu-info");
  await expect(info).toContainText("가상중");
  await expect(page.locator('input[name="school_name"]'), "화면에는 고치는 칸이 없음(읽는 모양)").toHaveCount(0);
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  const edit = async () => { await info.getByRole("button", { name: "정보 고치기" }).click(); await expect(d).toBeVisible(); };
  // 고치고 [저장] → 창이 닫히고 카드에 새 값(서버가 답한 뒤)
  await edit();
  await d.locator('input[name="school_name"]').fill("가상중2");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(info).toContainText("가상중2");
  expect((await call(request, "studentGet", { id: I.탭나 })).student.school_name).toBe("가상중2");
  // 다른 분이 먼저 메모를 고침 → 내가 학교를 고쳐 [저장]하면 409 → 창 안에 고르기 상자(창은 그대로, [저장] 막힘)
  const other = async (memo: string) => { const s = (await call(request, "studentGet", { id: I.탭나 })).student; await call(request, "studentSave", { ...s, memo }); };
  await other("다른 분 메모");
  await edit();
  await d.locator('input[name="school_name"]').fill("가상중3");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  const box = d.getByTestId("stu-conflict");
  await expect(box).toContainText("다른 사람이 먼저 고쳤습니다");
  await page.waitForTimeout(500); // 공용 실패 띠는 300ms 뒤에 판단함 — 그 뒤에도 없어야 함
  await expect(page.locator(".net-band"), "고르기 상자가 서버 글을 보이므로 실패 띠가 겹치지 않음").toHaveCount(0);
  await expect(d.locator(".dlg-err")).toBeHidden();
  await expect(box).toContainText("다른 분이 바꾼 칸 — 메모");
  await expect(box).toContainText("내가 고친 칸 — 학교: 가상중3");
  await expect(d.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  for (const [w, h] of [[1440, 900], [1280, 800], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `5a_08_충돌복구_${w}`); }
  await page.setViewportSize({ width: 1360, height: 860 });
  await box.getByRole("button", { name: "내 내용 유지" }).click();
  await expect(d).toHaveCount(0);
  let s = (await call(request, "studentGet", { id: I.탭나 })).student;
  expect([s.school_name, s.memo]).toEqual(["가상중3", "다른 분 메모"]); // 내가 고친 칸만 내 것, 나머지는 다른 분 것
  await expect(info).toContainText("다른 분 메모");
  // 한 번 더: 이번에는 [최신 불러오기] → 내가 고친 칸은 버리고 다른 분 내용으로 칸을 바꿈(저장하지 않음, 창은 열린 채)
  await other("다른 분 메모 2");
  await edit();
  await d.locator('input[name="school_name"]').fill("버릴 학교");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "최신 불러오기" }).click();
  await expect(box).toHaveCount(0);
  await expect(d.locator('input[name="school_name"]')).toHaveValue("가상중3");
  await expect(d.locator('textarea[name="memo"]')).toHaveValue("다른 분 메모 2");
  await d.getByRole("button", { name: "취소" }).click(); // 고친 것이 없으니 묻지 않고 닫힘
  await expect(d).toHaveCount(0);
  await expect(info).toContainText("다른 분 메모 2");
  s = (await call(request, "studentGet", { id: I.탭나 })).student;
  expect(s.school_name).toBe("가상중3");
});

/** 다른 분이 API 로 한 칸을 고침(최신 번호로) */
const otherSave = async (rq: APIRequestContext, id: string, more: J) => { const s = (await call(rq, "studentGet", { id })).student; await call(rq, "studentSave", { ...s, ...more }); };

test("[정보 고치기] 창: 고친 채로 닫기·다른 학생 주소로 옮기기·뒤로 가기는 먼저 물음 — [취소]·[머무르기]면 고친 글 그대로, 버리면 저장 안 됨", async ({ page, request }) => {
  const id = (await call(request, "studentSave", { name: "탭라", center_id: I.center, school_name: "가상중" })).id;
  await open(page, "owner@test.kr", one(id));
  await expect(page.getByRole("heading", { name: "탭라" })).toBeVisible();
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" }).click();
  await d.locator('input[name="school_name"]').fill("고치는중");
  // [취소] → '닫을까요?' → [취소]면 창과 고친 글 그대로
  await d.getByRole("button", { name: "취소" }).click();
  const q = page.getByRole("dialog", { name: "닫을까요?" });
  await q.getByRole("button", { name: "취소" }).click();
  await expect(d.locator('input[name="school_name"]')).toHaveValue("고치는중");
  // 창이 떠 있는 동안 뒤 화면은 눌리지 않음 → 주소로 다른 학생에게 가려 하면 '화면을 옮길까요?' → [머무르기]면 그대로
  await page.evaluate((h) => { location.hash = h; }, one(I.탭가).slice(1));
  const mv = page.getByRole("dialog", { name: "화면을 옮길까요?" });
  await mv.getByRole("button", { name: "머무르기" }).click();
  await expect(page.getByRole("heading", { name: "탭라" })).toBeVisible();
  await expect(d.locator('input[name="school_name"]')).toHaveValue("고치는중");
  // 뒤로 가기도 같은 물음 → [버리고 옮기기]면 저장하지 않고 앞 화면으로
  await page.goBack();
  await mv.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "탭라" })).toHaveCount(0);
  expect((await call(request, "studentGet", { id })).student.school_name).toBe("가상중");
  // 다시 열어 고친 뒤 [버리고 닫기] → 저장 안 됨, 다음에 열면 서버 값
  await page.goto(one(id));
  await page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" }).click();
  await d.locator('input[name="school_name"]').fill("버릴중");
  await page.keyboard.press("Escape");
  await q.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(d).toHaveCount(0);
  await page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" }).click();
  await expect(d.locator('input[name="school_name"]')).toHaveValue("가상중");
  expect((await call(request, "studentGet", { id })).student.school_name).toBe("가상중");
});

test("[정보 고치기] 창: 저장 응답을 기다리는 동안 칸·단추가 막히고, 응답 뒤 창이 닫히며 카드·목록이 새 값 · 그 뒤 다른 분이 고친 값도 그대로 보임", async ({ page, request }) => {
  const id = (await call(request, "studentSave", { name: "탭마", center_id: I.center, school_name: "기존중" })).id;
  await open(page, "owner@test.kr", `/#/${WS}/students?q=탭마`);
  const row = page.locator(".main table tbody tr", { hasText: "탭마" });
  await expect(row).toContainText("기존중");
  await row.click();
  await expect(page.getByRole("heading", { name: "탭마" })).toBeVisible();
  // 학생 저장 응답을 잠시 늦춤
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "studentSave") await new Promise((w) => setTimeout(w, 1500));
    await r.continue();
  });
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await page.getByTestId("stu-info").getByRole("button", { name: "정보 고치기" }).click();
  await d.locator('input[name="school_name"]').fill("새학교중");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d.locator('input[name="school_name"]')).toHaveAttribute("readonly", "");
  await expect(d.getByRole("button", { name: "저장 중…" })).toBeDisabled();
  await expect(d.getByRole("button", { name: "취소" })).toBeDisabled();
  await expect(d).toHaveCount(0, { timeout: 10_000 });
  await page.unroute(API);
  await expect(page.getByTestId("stu-info")).toContainText("새학교중");
  expect((await call(request, "studentGet", { id })).student.school_name).toBe("새학교중");
  await page.locator(".side").getByRole("link", { name: "← 학생 목록" }).click();
  await expect(row).toContainText("새학교중"); // 목록도 새 값
  await otherSave(request, id, { memo: "다른분메모" });
  await row.click();
  await expect(page.getByTestId("stu-info")).toContainText("다른분메모");
  await expect(page.getByTestId("stu-info")).toContainText("새학교중");
  await expect(page.locator(".toast.bad")).toHaveCount(0);
});

// 차례 4-2: 학생 한 명 화면은 사이트에 하나 — 어느 메뉴에서 열어도 같은 화면, 켜진 탭 = 위 띠 메뉴 = 주소의 메뉴(#/<ws>/<메뉴>/<학생>)
test("학생 한 명 화면은 하나: 메뉴마다 그 탭이 켜진 채 열림 · 탭을 옮기면 위 띠·경로·주소가 따라옴 · [← ○○ 목록]·왼쪽 명단은 처음 연 목록(한 줄, 칩 없음)", async ({ page, request }) => {
  const topOn = page.locator(".top .menu a.on").first();
  const crumb = page.locator(".head .crumb");
  const back = page.locator(".side .s1 a.btn");
  const items = page.locator(".side nav.s2 a.item");
  const at = (menu: string, id: string, more = "") => expect(page).toHaveURL(new RegExp(`#/${WS}/${menu}/${id}${more}(\\?[^?]*)?$`));
  const on = async (menu: string, top: string, tab: string) => {
    await expect(topOn).toHaveText(top);
    await expect(crumb).toHaveText(top);
    await expect(tabOf(page, tab)).toHaveClass(/\bon\b/);
    await expect(tabOf(page, tab)).toHaveAttribute("href", new RegExp(`#/${WS}/${menu}/`));
  };
  // ① 학생 목록에서: 학생 정보 탭, [← 학생 목록]
  await open(page, "owner@test.kr", `/#/${WS}/students?y=all`);
  await page.locator(".main table tbody tr", { hasText: "탭가" }).click();
  await at("students", I.탭가);
  await on("students", "학생", "info");
  await expect(back).toHaveText("← 학생 목록");
  // ② 실전특강 › 학생·반편성에서: 실전특강 탭 · [← 실전특강 목록] = 그 화면 · 왼쪽 = 그 화면의 학생(탭가·탭다), 칩 없음
  const roster = `/#/${WS}/class/${I.term}/roster`;
  await page.goto(roster);
  await page.locator(".main").getByRole("link", { name: "탭가", exact: true }).click();
  await at("class", I.탭가);
  await on("class", "실전특강", "class");
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect(back).toHaveText("← 실전특강 목록");
  await expect(back).toHaveAttribute("href", new RegExp(`/class/${I.term}/roster`));
  await expect(items).toHaveText([/^탭가/, /^탭다/]);
  await expect(page.locator(".side nav.s2 .chip")).toHaveCount(0);
  await expect(page.locator(".side nav.s2 .grp")).toHaveText("실전특강 명단 2명");
  // 탭을 옮기면 위 띠·경로·주소가 그 메뉴로, 왼쪽은 처음 연 목록 그대로
  await tabOf(page, "mock").click();
  await at("mock", I.탭가);
  await on("mock", "모의고사", "mock");
  await expect(page.getByTestId("stu-mock")).toBeVisible();
  await expect(back).toHaveText("← 실전특강 목록");
  await expect(items).toHaveText([/^탭가/, /^탭다/]);
  // 왼쪽 명단의 다른 학생 = 켜진 탭 그대로
  await items.filter({ hasText: "탭다" }).click();
  await at("mock", I.탭다);
  await expect(page.getByRole("heading", { name: "탭다" })).toBeVisible();
  await expect(back).toHaveText("← 실전특강 목록");
  await shot(page, "5a_20_하나로_실전특강에서_모의고사탭");
  await back.click();
  await expect(page).toHaveURL(new RegExp(`/class/${I.term}/roster`));
  // ③ 모의고사 › 성적 입력에서: 모의고사 탭
  const g = await call(request, "mockGet", { id: I.mock }); // 성적 입력 표는 문항이 있어야 나옴 — 문항 하나
  await call(request, "mockConfigSave", { id: I.mock, ver: g.exam.ver, revs: g.exam.revs, school_year: Y + 2, round: 1, title: g.exam.title, date: "", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: [{ id: null, no: "1", area: "대수", max: 10 }], sci: [] }, cutoffs: [] });
  await page.goto(`/#/${WS}/mock/${I.mock}/input`);
  await page.locator(".main").getByRole("link", { name: "탭가" }).first().click();
  await at("mock", I.탭가);
  await on("mock", "모의고사", "mock");
  await expect(back).toHaveText("← 모의고사 목록");
  // ④ 생기부 목록에서: 생기부 탭 = 입시 화면의 생기부 진단(그 안에 점수 근거), [← 생기부 목록], 왼쪽 = 그 목록
  await page.goto(`/#/${WS}/record?y=all`);
  await page.locator(".main table tbody tr", { hasText: "탭가" }).locator("td").first().click(); // 이름 칸(줄 안의 단추를 누르지 않게)
  await at("record", I.탭가);
  await on("record", "생기부", "record");
  await expect(back).toHaveText("← 생기부 목록");
  await expect(items).toHaveText([/^탭가/]);
  const views = page.getByRole("group", { name: "생기부 보기" });
  await expect(views.getByRole("button", { name: "생기부 진단" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("업로드한 생기부")).toBeVisible();
  await expect(page.getByLabel("학생 정보", { exact: true })).toHaveCount(0); // 학생 정보는 [학생 정보] 탭에(입시 화면의 읽기 카드 없음)
  await views.getByRole("button", { name: "점수 근거" }).click();
  await at("record", I.탭가, "/basis");
  await expect(tabOf(page, "record")).toHaveClass(/\bon\b/);
  await expect(page.locator(".main")).toContainText("아직 진단 결과가 없습니다");
  await shot(page, "5a_21_하나로_생기부탭_점수근거");
  // ⑤ 지원·합격 목록에서: 지원·합격 탭(입시 상자 안)
  await page.goto(`/#/${WS}/apply?y=all`);
  await page.locator(".main table tbody tr", { hasText: "탭가" }).locator("td").first().click();
  await at("apply", I.탭가);
  await on("apply", "지원·합격", "apply");
  await expect(back).toHaveText("← 지원·합격 목록");
  // ⑥ 내신 › 성적 입력에서(학생 화면 내신 탭 → 내신 줄 → 성적 입력 → ↗): 내신 탭, [← 내신 목록] = 그 성적 입력
  await tabOf(page, "naesin").click();
  await at("naesin", I.탭가);
  await page.getByTestId("stu-naesin").locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/naesin/input\\?`));
  await page.getByRole("link", { name: "탭가 학생 상세" }).first().click();
  await at("naesin", I.탭가);
  await on("naesin", "내신", "naesin");
  await expect(back).toHaveText("← 내신 목록");
  await expect(back).toHaveAttribute("href", /\/naesin\/input\?/);
  // 새로 고치면 처음 연 목록을 모른다 → 학생 목록(같은 조건)
  await page.reload();
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect(back).toHaveText("← 학생 목록");
  // 옛 탭 주소(#/…/students/<학생>/<탭>)는 그 탭의 메뉴 주소로 바꿔 적음
  await page.goto(one(I.탭가, "class"));
  await at("class", I.탭가);
  await on("class", "실전특강", "class");
});

// 늦은 응답(누름 점검 흠): 왼쪽 명단을 빠르게 두 번 누르면 앞 학생 응답이 뒤에 와도 지금 학생 화면을 덮지 않음 — 받은 학생 번호를 지금 주소의 학생과 대조
test("왼쪽 명단 빠르게 두 번: 앞 학생(탭가) 응답을 늦춰도 화면은 나중에 누른 학생(탭다) · 생기부 탭(입시 학생 응답)도 같음", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/${WS}/class/${I.term}/roster`);
  await page.locator(".main").getByRole("link", { name: "탭다", exact: true }).click();
  await expect(page.getByRole("heading", { name: "탭다" })).toBeVisible();
  const items = page.locator(".side nav.s2 a.item");
  let held = 0, done = 0;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    const hold = !!b && (b.id === I.탭가 || b.student_id === I.탭가);
    if (hold) { held++; await new Promise((w) => setTimeout(w, 1500)); }
    await r.continue().catch(() => undefined);
    if (hold) done++;
  });
  for (const tab of ["class", "record"]) {
    await tabOf(page, tab).click();
    await expect(page).toHaveURL(new RegExp(`/${tab}/${I.탭다}`));
    await items.filter({ hasText: "탭가" }).click();
    await items.filter({ hasText: "탭다" }).click();
    await expect.poll(() => done, { timeout: 10_000 }).toBe(held); // 늦춘 앞 학생 응답이 다 온 뒤
    await expect(page).toHaveURL(new RegExp(`/${tab}/${I.탭다}`));
    await expect(page.getByRole("heading", { name: "탭다" })).toBeVisible();
    await expect(page.locator(".side nav.s2 a.item.on")).toHaveText(/^탭다/);
    await expect(page.getByRole("heading", { name: "탭가" })).toHaveCount(0);
    await expect(page.locator(".loading")).toHaveCount(0);
  }
  expect(held, "앞 학생 요청을 실제로 늦췄음").toBeGreaterThan(0);
  // 주소가 다른 학생의 입시 세부 화면(자소서 편집 essay/<탭가>/<등록>)으로 옮겨 간 뒤 앞 학생(탭다) 응답이 옴 → 그 화면은 탭가 그대로
  await page.unroute(API);
  const tr = (await (await page.request.post(API, { headers: { origin: WEB }, data: { action: "admEssayList", token: I.owner, ws: WS } })).json()).rows.find((r: J) => r.name === "탭가").track_id;
  let held2 = 0, done2 = 0;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    const hold = !!b && (b.id === I.탭다 || b.student_id === I.탭다);
    if (hold) { held2++; await new Promise((w) => setTimeout(w, 1500)); }
    await r.continue().catch(() => undefined);
    if (hold) done2++;
  });
  await expect(page).toHaveURL(new RegExp(`/record/${I.탭다}`));
  await page.reload(); // 같은 주소라 goto 로는 다시 받지 않음 — 새로 고쳐 탭다 요청을 늦춤
  await expect.poll(() => held2, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.evaluate((h) => { location.hash = h; }, `#/${WS}/essay/${I.탭가}/${tr}`);
  await expect.poll(() => done2, { timeout: 10_000 }).toBe(held2);
  await expect(page.locator(".head")).toContainText("탭가");
  await expect(page.locator(".head")).not.toContainText("탭다");
  await page.locator(".head").getByRole("tab", { name: "생기부 진단" }).click();
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect(page.getByLabel("업로드한 생기부")).toBeVisible();
  await page.unroute(API);
  // 늦춘 학생을 다시 열면 새로 받아 열림(버린 응답 때문에 '불러오는 중'에 머물지 않음)
  await items.filter({ hasText: "탭가" }).click();
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
});

// ── #193 독립 검수 지적 1~4 재현 시험(고치기 전 실패 확인) ──
test("#193-1 처음 연 목록은 그 학생의 입시 세부 화면(자소서 편집)에 들렀다 와도 그대로 — 머리 탭 링크를 명단으로 잡지 않음", async ({ page, request }) => {
  const tr = (await call(request, "admEssayList")).rows.find((r: J) => r.name === "탭가").track_id;
  await open(page, "owner@test.kr", `/#/${WS}/essay`);
  await page.locator(".main table tbody tr", { hasText: "탭가" }).locator("td").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/essay/${I.탭가}/${tr}`));
  await page.locator(".head").getByRole("tab", { name: "생기부 진단" }).click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/record/${I.탭가}(\\?[^?]*)?$`));
  const back = page.locator(".side .s1 a.btn");
  await expect(back).toHaveText("← 자소서 목록");
  await expect(back).toHaveAttribute("href", new RegExp(`#/${WS}/essay(\\?[^/]*)?$`));
  await expect(page.locator(".side nav.s2 a.item").first()).toHaveText(/^탭가/);
  await expect(page.locator(".side nav.s2")).not.toContainText("생기부 진단");
});

test("#193-2 학생 권한 센터 밖 학생: 입시 목록에서 눌러도·주소로 바로 들어와도 예전 입시 학생 화면(오류 화면 아님)", async ({ page, request }) => {
  const c2 = (await call(request, "me")).centers.filter((c: J) => c.workspace_id === WS)[1].id;
  const id = (await call(request, "studentSave", { name: "탭센", center_id: c2, school_name: "가상중" })).id;
  await call(request, "studentTrackSave", { student_id: id, school_year: Y + 2 });
  await token(request, "tab-x@test.kr", "센터하나");
  await call(request, "userSave", { email: "tab-x@test.kr", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: [I.center] }, m("admission", "viewer")] });
  const old = async () => {
    await expect(page).toHaveURL(new RegExp(`#/${WS}/record/${id}`));
    await expect(page.getByLabel("업로드한 생기부")).toBeVisible();
    await expect(page.locator(".head .tabs a[data-tab=info]"), "학생 화면 탭이 아님").toHaveCount(0);
    await expect(page.getByText("담당 센터의 학생이 아닙니다")).toHaveCount(0);
  };
  await open(page, "tab-x@test.kr", `/#/${WS}/record?y=${Y + 2}`);
  await page.locator(".main table tbody tr", { hasText: "탭센" }).locator("td").first().click();
  await old();
  // 주소로 바로(새로 고침 — 목록이 미리 알린 것 없음): 서버 403 → 예전 입시 학생 화면으로 바꿔 엶
  await page.goto(`/#/${WS}/home`);
  await page.reload();
  await page.goto(`/#/${WS}/record/${id}`);
  await old();
  // 담당 센터 학생은 학생 화면
  await page.goto(`/#/${WS}/record/${I.탭가}`);
  await expect(page.locator(".head .tabs a[data-tab=info]")).toBeVisible();
});

test("#193-3 탭 주소에서도 학생 목록 조건(y 등)을 읽음 — 새로 고쳐도 왼쪽 명단·다음 탭 링크가 같은 조건", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/${WS}/students?y=all`);
  await page.locator(".main table tbody tr", { hasText: "탭가" }).click();
  const grp = page.locator(".side nav.s2 .grp");
  const g = (await grp.textContent())!.trim();
  await tabOf(page, "mock").click();
  await expect(page).toHaveURL(/y=all/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await expect(grp).toHaveText(g);
  await expect(tabOf(page, "class")).toHaveAttribute("href", /y=all/);
});

test("#193-4 작업공간 B 에 없는 메뉴의 학생 주소(mock/<학생>)는 '못 여는 메뉴' 안내", async ({ page, request }) => {
  const yc = (await call(request, "me")).centers.find((c: J) => c.workspace_id === "yonsei").id;
  const y = await (await request.post(API, { headers: { origin: WEB }, data: { action: "studentSave", token: I.owner, ws: "yonsei", name: "탭비", center_id: yc, school_name: "가상고" } })).json();
  await open(page, "owner@test.kr", `/#/yonsei/mock/${y.id}`);
  await expect(page.getByTestId("denied")).toBeVisible();
  await expect(page.locator(".head .tabs a[data-tab=mock]")).toHaveCount(0);
});

test("작업공간 B 보관 창: 자소서 링크 닫힘 문구도 나옴(7-B, 서버가 B 링크도 닫음)", async ({ page, request }) => {
  const wsB = "yonsei";
  const me = await call(request, "me");
  const cB = me.centers.find((c: J) => c.workspace_id === wsB).id;
  const j = await (await request.post(API, { headers: { origin: WEB }, data: { action: "studentSave", token: I.owner, ws: wsB, name: "B탭가", center_id: cB } })).json();
  expect(j.ok).not.toBe(false);
  await open(page, "owner@test.kr", `/#/${wsB}/students/${j.id}`);
  await expect(page.getByRole("heading", { name: "B탭가" })).toBeVisible();
  await page.locator(".head").getByRole("button", { name: "보관", exact: true }).click();
  const d = page.getByTestId("stu-archive");
  await expect(d).toContainText("명단에서만 빠집니다");
  await expect(d).toContainText("열려 있는 학생 자소서 링크는 닫힙니다");
  await page.getByRole("dialog").getByRole("button", { name: "취소" }).click();
});

test("보관: 수강 중인 실전특강 반 목록을 보이고 '함께 빼기'를 고르면 반에서도 뺌", async ({ page, request }) => {
  await open(page, "owner@test.kr", one(I.탭가));
  await expect(page.getByRole("heading", { name: "탭가" })).toBeVisible();
  await page.locator(".head").getByRole("button", { name: "보관", exact: true }).click();
  const d = page.getByTestId("stu-archive");
  await expect(d).toContainText("실전특강 반 1곳에 수강 중입니다");
  await expect(d).toContainText("가상 실전특강반 · A2반");
  await expect(d).toContainText("열려 있는 학생 자소서 링크는 닫힙니다"); // 작업공간 A·B 모두(B 는 위 시험)
  const chk = page.getByLabel("수강 중인 실전특강 반에서도 함께 빼기");
  await expect(chk).not.toBeChecked();
  await chk.check();
  for (const [w, h] of [[1440, 900], [1280, 800], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `5a_09_보관창_${w}`); }
  await page.setViewportSize({ width: 1360, height: 860 });
  // 열린 자소서 링크 1개 → 보관 알림에 막은 링크 수(서버 links_closed)
  const tr = (await call(request, "admEssayList")).rows.find((r: J) => r.name === "탭가").track_id;
  await call(request, "admLink", { track_id: tr });
  await page.getByRole("dialog").getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.locator(".toast.ok")).toContainText("학생 자소서 링크 1개를 닫았습니다");
  await expect(page.locator(".toast.ok")).toContainText("실전특강 반 1곳에서 뺐습니다");
  await expect(page.locator(".head")).toContainText("보관됨");
  const e = (await call(request, "rosterList", { course_id: I.course })).rows.find((r: J) => r.student_id === I.탭가);
  expect(e.status).toBe("left");
  // 바뀐 내역: 학생 보관 + 실전특강 수강 빼기
  await page.goto(one(I.탭가, "history"));
  await expect(hist(page).locator("tbody tr", { hasText: "수강 빼기" })).toContainText("실전특강 · 가상 실전특강반");
  await expect(hist(page).locator("tbody tr", { hasText: "학생 보관" })).toBeVisible();
  // 반이 없는 학생: 함께 빼기 고르기 없음, 반은 건드리지 않음(빼지 않음을 고른 것과 같음)
  await page.goto(one(I.탭나));
  await page.locator(".head").getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.getByTestId("stu-archive")).not.toContainText("실전특강 반");
  await expect(page.getByLabel("수강 중인 실전특강 반에서도 함께 빼기")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.locator(".head")).toContainText("보관됨");
  // 반에 있지만 함께 빼기를 고르지 않음 → 반에 그대로
  await page.goto(one(I.탭다));
  await page.locator(".head").getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.getByTestId("stu-archive")).toContainText("반에는 그대로 남습니다");
  await page.getByRole("dialog").getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.locator(".head")).toContainText("보관됨");
  expect((await call(request, "rosterList", { course_id: I.course })).rows.find((r: J) => r.student_id === I.탭다).status).toBe("active");
  // #193 왼쪽 명단(보관 포함): 보관한 학생은 이름 뒤 흐린 '보관' 한 마디(칩 아님)
  await page.goto(`${one(I.탭다)}?ar=1&y=all`);
  await page.reload();
  const it = page.locator(".side nav.s2 a.item", { hasText: "탭가" }); // 탭가도 위에서 보관함(명단 조건에 남는 학생)
  await expect(it.locator(".stu-arch")).toHaveText("보관");
  await expect(it.locator(".chip")).toHaveCount(0);
});

test("사진: 목록·탭 여덟·등록 화면을 1440·1280·390 폭으로", async ({ page }) => {
  test.skip(!shots, "사진 폴더(SHOTS_DIR)가 없으면 찍지 않음");
  await open(page, "owner@test.kr", `/#/${WS}/students`);
  const pages: [string, string, () => Promise<void>][] = [
    ["목록", `/#/${WS}/students?y=all&k=all&ar=1`, async () => { await expect(page.locator(".main table tbody tr").first()).toBeVisible(); }],
    ["학생정보", one(I.탭가, "info"), async () => { await expect(page.getByTestId("stu-info")).toBeVisible(); }],
    ["모의고사", one(I.탭가, "mock"), async () => { await expect(page.getByTestId("stu-mock")).toBeVisible(); }],
    ["내신", one(I.탭가, "naesin"), async () => { await expect(page.getByTestId("stu-naesin")).toBeVisible(); }],
    ["실전특강", one(I.탭가, "class"), async () => { await expect(page.getByTestId("stu-course")).toBeVisible(); }],
    ["생기부", one(I.탭가, "record"), async () => { await expect(page.getByLabel("업로드한 생기부")).toBeVisible(); }],
    ["지원합격", one(I.탭가, "apply"), async () => { await expect(page.getByTestId("stu-adm-track")).toBeVisible(); }],
    ["바뀐내역", one(I.탭가, "history"), async () => { await expect(hist(page).locator("tbody tr").first()).toBeVisible(); }],
    // 옛 등록 주소 = 목록 위 [학생 등록] 창(한 명 / 여러 명 탭 — 항목 117 뼈대 9절)
    ["등록", `/#/${WS}/students/new`, async () => { await expect(page.getByRole("dialog", { name: "학생 등록" }).getByRole("button", { name: "등록", exact: true })).toBeVisible(); }],
    ["여러명등록", `/#/${WS}/students/new/many`, async () => { await expect(page.getByRole("dialog", { name: "학생 등록" }).getByRole("button", { name: "+ 1줄" })).toBeVisible(); }],
  ];
  for (const [w, h] of [[1440, 900], [1280, 800], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const [n, p, ready] of pages) {
      await page.goto(p);
      await ready();
      await expect(page.locator(".loading")).toHaveCount(0);
      // 본문이 옆으로 밀리지 않음(화면_기준 4-3)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}px ${n}: 옆으로 밀림`).toBe(true);
      await page.screenshot({ path: `${shots}/5a_10_${n}_${w}.png`, fullPage: true });
    }
  }
});
