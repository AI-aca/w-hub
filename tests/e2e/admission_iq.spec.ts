// 6-10·6-14 화면 시험: 입시 › 학생 목록의 '예상질문' 보기 · 학생 한 명 › 예상질문 탭(종류 고르기·질문·학생 답 읽기만·만들기 확인 창·초기화·진행 보기·인쇄) · 점수 근거 탭(옛 과학고 채점 결과, 역할별) · 권한 · 좁은 화면.
// 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다: 질문은 시험 DB 에 가상 묶음을 넣고, [다시 만들기]는 확인 창까지만 보고 [취소]한다.
// (AI 를 부르는 흐름·두 번 막기는 서버 시험 tests/server/admission_iq_test.ts 에서 가짜 AI 로). 진행 보기는 시험 DB 에 '만드는 중' 작업 한 줄을 넣고 실패로 바꿔 본다.
// 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 admission_iq/.
import { execFileSync } from "node:child_process";
import { auditPrint, savedPdf } from "./print_audit";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { menuPaper } from "./print_engines";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_iq`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const SCH = "가상질문과고";
const QS = [1, 2, 3].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
  mainQuestion: `🎯 가상 면접 질문 ${i} 입니다?`, intention: `💡 가상 출제 의도 ${i}`, tailQuestions: [`🔗 <꼬리질문> 가상 꼬리 질문 ${i}-1`, `가상 꼬리 질문 ${i}-2`] }));
const T1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1";
const ANS = "가상 학생이 쓴 지어낸 답입니다.";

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
/** 6-B: 다시 만든 화면은 칸·단추 높이·글자 크기 6단계(uiux 전체 점검 규칙)도 0건 */
async function sizes(page: Page, where: string) {
  const f = (await audit(page, true)).findings.filter((x) => x.rule.startsWith("규격_"));
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 규격(높이·글자) 위반`).toEqual([]);
}
async function open(page: Page, email: string, path = "/#/weiz/record") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 학생 탭 이름 아래 한 줄(그 일의 지금 상태) */
const under = (page: Page, k: string) => page.locator(`.head .tabs a[data-tab=${k}] small`);
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
/** 지원학교 고르기: 긴 학교 이름도 칸 안에 다 보임(152px 고정이면 10자쯤에서 잘렸음). 칸에 가상 긴 이름을 넣어 재고 되돌린다 */
async function schoolFits(page: Page) {
  const left = await page.getByLabel("지원학교", { exact: true }).evaluate((e) => {
    const s = e as HTMLSelectElement, was = s.selectedIndex, o = new Option("가상한누리국제외국어고등학교");
    s.add(o); s.selectedIndex = o.index;
    const cs = getComputedStyle(s), g = document.createElement("canvas").getContext("2d")!;
    g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const v = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - g.measureText(o.text).width;
    o.remove(); s.selectedIndex = was;
    return v;
  });
  expect(left, "지원학교 고르기에서 남는 폭(px)").toBeGreaterThanOrEqual(-1);
}
/** 생기부 · 자소서 가르는 색(원장님 12-24): 화면 제목 · 질문/답 칸 머리 · 왼쪽 켜진 줄이 같은 색이고, 다른 칸 머리는 그 색이 아님. 색은 칸 자리로 칠하므로(iq.css) 칸이 바뀌면 여기서 걸린다 */
const seen: Record<string, string> = {};
async function tone(page: Page, ko: "생기부" | "자소서") {
  const color = (l: ReturnType<Page["locator"]>) => l.evaluate((e) => getComputedStyle(e).color);
  const c = await color(page.locator(".head h1.title")), th = page.locator(".content table.t thead th");
  for (const n of [`${ko} 질문`, "질문 수", "답 수", "학생 답"]) expect(await color(th.filter({ hasText: n })), `${n} 칸 머리`).toBe(c);
  expect(await color(page.locator(".side a.item.on")), "왼쪽 켜진 줄").toBe(c);
  expect(await color(th.filter({ hasText: "지원학교" })), "다른 칸 머리").not.toBe(c);
  seen[ko] = c;
  if (seen["생기부"] && seen["자소서"]) expect(seen["생기부"], "두 화면의 색이 다름").not.toBe(seen["자소서"]);
}
const iqUrl = (k = "A") => `/#/weiz/interview/${S[k]}/${S["t" + k]}`;

test("준비: 입시 영역 켜기(시험 DB 만)·계정(열람·관리·소라 관리)·가상 학생·자소서 최종제출·글자 생기부·가상 예상질문·답·옛 과학고 채점", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.workspace_id === "weiz" && c.name === n).id;
  const m = (role: string, ids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: ids });
  for (const [e, ms, n] of [["iq-vw@test.kr", [m("viewer")], "질문열람"], ["iq-ad@test.kr", [m("admin")], "질문관리"], ["iq-sad@test.kr", [m("admin", [cid("송도")])], "소라관리"]] as [string, J[], string][]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [...ms, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, n);
  }
  for (const [k, n, c] of [["A", "가상질갑", "송도"], ["B", "가상질을", "청라"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid(c), school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 문항", limit_chars: 100, details: [] }] });
  const rows = (await call(request, "admList")).rows as J[];
  for (const k of ["A", "B"]) { S["t" + k] = rows.find((r) => r.student_id === S[k]).track_id; await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: SCH }); }
  await db`update admission.profiles set essay_status = '최종제출' where track_id = ${S.tA}`;
  await db`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.A}, 'ALL', ${"가상 생기부 글자 가상질갑 가상중"}, now(), 'gasang.pdf')`;
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tA}, 'ps', ${db.json(QS)}, '자소서 최신버전', 'test-model', 'owner@test.kr')`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tA}, 'ps', ${T1}, ${ANS})`;
  // AI 키·지시문(자소서 기반만) — [다시 만들기] 단추가 켜지는지만 본다(누르면 확인 창에서 취소). 생기부 기반 지시문은 없음 → 단추 꺼짐·쉬운 말 안내
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  await db`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_ps', 1, ${"가상 지시문"})`;
  const ex = { mathGrades: ["2-1 수학 B (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: ["가상 기본"], negativeArr: [] } }, careerGoalsExtracted: ["가상 과학자"] };
  await db`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, report_md, created_at)
    values (${S.A}, 'sci', 'ALL', 301, true, ${db.json(ex)}, ${"# 가상 종합 평가\n**학업역량 (210점 만점)**: 999 점\n- 가상 목록 한 줄\n<!-- ADMIN_ONLY_START -->\n가상 관리자 전용\n<!-- ADMIN_ONLY_END -->\n---\n## SYSTEM_DATA\n{}"}, now() - interval '1 year')`;
});

test("예상질문 보기(열람): 왼쪽 생기부로 만든 질문 · 자소서로 만든 질문 + 위 탭 [영재학교 | 과학고](항목 170) · 원본 칸 · 미생성/답 확인 · 줄을 누르면 예상질문 탭", async ({ page }) => {
  await open(page, "iq-vw@test.kr");
  await page.locator(".top").getByRole("link", { name: "면접", exact: true }).click();
  // 위 띠 입시 메뉴의 첫 목록(옛 전체 목록·표 보기 줄은 없앰, 항목 117): 제목 = 왼쪽에서 켜진 줄 이름. 작업공간 A 면접 왼쪽 = 생기부 기반 질문 · 자소서 기반 질문(항목 170)
  await expect(page.getByRole("heading", { name: "생기부로 만든 질문" })).toBeVisible();
  await expect(page.locator(".side a.item").filter({ hasText: "질문" })).toHaveText(["생기부로 만든 질문", "자소서로 만든 질문"]);
  // 목록 위 탭(공용 머리 탭): 두 가상 학생은 과학고만 지원 → [영재학교] 탭이 비어 학생이 있는 [과학고] 탭으로 열림(찾기 시험 A32 — 둘 다 있으면 영재학교)
  const tabs = page.locator(".head .tabs");
  await expect(tabs.getByRole("tab")).toHaveText(["영재학교", "과학고"]);
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText("과학고");
  await expect(row(page, "가상질갑")).toHaveCount(1);
  await tabs.getByRole("tab", { name: "영재학교" }).click();
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText("영재학교");
  await expect(row(page, "가상질갑")).toHaveCount(0);
  await tabs.getByRole("tab", { name: "과학고" }).click();
  await expect(page).toHaveURL(/[?&]kind=sci(&|$)/);
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText("과학고");
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "지원학교", "수학 선생님", "과학 선생님", "생기부 질문", "질문 수", "답 수", "학생 답"]); // 첫 화면 학년도 = 지금 학년도(검수 Rv162 ⑤) → 표의 학년도 칸은 '입시가 안 끝난 학생 모두'일 때만(lean, 설계 2-2)
  await tone(page, "생기부");
  await schoolFits(page);
  // '관리 중 전체'를 고르면 학년도 칸이 돌아오고 이름은 네 목록 모두 '입시 학년도'(확인 검수 Cf162 N3). 아래 시험은 다시 지금 학년도로. 탭(주소 kind)은 그대로
  const yr = page.locator(".cond").getByLabel("입시 학년도", { exact: true });
  await yr.selectOption("");
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "입시 학년도", "지원학교", "수학 선생님", "과학 선생님", "생기부 질문", "질문 수", "답 수", "학생 답"]);
  await yr.selectOption("2028");
  await expect(page).toHaveURL(/[?&]kind=sci(&|$)/);
  // 통계 상자 대신 숫자 붙은 빠른 거름 칩(설계 2-2: 미생성 · 생성됨 · 답 있음, 항목 117)
  await expect(page.getByRole("group", { name: "빠른 거름" }).getByRole("button")).toHaveText([/^전체\d+$/, /^아직 없음\d+$/, /^만듦\d+$/, /^답 있음\d+$/, /^내가 볼 답이 있는 학생\d+$/]);
  const a = row(page, "가상질갑");
  // 관리가 아닌 계정: 단추 대신 뜻(찾기 시험 A32 — '-'만 보여 질문이 없는 줄 앎). 이 종류는 없고 다른 종류(자소서 기반)에 있으면 문항 칸에 그 수
  await expect(a.locator("td").nth(6), "생기부 기반(과학고용) 질문 없음 — 열람은 [질문 만들기] 없이 이 종류만 없다고").toHaveText("생기부 질문만 없음");
  await expect(a.locator("td").nth(7)).toHaveText(/^자소서 질문 \d+개$/);
  // 왼쪽 [자소서 기반 질문]으로 옮겨도 고른 탭(과학고)은 그대로
  await page.locator(".side").getByRole("link", { name: "자소서로 만든 질문" }).click();
  await expect(page.getByRole("heading", { name: "자소서로 만든 질문" })).toBeVisible();
  await tone(page, "자소서");
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText("과학고");
  await expect(a.locator("td").nth(7), "질문 수 칸").toHaveText(/^\d+개$/);
  await expect(a.locator("td").nth(8), "답 수 칸").toHaveText(/^\d+개$/);
  await expect(a.locator("td").nth(9).locator('[data-act="iq-answers"]'), "답 칸(단추만 — 한 칸에 한 종류)").toBeVisible();
  await expect(a.locator("td").nth(6), "열람: [질문] 칸은 누를 단추 없이 '만듦'(전에는 '-' — 찾기 시험 A32)").toHaveText("만듦");
  await expect(row(page, "가상질을")).not.toContainText("답 확인");
  await clean(page, "예상질문 보기");
  await shot(page, "01_예상질문_목록");
  await a.click();
  await expect(page).toHaveURL(new RegExp(`/interview/${S.A}/${S.tA}(\\?.*)?$`));
  await expect(page.getByRole("heading", { name: "가상질갑", exact: true })).toBeVisible();
  await expect(page.locator("aside.side"), "예상질문 탭은 왼쪽 칸 없이").toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { selected: true }), "자소서로 만든 질문 목록에서 연 학생").toContainText("자소서로 만든");
  // 학급 거르기(주소 k)를 건 채 학교 탭을 눌러도 학급 값은 그대로(탭 주소 꼬리는 kind — k 는 학급, 총괄 결정)
  await page.goto("/#/weiz/interview?kind=gifted&k=-");
  await expect(page.getByRole("heading", { name: "생기부로 만든 질문" })).toBeVisible();
  await tabs.getByRole("tab", { name: "과학고" }).click();
  await expect(page).toHaveURL(/[?&]kind=sci(&|$)/);
  await expect(page, "학급 값 남음").toHaveURL(/[?&]k=-(&|$)/);
  await expect(page.getByRole("button", { name: "조건 풀기" }), "학급 거름이 걸린 채").toBeVisible();
  await expect(row(page, "가상질갑")).toHaveCount(1);
});

test("줄·[답 확인]은 그 목록의 종류로 엶(생기부로 만든 질문 → 생기부 기반 · 자소서로 만든 질문 → 자소서 기반, 항목 170) · Ctrl+누름은 이 탭에 남지 않음 · 목록 밖에서 열면 질문이 있는 탭 (품질 E4 — 작업공간 A·B 같은 목록 부품 iqlist.ts)", async ({ page }) => {
  // 가상질을에게만 생기부·자소서 기반 질문을 잠시 넣는다(이 시험 끝에 지움 — 뒤 시험의 '미생성' 기대를 건드리지 않게)
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tB}, 'record', ${db.json(QS)}, '가상 생기부', 'test-model', 'owner@test.kr')`;
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tB}, 'ps', ${db.json(QS)}, '자소서 최신버전', 'test-model', 'owner@test.kr')`;
  const kindOn = () => page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { selected: true });
  const at = (k: string) => expect(page).toHaveURL(new RegExp(`/interview/${S[k]}/${S["t" + k]}(\\?.*)?$`));
  try {
    await open(page, "iq-vw@test.kr", "/#/weiz/interview?kind=sci");
    // Ctrl+누름 = 새 탭: 이 탭에는 고른 종류가 남지 않아야 한다(PR #143 확인 검수 낮음) — 목록 밖(주소)으로 그 학생을 열면 전처럼 자소서 기반(둘 다 있으면)
    const [tab2] = await Promise.all([page.context().waitForEvent("page"), row(page, "가상질을").locator('[data-act="iq-answers"]').click({ modifiers: ["Control"] })]);
    await tab2.close();
    await page.goto(iqUrl("B"));
    await at("B");
    await expect(kindOn(), "새 탭으로 연 뒤 이 탭은 그대로").toContainText("자소서로 만든");
    // 생기부 기반 질문 목록: 줄(학생 칸)을 누르면 생기부 기반(이미 연 학생 — 바로 바뀜)
    await page.goto("/#/weiz/interview?kind=sci");
    await row(page, "가상질을").locator("td").nth(1).click();
    await at("B");
    await expect(kindOn(), "생기부로 만든 질문 목록의 줄").toContainText("생기부로 만든");
    // 자소서 기반 질문 목록: 다른 학생을 한 번 열어 둔 뒤([답 확인]이 '새로 여는 학생' 길을 지나게) [답 확인] = 자소서 기반
    await page.goto("/#/weiz/interview/ps?kind=sci");
    await row(page, "가상질갑").locator("td").nth(1).click();
    await at("A");
    await expect(kindOn(), "자소서로 만든 질문 목록의 줄").toContainText("자소서로 만든");
    await page.goto("/#/weiz/interview/ps?kind=sci");
    await row(page, "가상질을").locator('[data-act="iq-answers"]').click();
    await at("B");
    await expect(kindOn(), "자소서로 만든 질문 목록의 [답 확인]").toContainText("자소서로 만든");
    await page.goto("/#/weiz/interview?kind=sci");
    await row(page, "가상질을").locator('[data-act="iq-answers"]').click();
    await at("B");
    await expect(kindOn(), "생기부로 만든 질문 목록의 [답 확인]").toContainText("생기부로 만든");
    // 목록 밖(주소)에서 열 때 생기부 기반만 있으면 생기부 기반(빈 자소서 탭이 먼저 열리지 않음 — 입시 둘러보기 117). 화면 상태를 비우게 다시 불러온다(로그인은 남음)
    await db`delete from admission.interviews where track_id = ${S.tB} and kind = 'ps'`;
    await page.goto(iqUrl("B"));
    await page.reload();
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(kindOn(), "질문이 있는 탭 먼저").toContainText("생기부로 만든");
  } finally {
    await db`delete from admission.interviews where track_id = ${S.tB} and kind in ('record', 'ps')`;
  }
});

test("예상질문 탭(열람): 질문 목록 · 면접 질문·출제 의도·꼬리 질문 · 학생 답 읽기만 · 만들기·초기화 단추 없음 · 생기부 기반 미생성", async ({ page }) => {
  await open(page, "iq-vw@test.kr", iqUrl());
  const list = page.getByLabel("질문 목록");
  await expect(list.locator(".iq-item")).toHaveCount(3);
  // 질문 제목 앞 그림 글자(📝)는 화면에 그릴 때만 뗌 — 저장된 제목은 그대로(항목 170 · 총괄 msg_94d32029c18d)
  await expect(list.locator(".iq-item").first()).toContainText(T1.replace("📝 ", ""));
  await expect(page.locator(".content"), "질문 제목에 그림 글자 없음").not.toContainText("📝");
  await expect(page.locator(".content"), "저장된 꼬리 질문 앞의 표시 글자는 보여 줄 때 뗌").not.toContainText("<꼬리질문>");
  await expect(list.locator(".iq-item").first()).toContainText("답 있음");
  const d = page.getByLabel("고른 질문");
  await expect(d, "AI 가 쓴 질문 · 의도 · 꼬리 질문의 그림 글자도 보여 줄 때 뗌(원장님 12-18)").not.toContainText(/\p{Extended_Pictographic}/u);
  await prShot(page, 920, "iq-nopic");
  for (const t of ["가상 면접 질문 1 입니다?", "가상 출제 의도 1", "가상 꼬리 질문 1-1", "가상 꼬리 질문 1-2", ANS]) await expect(d).toContainText(t);
  // 항목 116: 열람도 답을 읽기 전용 칸 하나로 본다(칸 안에 첨삭 색) — 고쳐 쓰는 칸·고르기 줄은 없음
  await expect(d.locator("input"), "열람은 고르는 칸 없음").toHaveCount(0);
  await expect(d.locator("textarea"), "열람은 답을 읽기 전용 칸 하나로").toHaveCount(1);
  await expect(d.locator("textarea")).toHaveJSProperty("readOnly", true);
  await list.locator(".iq-item").nth(1).click();
  await expect(d).toContainText("학생이 아직 답을 쓰지 않았습니다");
  for (const b of [/만들기/, /질문과 답 삭제/]) await expect(page.getByRole("button", { name: b })).toHaveCount(0);
  await expect(page.locator(".btn.pri"), "열람은 주 단추 없음").toHaveCount(0);
  await expect(page.locator(".head")).toContainText("지원학교 가상질문과고");
  await expect(page.getByText("첨삭"), "첨삭이 없으면 열람에게는 첨삭 칩·미리 보기·첨삭 메모 상자가 보이지 않음").toHaveCount(0);
  await clean(page, "예상질문 탭(열람)");
  await sizes(page, "예상질문 탭(열람)");
  await shot(page, "02_예상질문_탭_열람");
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(page.getByText("아직 만든 생기부(과학고용) 예상질문이 없습니다")).toBeVisible();
});

test("만들기: 학생 답이 있는 묶음은 원장만 [다시 만들기](관리 = 까닭 한 줄) · 확인 창(답 수 · 되돌릴 수 없음 · 요금) → 취소하면 서버에 안 감 · 지시문 없는 종류는 단추 꺼짐", async ({ page: adPage, browser }) => {
  // 관리 계정: 가상질갑 자소서 기반 묶음에 답 1개 → 단추 대신 까닭 한 줄(서버도 403 has_answers — 서버 시험 admission_iq_test, 총괄 msg_fea2cdb2e323)
  await open(adPage, "iq-ad@test.kr", iqUrl());
  await expect(adPage.locator('.head [data-act="iq-redo-blocked"]')).toBeVisible();
  await expect(adPage.getByRole("button", { name: "다시 만들기" })).toHaveCount(0);
  await adPage.goto("/#/weiz/interview/ps?kind=sci");
  await expect(row(adPage, "가상질갑").locator('[data-act="iq-redo-blocked"]')).toBeVisible();
  await expect(row(adPage, "가상질갑").locator('[data-act="iq-redo"]')).toHaveCount(0);
  await shot(adPage, "03_다시만들기_막힘_관리");
  // 원장(새 창 — 로그인이 따로): [다시 만들기] → 확인 창에 답 수
  const page = await browser.newPage();
  try {
  await open(page, "owner@test.kr", iqUrl());
  const again = page.getByRole("button", { name: "다시 만들기" });
  await expect(again).toBeEnabled();
  // 주 단추 [다시 만들기]는 머리 오른쪽(34px .btn.pri 하나) · 보조 [인쇄] · 지우기는 머리가 아니라 맨 아래 만든 날 줄 옆(항목 170)
  await expect(page.locator(".head .btn.pri")).toHaveText("다시 만들기");
  await expect(page.locator(".btn.pri")).toHaveCount(1);
  await expect(page.locator(".head").getByRole("button", { name: "인쇄", exact: true })).toBeVisible();
  await expect(page.locator(".head .btn.bad")).toHaveCount(0);
  await expect(page.locator(".iq-made [data-act=iq-reset]")).toHaveText("자소서 질문과 답 삭제");
  await expect(page.getByTestId("iq-made")).toContainText("만듦");
  // 고른 질문의 칸 이름에 그림 글자 없음(총괄 (나))
  await expect(page.getByLabel("고른 질문").locator(".iq-sec > b")).toHaveText(["자소서 질문", "출제 의도", "꼬리 질문", "학생 답"]);
  await sizes(page, "예상질문 탭(관리)");
  await again.click();
  const d = dlg(page, "자소서 예상질문 다시 만들기");
  await expect(d).toContainText("학생 답 1개가 있습니다");
  await expect(d).toContainText("되돌릴 수 없습니다");
  await expect(d).toContainText("AI 요금도 한 번 더 듭니다");
  await shot(page, "03_다시만들기_확인창", false);
  await d.getByRole("button", { name: "취소" }).click();
  expect((await db`select count(*)::int as n from core.jobs where kind like 'iq_%'`)[0].n, "취소하면 작업을 만들지 않음").toBe(0);
  await expect(page.getByText("AI 지시문이 아직 없습니다"), "보는 종류(자소서 기반)와 상관없는 지시문 안내는 숨김").toHaveCount(0);
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeDisabled();
  await expect(page.getByText("AI 지시문이 아직 없습니다(예상질문(생기부 기반))")).toBeVisible();
  await clean(page, "예상질문 탭(관리)");
  await shot(page, "04_생기부기반_지시문없음");
  // 목록 [질문] 칸(원장): 질문이 있으면 [다시 만들기] → 같은 확인 창 → 취소하면 서버에 안 감 · [답] 칸은 [답 확인]만(원장님 확정 12-19, 총괄 msg_224bb1dc4d1b)
  await page.goto("/#/weiz/interview/ps?kind=sci");
  const r = row(page, "가상질갑");
  await expect(r.locator('[data-act="iq-answers"]')).toBeVisible();
  await r.locator('[data-act="iq-redo"]').click();
  const d2 = dlg(page, "자소서 예상질문 다시 만들기");
  await expect(d2).toContainText("학생 답 1개가 있습니다");
  await expect(d2).toContainText("기존 질문이 새 질문으로 바뀌고 되돌릴 수 없습니다");
  await d2.getByRole("button", { name: "취소" }).click();
  await expect(page, "취소하면 목록 그대로").toHaveURL(/\/interview\/ps\?(.*&)?kind=sci(&|$)/);
  expect((await db`select count(*)::int as n from core.jobs where kind like 'iq_%'`)[0].n, "목록에서 취소해도 작업을 만들지 않음").toBe(0);
  } finally { await page.close(); }
});

test("진행 보기: 만드는 중 작업이 있으면 안내·단추 꺼짐 · 실패로 끝나면 쉬운 말 알림(멈춘 채 남지 않음)", async ({ page }) => {
  await db`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_record', 1, ${"가상 지시문 2"})`;
  const [j] = await db`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at)
    values ('weiz', 'admission', 'iq_record', ${db.json({ track_id: String(S.tA), req: "e2e" })}, 'running', 1, '생기부 예상질문 만드는 중…', ${db.json({ run: "e2e" })}, 'owner@test.kr', now(), now()) returning id::text as id`;
  await open(page, "iq-ad@test.kr", iqUrl());
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(page.getByText("생기부 예상질문 만드는 중…")).toBeVisible();
  await expect(page.getByRole("button", { name: "만드는 중…" })).toBeDisabled();
  await shot(page, "05_만드는중");
  await db`update core.jobs set status = 'failed', error = 'AI 응답이 끊겼습니다. 다시 눌러 주세요.', message = 'AI 응답이 끊겼습니다. 다시 눌러 주세요.', finished_at = now() where id = ${j.id}`;
  await expect(page.locator("#toasts")).toContainText("AI 응답이 끊겼습니다", { timeout: 10_000 });
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toBeEnabled();
  // 끝까지 만들어지면 탭 이름 아래 '질문 N개'도 새로 고침 없이 바뀜(만들기는 서버에서 끝난다)
  await expect(under(page, "interview")).toHaveText("질문 3개");
  await db`update core.jobs set status = 'running', error = null, message = '생기부 예상질문 만드는 중…', finished_at = null, heartbeat_at = now() where id = ${j.id}`;
  await page.reload();
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(page.getByRole("button", { name: "만드는 중…" })).toBeDisabled();
  await expect(under(page, "interview")).toHaveText("질문 3개");
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tA}, 'record', ${db.json(QS.slice(0, 2))}, '가상', 'test-model', 'owner@test.kr')`;
  await db`update core.jobs set status = 'done', message = '가상 끝', finished_at = now() where id = ${j.id}`;
  await expect(page.locator("#toasts")).toContainText("개를 만들었습니다", { timeout: 10_000 });
  await expect(under(page, "interview"), "만든 두 개가 더해짐").toHaveText("질문 5개");
  await db`delete from admission.interviews where track_id = ${S.tA} and kind = 'record'`; // 뒤 시험이 보던 상태 그대로
});

test("질문과 답 삭제: 답이 있으면 관리는 까닭만(원장만 — 서버도 막음) · 원장은 지울 질문·답 개수를 보이는 확인 창(묻는 사이 학생이 답을 쓰면 지우지 않고 새 수로 다시 물음 · 취소하면 그 답이 보임) → 지움 → 미생성 · 목록도 미생성", async ({ page, browser }) => {
  const pa = await browser.newPage();
  await open(pa, "iq-ad@test.kr", iqUrl());
  await expect(pa.locator("[data-act=iq-reset-blocked]")).toHaveText("학생 답이 있어 원장님만 삭제할 수 있습니다");
  await expect(pa.getByRole("button", { name: /질문과 답 삭제/ })).toHaveCount(0);
  await pa.close();
  // 답이 없을 때 열어 둔 화면 → 확인 창은 0개 → 그사이 학생이 답을 씀 → [삭제]해도 지우지 않고 새 수로 다시 물음(전수조사 169)
  const d = dlg(page, "자소서 질문과 답 삭제"), count = async () => (await db`select (select count(*) from admission.interviews where track_id = ${S.tA} and kind = 'ps')::int as q, (select count(*) from admission.interview_answers where track_id = ${S.tA})::int as a`)[0];
  await db`delete from admission.interview_answers where track_id = ${S.tA}`;
  await open(page, "owner@test.kr", iqUrl());
  await page.getByRole("button", { name: "자소서 질문과 답 삭제" }).click();
  await expect(d).toContainText("질문 3개 · 학생 답 0개가 삭제됩니다");
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tA}, 'ps', ${T1}, ${ANS})`;
  await d.getByRole("button", { name: "삭제" }).click();
  await expect(d).toContainText("그사이 학생이 답을 더 써 0개에서 1개가 되었습니다. 질문 3개 · 학생 답 1개가 삭제됩니다");
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `iq-reset-again-${w}`, w);
  await d.getByRole("button", { name: "취소" }).click();
  await expect(page.getByRole("textbox", { name: "학생 답(읽기만)" }), "취소하면 그사이 쓴 답이 보임").toHaveValue(ANS);
  expect(await count()).toEqual({ q: 1, a: 1 });
  await page.getByRole("button", { name: "자소서 질문과 답 삭제" }).click();
  await expect(d).toContainText("질문 3개 · 학생 답 1개가 삭제됩니다");
  await shot(page, "06_초기화_확인창", false);
  await d.getByRole("button", { name: "삭제" }).click();
  await expect(page.locator("#toasts")).toContainText("자소서 질문 3개와 학생 답 1개를 삭제했습니다");
  await expect(page.getByText("아직 만든 자소서 예상질문이 없습니다")).toBeVisible();
  await expect(under(page, "interview"), "탭 이름 아래 한 줄도 바로").toHaveText("기록 없음");
  expect((await db`select count(*)::int as n from admission.interview_answers where track_id = ${S.tA}`)[0].n).toBe(0);
  await page.locator(".head .crumb").getByRole("link", { name: "면접" }).click(); // 경로 = 지금 입시 메뉴(누르면 그 목록, 항목 117)
  await page.locator(".top").getByRole("link", { name: "면접", exact: true }).click();
  await page.goto("/#/weiz/interview/ps?kind=sci"); // 과학고만 지원한 학생 → 자소서로 만든 질문 · 과학고 탭(항목 170)
  await expect(row(page, "가상질갑").locator('[data-act="iq-make"]')).toBeVisible() // 관리: 질문이 없으면 [질문 만들기](만든 뒤에는 [다시 만들기], 총괄 msg_224bb1dc4d1b);
});

// 옛 과학고 사이트 목록의 [생성](2027SCI script.js 919~931 · 4441~4470): 까닭이 있으면 알리고 멈춤 → 확인 → 만듦 → 목록이 새로 보임. AI 는 부르지 않고 admIqAi 만 가짜로 받아 작업 줄을 넣는다
test("목록 [질문 만들기](관리): 만들 수 없으면 까닭만 · 확인 창 → 취소하면 안 감 · 만들면 목록에 '만드는 중' → 끝나면 알림과 [다시 만들기]", async ({ page }) => {
  const sent: J[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b.action !== "admIqAi") return r.fallback();
    sent.push(b);
    const [j] = await db`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at)
      values ('weiz', 'admission', 'iq_ps', ${db.json({ track_id: String(S.tA), req: String(b.req) })}, 'running', 1, '자소서 예상질문 만드는 중…', ${db.json({ run: "e2e" })}, 'iq-ad@test.kr', now(), now()) returning id::text as id`;
    return r.fulfill({ json: { ok: true, job_id: j.id, again: false, running: false } });
  });
  try {
    await open(page, "iq-ad@test.kr", "/#/weiz/interview/ps?kind=sci");
    const url = page.url(), mk = (n: string) => row(page, n).locator('[data-act="iq-make"]'), d = dlg(page, "자소서 예상질문 만들기");
    // 최종 제출 전(가상질을): 확인 창 없이 까닭만
    await mk("가상질을").click();
    await expect(page.locator("#toasts")).toContainText("자소서가 최종 제출 전입니다");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await mk("가상질갑").click();
    await expect(d).toContainText("가상질갑 학생 · 자소서 내용으로 AI 예상질문을 만듭니다(AI 요금이 듭니다).");
    await clean(page, "목록 질문 만들기 확인 창");
    await shot(page, "06b_목록_질문만들기_확인창", false);
    await d.getByRole("button", { name: "취소" }).click();
    expect(sent, "취소 · 까닭이 있는 줄은 서버에 보내지 않음").toEqual([]);
    await mk("가상질갑").click();
    await d.getByRole("button", { name: "만들기" }).click();
    await expect(row(page, "가상질갑")).toContainText("만드는 중");
    expect(page.url(), "목록을 떠나지 않음").toBe(url);
    expect(sent.map((b) => [b.track_id, b.kind, b.redo, "basis" in b])).toEqual([[S.tA, "ps", false, false]]);
    await shot(page, "06c_목록_만드는중");
    await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tA}, 'ps', ${db.json(QS)}, '자소서 최신버전', 'test-model', 'iq-ad@test.kr')`;
    await db`update core.jobs set status = 'done', message = '끝', result = ${db.json({ count: 3 })}, finished_at = now() where kind = 'iq_ps' and target->>'track_id' = ${String(S.tA)}`;
    await expect(page.locator("#toasts")).toContainText("가상질갑 · 자소서 예상질문 3개를 만들었습니다", { timeout: 10_000 });
    await expect(row(page, "가상질갑").locator('[data-act="iq-redo"]')).toBeVisible();
    await expect(row(page, "가상질갑").locator('[data-act="iq-count"]')).toHaveText("3개");
    await shot(page, "06d_목록_만든뒤");
  } finally {
    await db`delete from admission.interviews where track_id = ${S.tA} and kind = 'ps'`;
    await db`delete from core.jobs where kind = 'iq_ps' and target->>'track_id' = ${String(S.tA)}`;
  }
});

test("인쇄: [인쇄] = 공용 종이 틀(로고 · 작업공간 · 만든 날 · 누구 것) · 질문·꼬리 질문 | 학생 답 표 · 파일 이름(학교가 비면 \"학교 미입력\")", async ({ page }) => {
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tA}, 'ps', ${db.json(QS)}, '자소서 최신버전', 'test-model', 'owner@test.kr')`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tA}, 'ps', ${T1}, ${ANS})`;
  await open(page, "iq-vw@test.kr", iqUrl());
  await menuPaper(page, "자소서 예상 면접 질문"); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이(위 띠 · 목록 · 단추가 찍히지 않게)
  const printOnce = async () => {
    await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
    await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length)).toBe(1);
    return page.evaluate(() => (window as unknown as { __pt: string[] }).__pt[0]);
  };
  const t = await printOnce();
  const pp = page.locator("#paper-print .paper.flow");
  await expect(pp).toHaveCount(1);
  await expect(pp.locator(".paper-title")).toHaveText("자소서 예상 면접 질문");
  await expect(pp.locator(".paper-info")).toContainText("가상질갑");
  await expect(pp.locator(".paper-info")).toContainText("지원학교");
  await expect(pp.locator(".paper-logo, .paper-mark"), "선생님 화면 종이는 로고 자리 있음").toHaveCount(1);
  await expect(pp.locator(".paper-f span").first()).toContainText("만든 날");
  await expect(pp.locator("tbody tr")).toHaveCount(3);
  await expect(pp).toContainText("가상 꼬리 질문 1-1");
  await expect(pp).not.toContainText(/<꼬리질문>|\p{Extended_Pictographic}/u);
  await expect(pp).toContainText(ANS);
  await expect(pp, "출제 의도는 인쇄에 넣지 않음(원본 PDF 와 같음)").not.toContainText("가상 출제 의도");
  expect(t).toMatch(/^\[자소서_예상질문\] 가상질갑\(/);
  await page.emulateMedia({ media: "print" });
  for (const x of [".iq-grid", ".top", ".head"]) await expect(page.locator(x).first()).toBeHidden();
  await shot(page, "07_인쇄");
  await page.emulateMedia({ media: "screen" });
  await auditPrint(page, `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_예상질문_선생님"); // 인쇄물 점검(A4 미리보기)
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  await savedPdf(page, page.locator(".head").getByRole("button", { name: "PDF로 저장", exact: true }), `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_예상질문_선생님", /^\[자소서_예상질문\] 가상질갑\(.+\)\.pdf$/); // 인쇄 창 없이 바로 파일로
  await prPhoto(page, 852, "question-list", 1280);
  // 학교가 비어 있으면 파일 이름 = (학교 미입력) — 예전 소속미상(출력물 둘러보기 12-17 결정 7)
  const sch0 = (await db`select school_name from people.students where id = ${S.A}`)[0].school_name;
  await db`update people.students set school_name = '' where id = ${S.A}`;
  try {
    await page.reload();
    expect(await printOnce()).toMatch(/^\[자소서_예상질문\] 가상질갑\(학교 미입력\)$/);
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  } finally { await db`update people.students set school_name = ${sch0} where id = ${S.A}`; }
});

// 6-14(예상질문 답 첨삭, 문서 65): 선생님이 학생 답에서 문장을 골라 색·메모 달기 → 고치기 → 다른 선생님이 먼저 고침(409) → 삭제 · 열람은 보기만.
//   문장 고르기 = 끌어 고른 끝(선택 범위 + 마우스 놓기)을 흉내: ANS = "가상 학생이 쓴 지어낸 답입니다." 의 10번째 글자부터 '지어낸 답'(5자), 4번째부터 '학생이'(3자).
async function pickIn(page: Page, start: number, len: number) {
  const ta = page.locator(".iq-read");
  await ta.click();
  await ta.evaluate((t: HTMLTextAreaElement, [s, n]: number[]) => { t.setSelectionRange(s, s + n); t.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); }, [start, len]);
}
const annRows = () => db`select quote, occurrence, color, memo, ver from admission.interview_annotations where track_id = ${S.tA} order by id`;
test("6-14 답 첨삭(관리): 문장 골라 색·메모 달기 · 목록·칩·색칠 · 고치기 · 409 충돌 · 삭제 · 열람은 보기만", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "iq-ad@test.kr", iqUrl());
  const notes = page.getByLabel("첨삭 메모"), d = page.getByLabel("고른 질문"), list = page.getByLabel("질문 목록");
  await expect(notes).toContainText("첨삭 메모 0");
  await expect(notes).toContainText("이 질문에는 아직 첨삭이 없습니다");
  await expect(d.locator(".iq-read")).toHaveAttribute("readonly", "");
  await expect(d.locator(".iq-read")).toHaveValue(ANS);
  await expect(page.getByRole("button", { name: "색·메모 달기" })).toHaveCount(0);
  await pickIn(page, 9, 5);
  await expect(d.locator(".iq-pick")).toContainText("“지어낸 답”");
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  let w = dlg(page, "첨삭 달기");
  await w.getByRole("radio", { name: /초록/ }).click();
  await w.getByLabel(/메모/).fill("가상 첨삭 메모: 구체적인 예를 더 쓰세요.");
  await shot(page, "13_첨삭_달기창", false);
  await w.getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts")).toContainText("첨삭을 달았습니다");
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  await expect(list.locator(".iq-item").first()).toContainText("첨삭 1");
  // 항목 116: 색은 답 칸 안(칸 뒤 색 층)에 — 답은 한 칸에만(색칠 미리 보기 칸을 따로 두지 않음)
  await expect(d.locator(".an-bd mark.an-mk.green")).toHaveText("지어낸 답");
  await expect(d.locator(".ps-prev"), "답이 두 번 보이지 않음").toHaveCount(0);
  await expect(notes.locator(".ps-alist li")).toHaveCount(1);
  await expect(notes).toContainText("가상 첨삭 메모: 구체적인 예를 더 쓰세요.");
  await pickIn(page, 3, 3);
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  await dlg(page, "첨삭 달기").getByRole("button", { name: "저장" }).click(); // 기본 빨강 · 메모 없음
  await expect(notes.locator(".ps-alist li")).toHaveCount(2);
  await expect(notes.locator(".ps-alist li").first(), "답 글 차례로 번호").toContainText("학생이");
  await expect(notes.locator(".ps-alist li").first()).toContainText("(메모 없음)");
  expect((await annRows()).map((r) => [r.quote, r.occurrence, r.color, r.ver])).toEqual([["지어낸 답", 0, "green", 1], ["학생이", 0, "red", 1]]);
  // 목록의 문장을 누르면 답 칸에서 그 문장을 고름
  await notes.locator(".ps-alist li").nth(1).locator(".iq-qbtn").click();
  expect(await d.locator(".iq-read").evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd])).toEqual([9, 14]);
  await clean(page, "6-14 첨삭(관리)");
  await sizes(page, "6-14 첨삭(관리)");
  await shot(page, "14_첨삭_목록_1440");
  // 고치기: 색·메모만
  await notes.locator(".ps-alist li").nth(1).getByRole("button", { name: "고치기" }).click();
  w = dlg(page, "첨삭 고치기");
  await w.getByRole("radio", { name: /파랑/ }).click();
  await w.getByLabel(/메모/).fill("가상 고친 메모");
  await w.getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts")).toContainText("첨삭을 고쳤습니다");
  await expect(d.locator(".an-bd mark.an-mk.blue")).toHaveText("지어낸 답");
  // 409: 창을 연 사이 다른 선생님이 먼저 고침 → 창에 까닭 · [저장 안 됨] · 쓴 메모 그대로 → [새로 불러오기]
  await notes.locator(".ps-alist li").nth(1).getByRole("button", { name: "고치기" }).click();
  w = dlg(page, "첨삭 고치기");
  await w.getByLabel(/메모/).fill("가상 늦은 메모");
  await db`update admission.interview_annotations set ver = ver + 1, memo = '가상 다른 선생님 메모' where track_id = ${S.tA} and quote = '지어낸 답'`;
  await w.getByRole("button", { name: "저장" }).click();
  await expect(w.getByRole("alert")).toContainText("다른 분이 이 첨삭을 먼저 고쳤습니다");
  await expect(w.getByLabel(/메모/)).toHaveValue("가상 늦은 메모");
  await expect(page.locator(".head .savest")).toHaveText("저장 안 됨");
  await shot(page, "15_첨삭_충돌", false);
  await w.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(notes).toContainText("가상 다른 선생님 메모");
  // 삭제(확인 창) → 학생 답은 그대로
  await notes.locator(".ps-alist li").first().getByRole("button", { name: "삭제" }).click();
  await dlg(page, "첨삭 삭제").getByRole("button", { name: "삭제" }).click();
  await expect(page.locator("#toasts")).toContainText("첨삭을 삭제했습니다");
  await expect(notes.locator(".ps-alist li")).toHaveCount(1);
  expect((await annRows()).map((r) => [r.quote, r.color, r.memo, r.ver])).toEqual([["지어낸 답", "blue", "가상 다른 선생님 메모", 3]]);
  expect((await db`select answer from admission.interview_answers where track_id = ${S.tA} and kind = 'ps'`).map((r) => r.answer)).toEqual([ANS]);
  // PR #115 검수 낮음 2: 질문 1 에서 '학생이'를 고른 뒤 질문 2 로 옮겨 같은 글 '학생이'를 고르면 [색·메모 달기]가 다시 나옴(문장만 견주어 다시 그리지 않던 것)
  const T2 = "📝 Q2. [가상 대분류 - 가상 중분류 2] 가상 소제목 2";
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tA}, 'ps', ${T2}, '가상 학생이 쓴 둘째 답입니다.')`;
  try {
    await page.reload();
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await pickIn(page, 3, 3);
    await expect(d.locator(".iq-pick")).toContainText("“학생이”");
    await list.locator(".iq-item").nth(1).click();
    await expect(d.locator(".iq-read")).toHaveValue("가상 학생이 쓴 둘째 답입니다.");
    await expect(page.getByRole("button", { name: "색·메모 달기" }), "다른 질문으로 옮기면 고른 문장은 숨김").toHaveCount(0);
    // 끌어 고르기 한 번(앞의 pickIn 처럼 따로 누르지 않음 — 누르면 고른 것이 먼저 비워져 옛 잘못이 드러나지 않는다)
    await d.locator(".iq-read").evaluate((t: HTMLTextAreaElement) => { t.focus(); t.setSelectionRange(3, 6); t.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); });
    await expect(d.locator(".iq-pick")).toContainText("“학생이”");
    await expect(page.getByRole("button", { name: "색·메모 달기" }), "같은 글이라도 다른 질문에서 고르면 다시 나옴").toHaveCount(1);
  } finally {
    await db`delete from admission.interview_answers where track_id = ${S.tA} and question_title = ${T2}`;
  }
  // 열람: 칩·색칠·목록은 보이고, 고르기·수정·삭제는 없음
  const p2 = await browser.newPage();
  await p2.setViewportSize({ width: 1440, height: 900 });
  await open(p2, "iq-vw@test.kr", iqUrl());
  await expect(p2.getByLabel("질문 목록").locator(".iq-item").first()).toContainText("첨삭 1");
  await expect(p2.getByLabel("고른 질문").locator(".an-bd mark.an-mk.blue")).toHaveText("지어낸 답");
  await expect(p2.getByLabel("고른 질문").locator(".ps-prev"), "답이 두 번 보이지 않음").toHaveCount(0);
  await expect(p2.getByLabel("첨삭 메모")).toContainText("가상 다른 선생님 메모");
  for (const b of ["고치기", "삭제", "색·메모 달기"]) await expect(p2.getByRole("button", { name: b, exact: true })).toHaveCount(0);
  // 항목 116: 열람도 답은 읽기 전용 칸 한 칸(색은 칸 안) — 목록 문장을 누르면 그 문장을 칸에서 골라 보임(PR #115 검수 낮음 1 의 '원문 수정됨' 잘못 알림은 그대로 없음)
  await expect(p2.locator(".iq-read")).toHaveAttribute("readonly", "");
  const vn = p2.getByLabel("첨삭 메모");
  await vn.locator(".ps-alist li .iq-qbtn").first().click();
  expect(await p2.locator(".iq-read").evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd])).toEqual([9, 14]);
  await expect(p2.locator("#toasts"), "원문이 그대로인데 '학생이 글을 고침 · 자리 확인'으로 잘못 알리지 않음").not.toContainText("학생이 글을 고침 · 자리 확인");
  await clean(p2, "6-14 첨삭(열람)");
  await p2.close();
});

// 옛 과학고 사이트 점수 근거 창 머리의 '연락처:'(2027SCI script.js 3763) — [연락처] 표를 볼 수 있는 권한에만
test("점수 근거 머리의 학생 연락처: 관리는 창 · 학생 화면 두 곳에서 보임 · 인쇄에는 없음 · 열람에게는 없음", async ({ page, browser }) => {
  await db`update people.students set student_phone = '010-0000-7777' where id = ${S.A}`;
  const p2 = await browser.newPage();
  try {
    await open(page, "iq-ad@test.kr", `/#/weiz/record/${S.A}/basis`);
    const tel = page.locator('[data-act="basis-tel"]:visible');
    await expect(tel).toHaveText("연락처: 010-0000-7777");
    await shot(page, "08b_점수근거_연락처_학생화면");
    const [dg] = await db`select id from admission.diagnoses where student_id = ${S.A} and status = 'active' order by created_at desc limit 1`;
    await page.goto(`/#/weiz/record/${S.A}?v=b.${S.A}.${dg.id}`);
    const big = page.getByRole("dialog", { name: "점수 근거" });
    await expect(big.locator('[data-act="basis-tel"]')).toHaveText("연락처: 010-0000-7777");
    for (const w of [1707, 1280, 390]) {
      await page.setViewportSize({ width: w, height: w === 390 ? 844 : 897 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: 옆으로 밀리지 않음`).toBe(true);
      await shot(page, `08b_점수근거_연락처_${w}`, false);
    }
    await page.emulateMedia({ media: "print" });
    await expect(big.locator('[data-act="basis-tel"]'), "인쇄한 종이에는 연락처 없음").toBeHidden();
    await page.emulateMedia({ media: null });
    await open(p2, "iq-vw@test.kr", `/#/weiz/record/${S.A}/basis`);
    await expect(p2.locator(".bs-card")).toHaveCount(30);
    await expect(p2.getByText("연락처:")).toHaveCount(0);
  } finally { await p2.close(); await db`update people.students set student_phone = '' where id = ${S.A}`; }
});

test("점수 근거 탭: 관리 = 점수/배점·설명 · 열람 = 점수 없는 카드 · 요약(빠진 학기 칩) · 리포트(관리자 전용·SYSTEM_DATA 지움) · 진단 이력에서 열기", async ({ page, browser }) => {
  await open(page, "iq-ad@test.kr", `/#/weiz/record/${S.A}`);
  await page.getByRole("link", { name: "점수 근거" }).first().click();
  // 진단 이력의 [점수 근거] = 학생 화면 위 큰 겹침(항목 117 뼈대 9절 6번) — 주소엔 ?v=b.… 만
  await expect(page).toHaveURL(new RegExp(`/record/${S.A}\\?(.*&)?v=b\\.${S.A}\\.\\d+(&|$)`));
  await expect(page.getByRole("dialog", { name: "점수 근거" })).toBeVisible();
  // 뒤 학생 화면 생기부 탭에도 점수 근거 본문이 있어 창 안만 본다
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("진단 요약")).toContainText("301점 성적 없는 학기 있음(만점으로 침)");
  await expect(page.getByRole("dialog", { name: "점수 근거" }), "점수 근거 창에 그림 글자 없음(항목 170)").not.toContainText(/\p{Extended_Pictographic}/u);
  // 옛 과학고 채점 결과: 서버가 진단 결과표를 주지 않으므로(admReport 409) 겹침에 결과표 탭을 두지 않음(#204 검수 A)
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByRole("tab", { name: "학부모용" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByRole("tab", { name: "점수 근거" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("진단 요약")).toContainText(`지원: ${SCH}`);
  const rep = page.getByLabel("종합 평가");
  await expect(rep).toContainText("가상 종합 평가");
  for (const t of ["가상 관리자 전용", "SYSTEM_DATA", "999"]) await expect(rep).not.toContainText(t);
  const cards = page.locator(".bs-card");
  await expect(cards).toHaveCount(30);
  await expect(cards.first().locator(".chip")).toContainText("/");
  await expect(cards.first()).toContainText("(-25점)");
  await clean(page, "점수 근거(관리)");
  await shot(page, "08_채점근거_관리");
  const p2 = await browser.newPage();
  await open(p2, "iq-vw@test.kr", `/#/weiz/record/${S.A}/basis`);
  await expect(p2.locator(".bs-card")).toHaveCount(30);
  await expect(p2.locator(".bs-card .chip")).toHaveCount(0);
  await expect(p2.locator(".content")).not.toContainText("소계");
  await expect(p2.locator(".content")).not.toContainText("(-25점)");
  await clean(p2, "점수 근거(열람)");
  await shot(p2, "09_채점근거_열람");
  await p2.close();
  await page.goto(`/#/weiz/record/${S.B}/basis`);
  await expect(page.getByText("아직 진단 결과가 없습니다", { exact: false })).toBeVisible(); // 항목 116: 새 진단도 이 탭에 나와 빈 글이 바뀜
});

test("권한: 맡지 않은 센터 학생은 열 수 없음 · 주소의 학생과 등록 줄이 다르면 알림", async ({ page }) => {
  await open(page, "iq-sad@test.kr", iqUrl("B"));
  await expect(page.getByText("입시 관리 학생이 아닙니다")).toBeVisible();
  await page.goto(`/#/weiz/interview/${S.B}/${S.tA}`);
  await expect(page.getByText("주소의 학생과 입시 등록이 서로 맞지 않습니다")).toBeVisible();
});

// #163 검수 L2: 한 칸 기준을 900 → 767px 로 옮겨 768~900px 은 목록·고른 질문이 옆으로 놓인다 — 그 폭에서 넘침·겹침이 없는지
test("중간 폭(768·900px): 예상질문 탭 · 옆으로 밀리지 않음 · 겹침 없음", async ({ page }) => {
  await open(page, "iq-ad@test.kr", iqUrl());
  for (const w of [768, 900]) {
    await page.setViewportSize({ width: w, height: 900 });
    await expect(page.getByLabel("고른 질문")).toBeVisible();
    const [a, b] = [await page.getByLabel("질문 목록").boundingBox(), await page.getByLabel("고른 질문").boundingBox()];
    expect(b!.x, `${w}: 고른 질문이 목록 옆에`).toBeGreaterThanOrEqual(a!.x + a!.width - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: 옆으로 밀리지 않음`).toBe(true);
    await clean(page, `예상질문 탭 ${w}`);
    await shot(page, `10m_예상질문_${w}`);
  }
});

test("좁은 화면(390px): 예상질문 탭 한 칸 · 옆으로 밀리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "iq-ad@test.kr", iqUrl());
  const [a, b] = [await page.getByLabel("질문 목록").boundingBox(), await page.getByLabel("고른 질문").boundingBox()];
  expect(b!.y, "고른 질문이 아래로").toBeGreaterThan(a!.y + a!.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "옆으로 밀리지 않음").toBe(true);
  await expect(page.getByLabel("첨삭 메모"), "6-14: 첨삭 메모는 고른 질문 아래로").toBeVisible();
  const n = await page.getByLabel("첨삭 메모").boundingBox();
  expect(n!.y, "첨삭 메모가 고른 질문 아래").toBeGreaterThan(b!.y + b!.height - 1);
  await clean(page, "예상질문 탭 390(첨삭 포함)");
  await shot(page, "10_예상질문_390");
  await page.getByLabel("첨삭 메모").scrollIntoViewIfNeeded();
  await shot(page, "10b_첨삭메모_390", false);
  await page.goto(`/#/weiz/record/${S.A}/basis`);
  await expect(page.locator(".bs-card")).toHaveCount(30);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "점수 근거도 옆으로 밀리지 않음").toBe(true);
  await shot(page, "11_채점근거_390");
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
