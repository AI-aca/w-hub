// 항목 116 화면 시험(작업공간 A): 입시 등록 줄마다 '입시 관리' 표시 · 점수 근거(새 진단·옮겨 온 옛 생기부분석 결과) · 반영 학기 '3학년 1학기까지'.
//   학생 조합: 내신만(입시 목록에 없음) / 내신 + 입시 관리(모든 목록) / 생기부 진단만 + 내신(생기부 목록만, 자소서·면접 탭 없음) /
//             입시 관리 학생의 3-1까지 진단 → 진단 결과표(학부모용·선생님용)·점수 근거가 깨진 칸 없이 / 옮겨 온 옛 결과 → 다시 진단하면 새 근거가 바로.
//   진단 결과는 AI 를 부르지 않고 시험 DB 에 넣는다(점수는 6-2 계산 모듈 그대로 — 진단 작업 자체는 서버 시험이 가짜 AI 로 본다).
//   사진: 1440 · 390 · 150%(1440 화면을 1.5배로 = 960 폭 × 배율 1.5). 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql, PROMPTS_A } from "./ai_prompts";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_work`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const Y = calYear;
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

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
const table = (page: Page) => page.locator(".content table.t").first();
/** 위 띠 입시 메뉴(표 보기 줄 대신, 항목 117) */
const viewTab = (page: Page, name: string) => page.locator(".top").getByRole("link", { name: name === "지원 결과" ? "지원·합격" : name, exact: true });
/** 진단 한 건(점수·관문은 계산 모듈 그대로, AI 조언은 가상 글) */
function diag(sid: string, stage: "A" | "B" | "C" | "ALL", seed: number, at: string, extra = "") {
  const ex = makeExtract(rng(seed), true);
  ex.allGrades = [["1-1", "수학", "A"], ["1-2", "과학", "A"], ["2-1", "영어", "B"], ["3-1", "국어", "A"]].map(([term, subject, grade]) => ({ term, subject, grade }));
  const sc = { ...scoreByStage(ex, stage, DEFAULT_SCORING), gate: gateByStage(ex, stage) };
  const adv = { summary: "가상 종합 의견입니다.", penaltyWarnings: ["가상 감점 주의"], items: [], roadmap: [{ id: 1, term: "매 학기", what: "가상 내신 방어", how: "가상 방법" }], finalChecks: ["가상 점검"] };
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
       values ('${sid}', '${stage}', '${sid}/${seed}_${stage}.pdf', '[생기부] 가상 ${stage}.pdf', 1000, '가상 생기부 글자 ' || (select name || ' ' || school_name from people.students where id = '${sid}'), now(), 'owner@test.kr', ${at});
       insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role, created_at ${extra ? ", legacy_key" : ""})
       select '${sid}', id, '${stage}', ${sc.currentTotal}, '${sc.gate.status}', ${q(ex)}, ${extra ? "'{}'::jsonb" : q(sc)}, ${q(adv)}, 'test-model', 'owner@test.kr', 'admin', ${at} ${extra ? `, '${extra}'` : ""}
       from admission.record_files where storage_path = '${sid}/${seed}_${stage}.pdf'`);
  return sc.currentTotal;
}

test("준비: 영역 켜기(시험 DB 만)·가상 학생 5명(내신만 · 내신+입시 관리 · 생기부 진단만+내신 · 입시 관리 3-1까지 진단 · 옮겨 온 옛 결과)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('admission', 'scores_naesin')`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  sql(addPromptsSql("weiz", PROMPTS_A)); // AI 잠금을 푸는 지어낸 지시문
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  S.song = centers.find((c) => c.workspace_id === "weiz").id; // 작업공간 A 의 첫 센터(이름은 쓰지 않음)
  for (const [k, n] of [["N", "가상내신만"], ["MN", "가상내신관리"], ["RN", "가상생기부만"], ["M", "가상입시관리"], ["O", "가상옛결과"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: S.song, school_name: "가상중학교" })).id;
  }
  for (const k of ["MN", "RN", "M", "O"]) await call(request, "studentTrackSave", { student_id: S[k], school_year: Y + 1 });
  const regs = (await call(request, "admList", {})).rows as J[];
  for (const k of ["MN", "RN", "M", "O"]) S["t" + k] = regs.find((r) => r.student_id === S[k]).track_id;
  // 내신(올해 내신 성적 한 줄): 내신만 · 내신+입시 관리 · 생기부 진단만+내신
  sql(`with sc as (insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.song}, '가상중학교', '중') returning id),
         ex as (insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${Y}, '가상 내신', ${S.song}, 1, '중간', '수학') returning id)
       insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at)
       select ex.id, s, ${S.song}, sc.id, '중2' from ex, sc, unnest(array['${S.N}', '${S.MN}', '${S.RN}']::uuid[]) s`);
  // 입시 관리 학생: 지원학교(과학고) · 자소서 문항 1개 / 생기부 진단만: 입시 관리 끔 + 2-1까지 진단
  await call(request, "admProfileSave", { track_id: S.tMN, ver: 0, target_school: "가상과학고" });
  await call(request, "admProfileSave", { track_id: S.tM, ver: 0, target_school: "가상과학고" });
  await call(request, "admProfileSave", { track_id: S.tRN, ver: 0, work_manage: false });
  diag(S.RN, "B", 11, "now() - interval '3 days'");
  S.totalM = diag(S.M, "ALL", 12, "now() - interval '1 day'");
  diag(S.O, "C", 13, "now() - interval '200 days'", "legacy-gasang-1");
});

test("[학생] 메뉴: '입시 관리'·'생기부 진단만' 구분 · 내신만 학생은 입시 구분 없음 · 머리·입시 탭", async ({ page }) => {
  await open(page, "/#/weiz/students");
  const pick = page.getByRole("combobox", { name: "구분", exact: true });
  await expect(pick.locator("option[value=manage]")).toHaveText("입시 관리 · 3명");
  await expect(pick.locator("option[value=record]")).toHaveText("생기부 진단만 · 1명");
  await pick.selectOption("record");
  await expect(page.locator(".main table")).toContainText("가상생기부만");
  await expect(page.locator(".main table")).not.toContainText("가상내신관리");
  await pick.selectOption("naesin");
  const t = page.locator(".main table");
  for (const n of ["가상내신만", "가상내신관리", "가상생기부만"]) await expect(t).toContainText(n);
  await expect(t.locator("tr", { hasText: "가상내신만" }).getByLabel("입시 관리")).toHaveCount(0);
  await expect(t.locator("tr", { hasText: "가상내신관리" }).getByLabel("입시 관리")).toBeVisible();
  await expect(t.locator("tr", { hasText: "가상생기부만" }).getByLabel("생기부 진단만")).toBeVisible();
  await shot(page, "01_학생_구분_내신");
  await page.goto(`/#/weiz/students/${S.RN}`);
  // 구분은 학생 정보 탭의 구분 카드 머리에(화면 머리의 칩은 상태에만 — 뼈대 확정 3절)
  await expect(page.getByLabel("학생 구분").locator(".ch")).toContainText("생기부 진단만");
  await expect(page.getByLabel("학생 구분").locator(".ch")).toContainText("내신");
  await page.goto(`/#/weiz/students/${S.RN}/apply`); // 생기부 진단만: 지원·합격 탭은 '대상 아님'
  await expect(page.locator(".head .tabs a[data-tab=apply]")).toHaveClass(/\bdim\b/);
  await expect(page.locator(".head .tabs a[data-tab=apply]")).toContainText("생기부 진단만");
  const card = page.locator(".content");
  await expect(card).toContainText("생기부 진단만 하는 학생입니다");
  await expect(card.getByText("지원·합격", { exact: true })).toHaveCount(0);
  await shot(page, "02_학생_입시탭_생기부만");
});

test("입시 목록: 등록 안 한 학생은 없음 · 생기부 진단만은 생기부 보기에만 · 구분 거름 · 반영 학기 3-1까지 거름", async ({ page }) => {
  await open(page, "/#/weiz/record");
  const t = table(page);
  await expect(t).toContainText("가상생기부만");
  await expect(t).not.toContainText("가상내신만");
  await expect(t.locator("tr", { hasText: "가상생기부만" })).toContainText("생기부 진단만");
  await page.getByRole("button", { name: "조건 더 고르기" }).click(); // 구분 거름은 '조건 더 고르기' 안(설계 2-2 한 단계 뒤, 항목 117)
  await page.getByRole("combobox", { name: "학생 구분" }).selectOption("record");
  await expect(t).not.toContainText("가상입시관리");
  await page.getByRole("combobox", { name: "학생 구분" }).selectOption("");
  await page.getByRole("combobox", { name: "반영 학기" }).selectOption("ALL");
  await expect(t).toContainText("가상입시관리");
  await expect(t).not.toContainText("가상생기부만");
  await page.getByRole("combobox", { name: "반영 학기" }).selectOption("");
  await clean(page, "생기부 진단 목록");
  await shot(page, "03_입시_학생현황_1440");
  for (const [v, path] of [["자소서", "essay"], ["면접", "interview"], ["지원 결과", "apply"]]) {
    await viewTab(page, v).click();
    await expect(page).toHaveURL(new RegExp(`#/weiz/${path}\\b`)); // 앞 목록 표가 남은 채로 재지 않게(주소가 바뀐 뒤 잼)
    // 작업공간 A 면접 목록은 학교 구분 탭으로 나뉘고 처음은 영재학교(항목 170 kindslice) — 가상내신관리는 과학고 지원이라 [과학고] 탭에 있음
    if (path === "interview") { await page.locator(".head .tabs a[data-tab=sci]").click(); await expect(page).toHaveURL(/kind=sci/); }
    await expect(t).toContainText("가상내신관리");
    await expect(t, `${v} 보기에는 생기부 진단만 학생이 없음`).not.toContainText("가상생기부만");
  }
  await shot(page, "04_입시_합격링크_생기부만없음");
  // 왼쪽 [자소서]·[면접] 목록도 같음, [생기부] 목록에는 있음
  await page.goto("/#/weiz/essay");
  await expect(table(page)).not.toContainText("가상생기부만");
  await page.goto("/#/weiz/record");
  await expect(table(page)).toContainText("가상생기부만");
  // [생기부] 목록 왼쪽 위 [+ 학생 등록] 창(한 명 / 여러 명 탭, 항목 117) → 입시 등록이 켜져 있고 '생기부 진단만'이 미리 골라져 있음
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByLabel("1번째 줄 이름")).toBeVisible();
  await expect(reg.getByRole("button", { name: "+ 5줄" }), "한 명 탭은 한 줄").toHaveCount(0);
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(reg.getByLabel("3번째 줄 이름")).toBeVisible();
  await expect(reg.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeChecked();
  await expect(page.getByRole("combobox", { name: "입시 구분" })).toHaveValue("record");
  await shot(page, "04b_여러명등록_생기부분석만");
});

test("학생 한 명: 생기부 진단만이면 자소서·면접 탭은 흐리게 '대상 아님' · 켜면 풀림 · 끌 때 확인 글(자료는 남음·링크 닫힘)", async ({ page }) => {
  await open(page, `/#/weiz/record/${S.RN}`);
  // 학생 한 명 화면은 사이트에 하나(차례 4-2): 탭은 자리를 지키고 흐리게(뼈대 확정 3절), 점수 근거는 [생기부] 탭 안의 보기
  const tab = (k: string) => page.locator(`.head .tabs a[data-tab=${k}]`);
  await expect(page.getByRole("group", { name: "생기부 보기" }).getByRole("button", { name: "점수 근거" })).toBeVisible();
  for (const k of ["essay", "interview"]) { await expect(tab(k)).toHaveClass(/\bdim\b/); await expect(tab(k)).toContainText("생기부 진단만"); }
  await shot(page, "05_학생_생기부만_탭");
  const box = page.getByRole("button", { name: /자소서 · 면접도 쓰기|생기부 진단만 하기/ });
  await expect(box).toHaveText("자소서 · 면접도 쓰기");
  await box.click();
  for (const k of ["essay", "interview"]) await expect(tab(k)).not.toContainText("생기부 진단만"); // 켠 뒤 학생 화면 요약을 새로 받음
  await expect(page.locator(".head")).toContainText("저장");
  // 끌 때: 확인 창 글(자료 n건은 그대로 남고 목록에서만 빠짐 · 학생 링크도 닫힘) → 취소하면 그대로
  await page.goto(`/#/weiz/record/${S.MN}`);
  await expect(page.locator(".loading")).toHaveCount(0);
  await page.getByRole("button", { name: /생기부 진단만 하기/ }).click();
  const dg = page.getByRole("dialog", { name: "입시 관리 끄기" });
  await expect(dg).toContainText("자료 1건(지원학교 1곳)은 그대로 남고");
  await expect(dg).toContainText("학생 링크도 닫힙니다");
  await shot(page, "06_끄기_확인창");
  await dg.getByRole("button", { name: "취소" }).click();
  await expect(page.getByRole("button", { name: /생기부 진단만 하기/ })).toBeVisible();
  // 다시 생기부 진단만으로(다음 시험이 같은 자료를 씀)
  await page.goto(`/#/weiz/record/${S.RN}`);
  await page.getByRole("button", { name: /생기부 진단만 하기/ }).click();
  await page.getByRole("dialog", { name: "입시 관리 끄기" }).getByRole("button", { name: "생기부 진단만으로" }).click();
  await expect(tab("essay")).toContainText("생기부 진단만");
});

test("3학년 1학기까지 진단: 진단 결과표(학부모용·선생님용)에 '남은 학기( )'·'+0점' 같은 깨진 칸 없음 · 점수 근거 30카드 · 올리기의 반영 학기는 빈 칸에서 시작", async ({ page }) => {
  await open(page, `/#/weiz/record/${S.M}`);
  await expect(page.locator(".content")).toContainText("반영 학기 중3 1학기까지(생기부 전체)");
  await expect(page.locator(".content")).not.toContainText("반영 학기 전 학기");
  await page.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const up = page.getByRole("combobox", { name: "반영 학기" });
  await expect(up.locator("option")).toHaveText(["고르세요", /중1 2학기까지/, /중2 1학기까지/, /중2 2학기까지/, /중3 1학기까지/]);
  await expect(up).toHaveValue("");
  // 올리기는 목록·학생 화면 같은 창(항목 117) — 닫고 진단 이력으로
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const hist = page.getByLabel("진단 기록");
  await expect(hist).toContainText("중3 1학기까지");
  // 결과표 칸 = 글 링크 하나(항목 170) → 창 맨 위 탭으로 종류를 고름
  for (const [m, name] of [["parent", "학부모용"], ["teacher", "선생님용"]]) {
    await hist.getByRole("link", { name: "결과표 보기" }).first().click();
    const rep = page.getByRole("dialog", { name: "진단 결과표" }); // 학생 화면 쪽은 큰 겹침(항목 117 뼈대 9절 6번)
    if (m !== "parent") await rep.getByRole("tab", { name }).click();
    await expect(rep).toContainText("반영 학기 3-1까지");
    await expect(rep).toContainText("남은 학기 없음");
    await expect(rep).toContainText("3학년 1학기까지 반영");
    await expect(rep).not.toContainText("남은 학기(");
    await expect(rep).not.toContainText("최대 +0점");
    await expect(rep).toContainText(String(S.totalM));
    await shot(page, `07_진단 결과표_3-1까지_${m}`);
    await page.goBack(); // 뒤로 가기 = 겹침 닫기
    await expect(rep).toHaveCount(0);
  }
  await hist.getByRole("link", { name: "결과표 보기" }).first().click();
  await page.getByRole("dialog", { name: "진단 결과표" }).getByRole("tab", { name: "점수 근거" }).click();
  const bz = page.getByRole("dialog", { name: "점수 근거" }); // 뒤 학생 화면의 결과 요약과 섞이지 않게 창 안만
  await expect(bz).toBeVisible();
  await expect(bz.getByLabel("진단 요약")).toContainText("반영 학기 중3 1학기까지");
  await expect(bz.locator(".bs-card")).toHaveCount(30);
  await expect(bz.getByLabel("종합 평가")).toContainText("가상 종합 의견");
  await expect(bz.getByLabel("종합 평가")).toContainText("3학년 1학기까지 반영한 내신");
  await expect(page.getByRole("status").filter({ hasText: "강점·약점" })).toBeVisible();
  await clean(page, "점수 근거(3-1까지)");
  await shot(page, "08_채점근거_3-1까지_1440");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390 에서 옆으로 밀리지 않음").toBe(true);
  await shot(page, "08_채점근거_3-1까지_390");
});

test("150%: 생기부 진단 목록·점수 근거(1440 화면을 1.5배)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1.5, locale: "ko-KR", baseURL: `${WEB}/` });
  const page = await ctx.newPage();
  await open(page, "/#/weiz/record");
  await shot(page, "09_학생현황_150");
  await page.goto(`/#/weiz/record/${S.M}/basis`);
  await expect(page.locator(".bs-card")).toHaveCount(30);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, "09_채점근거_150");
  await ctx.close();
});

test("옮겨 온 옛 생기부분석 결과: 점수 근거에 다시 계산 알림 · 다시 진단하면 새 근거가 바로(기본 = 가장 최근)", async ({ page }) => {
  await open(page, `/#/weiz/record/${S.O}/basis`);
  await expect(page.locator(".bs-card")).toHaveCount(30);
  // 다시 계산한 것은 30개 항목 점수뿐 — 표시는 항목 카드에(칩 + 한 줄), 큰 점수는 '진단 때 저장한 총점'(총괄 msg_8cab8b56987b)
  const items = page.getByLabel("30개 세부 항목별 채점 주요 근거");
  await expect(items.locator(".chip", { hasText: "다시 계산함" })).toBeVisible();
  await expect(items).toContainText("저장된 근거로 다시 계산한 항목 점수입니다");
  await expect(page.getByLabel("진단 요약")).toContainText("진단 때 저장한 총점");
  await expect(page.getByLabel("진단 요약").locator(".chip", { hasText: "다시 계산함" }), "큰 점수 옆에는 없음").toHaveCount(0);
  await expect(page.getByLabel("진단 요약")).toContainText("반영 학기 중2 2학기까지");
  await shot(page, "10_옛결과_채점근거");
  // 다시 진단(새 결과 = 항목 점수 저장됨) → 점수 근거를 다시 열면 새 결과가 기본
  diag(S.O, "ALL", 14, "now()");
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(page.getByLabel("진단 요약")).toContainText("반영 학기 중3 1학기까지");
  await expect(page.getByLabel("30개 세부 항목별 채점 주요 근거").locator(".chip", { hasText: "다시 계산함" })).toHaveCount(0);
  const sel = page.getByRole("combobox", { name: "채점 결과 고르기" });
  await expect(sel.locator("option")).toHaveCount(2);
  await shot(page, "11_다시진단_새근거");
});

// PR #150 검수: 중간 1(끈 학생의 자소서·면접 주소) · 높음 1(진단 전 = 파일 있고 진단 없음) · 낮음 2(끌 때 링크 글) · 낮음 3(한 명 등록도 구분 고름)
test("끈 학생의 자소서·면접 주소 = 안내와 [학생 화면으로]만 · 파일 없는 학생은 '생기부 없음'(진단 전 아님) · 끌 때 링크 글 · 한 명 등록 구분", async ({ page }) => {
  await open(page, `/#/weiz/essay/${S.RN}/${S.tRN}`);
  const box = page.locator(".content");
  await expect(box).toContainText("생기부 진단만 하는 학생입니다. 학생 화면 위쪽의 [자소서 · 면접도 쓰기]를 누르면 쓸 수 있습니다.");
  await expect(box.getByRole("button")).toHaveCount(0);
  await expect(box.getByRole("textbox")).toHaveCount(0);
  await clean(page, "끈 학생 자소서 주소");
  await shot(page, "12_끈학생_자소서주소");
  await page.goto(`/#/weiz/interview/${S.RN}/${S.tRN}`);
  await expect(box).toContainText("생기부 진단만 하는 학생입니다");
  await expect(page.getByRole("tablist", { name: "예상질문 종류" })).toHaveCount(0);
  await box.getByRole("link", { name: "학생 화면으로" }).click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/record/${S.RN}(\\?.*)?$`)); // [학생 화면으로] = 학생 화면 [생기부] 탭(essay·interview/<학생> 은 끈 학생에게 '대상 아님' 탭 — #193 검수 5)
  await expect(page.locator(".head").getByRole("tab", { name: /^생기부 진단 \d/ })).toBeVisible();

  // 진단 전: '가상내신관리'는 생기부 파일이 없음 → 진단 전으로 세지 않고 '생기부 없음'
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0);
  const t = table(page);
  await expect(t.locator("tr", { hasText: "가상내신관리" })).toContainText("생기부 없음");
  // 통계 상자 대신 숫자 칩(항목 117): 진단 전 0 · 생기부 없음 1(따로)
  const chips = page.getByRole("group", { name: "빠른 거름" });
  await expect(chips.getByRole("button", { name: /^진단할 학생/ })).toHaveText("진단할 학생0");
  await expect(chips.getByRole("button", { name: /^생기부 없음/ })).toHaveText("생기부 없음1");
  await chips.getByRole("button", { name: /^생기부 없음/ }).click();
  await expect(t).toContainText("가상내신관리");
  await expect(t).not.toContainText("가상입시관리");
  await shot(page, "13_진단전_생기부없음");

  // 끌 때 링크 글: 가장 늦은 학년도 줄을 끄고 앞 해가 켜져 있을 때만 '앞 해가 켜져 있어도 링크가 닫힙니다'
  await call(page.request, "studentTrackSave", { student_id: S.MN, school_year: Y + 2 });
  await page.goto(`/#/weiz/students/${S.MN}`);
  await expect(page.locator(".loading")).toHaveCount(0);
  const card = page.getByLabel("학생 구분");
  await card.getByRole("checkbox", { name: `입시 ${Y + 2}학년도 입시 관리(자소서·면접·합불·학생 링크)` }).uncheck();
  const dg = page.getByRole("dialog", { name: "입시 관리 끄기" });
  await expect(dg).toContainText("이 학생의 학생 링크는 가장 늦은 입시 학년도 줄을 따릅니다 — 이 줄을 끄면 앞 해가 켜져 있어도 링크가 닫힙니다.");
  await shot(page, "14_끄기_가장늦은줄");
  await dg.getByRole("button", { name: "취소" }).click();
  await card.getByRole("checkbox", { name: `입시 ${Y + 1}학년도 입시 관리(자소서·면접·합불·학생 링크)` }).uncheck();
  await expect(dg).toContainText("이 줄을 꺼도 닫히지 않습니다");
  await expect(dg).not.toContainText("앞 해가 켜져 있어도");
  await dg.getByRole("button", { name: "취소" }).click();

  // 한 명 등록: 구분을 고름(생기부 진단만으로 바로 등록)
  await page.goto(`/#/weiz/students/${S.N}`);
  await expect(page.locator(".loading")).toHaveCount(0);
  await card.getByRole("button", { name: "입시 등록", exact: true }).click(); // 구분 카드 [입시 등록] → 작은 창(항목 117 뼈대 9절)
  const tdg = page.getByRole("dialog", { name: "입시 등록" });
  await tdg.getByLabel("영재학교·과학고 입시 학년도").selectOption(String(Y + 1));
  await tdg.getByRole("combobox", { name: "입시 구분" }).selectOption("record");
  await shot(page, "15_한명등록_구분");
  await tdg.getByRole("button", { name: "입시 등록", exact: true }).click();
  await expect(tdg).toHaveCount(0);
  await expect(card).toContainText(`입시 ${Y + 1}학년도`);
  await expect(card.getByRole("checkbox", { name: `입시 ${Y + 1}학년도 입시 관리(자소서·면접·합불·학생 링크)` })).not.toBeChecked();
});

test("왼쪽 명단 거르기: 입시 목록의 칩 거름을 이어받음(거름 한 줄 · 상태 고르기 · [전체 보기]는 명단에만) / 거름을 넘기지 않으면 예전 모양", async ({ page }) => {
  // 거름을 넘기지 않는 길(주소로 바로 연 학생 = 학생 목록 명단): 상태 고르기·[전체 보기] 없음, 명단 머리는 예전 글
  await open(page, `/#/weiz/students/${S.MN}`);
  const side = page.locator(".side"), grp = side.locator("nav.s2 .grp"), items = side.locator("nav.s2 a.item");
  await expect(items.first()).toBeVisible();
  await expect(side.getByRole("combobox", { name: "명단 상태" })).toHaveCount(0);
  await expect(grp).not.toContainText("만 보는 중");

  // 입시 [생기부] 목록에서 '생기부 없음' 칩 → 그 줄을 열면 왼쪽 명단 = 칩이 건 학생만 + 거름 한 줄
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0);
  const t = table(page), chips = page.getByRole("group", { name: "빠른 거름" });
  await chips.getByRole("button", { name: /^생기부 없음/ }).click();
  const n = await t.locator("tbody tr").count();
  await t.locator("tr", { hasText: "가상내신관리" }).first().click();
  await expect(grp).toHaveText(`명단 ${n}명`);
  await expect(items).toHaveCount(n);
  const pick = side.getByRole("combobox", { name: "명단 상태" });
  await expect(pick).toHaveValue("");
  await expect(pick.locator("option:checked")).toHaveText(`생기부 없음만 보는 중 · ${n}명`);
  await expect(side.getByRole("button", { name: "전체 보기" }), "[전체 보기]는 고르기의 '모든 상태'와 같은 일이라 두지 않음").toHaveCount(0);
  await clean(page, "왼쪽 명단 상태 고르기(화면_기준 6-2 ② 예외)");
  // 예외는 그 고르기 하나만: 왼쪽에 다른 select · data-roster 를 단 input 을 넣으면 지금처럼 '왼쪽_조건칸'
  await page.evaluate(() => { const s1 = document.querySelector(".side .stu-flt")!; const a = document.createElement("select"); a.setAttribute("aria-label", "시험 고르기"); a.innerHTML = "<option>가</option>";
    const b = document.createElement("input"); b.setAttribute("data-roster", ""); b.setAttribute("aria-label", "시험 칸"); s1.after(a, b); });
  const side2 = (await audit(page)).findings.filter((x) => x.rule === "왼쪽_조건칸").map((x) => `${x.sig} ${x.sample}`);
  expect(side2, "왼쪽 조건칸: 넣은 둘만(명단 상태 고르기는 예외)").toHaveLength(2);
  expect(side2.join("|")).not.toContain("명단 상태");
  await page.evaluate(() => { for (const n of document.querySelectorAll(".side [aria-label^='시험 ']")) n.remove(); });
  await expect(page.locator(".loading")).toHaveCount(0);
  await shot(page, "14_왼쪽명단_목록거름");
  // '모든 상태' = 칩을 뺀 그 목록 · '진단 끝' = 진단한 학생만 — 지금 학생(진단 없음)은 명단 밖이라 맨 위에 따로 한 줄
  await pick.selectOption("*");
  expect(await items.count()).toBeGreaterThan(n);
  await pick.selectOption("done");
  await expect(grp.last()).toHaveText(/^명단 \d+명$/);
  await expect(items.filter({ hasText: "가상입시관리" })).toHaveCount(1);
  await expect(grp.first()).toHaveText("지금 학생 · 이 명단 밖");
  await expect(items.first()).toHaveText(/^가상내신관리/);
  await expect(items.first()).toHaveAttribute("aria-current", "page");
  await expect(items.filter({ hasText: "가상내신관리" })).toHaveCount(1);
  await shot(page, "15_왼쪽명단_진단끝");
  // 목록으로 돌아가면 목록의 거름은 처음 그대로('생기부 없음' 칩 켜짐)
  await side.getByRole("link", { name: /목록/ }).first().click();
  await expect(chips.getByRole("button", { name: /^생기부 없음/ })).toHaveAttribute("aria-pressed", "true");
  await expect(t.locator("tbody tr")).toHaveCount(n);
});
