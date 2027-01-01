// 6-3 화면 시험: 입시 › 생기부 진단 — 학생 목록(통계·필터·끝낸 학생 보기·등록 안 한 학생 안 보임) → 학생 한 명(학생 정보 읽기만·올린 생기부·진단 이력·결과 요약)
// → 생기부 올리기와 진행 표시 · 권한(열람·입력·관리)마다 보이는 단추 · 다른 센터 학생 안 보임.
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 근거). 진단 결과는 6-2 계산 모듈(admission_score)로 만든 값을 시험 DB 에 넣는다.
// 실제 AI·저장소는 부르지 않는다: 올리기 주소·저장소 PUT·등록·작업 진행은 page.route 로 가짜 응답을 준다(서버 쪽 흐름은 tests/server/admission_api_test.ts).
// 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission/.
import { execFileSync } from "node:child_process";
import { prPhoto } from "./pr_photo";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb, rosterOneLine } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql, PROMPTS_A } from "./ai_prompts";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { prShot } from "./pr_shot";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

/** 화면 기준 자동 검사(uiux_audit)에서 위반이 없어야 한다 */
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
async function open(page: Page, email: string, path = "/#/weiz/record") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}

test("준비: 입시 영역 켜기(시험 DB 만)·가짜 AI 설정·계정(열람·입력·관리·다래만 열람)·가상 학생·가상 진단", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  sql(addPromptsSql("weiz", PROMPTS_A)); // AI 잠금을 푸는 지어낸 지시문
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.workspace_id === "weiz" && c.name === n).id;
  S.song = cid("송도"); S.cheong = cid("청라");
  const m = (role: string, ids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: ids });
  for (const [e, ms] of [["adm-vw@test.kr", [m("viewer")]], ["adm-ed@test.kr", [m("editor")]], ["adm-ad@test.kr", [m("admin")]],
    ["adm-cvw@test.kr", [m("viewer", [S.cheong])]]] as [string, J[]][]) {
    await token(request, e, e === "adm-ad@test.kr" ? "입시관리" : e === "adm-ed@test.kr" ? "입시입력" : "입시열람");
    await call(request, "userSave", { email: e, status: "approved", memberships: [...ms, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, e === "adm-ad@test.kr" ? "입시관리" : e === "adm-ed@test.kr" ? "입시입력" : "입시열람"); // 승인 뒤 로그인 때 이름이 저장됨
  }
  // 가상가(소라·2028, 진단 2번) · 가상나(다래·2028, 진단 전) · 가상다(소라, 입시 등록 안 함) · 가상라(소라·2027 끝냄)
  for (const [k, n, c] of [["A", "가상가", S.song], ["B", "가상나", S.cheong], ["C", "가상다", S.song], ["D", "가상라", S.song]] as [string, string, number][]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: c, school_name: "가상중학교", memo: k === "A" ? "가상 메모(학생 화면에서만 고침)" : "" })).id;
  }
  for (const k of ["A", "B"]) await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  await call(request, "studentTrackSave", { student_id: S.B, school_year: 2029 }); // 두 학년도 모두 관리 중(목록·통계에서 한 번만 세는지)
  await call(request, "studentTrackSave", { student_id: S.D, school_year: 2027 });
  sql(`update people.student_tracks set status = 'done' where student_id = '${S.D}'`);
  // 가상 생기부 한 건(원본 PDF 자리 + 읽은 글) · 진단 두 번(1-2까지 → 2-1까지). 점수는 6-2 계산 모듈 그대로.
  const ex = makeExtract(rng(63), true);
  // 내신 관문이 보이게 가상 성적: 1-2까지는 B 1개(통과), 2-1까지는 B 2개(주의)
  ex.allGrades = [["1-1", "국어", "A"], ["1-1", "수학", "A"], ["1-2", "영어", "B"], ["1-2", "과학", "A"], ["1-2", "음악", "C"], ["2-1", "사회", "B"], ["2-1", "수학", "A"]]
    .map(([term, subject, grade]) => ({ term, subject, grade }));
  const sc = (st: "A" | "B") => ({ ...scoreByStage(ex, st, DEFAULT_SCORING), gate: gateByStage(ex, st) });
  const a = sc("A"), b = sc("B");
  S.totalA = a.currentTotal; S.totalB = b.currentTotal; S.gateB = b.gate.status;
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
       values ('${S.A}', 'A', '${S.A}/1_A_aaaa.pdf', '[생기부] 가상가 가상중 1학년 2학기까지.pdf', 812345, '가상 생기부 글자 가상가 가상중', now() - interval '40 days', 'adm-ad@test.kr', now() - interval '40 days'),
              ('${S.A}', 'B', '${S.A}/2_B_bbbb.pdf', '[생기부] 가상가 가상중 2학년 1학기까지.pdf', 1534567, '가상 생기부 글자 가상가 가상중', now() - interval '2 days', 'adm-ad@test.kr', now() - interval '2 days')`);
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role, created_at)
       select '${S.A}', f.id, f.stage, (${q({ A: a, B: b })}->f.stage->>'currentTotal')::numeric, ${q({ A: a.gate.status, B: b.gate.status })}->>f.stage,
              '{}'::jsonb, ${q({ A: a, B: b })}->f.stage, case when f.stage = 'B' then '{"summary":"🎯 가상 종합 의견입니다."}'::jsonb end, 'test-model', 'adm-ad@test.kr', 'admin', f.uploaded_at + interval '5 minutes'
       from admission.record_files f where f.student_id = '${S.A}'`);
});

test("학생 목록: 등록한 학생만·빠른 거름 칩(숫자)·거름·끝낸 학생 보기", async ({ page }) => {
  await open(page, "owner@test.kr");
  // 위 띠 [생기부] 첫 화면 = 생기부 진단 목록(옛 전체 목록·표 보기 줄은 없앰, 항목 117)
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "표 보기" })).toHaveCount(0);
  const t = page.locator(".content table");
  await expect(t.getByText("가상가")).toBeVisible();
  await expect(t.getByText("가상나")).toBeVisible();
  await expect(t.getByText("가상다"), "입시 등록 안 한 학생은 안 보임").toHaveCount(0);
  await expect(t.getByText("가상라"), "끝낸 학생은 처음엔 안 보임").toHaveCount(0);
  await expect(t.getByText("가상나"), "두 학년도에 등록돼도 학년도를 고르지 않으면 한 줄").toHaveCount(1);
  // 입시 학년도 = 조건 줄(네 메뉴 같은 값, 항목 117 · 총괄 msg_4e09e65cf885)
  await expect(page.locator(".cond").getByLabel("입시 학년도", { exact: true }).locator("option").first()).toHaveText("입시가 안 끝난 학생 모두");
  // 첫 화면 학년도 = 지금 학년도(결과가 다 정해지지 않은 가장 이른 해 = 2028, 검수 Rv162 ⑤) — 학년도 칸은 '관리 중 전체'일 때만. 아래는 전체로 바꿔 봄
  await expect(page.locator(".cond").getByLabel("입시 학년도", { exact: true })).toHaveValue("2028");
  await expect(page.locator(".content table.t thead th", { hasText: "입시 학년도" })).toHaveCount(0);
  await page.locator(".cond").getByLabel("입시 학년도", { exact: true }).selectOption("");
  await page.reload();
  await expect(page.locator(".cond").getByLabel("입시 학년도", { exact: true }), "고른 학년도는 사람마다 기억").toHaveValue("");
  // 통계 상자 대신 숫자 붙은 빠른 거름 칩(같은 셈, 설계 2-2). 진단 전 = 생기부 파일을 올렸는데 진단이 없는 학생(PR #150 검수 높음 1) — 가상나는 파일이 없어 '생기부 없음'으로 따로
  const chips = page.getByRole("group", { name: "빠른 거름" });
  await expect(page.locator(".kpis")).toHaveCount(0);
  await expect(chips.getByRole("button")).toHaveText(["전체2", "진단 끝1", "진단할 학생0", "내신 지금 가능0", "내신 아슬아슬1", "내신 어려움0", "생기부 없음1"]);
  await prShot(page, 862, "record-list");
  await prShot(page, 862, "record-list-1280", 1280);
  // 요구 22: 넓은 화면에서 거름은 왼쪽 목록 안 '학생 거르기' 상자 한 곳(조건 줄에는 없음). 왼쪽을 접으면 조건 줄로, 켜 둔 거름은 그대로
  await expect(page.locator(".side .side-flt .qchips")).toHaveCount(1);
  await expect(page.locator("main .qchips")).toHaveCount(0);
  await chips.getByRole("button", { name: /^내신 아슬아슬/ }).click();
  await expect(t.getByText("가상나")).toHaveCount(0);
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await expect(page.locator(".side .qchips")).toHaveCount(0);
  await expect(page.locator("main .cond .qchips [data-chip=warn]")).toHaveAttribute("aria-pressed", "true");
  await expect(t.getByText("가상나")).toHaveCount(0);
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(page.locator("main .qchips")).toHaveCount(0);
  await chips.getByRole("button", { name: /^전체/ }).click();
  await expect(t.locator("tr", { hasText: "가상가" })).toContainText(String(S.totalB));
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "진단 결과표", "센터", "학교", "입시 학년도", "진단", "반영 학기", /^생기부 점수/, "빠진 학기", "생기부 확인", "내신으로 지원", "생기부 올리기", "진단하기", "생기부 원본"]); // 거름과 상관없이 같은 칸(총괄 msg_8a37a6466e00 1) · 결과표는 학생 바로 뒤(12-22 6번)
  await clean(page, "학생 목록");
  await shot(page, "01_목록_원장");
  // 칩: 진단 전만(파일 있고 진단 없음 — 없음) · 생기부 없음만(가상나) · 켜진 칩은 주소에 남음(?f=)
  await chips.getByRole("button", { name: /^진단할 학생/ }).click();
  await expect(t.getByText("가상가")).toHaveCount(0);
  await expect(t.getByText("가상나")).toHaveCount(0);
  await chips.getByRole("button", { name: /^생기부 없음/ }).click();
  await expect(chips.getByRole("button", { name: /^생기부 없음/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/[?&]f=nofile/);
  await expect(t.getByText("가상가")).toHaveCount(0);
  await expect(t.getByText("가상나")).toBeVisible();
  await expect(t.locator("tr", { hasText: "가상나" })).toContainText("생기부 없음");
  await chips.getByRole("button", { name: /^전체/ }).click();
  await expect(t.getByText("가상가")).toBeVisible();
  // 거름 더 보기: 반영 학기·구분(한 단계 뒤, 지원학교는 조건 줄에 — 내신 관문은 왼쪽 '학생 거르기'가 보이면 거기 한 곳). 접혀 있어도 고른 값은 걸리고 단추에 개수
  await expect(page.getByLabel("내신으로 지원", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "조건 더 고르기" }).click();
  await expect(page.getByLabel("내신으로 지원", { exact: true })).toHaveCount(0);
  await page.getByLabel("반영 학기", { exact: true }).selectOption("B");
  await expect(t.getByText("가상나")).toHaveCount(0);
  await page.getByRole("button", { name: /^접기/ }).click();
  await expect(page.getByRole("button", { name: /조건 더 고르기/ })).toContainText("1");
  await expect(t.getByText("가상나")).toHaveCount(0);
  await page.getByRole("button", { name: /조건 더 고르기/ }).click();
  await page.getByLabel("반영 학기", { exact: true }).selectOption("");
  // 학년도: 2029 를 고르면 그 학년도 줄만
  await page.getByLabel("입시 학년도", { exact: true }).selectOption("2029");
  await expect(t.getByText("가상나")).toHaveCount(1);
  await expect(t.getByText("가상가")).toHaveCount(0);
  await page.getByLabel("입시 학년도", { exact: true }).selectOption("");
  // 센터: 다래
  await page.getByLabel("센터", { exact: true }).selectOption({ label: "청라" });
  await expect(t.getByText("가상가")).toHaveCount(0);
  await page.getByLabel("센터", { exact: true }).selectOption("");
  // 끝낸 학생도 보기
  await page.locator(".cond").getByText("끝낸 학생도 보기").click();
  await expect(t.getByText("가상라")).toBeVisible();
  await expect(t.getByText("가상다")).toHaveCount(0);
  await shot(page, "02_목록_끝낸학생포함");
});

test("목록 위 큰 창: 진단 결과표 [학부모용] → 선생님용 · 점수 근거 탭 · 뒤로 가기 = 닫기 · 새로 고쳐도 같은 창", async ({ page }) => {
  await open(page, "owner@test.kr");
  const row = page.locator(".content table.t tbody tr", { hasText: "가상가" });
  await row.getByRole("link", { name: "결과표 보기" }).click(); // 진단 결과표 칸의 글 링크(학부모용으로 열림)
  const dg = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(dg).toBeVisible({ timeout: 2_000 });
  await expect(page).toHaveURL(/[?&]v=r\.[^&]+\.parent/);
  await expect(dg.locator(".bv-t")).toContainText("가상가");
  await expect(dg.getByRole("button", { name: "인쇄" })).toBeVisible();
  await expect(dg.getByRole("link", { name: "고치러 가기" })).toBeVisible();
  // 요구 61: 결과표는 남색이 주색 — 영역별 막대(현재 점수)는 결과지 색 한 벌의 남색(영역 = 연하게 --p-me2, 전체 합계 · 견본 = --p-me), 번짐 없음
  const navy = (v: string) => page.evaluate((x) => { const e = document.body.appendChild(document.createElement("i")); e.style.color = `var(${x})`; const c = getComputedStyle(e).color; e.remove(); return c; }, v);
  for (const [s, v] of [[".dg-trk i.a", "--p-me2"], [".dg-ar.tot .dg-trk i.a", "--p-me"], [".dg-lg i.k-bar", "--p-me"]]) { await expect(dg.locator(s).first()).toHaveCSS("background-color", await navy(v)); await expect(dg.locator(s).first()).toHaveCSS("background-image", "none"); }
  await shot(page, "03_큰창_결과표_학부모용");
  await dg.getByRole("tab", { name: "선생님용" }).click();
  await expect(page).toHaveURL(/[?&]v=r\.[^&]+\.teacher/);
  await dg.getByRole("tab", { name: "점수 근거" }).click();
  const bs = page.getByRole("dialog", { name: "점수 근거" });
  await expect(bs).toBeVisible();
  await expect(page).toHaveURL(/[?&]v=b\./);
  await page.reload();
  await expect(bs, "새로 고쳐도 같은 창").toBeVisible({ timeout: 10_000 });
  await bs.getByRole("button", { name: "닫기" }).click();
  await expect(bs).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]v=/);
  // 목록에서 열고 뒤로 가기 = 닫기
  await row.getByRole("link", { name: "결과표 보기" }).click(); // 목록에는 진단 결과표 칸 글 링크 하나(선생님용은 창 안 탭)
  await expect(dg).toBeVisible({ timeout: 2_000 });
  await page.goBack();
  await expect(dg).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
});

test("학생 한 명([생기부] 탭): 올린 생기부·진단 이력(직전 대비)·결과 요약", async ({ page }) => {
  await open(page, "owner@test.kr");
  await page.locator(".content table tr", { hasText: "가상가" }).click();
  // 학생 한 명 화면은 사이트에 하나(차례 4-2): 생기부 목록에서 열면 [생기부] 탭. 학생 정보(메모)는 [학생 정보] 탭에
  await expect(page.locator(".head .tabs a[data-tab=record]")).toHaveClass(/\bon\b/);
  await expect(page.getByLabel("학생 정보", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("올린 생기부").locator("tbody tr")).toHaveCount(2);
  const hist = page.getByLabel("진단 기록").locator("tbody tr");
  await expect(hist).toHaveCount(2);
  const dv = Math.round((S.totalB - S.totalA) * 10) / 10;
  await expect(hist.first()).toContainText(`${dv >= 0 ? "+" : ""}${dv}점`);
  const sum = page.getByLabel("결과 요약");
  await expect(sum).toContainText(`${S.totalB} / 400점`);
  await expect(sum.getByText("가상 종합 의견입니다."), "AI 가 쓴 총평의 그림 글자는 보여 줄 때 뗌(원장님 12-18)").toHaveText("가상 종합 의견입니다.");
  await expect(sum).toContainText("아슬아슬 (B 2개)");
  await expect(sum).toContainText("반영 과목 6개");
  await expect(page.getByRole("button", { name: "다시 진단" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "읽은 글 보기" }).first()).toBeVisible();
  // 표 칸 이름(항목 170): 칸마다 한 종류 · 이름 없는 칸 없음
  await expect(page.getByLabel("올린 생기부").locator("thead th")).toHaveText(["올린 날", "반영 학기", "파일", "올린 사람", "읽은 글", "진단", "파일 관리"]);
  await expect(page.getByLabel("진단 기록").locator("thead th")).toHaveText(["진단일", "반영 학기", "점수", "생기부 확인", "앞 진단과 점수 차", "내신으로 지원", "조언", "진단한 사람", "결과표", "숨기기"]);
  await prPhoto(page, 898, "diag-history-a");
  await expect(page.getByLabel("진단 기록").getByRole("link", { name: "결과표 보기" })).toHaveCount(2);
  await expect(page.getByLabel("올린 생기부")).toContainText("입시관리");
  await expect(page.getByLabel("진단 기록")).toContainText("입시관리");
  await expect(page.locator(".content"), "올린 사람·진단한 사람은 이름만(이메일 안 보임)").not.toContainText("@test.kr");
  await clean(page, "학생 한 명");
  await shot(page, "03_학생_원장");
  await page.getByLabel("결과 요약").scrollIntoViewIfNeeded();
  await shot(page, "04_학생_결과요약");
  // 진단일 글 링크를 누르면 그 진단의 요약(항목 170 — 예전의 줄 누르기를 드러냄)
  await hist.nth(1).getByRole("button", { name: /진단 요약 보기$/ }).click();
  await expect(hist.nth(1).getByRole("button", { name: /진단 요약 보기$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(sum).toContainText(`${S.totalA} / 400점`);
});

test("업로드: 학기·PDF 고르기 → 업로드 중 → 진행 표시(단계) → 끝나면 새로 읽음 (저장소·작업은 가짜 응답)", async ({ page }) => {
  let jobCalls = 0, phase: "run" | "fail" | "done" = "run";
  const seen: string[] = [];
  await open(page, "owner@test.kr", `/#/weiz/record/${S.A}`);
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push(`${r.request().method()} ${r.request().headers()["content-type"]}`); return r.fulfill({ status: 200, body: "{}" }); });
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admUploadUrl") { seen.push(`url ${b.stage} ${b.diagnose}`); return r.fulfill({ json: { ok: true, path: `${S.A}/9_C_test.pdf`, url: `${WEB}/__fake_store/upload` } }); }
    if (b.action === "admRecordAdd") { seen.push(`add ${b.path}`); return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000001" } }); }
    if (b.action === "admDiagStart") { seen.push(`restart ${b.record_file_id} ${b.diagnose}${b.redo ? " redo" : ""}`); phase = "done"; return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000002" } }); }
    if (b.action === "admJobGet") {
      jobCalls++;
      const now = new Date().toISOString(), st = new Date(Date.now() - 75_000).toISOString();
      const fail = "② 근거 뽑기·채점 단계가 두 번 끊겨 멈췄습니다. [다시 시작]을 눌러 주세요(이미 끝난 단계는 다시 하지 않습니다).";
      const job = phase === "done"
        ? { id: b.job_id, kind: "record_diag", status: "done", step: 3, steps: 3, message: "진단을 마쳤습니다.", error: null, result: { record_file_id: 77 }, created_at: st, started_at: st, finished_at: now, now }
        : phase === "fail"
        ? { id: b.job_id, kind: "record_diag", status: "failed", step: 1, steps: 3, message: fail, error: fail, result: { record_file_id: 77 }, created_at: st, started_at: st, finished_at: now, now }
        : { id: b.job_id, kind: "record_diag", status: "running", step: 1, steps: 3, message: "② 근거 추출·채점 중", error: null, result: null, created_at: st, started_at: st, finished_at: null, now };
      return r.fulfill({ json: { ok: true, job } });
    }
    return r.continue();
  });
  await page.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const box = page.getByLabel("생기부 올리기");
  // 반영 학기는 빈 칸에서 시작 — 고르지 않으면 올리기를 막음(stagepick.ts, 총괄 결정 12-27) — 네 가지 모두 고를 수 있음
  await expect(box.getByLabel("반영 학기")).toHaveValue("");
  await box.getByRole("button", { name: "올리고 진단하기" }).click();
  await expect(box.getByRole("alert")).toHaveText("올릴 생기부의 학기를 고르세요.");
  await box.getByLabel("반영 학기").selectOption("C");
  await box.getByRole("button", { name: "올리고 진단하기" }).click();
  await expect(box.getByRole("alert")).toHaveText("PDF 파일을 고르세요.");
  await box.getByLabel("생기부 PDF").setInputFiles({ name: "가상.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  await clean(page, "업로드 칸");
  await shot(page, "05_업로드_칸");
  await box.getByRole("button", { name: "올리고 진단하기" }).click();
  const job = page.getByLabel("작업 진행");
  await expect(job).toContainText("② 근거 추출·채점 중");
  await expect(job).toContainText("진행 중");
  await expect(job.locator("progress")).toHaveAttribute("max", "100");
  await expect(job).toContainText("이 창을 닫으면 멈춥니다. 이 학생 화면을 다시 열면 이어집니다.");
  expect(seen).toEqual(["url C true", "PUT application/pdf", `add ${S.A}/9_C_test.pdf`]);
  await expect(page.getByRole("button", { name: "다시 진단" }).first(), "작업 중에는 다시 진단 막음").toBeDisabled();
  await clean(page, "진행 표시");
  await shot(page, "06_진행_표시");
  // 끊겨서 멈춤 → [다시 시작] 으로 같은 파일 진단을 바로 다시. 서버에서 끝난 작업이라도 탭 이름 아래 '진단 월.일'은 새로 고침 없이 새로 읽음
  const under = page.locator(".head .tabs a[data-tab=record] small"), was = await under.innerText();
  expect(was).toMatch(/^진단 /);
  sql(`update admission.diagnoses set created_at = created_at - interval '40 days' where student_id = '${S.A}'`);
  phase = "fail";
  await expect(job).toContainText("멈췄습니다", { timeout: 10_000 });
  await expect(under).not.toHaveText(was);
  await expect(under).toHaveText(/^진단 \d/);
  sql(`update admission.diagnoses set created_at = created_at + interval '40 days' where student_id = '${S.A}'`);
  await expect(job).toContainText("두 번 끊겨 멈췄습니다");
  await expect(page.getByRole("button", { name: "다시 진단" }).first(), "멈춘 뒤에는 다시 진단 가능").toBeEnabled();
  await clean(page, "멈춘 작업");
  await shot(page, "07_멈춤_다시시작");
  await job.getByRole("button", { name: "다시 시작" }).click();
  await expect(job).toContainText("끝났습니다", { timeout: 10_000 });
  expect(seen.at(-1)).toBe("restart 77 true");
  expect(jobCalls).toBeGreaterThanOrEqual(2);
  await shot(page, "07b_진행_끝");
  // 이미 진단한 파일의 [다시 진단]은 확인 창을 거친 뒤에만 redo 로 보냄(서버도 redo 없이는 막음 — 같은 파일 두 번 진단 막기, PR #53 검수)
  const n0 = seen.length;
  await page.getByRole("button", { name: "다시 진단" }).first().click();
  const dg = page.getByRole("dialog", { name: "다시 진단" });
  await expect(dg).toContainText("AI 요금이 한 번 더");
  await shot(page, "07c_다시진단_확인");
  await dg.getByRole("button", { name: "취소" }).click();
  await expect(dg).toHaveCount(0);
  expect(seen.length, "취소하면 보내지 않음").toBe(n0);
  await page.getByRole("button", { name: "다시 진단" }).first().click();
  await page.getByRole("dialog", { name: "다시 진단" }).getByRole("button", { name: "다시 진단" }).click();
  await expect.poll(() => seen.at(-1)).toMatch(/^restart [0-9]+ true redo$/);
});

// #168 확인 검수 N7: 등록(admRecordAdd)이 서버 오류(5xx)면 같은 위치로 다시 등록하고, 4xx 로 확실히 거절되면 올린 위치를 잊어 다음 업로드는 새 위치로 올림
test("업로드 등록 실패: 5xx 는 같은 위치로 다시 등록 · 4xx 면 다음은 파일부터 새로 올림 (저장소·등록은 가짜 응답)", async ({ page }) => {
  const seen: string[] = [];
  let n = 0, adds = 0;
  await open(page, "owner@test.kr", `/#/weiz/record/${S.A}`);
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push("put"); return r.fulfill({ status: 200, body: "{}" }); });
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admUploadUrl") { n++; seen.push(`url${n}`); return r.fulfill({ json: { ok: true, path: `${S.A}/9_C_n7_${n}.pdf`, url: `${WEB}/__fake_store/${n}` } }); }
    if (b.action === "admRecordAdd") {
      adds++; seen.push(`add ${String(b.path).split("/").pop()}`);
      if (adds === 1) return r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류", code: "server" } });
      if (adds === 2) return r.fulfill({ status: 400, json: { ok: false, error: "가상 거절", code: "bad_request" } });
      return r.fulfill({ json: { ok: true, job_id: null } });
    }
    return r.continue();
  });
  await page.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const box = page.getByLabel("생기부 올리기");
  await box.getByLabel("반영 학기").selectOption("C");
  await box.getByLabel("생기부 PDF").setInputFiles({ name: "가상n7.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 n7") });
  const go = box.getByRole("button", { name: "올리고 진단하기" });
  await go.click();
  await expect(box.getByRole("alert")).toHaveText("가상 서버 오류");
  await go.click();
  await expect(box.getByRole("alert")).toHaveText("가상 거절");
  await go.click();
  await expect(box).toHaveCount(0);
  expect(seen).toEqual(["url1", "put", "add 9_C_n7_1.pdf", "add 9_C_n7_1.pdf", "url2", "put", "add 9_C_n7_2.pdf"]);
  await page.unroute(API);
});

test("권한: 열람은 보기만(업로드·진단·읽은 글 단추 없음, 원본 보기는 있음)", async ({ page }) => {
  await open(page, "adm-vw@test.kr", `/#/weiz/record/${S.A}`);
  await expect(page.getByLabel("진단 기록").locator("tbody tr")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "생기부 다시 올리기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "다시 진단" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "읽은 글 보기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "원본 보기" }).first()).toBeVisible();
  await rosterOneLine(page);
  await shot(page, "08_학생_열람");
});

test("권한: 입력은 업로드만(진단·읽은 글 단추 없음)", async ({ page: p2 }) => {
  await open(p2, "adm-ed@test.kr", `/#/weiz/record/${S.A}`);
  await p2.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const box = p2.getByLabel("생기부 올리기");
  await expect(box.getByRole("button", { name: "올리기", exact: true })).toBeVisible();
  await expect(box.getByRole("button", { name: "올리고 진단하기" })).toHaveCount(0);
  await expect(p2.getByRole("button", { name: "다시 진단" })).toHaveCount(0);
  await clean(p2, "입력 계정 학생 화면");
  await shot(p2, "09_학생_입력");
});

test("권한: 다래만 맡은 열람 계정에게 소라 학생은 목록에도 없고 주소로 열어도 막힘", async ({ page: p3 }) => {
  await open(p3, "adm-cvw@test.kr");
  const t = p3.locator(".content table");
  await expect(t.getByText("가상나")).toBeVisible();
  await expect(t.getByText("가상가"), "다른 센터 학생은 안 보임").toHaveCount(0);
  await p3.goto(`/#/weiz/record/${S.A}`);
  // 학생 권한(전 센터)이 있는 계정은 학생 한 명 화면(사이트에 하나, 차례 4-2)이 열리고, [생기부] 탭 본문은 "볼 수 없습니다" 카드
  await expect(p3.getByTestId("stu-tab-hidden")).toContainText("입시 기록을 볼 수 없습니다");
  await expect(p3.getByLabel("올린 생기부")).toHaveCount(0);
  await shot(p3, "10_다른센터_막힘");
});

// ── 품질 고치기 1차 ──
/** '숨긴 생기부·진단' 카드가 접혀 있으면 펼친다 */
async function showHidden(page: Page) {
  const b = page.getByLabel("숨긴 생기부·진단").getByRole("button", { name: /^숨긴 것 보기/ });
  await expect(page.getByLabel("숨긴 생기부·진단")).toBeVisible();
  if (await b.isVisible()) await b.click();
}
test("숨기기(관리): 진단 숨기기 → 확인 창이 '지금 진단'이 어떻게 되는지 알림 → 이력·목록에서 빠짐 → 숨긴 것 보기 → 다시 보이기 · 원본 PDF 숨기기", async ({ page }) => {
  await open(page, "adm-ad@test.kr", `/#/weiz/record/${S.A}`);
  const hist = page.getByLabel("진단 기록"), files = page.getByLabel("올린 생기부");
  await expect(hist.locator("tbody tr").first()).toBeVisible();
  const nD = await hist.locator("tbody tr").count(), nF = await files.locator("tbody tr").count();
  await expect(page.getByLabel("숨긴 생기부·진단"), "숨긴 것이 없으면 카드도 없음").toHaveCount(0);
  // 가장 최근 진단 숨기기
  await hist.locator("tbody tr").first().getByRole("button", { name: /이 진단 숨기기$/ }).click();
  const ask = page.getByRole("dialog", { name: "이 진단 숨기기" });
  await expect(ask).toContainText("진단 기록·진단 결과표에서 빠집니다.");
  await expect(ask).toContainText(nD > 1 ? "학생 목록의 점수와 '내신으로 지원'은 바로 앞 진단" : "'진단 전'");
  await expect(ask).toContainText("삭제하지는 않으며");
  const prev = (await ask.textContent())?.match(/바로 앞 진단\([^,]+, ([\d.]+)점\)/)?.[1] ?? "";
  expect(prev !== "", "확인 창에 앞 진단 점수").toBe(nD > 1);
  await clean(page, "진단 숨기기 확인 창");
  await shot(page, "q6_01_진단숨기기_확인");
  await ask.getByRole("button", { name: "이 진단 숨기기" }).click();
  await expect(page.locator(".toast").last()).toContainText("숨겼습니다.");
  await expect(hist.locator("tbody tr")).toHaveCount(Math.max(1, nD - 1));
  const card = page.getByLabel("숨긴 생기부·진단");
  await card.getByRole("button", { name: "숨긴 것 보기 (1)" }).click();
  await expect(card.locator("tbody tr")).toHaveCount(1);
  await expect(card.locator("tbody tr")).toContainText("진단");
  await clean(page, "숨긴 생기부·진단");
  await shot(page, "q6_02_숨긴것_보기");
  // 목록: 지금 진단이 앞 진단 점수로
  await page.goto("/#/weiz/record");
  if (prev) await expect(page.locator(".content table tr", { hasText: "가상가" }), "확인 창이 알린 앞 진단 점수").toContainText(prev);
  else await expect(page.locator(".content table tr", { hasText: "가상가" }), "남은 진단이 없으면 진단 전").toContainText("진단 전");
  await page.goto(`/#/weiz/record/${S.A}`);
  await showHidden(page); // 카드는 다른 화면에 갔다 와도 펼친 채로 남는다
  await page.getByLabel("숨긴 생기부·진단").getByRole("button", { name: /진단 다시 보이기$/ }).click();
  await expect(page.locator(".toast").last()).toContainText("다시 보이게 했습니다.");
  await expect(hist.locator("tbody tr")).toHaveCount(nD);
  // 원본 PDF 숨기기 → 목록에서 빠지고 진단은 남음
  // 드문 일(PDF 다시 읽기 · 숨기기)은 [관리] 창 안(항목 170)
  await files.locator("tbody tr").first().getByRole("button", { name: /파일 관리$/ }).click();
  const fm = page.getByRole("dialog", { name: "파일 관리" });
  await expect(fm.getByRole("button", { name: "PDF 다시 읽기" }), "이미 읽은 PDF").toBeDisabled();
  await expect(fm).toContainText("이미 읽은 PDF입니다.");
  await fm.getByRole("button", { name: "이 파일 숨기기" }).click();
  const fa = page.getByRole("dialog", { name: "이 파일 숨기기" });
  await expect(fa).toContainText("이 파일로 만든 진단");
  await shot(page, "q6_03_원본숨기기_확인");
  await fa.getByRole("button", { name: "이 파일 숨기기" }).click();
  await expect(files.locator("tbody tr")).toHaveCount(Math.max(1, nF - 1));
  await expect(hist.locator("tbody tr"), "그 파일로 만든 진단은 남음").toHaveCount(nD);
  await showHidden(page);
  await page.getByLabel("숨긴 생기부·진단").getByRole("button", { name: /다시 보이기$/ }).click();
  await expect(files.locator("tbody tr")).toHaveCount(nF);
  // 좁은 화면(390px): 위 띠가 정한 높이(위 줄 + 메뉴 줄 = 92px, 남은 화면 일)를 넘지 않음, 옆 넘침 없음
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(hist.locator("tbody tr").first()).toBeVisible();
  expect((await page.locator(".top").boundingBox())!.height, "머리띠 높이(두 줄 92px + 입시 네 칸 줄 36px)").toBeLessThanOrEqual(129);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "옆 넘침").toBeLessThanOrEqual(0);
  await shot(page, "q6_04_학생화면_390");
});

test("권한: 입력·열람에게는 숨기기 단추와 숨긴 것 카드가 없음", async ({ browser }) => {
  for (const who of ["adm-ed@test.kr", "adm-vw@test.kr"]) {
    const ctx = await browser.newContext(), page = await ctx.newPage();
    await open(page, who, `/#/weiz/record/${S.A}`);
    await expect(page.getByLabel("진단 기록").locator("tbody tr").first()).toBeVisible();
    // 원본 PDF·진단 숨기기(관리만)는 없음. '생기부 목록에서 숨기기'(71 · 0030)는 입력 이상이 쓰는 다른 단추라 따로 셈 — 입력은 1, 열람은 0
    await expect(page.getByRole("button", { name: /숨기기$/ }).filter({ hasNotText: "생기부 목록에서 숨기기" }), who).toHaveCount(0);
    await expect(page.getByRole("button", { name: "생기부 목록에서 숨기기", exact: true }), who).toHaveCount(who === "adm-ed@test.kr" ? 1 : 0);
    await expect(page.getByLabel("숨긴 생기부·진단"), who).toHaveCount(0);
    await ctx.close();
  }
});

test("키보드: 학생 목록 줄에 Tab 으로 닿고 Enter 로 학생 화면이 열림(공용 표)", async ({ page }) => {
  await open(page, "adm-vw@test.kr");
  const tr = page.locator(".content table.t tbody tr", { hasText: "가상가" });
  await expect(tr).toHaveAttribute("tabindex", "0");
  await tr.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`#/weiz/record/${S.A}(\\?.*)?$`));
});

test("주소 검사(6-A): 진단 결과표·점수 근거 번호가 틀리거나 모르는 세부 주소면 '찾는 화면이 없습니다'(서버 400 요청 없음) · 작업공간 B 입시도 열림(7-B)", async ({ page }) => {
  await open(page, "owner@test.kr");
  let bad400 = 0;
  page.on("response", (r) => { if (r.status() === 400) bad400++; });
  for (const tail of ["report", "report/abc/parent", "report/0/parent", "report/1.5/parent", "report/1/zzz", "basis/0", "basis/x", "nothing"]) {
    await page.goto(`/#/weiz/record/${S.A}/${tail}`);
    await expect(page.getByTestId("denied"), tail).toHaveAttribute("data-kind", "missing");
    await expect(page.getByTestId("denied"), tail).toContainText("‘입시’에 그런 화면이 없습니다");
    await expect(page.getByTestId("denied").getByRole("link", { name: "학생 화면으로" })).toHaveAttribute("href", `#/weiz/record/${S.A}`);
  }
  await clean(page, "없는 세부 주소");
  await page.waitForTimeout(500);
  expect(bad400, "400 응답 없음").toBe(0);
  // 바른 주소는 그대로 열림(점수 근거는 번호 없이 = 가장 최근)
  await page.goto(`/#/weiz/record/${S.A}/basis`);
  // 학생 한 명 화면(차례 4-2): [생기부] 탭 안의 고르기 '점수 근거'가 켜짐
  await expect(page.getByRole("group", { name: "생기부 보기" }).getByRole("button", { name: "점수 근거" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("denied")).toHaveCount(0);
  // 작업공간 B 입시(시험 DB 에서만 잠깐 켬): 7-B 부터 입시 목록이 열림(자세한 시험은 admission_yonsei.spec.ts)
  sql(`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'admission'`);
  try {
    await page.goto("/#/yonsei/record");
    await page.reload();
    await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
    await expect(page.getByTestId("denied")).toHaveCount(0);
    await clean(page, "작업공간 B 입시");
  } finally {
    sql(`update core.workspace_areas set ready = false where workspace_id = 'yonsei' and area = 'admission'`);
  }
});

test("마무리: 시험 DB 의 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
